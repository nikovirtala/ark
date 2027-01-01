import { HookShimError, InvalidArgumentError } from "../errors.js";

export type HookName = "pre-commit" | "commit-msg" | "pre-push" | "post-merge";

/** One tool's command for one hook. The argv token `{args}` expands to the hook's arguments. */
export interface HookRegistration {
  readonly tool: string;
  readonly hook: HookName;
  readonly argv: readonly string[];
  /**
   * The exact version of the tool the repository pins, which the shim runs through `npx` when the
   * tool is neither in `node_modules/.bin` nor on the PATH (see {@link arkRunLines}). Absent in a
   * registration an older release wrote; that one keeps today's lookup and nothing else.
   */
  readonly version?: string;
  /**
   * The shim doesn't look for the tool on the PATH (ARK-45): only in `node_modules/.bin`, then
   * through `npx` at `version`. Always true for {@link ARK_TOOL}, whose name other programs
   * have; false for every other tool unless set. Such a registration is written on a `# ark-register-nopath: `
   * line, which a release that doesn't know the flag doesn't read (see {@link renderShim}).
   */
  readonly skipPath?: boolean;
}

/** The one tool of ark's suite that the hooks register (`ark hooks install`). */
export const ARK_TOOL = "ark";

/** Whether the lookup for `r`'s tool leaves out the PATH (ARK-45). */
export const skipsPath = (r: { readonly tool: string; readonly skipPath?: boolean }): boolean =>
  r.skipPath === true || r.tool === ARK_TOOL;

export const HOOK_NAMES: readonly HookName[] = [
  "pre-commit",
  "commit-msg",
  "pre-push",
  "post-merge",
];

/**
 * What `installHooks` registers by default: `verify --staged` before a commit, and before a push
 * `verify --base @{upstream} --ref HEAD --fetch-sources`, which checks what is being pushed rather
 * than the work tree, against freshly fetched sources (a failed fetch stops the push). The pre-push entry is safe on any branch because `verifyCommand` falls back when there is
 * no upstream (`resolveVerifyBase`): origin's default branch, else the whole log.
 */
export const DEFAULT_HOOK_COMMANDS: Readonly<Partial<Record<HookName, readonly string[]>>> =
  Object.freeze({
    "pre-commit": Object.freeze(["verify", "--staged"]),
    "pre-push": Object.freeze([
      "verify",
      "--base",
      "@{upstream}",
      "--ref",
      "HEAD",
      "--fetch-sources",
    ]),
  });

export const SHIM_MARKER = "# ark-hooks v1 (@nikovirtala/ledger). Generated; do not edit.";
const REGISTER = "# ark-register: ";
/**
 * The register line of a tool whose lookup skips the PATH. It is not a prefix-extension of
 * {@link REGISTER} (`# ark-register: ` has a colon and a space where this has `-nopath`), so a
 * release that reads only `# ark-register: ` lines (0.12.0's `parseShim`) doesn't see the
 * registration. Such a release rewrites a `v1` shim from the lines it does see, with its own
 * `ark_run`, which tries the PATH: were `ark` on a `# ark-register: ` line, it would be rewritten
 * into a shim that starts whatever program named `ark` is on the PATH. Left unseen, the rewrite
 * drops `ark` (and `ark hooks install` restores it) and never starts it.
 */
const REGISTER_NOPATH = "# ark-register-nopath: ";
const TOOL = /^[a-z][a-z0-9-]*$/;
/** An exact version, as `[setup.pins]` takes: never a range or a tag, which `npx` would resolve. */
export const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const MISSING_TOOL = /is registered for (\S+) but not installed/;

export function isHookName(s: unknown): s is HookName {
  return typeof s === "string" && (HOOK_NAMES as readonly string[]).includes(s);
}

/** Throws `InvalidArgumentError` for a tool name or argv the shim can't carry. */
export function assertRegistration(r: HookRegistration): void {
  if (!TOOL.test(r.tool))
    throw new InvalidArgumentError(`invalid tool name: ${JSON.stringify(r.tool)}`);
  if (!isHookName(r.hook))
    throw new InvalidArgumentError(`invalid hook: ${JSON.stringify(r.hook)}`);
  if (r.version !== undefined && !EXACT_VERSION.test(r.version)) {
    throw new InvalidArgumentError(
      `invalid version for ${r.tool}: ${JSON.stringify(r.version)}; use an exact version such as "1.2.3"`,
    );
  }
  for (const token of r.argv) {
    if (token === "" || /[\0\r\n]/.test(token)) {
      throw new InvalidArgumentError(
        `invalid argv token for ${r.tool}: ${JSON.stringify(token)}; tokens must be non-empty single lines`,
      );
    }
  }
}

/** Sorted by tool name, one registration per (tool, hook); a later duplicate wins. */
export function normalizeRegistrations(regs: readonly HookRegistration[]): HookRegistration[] {
  const byKey = new Map<string, HookRegistration>();
  for (const r of regs) {
    assertRegistration(r);
    byKey.set(`${r.hook}\0${r.tool}`, {
      tool: r.tool,
      hook: r.hook,
      argv: [...r.argv],
      ...(r.version === undefined ? {} : { version: r.version }),
      ...(skipsPath(r) ? { skipPath: true } : {}),
    });
  }
  return [...byKey.values()].sort((a, b) =>
    a.tool === b.tool
      ? HOOK_NAMES.indexOf(a.hook) - HOOK_NAMES.indexOf(b.hook)
      : a.tool < b.tool
        ? -1
        : 1,
  );
}

/** `token` as one shell word; the argv token `{args}` becomes `"$@"`. */
export function shQuote(token: string): string {
  return token === "{args}" ? '"$@"' : `'${token.replace(/'/g, "'\\''")}'`;
}

/** The npm package of an ark tool: `@nikovirtala/<tool>`. */
export const toolPackage = (tool: string): string => `@nikovirtala/${tool}`;

/**
 * The shell function `ark_run <tool> <args>…` that git hooks and merge drivers call. It looks for
 * the tool in this order, and the order is the contract:
 *
 * 1. `$top/node_modules/.bin/<tool>`, the work tree's own install (`$top` is the work tree's top);
 * 2. `<tool>` on the PATH, except for a tool in `skipPath` (ARK-45: other programs have the name
 *    `ark`, and npm's unscoped `ark` installs one), which goes on to step 3;
 * 3. the version the repository pins, through `npx` (only for a tool in `versions`).
 *
 * Without a version for the tool, or when `npx` can't fetch it, it prints `missing` and returns
 * `status`. The npx step resolves the binary first (`npx -y -p <pkg>@<version> -c 'command -v
 * <tool>'`) and then runs it directly. The path is the last line of npx's stdout; its stderr, where
 * npm prints notices, goes to a temp file shown only when the resolve fails, and the update
 * notifier is off. So the tool's own exit status reaches the caller as it is:
 * `npx` itself exits 1 when it can't fetch the package, which a caller can't tell from the tool's
 * exit 1 (the merge driver reads 1 as "conflicts"). `-y` never prompts, and the exact `@<version>`
 * never picks another installed one. One definition, so a hook and a driver find the tool the same
 * way; with no `versions` the text is the lookup of the first two steps only.
 */
export function arkRunLines(o: {
  readonly missing: string;
  readonly status: number;
  /** The exact version to run through `npx` per tool; a tool without one isn't run that way. */
  readonly versions?: Readonly<Record<string, string>>;
  /** Tools that aren't looked for on the PATH. */
  readonly skipPath?: readonly string[];
}): string[] {
  const skipPath = [...new Set(o.skipPath ?? [])].sort();
  for (const tool of skipPath) {
    if (!TOOL.test(tool))
      throw new InvalidArgumentError(`invalid tool name: ${JSON.stringify(tool)}`);
  }
  const onPath = skipPath.map((t) => `[ "$tool" != ${t} ] && `).join("");
  const versions = Object.entries(o.versions ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [tool, version] of versions) {
    if (!TOOL.test(tool))
      throw new InvalidArgumentError(`invalid tool name: ${JSON.stringify(tool)}`);
    if (!EXACT_VERSION.test(version)) {
      throw new InvalidArgumentError(
        `invalid version for ${tool}: ${JSON.stringify(version)}; use an exact version such as "1.2.3"`,
      );
    }
  }
  const missing = `echo "${o.missing}" >&2`;
  return [
    "ark_run() {",
    "  tool=$1; shift",
    '  if [ -x "$top/node_modules/.bin/$tool" ]; then "$top/node_modules/.bin/$tool" "$@"',
    `  elif ${onPath}command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"`,
    ...(versions.length === 0
      ? [`  else ${missing}; return ${o.status}`]
      : [
          "  else",
          "    case $tool in",
          ...versions.map(([tool, version]) => `      ${tool}) pin=${version} ;;`),
          "      *) pin= ;;",
          "    esac",
          `    if [ -z "$pin" ]; then ${missing}; return ${o.status}; fi`,
          "    npx_err=$(mktemp 2>/dev/null) || npx_err=",
          `    if npx_out=$(npm_config_update_notifier=false npx -y -p "${toolPackage("$tool")}@$pin" -c "command -v $tool" </dev/null 2>"\${npx_err:-/dev/null}") \\`,
          `      && npx_bin=$(printf '%s\\n' "$npx_out" | tail -n 1) && [ -x "$npx_bin" ]; then`,
          '      [ -z "$npx_err" ] || rm -f "$npx_err"',
          "    else",
          `      ${missing}`,
          '      [ -z "$npx_err" ] || { cat "$npx_err" >&2; rm -f "$npx_err"; }',
          `      return ${o.status}`,
          "    fi",
          '    "$npx_bin" "$@"',
        ]),
    "  fi",
    "}",
  ];
}

/**
 * The versions recorded in the text of {@link arkRunLines} (a shim or a merge driver command), by
 * tool; none for text written without them.
 */
export function runLinesVersions(text: string): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const m of text.matchAll(/^ {6}([a-z][a-z0-9-]*)\) pin=(\S+) ;;$/gm)) {
    if (m[1] !== undefined && m[2] !== undefined) versions[m[1]] = m[2];
  }
  return versions;
}

/** The complete shim for `hook`: the registry as comment lines, then one call per tool. Pure. */
export function renderShim(hook: HookName, regs: readonly HookRegistration[]): string {
  const sorted = normalizeRegistrations(regs);
  for (const r of sorted) {
    if (r.hook !== hook) {
      throw new InvalidArgumentError(`registration of ${r.tool} is for ${r.hook}, not ${hook}`);
    }
  }
  return [
    "#!/bin/sh",
    SHIM_MARKER,
    "# Change with `<tool> hooks install` or `<tool> hooks uninstall`.",
    ...sorted.map(
      (r) =>
        `${skipsPath(r) ? REGISTER_NOPATH : REGISTER}${JSON.stringify({ tool: r.tool, argv: r.argv, ...(r.version === undefined ? {} : { version: r.version }) })}`,
    ),
    "top=$(git rev-parse --show-toplevel) || exit 1",
    ...arkRunLines({
      missing: `ark hooks: '$tool' is registered for ${hook} but not installed; install it or run '$tool hooks uninstall'`,
      status: 1,
      skipPath: sorted.filter(skipsPath).map((r) => r.tool),
      versions: Object.fromEntries(
        sorted.flatMap((r) => (r.version === undefined ? [] : [[r.tool, r.version] as const])),
      ),
    }),
    "status=0",
    ...sorted.map(
      (r) => `ark_run ${[r.tool, ...r.argv].map(shQuote).join(" ")} </dev/null || status=1`,
    ),
    "exit $status",
    "",
  ].join("\n");
}

/**
 * The registrations of an ark shim, or `null` when `text` isn't one (no marker). A shim with the
 * marker that can't be read throws `HookShimError`: a corrupted shim needs a human.
 */
export function parseShim(
  text: string,
  o: { readonly path?: string } = {},
): HookRegistration[] | null {
  const lines = text.split("\n");
  if (!lines.includes(SHIM_MARKER)) return null;
  const path = o.path ?? "";
  const fail = (message: string): never => {
    throw new HookShimError(
      path,
      `unreadable ark hook shim${path === "" ? "" : ` ${path}`}: ${message}`,
    );
  };
  const hook = lines.map((l) => MISSING_TOOL.exec(l)?.[1]).find((h) => h !== undefined);
  if (!isHookName(hook)) return fail("no hook name");
  const regs: HookRegistration[] = [];
  for (const line of lines) {
    const nopath = line.startsWith(REGISTER_NOPATH);
    if (!nopath && !line.startsWith(REGISTER)) continue;
    let value: unknown;
    try {
      value = JSON.parse(line.slice((nopath ? REGISTER_NOPATH : REGISTER).length));
    } catch {
      return fail(`malformed register line ${JSON.stringify(line)}`);
    }
    const v = value as { tool?: unknown; argv?: unknown; version?: unknown };
    if (
      typeof value !== "object" ||
      value === null ||
      typeof v.tool !== "string" ||
      !Array.isArray(v.argv) ||
      !v.argv.every((t): t is string => typeof t === "string") ||
      (v.version !== undefined && typeof v.version !== "string")
    ) {
      return fail(`malformed register line ${JSON.stringify(line)}`);
    }
    const reg: HookRegistration = {
      tool: v.tool,
      hook,
      argv: v.argv,
      ...(v.version === undefined ? {} : { version: v.version }),
      ...(nopath ? { skipPath: true } : {}),
    };
    try {
      assertRegistration(reg);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    regs.push(reg);
  }
  return normalizeRegistrations(regs);
}
