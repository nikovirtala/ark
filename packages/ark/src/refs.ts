import {
  type AnyKind,
  isSubjectId,
  type RefContext,
  type RefForm,
  type RefRecord,
  type RefTarget,
  shellQuote,
  UsageError,
} from "@nikovirtala/ledger";
import { KINDS, type KindEntry } from "./kinds.js";
import { kindsPresent } from "./kinds-present.js";

// What people write to name a record in a shared verb, and the one resolver that tries every form
// of every kind (ARK-10, ARK-54, ARK-56). A kind declares its forms in its `defineKind` (`refForms`);
// nothing here names a kind. A file under `src/kinds/<kind>` never imports this file (ADR-0036).

/** One kind as the resolver sees it: its definition, and what its resolvers read of its log. */
export interface RefKind {
  /** The name people type, `adr` or `issues` (a `KINDS` entry's name). */
  readonly name: string;
  readonly kind: AnyKind;
  readonly context: RefContext;
}

/** The record a ref names. */
export interface ResolvedRef extends RefRecord {
  /** The kind's name as people type it. */
  readonly kind: string;
  /** The part of the record the ref names (`2` in `session-views/2`), or `null`. */
  readonly part: string | null;
  /** `id`, or the name of the form that matched. */
  readonly form: string;
}

const formsOf = (k: { readonly kind: AnyKind }): readonly RefForm[] => k.kind.def.refForms ?? [];

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
}

/** The record as a message names it: `ADR-0012` for a numbered one, else its id. */
function recordOf(k: RefKind, id: string): RefRecord {
  const number = k.context.numbering.byId.get(id) ?? null;
  const display = number === null ? id : (k.kind.def.numbering?.format(number) ?? id);
  return { id, display, number };
}

/** `a`, `a and b`, `a, b and c`. */
function listed(items: readonly string[], word: "and" | "or"): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
}

interface Match {
  readonly kind: RefKind;
  readonly id: string;
  readonly part: string | null;
  readonly form: string;
}

/**
 * The records that `input` names in the kinds of `o.kinds`, as ARK-10 asks: an id, or any form a
 * kind declares, tried across every kind. The resolver of a form may name a record of another kind
 * or a part of a record; the record has to exist in its kind's log.
 *
 * `o.narrow` (`--kind`, or the kinds a relation points at) keeps only the records of those kinds.
 * What still matches records of more than one kind is a `UsageError` (exit 2) that lists each match
 * and how to pick one. `o.verb` is the shared verb the message tells a person to run through a kind.
 * Through a kind (`adr show 12`) a bare number is the kind's own, which this doesn't touch.
 */
export function resolveRef(
  input: string,
  o: {
    readonly kinds: readonly RefKind[];
    readonly narrow?: readonly string[];
    readonly verb?: string;
  },
): ResolvedRef {
  const s = input.trim();
  if (s === "" || s.length > 64 || hasControlChar(s)) {
    throw new UsageError(`invalid ref ${JSON.stringify(input)}`);
  }
  if (s.includes(":")) {
    throw new UsageError(
      `${s} is in another log; cross-log references aren't supported yet in a shared verb`,
    );
  }
  const names = o.kinds.map((k) => k.name);
  const unknown = (o.narrow ?? []).find((n) => !names.includes(n));
  if (unknown !== undefined) {
    throw new UsageError(`unknown kind ${unknown}; this repository has ${listed(names, "and")}`);
  }
  const wanted = (k: RefKind) => o.narrow === undefined || o.narrow.includes(k.name);

  const matches: Match[] = [];
  const unavailable = new Set<string>();
  const add = (m: Match) => {
    if (!wanted(m.kind)) return;
    if (!matches.some((x) => x.kind === m.kind && x.id === m.id && x.part === m.part)) {
      matches.push(m);
    }
  };
  for (const k of o.kinds) {
    // An id of the kind wins over its forms, as `00000012` is an id when one exists.
    if (k.context.subjects.has(s)) {
      add({ kind: k, id: s, part: null, form: "id" });
      continue;
    }
    for (const form of formsOf(k)) {
      if (!form.pattern.test(s)) continue;
      const r = form.resolve(s, k.context);
      if (!r.ok) {
        if (r.reason === "numbers-unavailable") unavailable.add(k.name);
        continue;
      }
      const target: RefTarget = r.target;
      const home = target.kind === undefined ? k : o.kinds.find((x) => x.name === target.kind);
      if (home?.context.subjects.has(target.id) !== true) continue;
      add({ kind: home, id: target.id, part: target.part ?? null, form: form.name });
    }
  }

  const [only, ...more] = matches;
  if (only === undefined) {
    const where = o.narrow === undefined ? "" : ` in ${listed(o.narrow, "or")}`;
    if (unavailable.size > 0) {
      throw new UsageError(
        `numbers are unavailable in ${listed([...unavailable], "and")}; use the record's id instead of ${s}`,
      );
    }
    throw new UsageError(`unknown ref ${s}: no record${where} has that id, number or name`);
  }
  if (more.length === 0) {
    const { kind, id, part, form } = only;
    return { ...recordOf(kind, id), kind: kind.name, part, form };
  }

  const verb = o.verb ?? "show";
  const displays = matches.map((m) => recordOf(m.kind, m.id).display);
  const commands = matches.map((m) => `ark ${m.kind.name} ${verb} ${shellQuote(s)}`);
  const hints = matches.map((m) => {
    const record = recordOf(m.kind, m.id);
    const specific = formsOf(m.kind).find((f) => f.category === "specific");
    return specific === undefined ? record.id : specific.formatHint(record);
  });
  throw new UsageError(
    `${s} matches ${listed(displays, "and")}; run ${listed(commands, "or")}, or write ${listed(hints, "or")}`,
  );
}

/**
 * The kinds the repository at `o.cwd` has, each with its definition and what its resolvers read of
 * its log. `o.kinds` is the kinds to read (default: those the repository has, from `KINDS`).
 * `o.ref` reads the logs as of a git ref.
 */
export async function loadRefKinds(o: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly ref?: string | null;
  readonly kinds?: readonly KindEntry[];
}): Promise<readonly RefKind[]> {
  const entries = o.kinds ?? (await kindsPresent(o.cwd, { env: o.env }));
  const out: RefKind[] = [];
  for (const entry of entries) {
    out.push({
      name: entry.name,
      kind: await entry.loadKind(),
      context: await entry.loadRefContext({ cwd: o.cwd, env: o.env, ref: o.ref ?? null }),
    });
  }
  return out;
}

/** The forms a kind declares, by name, for the two checks below. */
export interface KindForms {
  readonly name: string;
  readonly forms: readonly RefForm[];
}

/** The forms that the kinds of `KINDS` declare. */
export async function registeredForms(entries: readonly KindEntry[] = KINDS): Promise<KindForms[]> {
  const out: KindForms[] = [];
  for (const entry of entries) {
    out.push({ name: entry.name, forms: (await entry.loadKind()).def.refForms ?? [] });
  }
  return out;
}

/** A text that the specific forms of two kinds both accept. */
export interface RefOverlap {
  readonly text: string;
  readonly a: { readonly kind: string; readonly form: string };
  readonly b: { readonly kind: string; readonly form: string };
}

/**
 * The pairs of specific forms of two kinds that accept the same text, found by trying the samples
 * each form declares against the other's pattern. Bare numbers and free names are left out on
 * purpose: every kind with numbers has a bare number, which the resolver turns into a usage error
 * (ARK-10), and a free name is checked against the other forms when it is made (`freeNameProblem`).
 * Empty when the kinds keep the rule. A sample is the only evidence, so a form lists what it
 * accepts at its edges (the spellings in its own tests).
 */
export function refOverlaps(kinds: readonly KindForms[]): RefOverlap[] {
  const specific = kinds.flatMap((k) =>
    k.forms.filter((f) => f.category === "specific").map((form) => ({ kind: k.name, form })),
  );
  const out: RefOverlap[] = [];
  for (const [i, a] of specific.entries()) {
    for (const b of specific.slice(i + 1)) {
      if (a.kind === b.kind) continue;
      const texts = [
        ...a.form.samples.filter((t) => b.form.pattern.test(t)),
        ...b.form.samples.filter((t) => a.form.pattern.test(t)),
      ];
      const text = texts[0];
      if (text !== undefined) {
        out.push({
          text,
          a: { kind: a.kind, form: a.form.name },
          b: { kind: b.kind, form: b.form.name },
        });
      }
    }
  }
  return out;
}

/**
 * Why a kind with free names may not give `name` to a record (ARK-56), or `null`: it is a
 * canonical 8-character id, or it fits a form of another kind (`adr-12`, `?12`, `12`). `kinds`
 * are the kinds of the repository; `own` is the one that makes the name, whose forms don't count.
 */
export function freeNameProblem(
  name: string,
  own: string,
  kinds: readonly KindForms[],
): string | null {
  if (isSubjectId(name)) return `${JSON.stringify(name)} is an id; a name can't be one`;
  for (const k of kinds) {
    if (k.name === own) continue;
    const form = k.forms.find((f) => f.pattern.test(name));
    if (form !== undefined) {
      return `${JSON.stringify(name)} fits the form ${form.name} of ${k.name}; a name can't fit a form of another kind`;
    }
  }
  return null;
}
