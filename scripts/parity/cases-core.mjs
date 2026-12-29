// Placeholders in a case: `{key}` is replaced by what the repository's metadata says (an issue's
// id or number, a decision's id, a commit), so one list of cases serves every repository.
//
// A case runs one command: `tool` and `args`. A case with `steps` runs several in order, each with
// the build under test: `{ tool, args }` (adr, issues, or git), or `{ write: path, text }` to put
// a file in the repository. What is compared is the output of every step and what is left.

/**
 * Replaces each `{dotted.key}` of a string with meta[key]; throws on an unknown key. Braces around
 * a word without a dot (`{title}`, `{{title}}`, `@{upstream}`) are text.
 */
export function fill(text, meta) {
  return text.replace(/\{([a-z][\w-]*(?:\.[\w-]+)+)\}/gi, (_whole, key) => {
    if (!Object.hasOwn(meta, key)) throw new MissingKey(key);
    return String(meta[key]);
  });
}

export class MissingKey extends Error {
  constructor(key) {
    super(`no value for {${key}}`);
    this.key = key;
  }
}

const fillStep = (step, meta) => {
  if (step.write !== undefined)
    return { write: fill(step.write, meta), text: fill(step.text, meta) };
  if (step.remove !== undefined) return { remove: fill(step.remove, meta) };
  if (step.chmod !== undefined) return { chmod: fill(step.chmod, meta), mode: step.mode };
  if (step.replace !== undefined) {
    return {
      replace: fill(step.replace, meta),
      from: fill(step.from, meta),
      to: fill(step.to, meta),
    };
  }
  return {
    ...step,
    args: fillDeep(step.args, meta),
    ...(step.mcp === undefined ? {} : { mcp: fillDeep(step.mcp, meta) }),
    ...(step.env === undefined ? {} : { env: fillDeep(step.env, meta) }),
  };
};

/** `fill` over every string of a value made of objects, arrays and strings (a dialogue's requests). */
export function fillDeep(value, meta) {
  if (typeof value === "string") return fill(value, meta);
  if (Array.isArray(value)) return value.map((v) => fillDeep(v, meta));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillDeep(v, meta)]));
  }
  return value;
}

/** Whether a step runs a command (and so has output), rather than changing a file. */
export const runsCommand = (step) =>
  step.write === undefined &&
  step.remove === undefined &&
  step.replace === undefined &&
  step.chmod === undefined;

/**
 * A case with every placeholder filled: `{ case }`, or `{ missing: key }` when the repository
 * lacks a value it needs.
 */
export function resolveCase(testCase, meta) {
  try {
    const steps = (testCase.steps ?? [{ tool: testCase.tool, args: testCase.args }]).map((s) =>
      fillStep(s, meta),
    );
    return {
      case: {
        ...testCase,
        args: testCase.args.map((a) => fill(a, meta)),
        steps,
        env: Object.fromEntries(
          Object.entries(testCase.env ?? {}).map(([k, v]) => [
            k,
            v === undefined ? v : fill(v, meta),
          ]),
        ),
        stdin: fill(testCase.stdin ?? "", meta),
        before: (testCase.before ?? []).map((b) => fillStep(b, meta)),
      },
    };
  } catch (e) {
    if (e instanceof MissingKey) return { missing: e.key };
    throw e;
  }
}

/** The runs of a case: the text run and the `--json` run, unless the case says otherwise. */
export function variants(testCase) {
  const json = testCase.json ?? "both";
  const runs = [];
  if (json !== "only") runs.push({ format: "text", json: false });
  if (json !== false) runs.push({ format: "json", json: true });
  return runs;
}

/** The steps of a run: the case's own, with `--json` added to the last one for the json run. */
export function stepsOf(resolved, json) {
  const steps = resolved.steps.map((s) => ({ ...s }));
  if (json) {
    const last = steps.findLast(runsCommand);
    last.args = [...last.args, "--json"];
  }
  return steps;
}
