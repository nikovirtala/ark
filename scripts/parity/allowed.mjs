// Differences between the sides that a design asks for. Each entry names the command, the text on
// both sides and the requirement that asks for it; an entry that matches nothing is an error, so the
// list can't outlive the difference. Starts empty: 0.12.0 and the workspace build print the same.
//
// @typedef {object} AllowedDifference
// @property {string} command      "<tool> <command>", for example "issues close"; "*" for every command.
// @property {string} baseline     The text in the baseline's normalised output.
// @property {string} candidate    The text that the candidate prints in its place.
// @property {string} requirement  The requirement id that asks for it, for example "ARK-31".
// @property {string} reason       Why, in a sentence.
// @property {string} [repo]       Only for this repository; every repository when absent.

/** @type {import("./allowed.mjs").AllowedDifference[]} */
export const ALLOWED_DIFFERENCES = [];

/**
 * Applies the entries that match this case to the two documents. An entry is used when its
 * baseline text is in the baseline's document and its candidate text is in the candidate's; both
 * texts are then replaced by one marker, so what is left shows only the real differences.
 * @returns {{ baseline: string, candidate: string, used: number[] }}
 */
export function applyAllowed(entries, { command, repo }, baseline, candidate) {
  const used = [];
  let a = baseline;
  let b = candidate;
  entries.forEach((e, i) => {
    if (e.command !== "*" && e.command !== command) return;
    if (e.repo !== undefined && e.repo !== repo) return;
    if (!a.includes(e.baseline) || !b.includes(e.candidate)) return;
    const marker = `<allowed ${e.requirement}: ${i}>`;
    a = a.replaceAll(e.baseline, marker);
    b = b.replaceAll(e.candidate, marker);
    used.push(i);
  });
  return { baseline: a, candidate: b, used };
}

/** Problems with the list itself: a missing field, or an entry that no result used. */
export function checkAllowed(entries, usedEverywhere) {
  const problems = [];
  entries.forEach((e, i) => {
    for (const k of ["command", "baseline", "candidate", "requirement", "reason"]) {
      if (typeof e[k] !== "string" || e[k] === "")
        problems.push(`allowed difference ${i}: no ${k}`);
    }
    if (typeof e.requirement === "string" && !/^[A-Z]+-\d+$/.test(e.requirement)) {
      problems.push(`allowed difference ${i}: "${e.requirement}" is not a requirement id`);
    }
    if (!usedEverywhere.has(i)) {
      problems.push(
        `allowed difference ${i} (${e.command}: "${e.baseline}" -> "${e.candidate}", ${e.requirement}) matches nothing: remove it`,
      );
    }
  });
  return problems;
}
