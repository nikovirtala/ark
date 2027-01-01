/**
 * What release 0.12.0 of adr and issues does to a clone's hook shims, frozen: its `parseShim`,
 * `renderShim` and `installHooks` as they were before `ark` was registered (`# ark-register-nopath:`
 * and the lookup that skips the PATH did not exist). Tests run it to show that a 0.12.0 `adr hooks
 * install` on a shim that ark wrote neither reads `ark`'s registration nor writes one that looks
 * on the PATH. It shares nothing with `hooks/shim.ts` but the marker, so a change there can't
 * change what this frozen copy does. Test-only.
 */
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { HookName, HookRegistration } from "../hooks/shim.js";

const HOOKS: readonly HookName[] = ["pre-commit", "commit-msg", "pre-push", "post-merge"];
const MARKER = "# ark-hooks v1 (@nikovirtala/ledger). Generated; do not edit.";
const REGISTER = "# ark-register: ";
const MISSING_TOOL = /is registered for (\S+) but not installed/;

const shQuote = (token: string): string =>
  token === "{args}" ? '"$@"' : `'${token.replace(/'/g, "'\\''")}'`;

/** 0.12.0's `arkRunLines`: `node_modules/.bin`, then the PATH, then `npx` at a pinned version. */
function runLines(o: { missing: string; versions: Record<string, string> }): string[] {
  const versions = Object.entries(o.versions).sort(([a], [b]) => (a < b ? -1 : 1));
  const missing = `echo "${o.missing}" >&2`;
  return [
    "ark_run() {",
    "  tool=$1; shift",
    '  if [ -x "$top/node_modules/.bin/$tool" ]; then "$top/node_modules/.bin/$tool" "$@"',
    '  elif command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"',
    ...(versions.length === 0
      ? [`  else ${missing}; return 1`]
      : [
          "  else",
          "    case $tool in",
          ...versions.map(([tool, version]) => `      ${tool}) pin=${version} ;;`),
          "      *) pin= ;;",
          "    esac",
          `    if [ -z "$pin" ]; then ${missing}; return 1; fi`,
          "    npx_err=$(mktemp 2>/dev/null) || npx_err=",
          `    if npx_out=$(npm_config_update_notifier=false npx -y -p "@nikovirtala/$tool@$pin" -c "command -v $tool" </dev/null 2>"\${npx_err:-/dev/null}") \\`,
          `      && npx_bin=$(printf '%s\\n' "$npx_out" | tail -n 1) && [ -x "$npx_bin" ]; then`,
          '      [ -z "$npx_err" ] || rm -f "$npx_err"',
          "    else",
          `      ${missing}`,
          '      [ -z "$npx_err" ] || { cat "$npx_err" >&2; rm -f "$npx_err"; }',
          "      return 1",
          "    fi",
          '    "$npx_bin" "$@"',
        ]),
    "  fi",
    "}",
  ];
}

/** 0.12.0's `renderShim`. */
export function legacyRenderShim(hook: HookName, regs: readonly HookRegistration[]): string {
  const sorted = [...regs].sort((a, b) => (a.tool < b.tool ? -1 : a.tool > b.tool ? 1 : 0));
  return [
    "#!/bin/sh",
    MARKER,
    "# Change with `<tool> hooks install` or `<tool> hooks uninstall`.",
    ...sorted.map(
      (r) =>
        `${REGISTER}${JSON.stringify({ tool: r.tool, argv: r.argv, ...(r.version === undefined ? {} : { version: r.version }) })}`,
    ),
    "top=$(git rev-parse --show-toplevel) || exit 1",
    ...runLines({
      missing: `ark hooks: '$tool' is registered for ${hook} but not installed; install it or run '$tool hooks uninstall'`,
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
 * 0.12.0's `parseShim`: only `# ark-register: ` lines are registrations; `null` for a file without
 * the marker (a foreign hook).
 */
export function legacyParseShim(text: string): HookRegistration[] | null {
  const lines = text.split("\n");
  if (!lines.includes(MARKER)) return null;
  const hook = lines.map((l) => MISSING_TOOL.exec(l)?.[1]).find((h) => h !== undefined) as HookName;
  const regs: HookRegistration[] = [];
  for (const line of lines) {
    if (!line.startsWith(REGISTER)) continue;
    const v = JSON.parse(line.slice(REGISTER.length)) as {
      tool: string;
      argv: string[];
      version?: string;
    };
    regs.push({
      tool: v.tool,
      hook,
      argv: v.argv,
      ...(v.version === undefined ? {} : { version: v.version }),
    });
  }
  return regs;
}

/**
 * 0.12.0's `adr hooks install` (or `issues hooks install`) on the shims in `hooksDir`: the tool's
 * registrations replaced, every other one that its parser reads kept, each shim rewritten whole.
 * A hook file without the marker is left alone.
 */
export async function legacyInstallHooks(
  hooksDir: string,
  o: {
    readonly tool: string;
    readonly commands: Partial<Record<HookName, readonly string[]>>;
    readonly version?: string;
  },
): Promise<void> {
  await mkdir(hooksDir, { recursive: true });
  for (const hook of HOOKS) {
    const path = join(hooksDir, hook);
    const text = await readFile(path, "utf8").catch(() => null);
    const regs = text === null ? [] : legacyParseShim(text);
    if (regs === null) continue;
    const argv = o.commands[hook];
    const others = regs.filter((r) => r.tool !== o.tool);
    const mine: HookRegistration[] =
      argv === undefined
        ? []
        : [
            {
              tool: o.tool,
              hook,
              argv,
              ...(o.version === undefined ? {} : { version: o.version }),
            },
          ];
    const all = [...others, ...mine];
    if (all.length === 0) continue;
    await writeFile(path, legacyRenderShim(hook, all), { mode: 0o755 });
    await chmod(path, 0o755);
  }
}
