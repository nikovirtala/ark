// Differences between the sides that a design asks for. Each entry names the command, the part of
// what the command did (stdout, stderr, a written file, ...), the text on both sides and the
// requirement that asks for it; an entry that matches nothing is an error, so the list can't
// outlive the difference. The same text appears in more than one part of one run (stderr, and stdout
// under --json), and an entry names one part, so such a difference has one entry for each.
//
// @typedef {object} AllowedDifference
// @property {string} command      "<tool> <command>", for example "issues close"; "*" for every command.
// @property {string} part         "exit", "stdout", "stderr", "message" (a commit's), "file", "commit", "staged" or "flags".
// @property {string} baseline     The text in that part of the baseline's normalised output.
// @property {string} candidate    The text that the candidate prints or writes in its place.
// @property {string} requirement  The requirement id that asks for it, for example "ARK-31".
// @property {string} reason       Why, in a sentence.
// @property {string} [file]       For part "file": a piece of the file's path (docs/issues/events, .mcp.json).
// @property {string} [args]       Only when the command line contains this text.
// @property {string} [repo]       Only for this repository; every repository when absent.

// `adr hooks install | uninstall | print` and `issues hooks …` are `ark hooks …` for every log, with a
// note (ark-package/5.1); their `--json` document is still the tool's own. So what they print, and
// what they write to the clone's hook shims and merge drivers, differs from 0.12.0's, which
// registered the tool itself: one `ark` registration replaces `adr` and `issues` (ARK-41), the
// merge drivers keep their names and run `ark <kind> index --merge` (ARK-42), and neither looks for
// `ark` on the PATH (ARK-45). `command: "*"` is for a text that the hooks print or write whichever
// command ran them (`doctor --fix-clone` installs them too).
const TOOLS = ["adr", "issues"];
const NOTE = {
  install: "registered ark's hooks and merge drivers",
  uninstall: "removed ark's hooks and merge drivers",
  print: "printed ark's hooks",
};
/** The argv of each hook's registration, after the tool's name. */
const HOOK_ARGV = [
  ["hooks", "run", "pre-commit"],
  ["hooks", "trailers", "{args}"],
  ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
  ["list", "--since", "ORIG_HEAD"],
];
const registration = (reason) => ({ requirement: "ARK-41", reason });
const driver = (reason) => ({ requirement: "ARK-42", reason });
const noPath = (reason) => ({ requirement: "ARK-45", reason });

/** @type {import("./allowed.mjs").AllowedDifference[]} */
export const ALLOWED_DIFFERENCES = [
  {
    command: "issues link",
    part: "stderr",
    baseline: "issues unlink ?2 ?1 --rel part-of",
    candidate: "issues unlink '?2' '?1' --rel part-of (or issues unlink 2 1 --rel part-of)",
    requirement: "ARK-49",
    reason:
      "the hint to unlink a parent quotes the issue numbers, since an unquoted ?2 is a glob in zsh, and names the form that needs no quotes",
  },
  {
    command: "issues link",
    part: "stdout",
    baseline: "issues unlink ?2 ?1 --rel part-of",
    candidate: "issues unlink '?2' '?1' --rel part-of (or issues unlink 2 1 --rel part-of)",
    requirement: "ARK-49",
    reason:
      "the hint to unlink a parent quotes the issue numbers, since an unquoted ?2 is a glob in zsh, and names the form that needs no quotes",
  },
  // The note that says the command is ark's.
  ...TOOLS.flatMap((tool) =>
    Object.entries(NOTE).map(([action, what]) => ({
      command: "*",
      part: "stderr",
      baseline: "(empty)",
      candidate: `| ${tool}: warning: ${what} for every log, as ark hooks ${action} does`,
      ...registration(
        `${tool} hooks ${action} acts on the one ark registration for every log, and says so`,
      ),
    })),
  ),
  // What the commands print.
  ...TOOLS.flatMap((tool) => [
    {
      command: "*",
      part: "stdout",
      baseline: `${tool} hooks: pre-commit`,
      candidate: "ark hooks: pre-commit",
      ...registration(`${tool} hooks install names the one tool it registered, ark`),
    },
    {
      command: "*",
      part: "stdout",
      baseline: `${tool} hooks were not installed`,
      candidate: "ark hooks were not installed",
      ...registration(`${tool} hooks uninstall removes ark's registration, which is the only one`),
    },
    {
      command: "*",
      part: "stdout",
      baseline: `removed ${tool} from `,
      candidate: "removed ark from ",
      ...registration(`${tool} hooks uninstall removes the registration of ark, not of ${tool}`),
    },
  ]),
  // The hook manager's snippet names ark's commands (`hooks print --manager …`).
  ...TOOLS.flatMap((tool) =>
    [
      [`npx --no-install ${tool} `, "npx --no-install ark "],
      [`    ${tool}-hooks:`, "    ark-hooks:"],
      [`    ${tool}-verify:`, "    ark-verify:"],
      [`    ${tool}-list:`, "    ark-list:"],
      [`- id: ${tool}-`, "- id: ark-"],
      [`name: ${tool} `, "name: ark "],
      [`name: "${tool} `, 'name: "ark '],
      [`name: \\"${tool} `, 'name: \\"ark '],
      [`| ${tool} `, "| ark "],
      [`\\n${tool} `, "\\nark "],
    ].map(([baseline, candidate]) => ({
      command: `${tool} hooks`,
      part: "stdout",
      args: "--manager",
      baseline,
      candidate,
      ...registration("the snippet runs ark, the one tool the hooks register"),
    })),
  ),
  // What the commands say when they can't install.
  ...TOOLS.flatMap((tool) => [
    {
      command: "*",
      part: "stderr",
      baseline: `add '${tool} hooks run pre-commit' to it, or move it away and run ${tool} hooks install again`,
      candidate:
        "add 'ark hooks run pre-commit' to it, or move it away and run ark hooks install again",
      ...registration("the line to add to a foreign hook is ark's"),
    },
    {
      command: "*",
      part: "stdout",
      baseline: `add '${tool} hooks run pre-commit' to it, or move it away and run ${tool} hooks install again`,
      candidate:
        "add 'ark hooks run pre-commit' to it, or move it away and run ark hooks install again",
      ...registration("the line to add to a foreign hook is ark's"),
    },
    {
      command: "*",
      part: "stderr",
      baseline: `add the commands from '${tool} hooks print --manager`,
      candidate: "add the commands from 'ark hooks print --manager",
      ...registration("the commands to add to a hook manager are ark's"),
    },
    {
      command: "*",
      part: "stdout",
      baseline: `add the commands from '${tool} hooks print --manager`,
      candidate: "add the commands from 'ark hooks print --manager",
      ...registration("the commands to add to a hook manager are ark's"),
    },
    // The pre-commit hook is ark's, so its notes are.
    {
      command: "*",
      part: "stderr",
      baseline: `${tool}: warning: --follow-renames never commits`,
      candidate: "ark: warning: --follow-renames never commits",
      ...registration("the pre-commit hook runs ark hooks run pre-commit, whose notes are ark's"),
    },
  ]),
  // The merge drivers of both logs, where both commit their index.
  ...[
    ["adr", "issues"],
    ["issues", "adr"],
  ].flatMap(([tool, other]) =>
    ["installed", "removed"].map((action) => ({
      command: `${tool} hooks`,
      part: "stdout",
      baseline: `| ${action} merge driver ${tool}-index`,
      candidate:
        tool === "adr"
          ? `| ${action} merge driver ${tool}-index\n| ${action} merge driver ${other}-index`
          : `| ${action} merge driver ${other}-index\n| ${action} merge driver ${tool}-index`,
      ...driver(
        "install and uninstall act on the merge driver of every log that commits its index",
      ),
    })),
  ),
  // The clone's hook shims: one registration, `ark`, on a line that 0.12.0 doesn't read, pinned at
  // ark's version.
  ...TOOLS.flatMap((tool) => [
    ...HOOK_ARGV.map((argv) => ({
      command: "*",
      part: "file",
      file: ".git/hooks/",
      baseline: `# ark-register: {"tool":"${tool}","argv":${JSON.stringify(argv)},"version":"<version of ${tool}>"}`,
      candidate: `# ark-register-nopath: {"tool":"ark","argv":${JSON.stringify(argv)},"version":"<version of ark>"}`,
      ...noPath(
        "ark is registered on a line that 0.12.0 doesn't read, so that its install can't rewrite it into a lookup that tries the PATH",
      ),
    })),
    {
      command: "*",
      part: "file",
      file: ".git/hooks/",
      baseline: `      ${tool}) pin=<version of ${tool}> ;;`,
      candidate: "      ark) pin=<version of ark> ;;",
      ...registration("the shim runs ark through npx at the pinned version"),
    },
    {
      command: "*",
      part: "file",
      file: ".git/hooks/",
      baseline: `ark_run '${tool}' `,
      candidate: "ark_run 'ark' ",
      ...registration(`the shim runs ark, not ${tool}`),
    },
  ]),
  {
    command: "*",
    part: "file",
    file: ".git/hooks/",
    baseline: '  elif command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"',
    candidate: '  elif [ "$tool" != ark ] && command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"',
    ...noPath("the shim doesn't look for ark on the PATH"),
  },
  // The clone's merge drivers: the same names, running `ark <kind> index --merge`.
  ...TOOLS.flatMap((tool) => [
    {
      command: "*",
      part: "file",
      file: ".git/config",
      baseline: `      ${tool}) pin=<version of ${tool}> ;;`,
      candidate: "      ark) pin=<version of ark> ;;",
      ...driver("the driver runs ark through npx at the pinned version"),
    },
    {
      command: "*",
      part: "file",
      file: ".git/config",
      baseline: `ark_run ${tool} index --merge`,
      candidate: `ark_run ark ${tool} index --merge`,
      ...driver(`the driver of ${tool}-index runs ark ${tool} index --merge`),
    },
  ]),
  {
    command: "*",
    part: "file",
    file: ".git/config",
    baseline: '  elif command -v \\"$tool\\" >/dev/null 2>&1; then \\"$tool\\" \\"$@\\"',
    candidate:
      '  elif [ \\"$tool\\" != ark ] && command -v \\"$tool\\" >/dev/null 2>&1; then \\"$tool\\" \\"$@\\"',
    ...noPath("the driver doesn't look for ark on the PATH"),
  },
];

export const PARTS = ["exit", "stdout", "stderr", "message", "file", "commit", "staged", "flags"];

const segmentKey = (s) => `${s.part}|${s.name}|${s.step}`;

/**
 * Applies the entries that match this run to the two lists of segments. An entry is used when its
 * baseline text is in a segment of its part on the baseline's side and its candidate text is in the
 * same segment on the candidate's side; both are then replaced by one marker, in that segment only,
 * so a change of the same text anywhere else still shows.
 * @returns {{ baseline: object[], candidate: object[], used: number[] }}
 */
export function applyAllowed(entries, { command, repo, line }, baseline, candidate) {
  const used = new Set();
  const a = baseline.map((s) => ({ ...s }));
  const b = new Map(candidate.map((s) => [segmentKey(s), { ...s }]));
  entries.forEach((e, i) => {
    if (e.command !== "*" && e.command !== command) return;
    if (e.repo !== undefined && e.repo !== repo) return;
    if (e.args !== undefined && !line.includes(e.args)) return;
    const marker = `<allowed ${e.requirement}: ${i}>`;
    for (const s of a) {
      if (s.part !== e.part) continue;
      if (e.file !== undefined && !s.name.includes(e.file)) continue;
      const other = b.get(segmentKey(s));
      if (other === undefined || !s.text.includes(e.baseline) || !other.text.includes(e.candidate))
        continue;
      s.text = s.text.replaceAll(e.baseline, marker);
      other.text = other.text.replaceAll(e.candidate, marker);
      used.add(i);
    }
  });
  return { baseline: a, candidate: [...b.values()], used: [...used] };
}

/** Problems with the list itself: a missing field, or an entry that no result used. */
export function checkAllowed(entries, usedEverywhere) {
  const problems = [];
  entries.forEach((e, i) => {
    for (const k of ["command", "part", "baseline", "candidate", "requirement", "reason"]) {
      if (typeof e[k] !== "string" || e[k] === "")
        problems.push(`allowed difference ${i}: no ${k}`);
    }
    if (typeof e.part === "string" && !PARTS.includes(e.part)) {
      problems.push(`allowed difference ${i}: part "${e.part}" is none of ${PARTS.join(", ")}`);
    }
    if (typeof e.requirement === "string" && !/^[A-Z]+-\d+$/.test(e.requirement)) {
      problems.push(`allowed difference ${i}: "${e.requirement}" is not a requirement id`);
    }
    if (!usedEverywhere.has(i)) {
      problems.push(
        `allowed difference ${i} (${e.command} ${e.part}: "${e.baseline}" -> "${e.candidate}", ${e.requirement}) matches nothing: remove it`,
      );
    }
  });
  return problems;
}

/** The first line of `a` that isn't in `b`, without the document's own `| ` prefix. */
function firstOwn(a, b) {
  const other = new Set(b.split("\n"));
  const line = a.split("\n").find((l) => !other.has(l));
  return line === undefined ? "" : line.replace(/^\| /, "");
}

/**
 * For each part that differs, an entry for ALLOWED_DIFFERENCES to copy: the command, the part, its
 * file, and the first line of each side's text that the other doesn't have, with gaps for the
 * requirement and the reason.
 */
export function suggestAllowed({ command, line }, baseline, candidate) {
  const other = new Map(candidate.map((s) => [segmentKey(s), s]));
  const out = [];
  const seen = new Set();
  for (const s of baseline) {
    const c = other.get(segmentKey(s));
    if (c === undefined || c.text === s.text) continue;
    const entry = {
      command,
      part: s.part === "changes" ? "file" : s.part,
      ...(s.part === "file" ? { file: s.name.replace(/^[^:]*:/, "") } : {}),
      baseline: firstOwn(s.text, c.text),
      candidate: firstOwn(c.text, s.text),
      args: line,
      requirement: "ARK-?",
      reason: "",
    };
    const key = JSON.stringify(entry);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(entry);
    }
  }
  return out;
}

/** An entry as the text to paste into ALLOWED_DIFFERENCES. */
export function entryText(e) {
  return `{\n${Object.entries(e)
    .map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
    .join("\n")}\n},`;
}
