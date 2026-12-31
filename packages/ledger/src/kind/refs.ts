/**
 * What a kind accepts as a ref (ARK-54): the text a person writes to name one of its records in a
 * shared verb, beside the canonical 8-character id that every kind accepts.
 *
 * - `specific`: a pattern that no other kind's specific form may match (`ADR-12`, `?12`). Two kinds
 *   that declare patterns matching the same text are a defect that a test of the package finds.
 * - `bare-number`: digits alone (`12`). Every kind with numbers has one, so one that matches two
 *   kinds is a usage error at the point of use (ARK-10).
 * - `free-name`: a name the kind's records are given (a plan's `session-views`). Such a kind
 *   refuses a name that is an id or fits another kind's form (ARK-56).
 */
export type RefFormCategory = "specific" | "bare-number" | "free-name";

/**
 * The display numbers of a log, as `Numbering` (fold/) has them: only what a resolver reads, so this
 * layer imports nothing above it.
 */
export interface RefNumbers {
  readonly available: boolean;
  readonly byId: ReadonlyMap<string, number>;
  readonly byNumber: ReadonlyMap<number, string>;
}

/** What a resolver can read of its kind's log: the folded subjects, their numbers and states. */
export interface RefContext {
  /** The ids of the subjects of this kind that folded. */
  readonly subjects: ReadonlySet<string>;
  readonly numbering: RefNumbers;
  /** The kind's reduced state of a subject, `null` for one that isn't folded. */
  state(id: string): unknown;
}

/**
 * The record a ref names. `kind` is the name the caller knows a kind by (`adr`, `issues`, `plan`),
 * left out for a record of the kind that declares the form; a form may name a record of another
 * kind, and `part` names one part of a record (`session-views/2` is a plan and its phase `2`).
 */
export interface RefTarget {
  readonly kind?: string;
  readonly id: string;
  readonly part?: string;
}

/** Why a form that matched the text named no record. */
export type RefFailure = "malformed" | "not-found" | "numbers-unavailable";

export type RefResolution =
  | { readonly ok: true; readonly target: RefTarget }
  | { readonly ok: false; readonly reason: RefFailure };

/** A record as a message names it. */
export interface RefRecord {
  readonly id: string;
  /** `ADR-0012`, `?12`, or the id when the record has no number. */
  readonly display: string;
  readonly number: number | null;
}

/** One form of ref: a pattern and a resolver. */
export interface RefForm {
  /** Unique within its kind, such as `adr-number`. */
  readonly name: string;
  readonly category: RefFormCategory;
  /** Whole-text match of what the form accepts, without the `g` and `y` flags (they keep state). */
  readonly pattern: RegExp;
  /**
   * Texts the form accepts, which a test tries against the patterns of other kinds to find forms
   * that overlap. A `specific` form has at least one, and each matches `pattern`.
   */
  readonly samples: readonly string[];
  /** Called only with trimmed text that matches `pattern`. */
  resolve(input: string, ctx: RefContext): RefResolution;
  /**
   * How to write this record so that this form, and no other kind's, picks it, ready to type in a
   * shell: `ADR-12`, `'?12'`.
   */
  formatHint(record: RefRecord): string;
}

const SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/**
 * `text` as one word of a POSIX shell command line: unchanged when no character needs quoting,
 * else in single quotes (`?12` → `'?12'`). In zsh an unquoted `?12` fails before the program runs.
 */
export function shellQuote(text: string): string {
  return SHELL_SAFE.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * A form that names a record by its display number. `pattern` has one capture group, the digits;
 * the resolver looks the number up in the log's numbers, and fails with `numbers-unavailable` when
 * the log has none (a shallow clone). `spell` is how the form writes a number.
 */
export function numberRefForm(o: {
  readonly name: string;
  readonly category: "specific" | "bare-number";
  readonly pattern: RegExp;
  readonly samples: readonly string[];
  readonly spell: (n: number) => string;
}): RefForm {
  return {
    name: o.name,
    category: o.category,
    pattern: o.pattern,
    samples: o.samples,
    resolve(input, ctx) {
      const digits = o.pattern.exec(input)?.[1];
      if (digits === undefined) return { ok: false, reason: "malformed" };
      if (!ctx.numbering.available) return { ok: false, reason: "numbers-unavailable" };
      const id = ctx.numbering.byNumber.get(Number(digits));
      return id !== undefined && ctx.subjects.has(id)
        ? { ok: true, target: { id } }
        : { ok: false, reason: "not-found" };
    },
    formatHint: (record) =>
      record.number === null ? record.id : shellQuote(o.spell(record.number)),
  };
}

/** The first problem with a kind's ref forms, or `null`. */
export function refFormsProblem(forms: readonly RefForm[]): string | null {
  const seen = new Set<string>();
  const bare = forms.filter((f) => f.category === "bare-number");
  if (bare.length > 1) return "refForms has more than one bare-number form";
  for (const f of forms) {
    const where = `refForms ${JSON.stringify(f.name)}`;
    if (typeof f.name !== "string" || f.name === "") return "refForms has a form with no name";
    if (seen.has(f.name)) return `${where} is declared twice`;
    seen.add(f.name);
    if (f.category !== "specific" && f.category !== "bare-number" && f.category !== "free-name") {
      return `${where}: category must be specific, bare-number or free-name`;
    }
    if (!(f.pattern instanceof RegExp)) return `${where}: pattern must be a RegExp`;
    if (f.pattern.global || f.pattern.sticky) {
      return `${where}: pattern must not have the g or y flag`;
    }
    if (f.pattern.source[0] !== "^" || !f.pattern.source.endsWith("$")) {
      return `${where}: pattern must match the whole text (^…$)`;
    }
    if (typeof f.resolve !== "function" || typeof f.formatHint !== "function") {
      return `${where}: resolve and formatHint must be functions`;
    }
    if (f.category === "specific" && f.samples.length === 0) {
      return `${where}: a specific form needs samples, for the check that kinds don't overlap`;
    }
    const outside = f.samples.find((s) => !f.pattern.test(s));
    if (outside !== undefined) {
      return `${where}: sample ${JSON.stringify(outside)} doesn't match its pattern`;
    }
    if (f.category === "bare-number") {
      const notDigits = f.samples.find((s) => !/^[0-9]+$/.test(s));
      if (notDigits !== undefined) {
        return `${where}: a bare-number sample must be digits, not ${JSON.stringify(notDigits)}`;
      }
    }
  }
  return null;
}

/**
 * What a resolver reads of a folded log: the subjects that folded, the log's numbers and each
 * subject's state.
 */
export function refContextOf(
  folded: {
    readonly subjects: ReadonlyMap<
      string,
      { readonly status: string | null; readonly state: unknown }
    >;
  },
  numbering: RefNumbers,
): RefContext {
  const subjects = new Set<string>();
  for (const [id, s] of folded.subjects) if (s.status !== null) subjects.add(id);
  return { subjects, numbering, state: (id) => folded.subjects.get(id)?.state ?? null };
}
