import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryTree } from "../git/tree.js";
import type { AnyKind } from "../kind/types.js";

type Schema = Readonly<Record<string, unknown>>;
const isSchema = (v: unknown): v is Schema =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A property of an event's data that holds a reference to another record. */
interface RefProperty {
  readonly name: string;
  readonly list: boolean;
}

/**
 * The properties of a data schema whose value, or whose items, match one of `patterns`: the
 * top-level `properties`, and those of `if`/`then`/`else`/`allOf`/`anyOf`/`oneOf`, where a kind
 * puts a field that only some data may have.
 */
function refProperties(schema: unknown, patterns: readonly string[]): RefProperty[] {
  if (!isSchema(schema)) return [];
  const out: RefProperty[] = [];
  if (isSchema(schema.properties)) {
    for (const [name, p] of Object.entries(schema.properties)) {
      if (!isSchema(p)) continue;
      if (typeof p.pattern === "string" && patterns.includes(p.pattern)) {
        out.push({ name, list: false });
      } else if (
        p.type === "array" &&
        isSchema(p.items) &&
        typeof p.items.pattern === "string" &&
        patterns.includes(p.items.pattern)
      ) {
        out.push({ name, list: true });
      }
    }
  }
  for (const key of ["if", "then", "else"]) out.push(...refProperties(schema[key], patterns));
  for (const key of ["allOf", "anyOf", "oneOf"]) {
    const list = schema[key];
    if (Array.isArray(list)) for (const s of list) out.push(...refProperties(s, patterns));
  }
  return out;
}

/** Every enum of strings a data schema gives the property `field`, in the places `refProperties` looks. */
function enumOf(schema: unknown, field: string): string[] | null {
  if (!isSchema(schema)) return null;
  const p = isSchema(schema.properties) ? schema.properties[field] : undefined;
  if (isSchema(p) && Array.isArray(p.enum)) return p.enum.filter((x) => typeof x === "string");
  return null;
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
const list = (xs: readonly string[]) => (xs.length === 0 ? "none" : xs.join(", "));

/**
 * Checks a kind's declared relations against its event schemas, both ways. Returns the problems,
 * `[]` when they agree.
 *
 * A property of an event's data is a link when its value (or its items) matches one of
 * `o.refPatterns`, the patterns the kind's schemas use for a reference. From the schema:
 * - an event type with such a property must be declared as carrying links, and one without must
 *   not be;
 * - the reads of an event given data that holds a distinct reference in each such property must
 *   return exactly those references, and nothing else;
 * - where the data has a property `o.relField` (default `rel`) with an enum, the reads for each
 *   value must name that relation, and the values must be exactly the relations the event carries.
 *
 * `o.data` gives extra data for an event type that the reads need to see a link, such as a
 * `resolution` that makes a closed task a duplicate.
 */
export function relationSchemaProblems(
  kind: AnyKind,
  o: {
    readonly refPatterns: readonly string[];
    readonly relField?: string;
    readonly data?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  },
): string[] {
  const decl = kind.def.relations;
  const problems: string[] = [];
  if (decl === undefined) return [`kind ${kind.name} declares no relations`];
  const relField = o.relField ?? "rel";
  for (const type of Object.keys(decl.events)) {
    if (!Object.hasOwn(kind.def.events, type)) problems.push(`${type}: not an event type`);
  }
  for (const [type, def] of Object.entries(kind.def.events)) {
    const schema = (def as { data: unknown }).data;
    const refs = refProperties(schema, o.refPatterns);
    const declared = Object.hasOwn(decl.events, type) ? decl.events[type] : undefined;
    const reads = declared?.add !== undefined || declared?.remove !== undefined;
    if (refs.length === 0) {
      if (reads)
        problems.push(`${type}: declared as carrying links, but its schema has no reference`);
      continue;
    }
    if (declared === undefined || !reads) {
      problems.push(
        `${type}: the schema has ${list(refs.map((r) => r.name))}, which hold references; the declaration doesn't read them`,
      );
      continue;
    }
    const rels = enumOf(schema, relField);
    const carried = new Set(declared.carries);
    const probe = (extra: Record<string, unknown>) => {
      const data: Record<string, unknown> = {
        ...(o.data !== undefined && Object.hasOwn(o.data, type) ? o.data[type] : {}),
        ...extra,
      };
      const given: string[] = [];
      refs.forEach((r, i) => {
        const value = (n: number) => `t${String(i * 3 + n).padStart(7, "0")}`;
        if (r.list) {
          data[r.name] = [value(1), value(2)];
          given.push(value(1), value(2));
        } else {
          data[r.name] = value(1);
          given.push(value(1));
        }
      });
      const read = [...(declared.add?.(data) ?? []), ...(declared.remove?.(data) ?? [])];
      return { given, read };
    };
    const seen = new Set<string>();
    for (const rel of rels ?? [undefined]) {
      const { given, read } = probe(rel === undefined ? {} : { [relField]: rel });
      const where = rel === undefined ? type : `${type} (${relField} ${rel})`;
      if (
        !same(
          read.map((r) => r.to),
          given,
        )
      ) {
        problems.push(
          `${where}: the reads give ${list(read.map((r) => r.to))}, the data holds ${list(given)}`,
        );
      }
      for (const r of read) {
        seen.add(r.rel);
        if (!carried.has(r.rel)) problems.push(`${where}: reads ${r.rel}, which it doesn't carry`);
        if (rel !== undefined && r.rel !== rel) {
          problems.push(`${where}: reads ${r.rel}, not the relation the data names`);
        }
      }
    }
    for (const r of declared.carries) {
      if (!seen.has(r)) {
        problems.push(
          rels === null
            ? `${type}: carries ${r}, but no read gives it`
            : `${type}: carries ${r}, which its ${relField} enum (${list(rels)}) doesn't have`,
        );
      }
    }
  }
  return problems;
}

/**
 * The files of `root` under `prefixes` (repo-relative directories), by path relative to `root`, as
 * a tree read from git has them.
 */
export function filesFromDisk(root: string, prefixes: readonly string[]): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const prefix of prefixes) {
    const dir = join(root, prefix);
    for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue;
      const abs = join(e.parentPath, e.name);
      files.set(`${prefix}/${abs.slice(dir.length + 1)}`.split("\\").join("/"), readFileSync(abs));
    }
  }
  return files;
}

/** A `MemoryTree` of `filesFromDisk`, for tests that fold a repository's own logs. */
export const treeFromDisk = (root: string, prefixes: readonly string[]): MemoryTree =>
  new MemoryTree(Object.fromEntries(filesFromDisk(root, prefixes)));
