import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * A stand-in for `npx` on the PATH, for tests of the `npx` fallback in the hook shims and merge
 * drivers. It accepts only the call the fallback makes, `npx -y -p <package>@<version> -c <command>`,
 * and runs `<command>` with `<root>/cache/<package>@<version>/` first on the PATH, so only the
 * exact version a test installed resolves; any other spec fails as the registry would
 * (`npm error E404`, exit 1). It fails (exit 65) unless the update notifier is off. `noise` makes
 * it print an "npm notice" block to stderr after the command's output, or to stdout before it.
 * Every call is appended to `<root>/npx.log`. `fail` makes every call
 * fail with that message.
 */
export interface FakeNpx {
  /** The directory with `npx`, to put first on the PATH. */
  readonly bin: string;
  readonly log: string;
  /** Makes `<tool>` the script `script` for exactly `<package>@<version>`. */
  install(spec: string, tool: string, script: string): Promise<void>;
  /** The environment to run a shim or driver with: `PATH` has the stub and the system tools only. */
  env(
    base?: NodeJS.ProcessEnv,
    o?: { readonly fail?: string; readonly noise?: "stderr-after" | "stdout-before" },
  ): NodeJS.ProcessEnv;
}

export async function fakeNpx(root: string): Promise<FakeNpx> {
  const bin = join(root, "bin");
  const cache = join(root, "cache");
  const log = join(root, "npx.log");
  await mkdir(bin, { recursive: true });
  await mkdir(cache, { recursive: true });
  const stub = join(bin, "npx");
  await writeFile(
    stub,
    [
      "#!/bin/sh",
      'echo "npx $*" >> "$FAKE_NPX_LOG"',
      'if [ "$#" -ne 5 ] || [ "$1" != -y ] || [ "$2" != -p ] || [ "$4" != -c ]; then',
      '  echo "fake npx: unexpected arguments: $*" >&2; exit 64',
      "fi",
      'if [ "$npm_config_update_notifier" != false ]; then echo "fake npx: update notifier is on" >&2; exit 65; fi',
      'if [ "$FAKE_NPX_NOISE" = stdout-before ]; then printf "npm notice\\nnpm notice New major version of npm available!\\n"; fi',
      'if [ -n "$FAKE_NPX_FAIL" ]; then echo "npm error $FAKE_NPX_FAIL" >&2; exit 1; fi',
      'dir="$FAKE_NPX_CACHE/$(printf %s "$3" | tr / _)"',
      'if [ ! -d "$dir" ]; then echo "npm error code E404: $3 is not in this registry" >&2; exit 1; fi',
      'if [ "$FAKE_NPX_NOISE" = stderr-after ]; then',
      '  PATH="$dir:$PATH" sh -c "$5"; st=$?',
      '  printf "npm notice\\nnpm notice New major version of npm available!\\nnpm notice\\n" >&2; exit $st',
      "fi",
      'PATH="$dir:$PATH" exec sh -c "$5"',
      "",
    ].join("\n"),
  );
  await chmod(stub, 0o755);
  return {
    bin,
    log,
    async install(spec, tool, script) {
      const dir = join(cache, spec.replaceAll("/", "_"));
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, tool), `#!/bin/sh\n${script}\n`);
      await chmod(join(dir, tool), 0o755);
    },
    env(base = {}, o = {}) {
      return {
        ...base,
        PATH: `${bin}:/usr/bin:/bin`,
        FAKE_NPX_LOG: log,
        FAKE_NPX_CACHE: cache,
        FAKE_NPX_FAIL: o.fail ?? "",
        FAKE_NPX_NOISE: o.noise ?? "",
      };
    },
  };
}
