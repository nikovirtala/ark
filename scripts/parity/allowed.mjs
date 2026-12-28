// Differences between the sides that a design asks for. Each entry names the command, the part of
// what the command did (stdout, stderr, a written file, ...), the text on both sides and the
// requirement that asks for it; an entry that matches nothing is an error, so the list can't
// outlive the difference. Starts empty: 0.12.0 and the workspace build print the same.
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

/** @type {import("./allowed.mjs").AllowedDifference[]} */
export const ALLOWED_DIFFERENCES = [];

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
