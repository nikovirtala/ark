// Values that a step takes from the output of an earlier step of the same case, because the build
// under test made them up (the id of a decision a tool proposed): `{ $from: "name", path: "a.b.0.c" }`.
// A step names what it keeps with `keep: "name"`: a command's `--json` document, or a dialogue's
// answers, by the id of the request (`"3.result.structuredContent.decision.id"`). Each side
// resolves them from its own run, so every side acts on its own ids.

/** A reference to `path` in what the step called `from` kept (`"this"` is the dialogue running). */
export const ref = (from, path) => ({ $from: from, path });

/** Whether a value is a reference. */
export const isRef = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v) && typeof v.$from === "string";

/** The value at `path` (dotted; digits index arrays) of a root, or throws naming what is missing. */
export function lookup(kept, from, path) {
  if (!kept.has(from)) {
    throw new Error(`a step takes ${path} from "${from}", which no earlier step kept`);
  }
  let at = kept.get(from);
  for (const part of path.split(".")) {
    if (at === null || typeof at !== "object" || !Object.hasOwn(at, part)) {
      throw new Error(`"${from}" has nothing at ${path} (stopped at ${part})`);
    }
    at = at[part];
  }
  return at;
}

/** A value with its references replaced; strings, numbers and the rest are left as they are. */
export function resolveRefs(value, kept) {
  if (isRef(value)) return lookup(kept, value.$from, value.path);
  if (Array.isArray(value)) return value.map((v) => resolveRefs(v, kept));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveRefs(v, kept)]));
  }
  return value;
}

/** What a finished step keeps: a dialogue its answers, a command the JSON it printed. */
export function keptOf(result) {
  if (result.answers !== undefined) return result.answers;
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`${result.label} should have printed one JSON document to keep, and did not`);
  }
}
