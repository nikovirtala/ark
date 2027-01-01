/**
 * Test-only: an `ark` that isn't ark's, first on the PATH of a repository's commands. It exits 99
 * and writes a line to `<git dir>/foreign-ark-ran` when something starts it. The git hooks and the
 * merge drivers never look for `ark` on the PATH (ARK-45), so the tests that run them read the mark.
 */
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";

export interface ForeignArk {
  /** The environment to run a command with: the PATH with the foreign `ark` first. */
  readonly env: NodeJS.ProcessEnv;
  /** Whether anything has started it. */
  ran(): boolean;
  /** What a stand-in `npx` was asked for, one line per call (empty without one). */
  npxCalls(): Promise<string[]>;
  /** The lines the pinned `ark` that `npx` resolves wrote, one per run (empty without one). */
  pinnedRuns(): Promise<string[]>;
}

/**
 * Puts the foreign `ark` under `repo`'s git directory (so it is no file of the work tree). With
 * `npx: "fails"` an `npx` that always fails is first on the PATH too, so nothing is fetched; with
 * `npx: "pinned"` it runs `npx -y -p <package> -c <command>` as npm would, with a pinned `ark`
 * first on the PATH, which writes `pinned ark <args>` to `<git dir>/pinned-ark-ran`.
 */
export async function foreignArk(
  repo: TempRepo,
  o: { readonly npx?: "fails" | "pinned" } = {},
): Promise<ForeignArk> {
  const gitDir = repo.git.gitDir;
  const dir = join(gitDir, "foreign-bin");
  const mark = join(gitDir, "foreign-ark-ran");
  const pinned = join(gitDir, "pinned-ark-ran");
  const calls = join(gitDir, "npx-calls");
  await mkdir(dir, { recursive: true });
  const script = async (name: string, body: string, where = dir) => {
    await mkdir(where, { recursive: true });
    await writeFile(join(where, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(where, name), 0o755);
  };
  await script("ark", `echo "$@" >> "${mark}"\nexit 99`);
  if (o.npx === "fails") {
    await script(
      "npx",
      `echo "$*" >> "${calls}"\necho "npm error not fetched by this test" >&2\nexit 1`,
    );
  }
  if (o.npx === "pinned") {
    const pkg = join(gitDir, "pinned-bin");
    await script("ark", `echo "pinned ark $*" >> "${pinned}"\nexit 0`, pkg);
    await script("npx", `echo "$*" >> "${calls}"\nPATH="${pkg}:$PATH" exec sh -c "$5"`);
  }
  const lines = async (file: string) =>
    (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean);
  return {
    env: { PATH: `${dir}:${process.env.PATH ?? ""}` },
    ran: () => existsSync(mark),
    npxCalls: () => lines(calls),
    pinnedRuns: () => lines(pinned),
  };
}
