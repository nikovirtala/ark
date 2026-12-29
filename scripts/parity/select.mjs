// Whether CI runs the parity comparison: always on a push, and on a pull request unless every file
// it changes (a rename counts as its old name and its new one) is one that can't change what adr and issues print, exit and write (documents, and
// ark's own logs, which both sides read alike). A file that isn't on that list, a new kind of file
// too, runs it. A git error fails, rather than skipping the comparison.
//
//   node scripts/parity/select.mjs push
//   node scripts/parity/select.mjs pull_request <base ref>      prints true or false
import { execFileSync } from "node:child_process";

/** Paths that can't change the comparison's result. Kept short on purpose. */
export const IRRELEVANT = [
  /^docs\//, // design docs, and ark's own logs (docs/adr, docs/issues)
  /^\.changeset\/[^/]+\.md$/,
  /^(README|CONTRIBUTING|CODE_OF_CONDUCT|SECURITY|RELEASING|ARCHITECTURE)\.md$/,
  /^(LICENSE|CITATION\.cff|\.markdownlint-cli2\.jsonc)$/,
  /^packages\/[^/]+\/(README|CHANGELOG)\.md$/,
];

/** The answer for a list of changed paths: false only when there are some and none can matter. */
export function selects(paths) {
  return paths.length === 0 || paths.some((p) => !IRRELEVANT.some((re) => re.test(p)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [event, base] = process.argv.slice(2);
  if (event !== "pull_request") {
    console.log("true");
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
    console.log(String(selects(out.split("\n").filter((l) => l !== ""))));
  }
}
