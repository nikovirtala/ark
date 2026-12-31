import { type JsonValue, UsageError } from "../errors.js";
import { exitCode, type Severity } from "../findings/finding.js";
import { formatText } from "../findings/format.js";
import type { IndexRun, ToolWriteOptions } from "../surfaces/tool-index.js";
import type { IndexMergeArgs, IndexMergeRun } from "../surfaces/tool-index-merge.js";
import { COMMIT_OPTIONS, commitChoice } from "./commit.js";
import type { GlobalFlags } from "./flags.js";
import type { CliIO } from "./output.js";
import type { CommandSpec, Outcome } from "./run.js";

/** What `IndexCommandOptions.open` opens: a log's index, as the command reads it. */
export type OpenedIndexLog = Awaited<ReturnType<IndexCommandOptions["open"]>>;

export interface IndexCommandOptions {
  /** The tool's name, for the usage errors. */
  readonly tool: string;
  /** What the log's subjects are called, such as `"decision"`, for the summary. */
  readonly noun: string;
  /** `--check`'s help line; without it `--help` lists the option without one. */
  readonly checkHelp?: string;
  /**
   * Opens the tool's log: `run` is its `runLogIndex` call, `autoCommit` and `failOn` its
   * `[policy] auto_commit` and `[policy] fail_on`.
   */
  open(ctx: { readonly io: CliIO; readonly flags: GlobalFlags }): Promise<{
    readonly autoCommit: boolean;
    /**
     * Whether the log keeps a committed index (`[log] index = "committed"`). Without it `run`
     * refuses; `ark index` reads this to skip such a log before it writes any other. Omitted
     * means the tool doesn't say, and the log is run.
     */
    readonly committed?: boolean;
    readonly failOn: Severity;
    run(o: ToolWriteOptions & { readonly check?: boolean }): Promise<IndexRun>;
    /** `--merge`: the tool's `runLogIndexMerge`; without it the option is a usage error. */
    merge?(
      args: IndexMergeArgs,
      o: { readonly env: NodeJS.ProcessEnv; readonly cwd: string },
    ): Promise<IndexMergeRun>;
  }>;
}

const short = (sha: string) => sha.slice(0, 7);

/** The arguments `--merge` takes, in the order git's driver command passes them. */
const MERGE_ARGUMENTS = [
  "ancestor",
  "current",
  "other",
  "marker-size",
  "path",
  "base-label",
  "ours-label",
  "theirs-label",
] as const;

/** The text of `<tool> index` (design 2b §4.5). */
export function indexText({ doc, refreshed }: IndexRun): string {
  const { path } = doc;
  if (doc.check)
    return doc.findings.length === 0 ? `${path} is up to date` : formatText(doc.findings);
  if (doc.commit !== null) {
    return [
      `Committed ${path} as ${short(doc.commit)}`,
      ...(refreshed ? [`Wrote ${path} with uncommitted log changes`] : []),
    ].join("\n");
  }
  if (refreshed) {
    return `${path} is up to date in HEAD; wrote the work tree's copy, which includes uncommitted log changes`;
  }
  if (doc.fresh) return `${path} is up to date`;
  return doc.written.length > 0 ? `Wrote ${path}` : `Staged ${path}`;
}

/**
 * The shared `index [--check] [--commit | --no-commit] [-m <message>]` command (design 2b §4.5):
 * regenerates `<root>/index.md` through the tool's `runLogIndex`, or with `--check` reports its
 * `index/*` findings and exits by `[policy] fail_on`. `index --merge -- <ancestor> <current>
 * <other> <marker-size> <path> <base-label> <ours-label> <theirs-label>` is git's merge driver for
 * `index.md` (`runLogIndexMerge`): it exits 0 with the merged index in `<current>`, or 1 with
 * git's own text merge there, so git goes on or stops exactly as it would without the driver.
 */
export function indexCommand(o: IndexCommandOptions): CommandSpec {
  return {
    name: "index",
    summary: `regenerate the ${o.noun} index (index.md), or check that it is current`,
    usage: "index [--check] [--commit | --no-commit] [-m <message>]",
    options: {
      check: { type: "boolean", ...(o.checkHelp === undefined ? {} : { help: o.checkHelp }) },
      ...COMMIT_OPTIONS,
      merge: {
        type: "boolean",
        help: `run as git's merge driver for index.md, after --: ${MERGE_ARGUMENTS.map((n) => `<${n}>`).join(" ")} (installed by hooks install; not for people)`,
      },
    },
    positionals: { min: 0, max: MERGE_ARGUMENTS.length, names: [...MERGE_ARGUMENTS] },
    ref: "read",
    async run({ io, flags, values, positionals }) {
      if (values.merge === true) return mergeRun(o, { io, flags, values, positionals });
      if (positionals.length > 0) {
        throw new UsageError(`unexpected argument ${JSON.stringify(positionals[0])}`);
      }
      const check = checkOfIndexFlags(o.tool, flags, values);
      const log = await o.open({ io, flags });
      const run = await log.run({
        check,
        ...(check ? {} : commitChoice(values, { autoCommit: log.autoCommit })),
      });
      return {
        exit: check ? exitCode(run.doc.findings, { failOn: log.failOn }) : 0,
        json: run.doc as unknown as JsonValue,
        text: indexText(run),
        notes: run.doc.notes,
      };
    },
  };
}

/**
 * Whether `index` runs with `--check`, after the flag combinations it refuses: `--check` with
 * `--commit` or `--message`, and `--ref` without `--check`. `tool` is the command's name in the
 * message.
 */
export function checkOfIndexFlags(
  tool: string,
  flags: GlobalFlags,
  values: Readonly<Record<string, unknown>>,
): boolean {
  const check = values.check === true;
  if (check && (values.commit === true || typeof values.message === "string")) {
    throw new UsageError("--check writes nothing; drop --commit and --message");
  }
  if (!check && flags.ref !== null) {
    throw new UsageError(`${tool} index writes the work tree; use --ref only with --check`);
  }
  return check;
}

/** `index --merge`: git's merge driver. Any failure is a fallback to git's text merge (exit 1). */
async function mergeRun(
  o: IndexCommandOptions,
  ctx: {
    readonly io: CliIO;
    readonly flags: GlobalFlags;
    readonly values: Readonly<Record<string, unknown>>;
    readonly positionals: readonly string[];
  },
): Promise<Outcome> {
  const { io, flags, values, positionals } = ctx;
  if (values.check === true || values.commit !== undefined || values.message !== undefined) {
    throw new UsageError("--merge goes alone; drop --check, --commit and --message");
  }
  if (flags.ref !== null) throw new UsageError("--merge works on the work tree; drop --ref");
  const [ancestor, current, other, markerSize, path, S, X, Y] = positionals;
  if (positionals.length !== MERGE_ARGUMENTS.length) {
    throw new UsageError(
      `--merge takes ${MERGE_ARGUMENTS.map((n) => `<${n}>`).join(" ")} after --`,
    );
  }
  const args: IndexMergeArgs = {
    ancestor: ancestor ?? "",
    current: current ?? "",
    other: other ?? "",
    markerSize: markerSize ?? "",
    path: path ?? "",
    labels: { S: S ?? "", X: X ?? "", Y: Y ?? "" },
  };
  const log = await o.open({ io, flags });
  if (log.merge === undefined) throw new UsageError(`${o.tool} index doesn't take --merge`);
  const run = await log.merge(args, { env: io.env, cwd: io.cwd });
  const doc = { merged: run.merged, conflicted: run.conflicted, reason: run.reason };
  const fix = `run ${o.tool} index after the merge`;
  return {
    // Conflict markers in `current` make git stop, as it does without the driver.
    exit: run.conflicted ? 1 : 0,
    json: doc as unknown as JsonValue,
    text: "",
    notes:
      run.reason === null
        ? []
        : [`${args.path} was merged as text, not rendered (${run.reason}); ${fix}`],
  };
}
