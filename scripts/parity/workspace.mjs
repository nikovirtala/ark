// Where the comparison finds things in the workspace: the packages it builds a side from, and the
// source files it reads the config keys from. Named here and nowhere else, since ark-package/3.2
// to 3.4 move them into one package: when a file has moved, change it here.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const WORKSPACE_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Each tool's package directory (and `ark`'s, the command that runs both), relative to the workspace: package.json and the CLI's file (adr's and issues' are ark's, since 3.2 and 3.3). */
export const PACKAGE_DIRS = Object.freeze({
  adr: "packages/ark",
  issues: "packages/ark",
  ark: "packages/ark",
  ledger: "packages/ledger",
});

/** Each tool's CLI (and `ark`'s, which runs adr and issues as `ark adr` and `ark issues`), relative to its package directory in the workspace build (the published packages have `dist/cli.js` each). */
export const CLI_FILES = Object.freeze({
  adr: "dist/cli.js",
  issues: "dist/issues-cli.js",
  ark: "dist/ark.js",
});

/** The source files the config keys are read from (help-parse.mjs `configKeys`). */
export const CONFIG_SCHEMAS = Object.freeze({
  adr: "packages/ark/src/kinds/adr/config.ts",
  issues: "packages/ark/src/kinds/issues/config.ts",
  setup: "packages/ledger/src/surfaces/setup-config.ts",
  sources: "packages/ledger/src/sources/config.ts",
});

/** The absolute path of a workspace path; throws, saying what to change, when it isn't there. */
export function workspacePath(path, { root = WORKSPACE_ROOT, what = "file" } = {}) {
  const full = join(root, path);
  if (!existsSync(full)) {
    throw new Error(
      `scripts/parity/workspace.mjs names the ${what} ${path}, which isn't in the workspace; if it has moved, change it there`,
    );
  }
  return full;
}

/** A workspace file's text, through `workspacePath`. */
export function readWorkspaceFile(path) {
  return readFileSync(workspacePath(path), "utf8");
}
