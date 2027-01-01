import type { JsonValue } from "@nikovirtala/ledger";
import type { CommandOption } from "@nikovirtala/ledger/cli";
import { KINDS, type KindEntry } from "../kinds.js";

// The filters a kind declares for `ark list` and `ark search` (ARK-35, ARK-36), and the states it
// calls active (ARK-34). The declarations are plain data on each `KindEntry` in `kinds.ts`, which
// imports no runtime code, so the CLI's options and the tool's input schema read every kind's
// declaration synchronously without loading a kind. This file names no kind: a new kind adds a
// declaration there and nothing here. It is shared by `list` and `search`.
//
// It imports types from other packages, and the list of kinds, which holds plain data and loads no
// kind, git or MCP code when it is read.

/** The kinds `ark` runs, with what each declares for listing. */
export const listingKinds = (): readonly KindEntry[] => KINDS;

/** What a filter's value is: a list of strings (`--label a --label b`), or one string. */
export type FilterType = "string-list" | "string";

/** One filter of a kind: a name, a type, and the words for the CLI's help and the tool's schema. */
export interface FilterDecl {
  /** The input of `ark_list` and `ark_search` (`label`), and the option of the commands (`--label`). */
  readonly name: string;
  readonly type: FilterType;
  /** One line, for `--help` and the schema's description. */
  readonly help: string;
  /** The placeholder of the option's value in the help, such as `<label>`. */
  readonly value: string;
  /** Whether the value `me` stands for the person acted for. */
  readonly acceptsMe: boolean;
}

/** What a kind declares for listing. */
export interface KindListing {
  readonly name: string;
  /** Every state the kind's records can be in. */
  readonly states: readonly string[];
  /** The states that a list shows unless `state` or `include_inactive` is given (ARK-34). */
  readonly activeStates: readonly string[];
  readonly filters: readonly FilterDecl[];
}

/** The values of the filters a call gives, by filter name; a filter that wasn't given is absent. */
export type FilterValues = Readonly<Record<string, readonly string[]>>;

/** The one word for `me` in a filter value. */
export const ME = "me";

/**
 * The filter names that two kinds declare with different types, each as a message naming the
 * filter and both kinds (ARK-35: one name, one input of the tool, so one type). `[]` when none.
 */
export function filterConflicts(kinds: readonly Pick<KindListing, "name" | "filters">[]): string[] {
  const seen = new Map<string, { kind: string; type: FilterType }>();
  const out: string[] = [];
  for (const k of kinds) {
    for (const f of k.filters) {
      const first = seen.get(f.name);
      if (first === undefined) {
        seen.set(f.name, { kind: k.name, type: f.type });
      } else if (first.type !== f.type) {
        out.push(
          `filter ${f.name} is a ${first.type} in ${first.kind} and a ${f.type} in ${k.name}; one name takes one type`,
        );
      }
    }
  }
  return out;
}

/** The filters of `kinds` without repeats, by name, in the order the kinds first declare them. */
export function declaredFilters(kinds: readonly Pick<KindListing, "filters">[]): FilterDecl[] {
  const byName = new Map<string, FilterDecl>();
  for (const k of kinds) for (const f of k.filters) if (!byName.has(f.name)) byName.set(f.name, f);
  return [...byName.values()];
}

/** The CLI options of `filters`, for a `CommandSpec`: `--<name> <value>`, repeatable for a list. */
export function filterOptions(
  filters: readonly FilterDecl[],
): Readonly<Record<string, CommandOption>> {
  return Object.fromEntries(
    filters.map((f) => [
      f.name,
      {
        type: "string" as const,
        multiple: f.type === "string-list",
        value: f.value,
        help: f.help,
      },
    ]),
  );
}

/** The `--help` rows of `filters`: the option with its value, and what it does. */
export function filterHelpRows(
  filters: readonly FilterDecl[],
): readonly (readonly [string, string])[] {
  return filters.map((f) => [`--${f.name} ${f.value}`, f.help] as const);
}

/** The optional inputs `filters` add to a tool's `inputSchema.properties`, by filter name. */
export function filterSchema(
  filters: readonly FilterDecl[],
): Readonly<Record<string, Readonly<Record<string, JsonValue>>>> {
  return Object.fromEntries(
    filters.map((f) => [
      f.name,
      f.type === "string-list"
        ? {
            type: "array",
            description: f.help,
            items: { type: "string", minLength: 1, maxLength: 200 },
            minItems: 1,
            maxItems: 20,
          }
        : { type: "string", description: f.help, minLength: 1, maxLength: 200 },
    ]),
  );
}

/** What the CLI parsed for each of `filters`, or an MCP input, as the values a call gives. */
export function filterValues(
  filters: readonly FilterDecl[],
  given: Readonly<Record<string, unknown>>,
): FilterValues {
  const out: Record<string, string[]> = {};
  for (const f of filters) {
    const v = given[f.name];
    const list = Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string")
      : typeof v === "string"
        ? [v]
        : [];
    if (list.length > 0) out[f.name] = list;
  }
  return out;
}

/** Whether a value of some filter is `me`. */
export function wantsMe(filters: readonly FilterDecl[], values: FilterValues): boolean {
  return filters.some((f) => f.acceptsMe && (values[f.name] ?? []).includes(ME));
}

/** `values` with `me` replaced by `address`, for the filters that accept it. */
export function resolveMe(
  filters: readonly FilterDecl[],
  values: FilterValues,
  address: string,
): FilterValues {
  const out: Record<string, readonly string[]> = { ...values };
  for (const f of filters) {
    const v = values[f.name];
    if (f.acceptsMe && v !== undefined) out[f.name] = v.map((x) => (x === ME ? address : x));
  }
  return out;
}

/**
 * Whether a record of `kind` can match `values`: a record whose kind doesn't declare a filter that
 * is given doesn't match it (ARK-36), so `label` alone narrows a list to the kinds that declare it.
 */
export function declaresAll(kind: Pick<KindListing, "filters">, values: FilterValues): boolean {
  const declared = new Set(kind.filters.map((f) => f.name));
  return Object.keys(values).every((name) => declared.has(name));
}

/** How the states of a call are chosen, from its inputs. */
export interface StateInput {
  /** `state`, `--state`: these states, OR-ed. */
  readonly states: readonly string[];
  /** `include_inactive`, `--all`. */
  readonly all: boolean;
  /** `--since`, which lists every state unless `states` is given (ARK-47). */
  readonly since: boolean;
}

/** The states that `kind` lists for `input`: `null` for every state, else the set. */
export function statesFor(
  kind: Pick<KindListing, "activeStates">,
  input: StateInput,
): ReadonlySet<string> | null {
  if (input.states.length > 0) return new Set(input.states);
  return input.all || input.since ? null : new Set(kind.activeStates);
}

/**
 * The problem with the states of a call, or `null`: `state` together with `include_inactive`, and
 * a state that none of `kinds` has (the message names the states of `kinds`).
 */
export function stateProblem(
  kinds: readonly Pick<KindListing, "name" | "states">[],
  input: StateInput,
  flags: { readonly state: string; readonly all: string } = {
    state: "state",
    all: "include_inactive",
  },
): string | null {
  if (input.states.length > 0 && input.all) {
    return `${flags.state} can't be combined with ${flags.all}`;
  }
  const known = [...new Set(kinds.flatMap((k) => k.states))];
  const unknown = input.states.filter((s) => !known.includes(s));
  if (unknown.length === 0) return null;
  const of = kinds.map((k) => `${k.name}: ${k.states.join(", ")}`).join("; ");
  return `unknown ${flags.state} ${unknown.map((s) => JSON.stringify(s)).join(", ")}; the states are ${of}`;
}
