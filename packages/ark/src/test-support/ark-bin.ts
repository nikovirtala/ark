/** Test-only: `<dir>/node_modules/.bin/ark`, where the git hooks and merge drivers look for ark first. */
import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** `packages/ark/dist/ark.js`, built by `pnpm build` before the tests run. */
export const ARK_CLI = fileURLToPath(new URL("../../dist/ark.js", import.meta.url));

/**
 * Writes `<dir>/node_modules/.bin/ark`, a sh wrapper running the built `ark`. The shims and
 * drivers that `ark hooks install` writes never look for `ark` on the PATH (ARK-45), so a test
 * that runs git with them links it here.
 */
export async function linkArkBin(dir: string): Promise<void> {
  if (!existsSync(ARK_CLI)) throw new Error(`${ARK_CLI} is missing; run \`pnpm build\` first`);
  const bin = join(dir, "node_modules", ".bin", "ark");
  await mkdir(dirname(bin), { recursive: true });
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  await writeFile(bin, `#!/bin/sh\nexec ${q(process.execPath)} ${q(ARK_CLI)} "$@"\n`);
  await chmod(bin, 0o755);
}
