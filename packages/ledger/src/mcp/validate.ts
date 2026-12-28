import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import { InvalidArgumentError, type JsonValue } from "../errors.js";

const MAX_ERRORS = 5;

let ajv: Ajv2020 | null = null;

/**
 * The compiled validators by the JSON text of their schema. ajv keeps every schema object it
 * compiles for as long as it lives, and a tool's spec makes new, equal schema objects each time a
 * server is built, so compiling each build's objects would grow with the number of builds (a host
 * may build one per request). Compiling a schema once per distinct text bounds what is held by the
 * number of different schemas, and a build of equal schemas is a lookup: with adr's and issues'
 * real specs, 0.03 ms instead of 11 to 12 ms for a new Ajv per build.
 *
 * A validator is shared by the servers that have an equal schema. That is safe because a call
 * validates and reads `errors` in one synchronous step. It holds no state about a server.
 */
const compiled = new Map<string, ValidateFunction>();

/**
 * How many schemas this module holds: the cache's entries, and the schemas ajv keeps. Both are
 * bounded by the number of different schemas. Internal, for tests.
 */
export function heldInputSchemas(): { readonly cached: number; readonly ajv: number } {
  const held = (ajv as unknown as { _cache?: Map<unknown, unknown> } | null)?._cache;
  return { cached: compiled.size, ajv: held?.size ?? 0 };
}

/**
 * Compiles a tool's input schema with ajv's 2020-12 dialect in strict mode, so a schema keyword
 * ajv would ignore is a startup error. Throws `InvalidArgumentError` for a schema that doesn't
 * compile or whose top level isn't `type: "object"`. An equal schema, by its JSON text, gives the
 * validator compiled before (see `compiled`).
 */
export function compileInputSchema(
  tool: string,
  schema: Readonly<Record<string, JsonValue>>,
): ValidateFunction {
  if (schema.type !== "object") {
    throw new InvalidArgumentError(`tool ${tool}: the input schema must have type "object"`);
  }
  ajv ??= new Ajv2020({ strict: true, allErrors: true });
  try {
    const key = JSON.stringify(schema);
    const found = compiled.get(key);
    if (found !== undefined) return found;
    // Compile the text's own copy: ajv caches by object identity too, so a caller's object that
    // changed since it was compiled would give back the validator of its old text.
    const validate = ajv.compile(JSON.parse(key) as Record<string, JsonValue>);
    compiled.set(key, validate);
    return validate;
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new InvalidArgumentError(`tool ${tool}: the input schema doesn't compile: ${why}`, {
      cause: err,
    });
  }
}

/**
 * `invalid input for <tool>: <path> <message>; …` with at most five problems (`/` for the root),
 * then `. <hint>` when the tool has one.
 */
export function formatInputErrors(
  tool: { readonly name: string; readonly inputHint?: string },
  errors: readonly ErrorObject[],
): string {
  const problems = errors
    .slice(0, MAX_ERRORS)
    .map((e) => `${e.instancePath === "" ? "/" : e.instancePath} ${e.message ?? "is invalid"}`);
  const more = errors.length > MAX_ERRORS ? `; and ${errors.length - MAX_ERRORS} more` : "";
  const hint = tool.inputHint === undefined ? "" : `. ${tool.inputHint}`;
  return `invalid input for ${tool.name}: ${problems.join("; ")}${more}${hint}`;
}
