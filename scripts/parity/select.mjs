// Whether CI runs the parity comparison: always on a push, and on a pull request unless every file
// it changes (a rename counts as its old name and its new one) is one that can't change what adr and issues print, exit and write (documents, and
// ark's own logs, which both sides read alike). A file that isn't on that list, a new kind of file
// too, runs it. A git error fails, rather than skipping the comparison.
//
// The tests that compare the baseline with itself (self*.test.mjs) don't depend on the workspace
// build, so they run on a push, and on a pull request only when the comparison itself, the
// baseline's lockfile, the workflow or the workspace's lockfile changes.
//
//   node scripts/parity/select.mjs push
//   node scripts/parity/select.mjs pull_request <base ref>
// prints `parity=true|false` and `self=true|false`, the lines of $GITHUB_OUTPUT.
import { execFileSync } from "node:child_process";

/** Paths that can't change the comparison's result. Kept short on purpose. */
export const IRRELEVANT = [
  /^docs\//, // design docs, and ark's own logs (docs/adr, docs/issues)
  /^\.changeset\/[^/]+\.md$/,
  /^(README|CONTRIBUTING|CODE_OF_CONDUCT|SECURITY|RELEASING|ARCHITECTURE)\.md$/,
  /^(LICENSE|CITATION\.cff|\.markdownlint-cli2\.jsonc)$/,
  /^packages\/[^/]+\/(README|CHANGELOG)\.md$/,
  /^packages\/[^/]+\/src\/kinds\/[^/]+\/(README|CHANGELOG)\.md$/,
];

/** What the self-comparison depends on. */
export const SELF = [/^scripts\/parity\//, /^pnpm-lock\.yaml$/, /^\.github\/workflows\/ci\.yml$/];

/** Whether the self-comparison runs for a list of changed paths. */
export function selectsSelf(paths) {
  return paths.length === 0 || paths.some((p) => SELF.some((re) => re.test(p)));
}

/** The answer for a list of changed paths: false only when there are some and none can matter. */
export function selects(paths) {
  return paths.length === 0 || paths.some((p) => !IRRELEVANT.some((re) => re.test(p)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [event, base] = process.argv.slice(2);
  if (event !== "pull_request") {
    console.log("parity=true\nself=true");
  } else {
    if (base === undefined || base === "") {
      console.error("select: a pull request needs its base ref");
      process.exit(2);
    }
    let out;
    try {
      out = execFileSync("git", ["diff", "--name-only", "--no-renames", `origin/${base}...HEAD`], {
        encoding: "utf8",
      });
    } catch (e) {
      console.error(`select: git diff against origin/${base} failed: ${e.stderr ?? e.message}`);
      process.exit(2);
    }
    const paths = out.split("\n").filter((l) => l !== "");
    console.log(`parity=${selects(paths)}\nself=${selectsSelf(paths)}`);
  }
}
