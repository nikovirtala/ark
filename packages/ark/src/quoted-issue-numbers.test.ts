// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the tests hold the text of template literals
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { UsageError } from "@nikovirtala/ledger";
import { TEST_HUMAN } from "@nikovirtala/ledger/testing";
import { describe, expect, it } from "vitest";
import { planLink } from "./kinds/issues/plan.js";
import { IDS, issueFiles, numberingOf, opened } from "./kinds/issues/test-support/events.js";
import { MemoryLog } from "./kinds/issues/test-support/plans.js";
import { resolveRef } from "./refs.js";
import { adrOf12, issuesOf12 } from "./test-support/ref-kinds.js";

// ARK-49: a CLI message that tells a person to write an issue number with its `?` quotes it,
// because an unquoted `?12` is a glob that zsh (macOS's shell) refuses before the program runs.
//
// A hint is the words that tell a person what to type: a command of ours (`issues unlink …`,
// `ark adr show …`) or `write …`, up to the end of the message's sentence. The number in a hint is
// `'?12'`; an unquoted `?12` in it is a finding. Two checks hold the rule, each blind where the
// other sees: the messages that run (below), and the text of every source file, which finds a
// hint that no test runs. The second can't know a variable's value, so it takes an interpolation
// to be an issue number when it says `display`, `shown` or `number`, and accepts it when it passes
// through `shellQuote` or strips the `?`.

const VERBS =
  "(?:show|link|unlink|list|for|search|start|stop|close|reopen|comment|update|edit|scope|label|assign|work|new|ready)";

/** The part of `message` that tells a person what to write, from its first command or `write`. */
const HINT_START = new RegExp(`\\b(?:(?:ark\\s+)?(?:issues|adr)\\s+${VERBS}|write)\\b`);
/** A command on issues in a source file: an adr number has no `?`, so adr's commands are left out. */
const ISSUES_COMMAND = new RegExp(`\\b(?:ark\\s+)?issues\\s+${VERBS}\\b`, "g");

/** The unquoted `?<digits>` of the hints in `message`. */
export function unquotedIssueNumbers(message: string): string[] {
  const start = HINT_START.exec(message)?.index;
  if (start === undefined) return [];
  return [...message.slice(start).matchAll(/(?<!['"\w])\?[0-9]+/g)].map((m) => m[0]);
}

/** The hints in the text of a source file that could name an issue number unquoted, as written. */
export function unquotedInSource(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(ISSUES_COMMAND)) {
    // To the end of the line, which holds the rest of the hint.
    const rest = source.slice(m.index).split(/\r?\n/, 1)[0] ?? "";
    for (const lit of rest.matchAll(/(?<!['"\w])\?[0-9]+/g)) out.push(lit[0]);
    for (const part of rest.matchAll(/\$\{([^}]*)\}/g)) {
      const expr = part[1] ?? "";
      const issueLike = /\b(?:display|shown|number)\b/.test(expr);
      const safe = /shellQuote\(|\.replace\(\/\^\\\?\//.test(expr);
      if (issueLike && !safe) out.push(`\${${expr}}`);
    }
  }
  return out;
}

const SRC = dirname(fileURLToPath(import.meta.url));
const ROOTS = [SRC, join(SRC, "../../ledger/src")];
const skipped = (path: string) =>
  /\.test\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)(?:test-support|testing)\//.test(path);

function sources(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !/\.[cm]?tsx?$/.test(e.name)) continue;
    const path = relative(root, join(e.parentPath, e.name)).split("\\").join("/");
    if (!skipped(path)) out.set(path, readFileSync(join(root, path), "utf8"));
  }
  return out;
}

describe("the finder of unquoted issue numbers", () => {
  it.each([
    ["unlink it first: issues unlink ?1 ?2 --rel part-of", ["?1", "?2"]],
    ["run ark issues show ?12", ["?12"]],
    ["write ?12", ["?12"]],
    ["run issues close ?5 in this pull request", ["?5"]],
  ])("finds the numbers in %j", (message, found) => {
    expect(unquotedIssueNumbers(message)).toEqual(found);
  });

  it.each([
    ["?1 already has a parent; unlink it first: issues unlink '?1' '?2' --rel part-of"],
    ["unlink it first: issues unlink '?1' '?2' --rel part-of (or issues unlink 1 2 --rel part-of)"],
    [
      "12 matches ADR-0012 and ?12; run ark adr show 12 or ark issues show 12, or write ADR-12 or '?12'",
    ],
    ["?1 has no body file; run issues verify"],
    ['run issues show "?12"'],
    ["unknown issue ?9"],
  ])("finds nothing in %j", (message) => {
    expect(unquotedIssueNumbers(message)).toEqual([]);
  });

  it("finds an interpolated issue number in a hint of a source file, unless it is quoted or stripped", () => {
    const old =
      "`${view.display} already has a parent; unlink it first: issues unlink ${view.display} ${shown} --rel part-of`";
    expect(unquotedInSource(old)).toEqual(["${view.display}", "${shown}"]);
    expect(unquotedInSource('`run issues close ${display.replace(/^\\?/, "")} now`')).toEqual([]);
    expect(unquotedInSource("`run issues show ${shellQuote(display)}`")).toEqual([]);
    expect(unquotedInSource("`run ark issues show ?12`")).toEqual(["?12"]);
    expect(unquotedInSource("`run ark issues show '?12'`")).toEqual([]);
  });
});

describe("what the messages tell a person to write", () => {
  const { A, B, C } = IDS;
  const log = () =>
    new MemoryLog(
      issueFiles([
        { id: A, events: [opened(A)] },
        { id: B, events: [opened(B)] },
        { id: C, events: [opened(C)] },
      ]),
      { numbering: numberingOf({ [A]: 1, [B]: 2, [C]: 3 }) },
    );

  it("quotes ?1 and ?2 in the hint to unlink a parent, and names the unquoted form", async () => {
    const memory = log();
    const link = async (id: string, to: string) => {
      const read = await memory.read();
      const r = await planLink(
        read,
        { id, to, rel: "part-of", actor: TEST_HUMAN },
        memory.context(read),
      );
      if (r.ok) memory.apply(r.plan);
      return r;
    };
    expect((await link(A, B)).ok).toBe(true);
    const refused = await link(A, C);
    const notes = refused.ok ? [] : (refused.notes ?? []);
    expect(notes).toEqual([
      "?1 already has a parent; unlink it first: issues unlink '?1' '?2' --rel part-of (or issues unlink 1 2 --rel part-of)",
    ]);
    expect(notes.flatMap(unquotedIssueNumbers)).toEqual([]);
  });

  it("quotes ?12 in the ambiguity error of a bare number", () => {
    let message = "";
    try {
      resolveRef("12", { kinds: [adrOf12, issuesOf12] });
    } catch (e) {
      expect(e).toBeInstanceOf(UsageError);
      message = (e as Error).message;
    }
    expect(message).toContain("or write ADR-12 or '?12'");
    expect(unquotedIssueNumbers(message)).toEqual([]);
  });
});

describe("every source file of ark and ledger", () => {
  it.each(ROOTS)("%s names no unquoted issue number in a command hint", (root) => {
    const files = sources(root);
    // A scan that read nothing must not pass.
    expect(files.size).toBeGreaterThan(50);
    const found = [...files].flatMap(([path, text]) =>
      unquotedInSource(text).map((n) => `${path}: ${n}`),
    );
    expect(found).toEqual([]);
  });
});
