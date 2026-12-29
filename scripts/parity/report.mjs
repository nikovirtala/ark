// What the script prints: one block per difference, naming the repository and the command, with a
// diff of what each side printed and wrote; then a summary.
import { entryText } from "./allowed.mjs";

/** The report of one failed result. */
export function describeFailure(result) {
  const { run } = result;
  const head = `DIFFERENCE  repository: ${run.repo}  command: ${run.command}`;
  if (result.error !== null) {
    return [
      `ERROR       repository: ${run.repo}  command: ${run.command}`,
      String(result.error?.stack ?? result.error),
    ].join("\n");
  }
  const suggested = (result.suggested ?? []).map(entryText);
  const allow =
    suggested.length === 0
      ? []
      : [
          "",
          "If a design asks for this difference, add to ALLOWED_DIFFERENCES in scripts/parity/allowed.mjs (narrow each text to what changes, and name the requirement and the reason):",
          ...suggested,
        ];
  return [head, ...result.diff, ...allow].join("\n");
}

export function summary({ results, skipped, problems, seconds, sides }) {
  const failed = results.filter((r) => !r.equal);
  const allowed = results.filter((r) => r.equal && r.allowed.length > 0).length;
  const lines = [
    `${results.length} runs of ${sides.baseline.name} and ${sides.candidate.name}: ${results.length - failed.length} the same${allowed > 0 ? ` (${allowed} with allowed differences)` : ""}, ${failed.length} different`,
  ];
  if (skipped.length > 0) {
    lines.push(
      `${skipped.length} case/repository pairs skipped, because the repository has no value for a placeholder`,
    );
  }
  const repeated = results.filter((r) => (r.repeated ?? 0) > 0);
  if (repeated.length > 0) {
    lines.push(
      `${repeated.length} runs were made again for the order of their events, ${repeated.reduce((s, r) => s + r.repeated, 0)} more runs in all; each run's exits and output sizes were compared`,
    );
  }
  for (const p of problems) lines.push(`problem: ${p}`);
  for (const r of results)
    for (const w of r.warnings ?? []) lines.push(`warning (${r.run.repo}): ${w}`);
  lines.push(`took ${seconds.toFixed(1)} s`);
  return lines.join("\n");
}

/** Where the time went: the sum of the runs' own times by repository and by command. */
export function timings(results) {
  const by = (key) => {
    const sums = new Map();
    for (const r of results) {
      const k = key(r.run);
      sums.set(k, (sums.get(k) ?? 0) + (r.ms ?? 0));
    }
    return [...sums].sort((a, b) => b[1] - a[1]);
  };
  const line = ([k, ms]) => `  ${(ms / 1000).toFixed(0).padStart(6)} s  ${k}`;
  const total = results.reduce((s, r) => s + (r.ms ?? 0), 0);
  return [
    `time in runs: ${(total / 1000).toFixed(0)} s in all`,
    "by repository:",
    ...by((r) => r.repo).map(line),
    "by command:",
    ...by((r) => `${r.testCase.tool} ${r.testCase.command}`)
      .slice(0, 12)
      .map(line),
  ].join("\n");
}
