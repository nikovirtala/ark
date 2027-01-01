import { InvalidArgumentError } from "../errors.js";
import { type Git, requireWorkTree } from "../git/git.js";
import { arkRunLines, runLinesVersions, shQuote, skipsPath } from "./shim.js";

const TOOL = /^[a-z][a-z0-9-]*$/;

/** The merge driver name `.gitattributes` uses for a tool's log index: `<tool>-index`. */
export function mergeDriverName(tool: string): string {
  assertTool(tool);
  return `${tool}-index`;
}

/** The attribute line that gives the log's `index.md` the tool's merge driver. */
export function mergeDriverAttributeLine(o: {
  readonly tool: string;
  readonly root: string;
}): string {
  return `${o.root}/index.md merge=${mergeDriverName(o.tool)}`;
}

function assertTool(tool: string): void {
  if (!TOOL.test(tool))
    throw new InvalidArgumentError(`invalid tool name: ${JSON.stringify(tool)}`);
}

/** What a tool's merge driver is written from. */
export interface MergeDriverOptions {
  /** The log's tool: names the driver (`<tool>-index`) and is what the runner runs, unless `runner` is set. */
  readonly tool: string;
  /**
   * The program that runs the merge when it isn't `tool` itself: `ark`, which runs `ark <tool>
   * index --merge`. The driver keeps `tool`'s name, which `.gitattributes` uses. Without it the
   * driver runs `tool index --merge`, as a release before `ark` wrote it.
   */
  readonly runner?: string;
  /** The tool's own prefix (`--root <root>`) when it can't find its log without it. */
  readonly argv?: readonly string[];
  /**
   * The exact version the repository pins, of the runner. With it the driver also runs the runner
   * through `npx` when it is neither in `node_modules/.bin` nor (unless `skipPath`) on the PATH;
   * without it (a driver an older release wrote) it doesn't.
   */
  readonly version?: string;
  /** The runner isn't looked for on the PATH (ARK-45). Default: true for `ark`, else false. */
  readonly skipPath?: boolean;
}

/** The `merge.<name>.name` value of an ark driver; another value means the driver isn't ark's. */
const NAME_PREFIX = "ark ";
const driverLabel = (tool: string) => `${NAME_PREFIX}${tool} index merge driver`;

/** The `merge.<name>.recursive` value: `text`, git's own merge, for the merge of common ancestors. */
const RECURSIVE = "text";

/**
 * The shell command git runs as `merge.<tool>-index.driver`. It runs `<tool> [argv…] index --merge`
 * through the same `ark_run` the git hook shims use: the work tree's `node_modules/.bin`, then the
 * PATH, then, with a `version`, that exact version through `npx` ({@link arkRunLines}). The tool
 * exits 0 when it wrote the merged index to `%A`, and 1 when it left git's own
 * text merge there with conflicts; both go to git as they are. Any other result (the tool isn't
 * installed, is too old to know `--merge`, or crashed) leaves `%A` as ours, so the command runs
 * git's text merge itself, and the merge stops or goes on as it would without the driver.
 * `argv` is the tool's own prefix (`--root <root>`) when it can't find its log without it. With a
 * `runner` (`ark`) the command is `<runner> <tool> [argv…] index --merge`, and a runner that other
 * programs share the name of (`ark`) isn't looked for on the PATH (ARK-45).
 */
export function mergeDriverCommand(o: MergeDriverOptions): string {
  assertTool(o.tool);
  const runner = runnerOf(o);
  assertTool(runner);
  const argv = (o.argv ?? []).map(shQuote).join(" ");
  const run = [
    "ark_run",
    runner,
    ...(o.runner === undefined ? [] : [o.tool]),
    ...(argv === "" ? [] : [argv]),
    "index --merge -- %O %A %B %L %P %S %X %Y",
  ];
  return [
    "top=$(git rev-parse --show-toplevel) || top=.",
    ...arkRunLines({
      missing: `ark merge driver: '$tool' is not installed; git merged index.md as text. Run '$tool index' after the merge`,
      status: 127,
      ...(skipsPath({ tool: runner, ...(o.skipPath === undefined ? {} : { skipPath: o.skipPath }) })
        ? { skipPath: [runner] }
        : {}),
      ...(o.version === undefined ? {} : { versions: { [runner]: o.version } }),
    }),
    run.join(" "),
    'status=$?; [ "$status" -le 1 ] && exit "$status"',
    "git merge-file --marker-size=%L -L ours -L base -L theirs %A %O %B && exit 0",
    "exit 1",
  ].join("\n");
}

/** The program the driver runs. */
const runnerOf = (o: MergeDriverOptions): string => o.runner ?? o.tool;

/** What `mergeDriverState` found in the clone's local config for one driver name. */
export type MergeDriverState = "absent" | "current" | "outdated" | "foreign";

export interface MergeDriverStatus {
  /** `<tool>-index`. */
  readonly name: string;
  readonly state: MergeDriverState;
  /** The version the clone's driver runs through `npx`; `null` for none, or no driver of ark's. */
  readonly version: string | null;
}

type Wanted = { readonly name: string; readonly driver: string; readonly recursive: string };

function wanted(o: MergeDriverOptions): Wanted {
  return {
    name: driverLabel(o.tool),
    driver: mergeDriverCommand(o),
    recursive: RECURSIVE,
  };
}

async function configValue(git: Git, name: string, key: "name" | "driver" | "recursive") {
  const r = await git.run(["config", "--local", "--get", `merge.${name}.${key}`], {
    okCodes: [0, 1],
  });
  return r.code === 0 ? Buffer.from(r.stdout).toString("utf8").replace(/\n$/, "") : null;
}

/**
 * Whether the clone has `tool`'s merge driver as `installMergeDriver` would write it. `foreign`: a
 * driver of that name exists that ark didn't write. `outdated`: ark wrote it, and the command,
 * name or `recursive` now differ.
 */
export async function mergeDriverState(
  git: Git,
  o: MergeDriverOptions,
): Promise<MergeDriverStatus> {
  requireWorkTree(git);
  const name = mergeDriverName(o.tool);
  const [label, driver, recursive] = await Promise.all([
    configValue(git, name, "name"),
    configValue(git, name, "driver"),
    configValue(git, name, "recursive"),
  ]);
  if (label === null && driver === null && recursive === null)
    return { name, state: "absent", version: null };
  if (label === null || !label.startsWith(NAME_PREFIX)) {
    return { name, state: "foreign", version: null };
  }
  const w = wanted(o);
  const same = label === w.name && driver === w.driver && recursive === w.recursive;
  return {
    name,
    state: same ? "current" : "outdated",
    version: driver === null ? null : (runLinesVersions(driver)[runnerOf(o)] ?? null),
  };
}

/** What `installMergeDriver` and `uninstallMergeDriver` did. */
export interface MergeDriverResult {
  readonly name: string;
  readonly action: "installed" | "updated" | "unchanged" | "removed" | "absent" | "foreign";
}

/**
 * Sets `merge.<tool>-index.name`, `.driver` and `.recursive` in the clone's local config, which
 * git reads (never the repository's files). A driver of that name that ark didn't write is left
 * alone (`foreign`).
 */
export async function installMergeDriver(
  git: Git,
  o: MergeDriverOptions,
): Promise<MergeDriverResult> {
  const { name, state } = await mergeDriverState(git, o);
  if (state === "foreign") return { name, action: "foreign" };
  if (state === "current") return { name, action: "unchanged" };
  const w = wanted(o);
  for (const [key, value] of [
    ["name", w.name],
    ["driver", w.driver],
    ["recursive", w.recursive],
  ] as const) {
    await git.run(["config", "--local", `merge.${name}.${key}`, value]);
  }
  return { name, action: state === "absent" ? "installed" : "updated" };
}

/** Removes `merge.<tool>-index` from the clone's local config unless ark didn't write it. */
export async function uninstallMergeDriver(
  git: Git,
  o: { readonly tool: string },
): Promise<MergeDriverResult> {
  const { name, state } = await mergeDriverState(git, o);
  if (state === "foreign") return { name, action: "foreign" };
  if (state === "absent") return { name, action: "absent" };
  await git.run(["config", "--local", "--remove-section", `merge.${name}`]);
  return { name, action: "removed" };
}
