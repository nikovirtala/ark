// The decision of CI's required `check` job: green only when every job that select chose ran and
// succeeded, and every job it didn't choose was skipped because select said "false". It reads the
// jobs' results and select's answers from the environment, as ci.yml passes them, and prints what
// is wrong.
//
//   node scripts/parity/check-results.mjs
//
// The variables: SELECT, VERIFY, TEST, DOCS_LINT (the jobs' results: success, failure, cancelled
// or skipped), PACKAGES (select's list of packages to test, "[]" for none), PARITY_SHARDS, PARITY,
// PARITY_TESTS, PACKED, PARITY_SELF (the parity jobs' results; PACKED is the job that checks the packed
// package, which runs whenever the comparison does), PARITY_SELECTED and SELF_SELECTED
// (select's answers, "true" or "false").

/** What is wrong with a set of results; an empty list is green. */
export function problems(env) {
  const out = [];
  const must = (name, value, expected, why) => {
    if (value !== expected)
      out.push(
        `${name} is ${value === undefined || value === "" ? "missing" : value}, not ${expected}${why === undefined ? "" : ` (${why})`}`,
      );
  };
  must("select", env.SELECT, "success");
  must("verify", env.VERIFY, "success");
  must("docs-lint", env.DOCS_LINT, "success");
  if (env.PACKAGES === "[]") must("test", env.TEST, "skipped", "select chose no package to test");
  else if (env.PACKAGES === undefined || env.PACKAGES === "")
    out.push("select gave no list of packages to test");
  else must("test", env.TEST, "success", `select chose ${env.PACKAGES}`);
  const chosen = (answer, label, jobs) => {
    if (answer === "true")
      for (const [name, value] of jobs) must(name, value, "success", `select said ${label}=true`);
    else if (answer === "false")
      for (const [name, value] of jobs) must(name, value, "skipped", `select said ${label}=false`);
    else out.push(`select gave no answer for ${label}: ${JSON.stringify(answer ?? "")}`);
  };
  chosen(env.PARITY_SELECTED, "parity", [
    ["parity-shard", env.PARITY_SHARDS],
    ["parity", env.PARITY],
    ["parity-tests", env.PARITY_TESTS],
    ["packed", env.PACKED],
  ]);
  chosen(env.SELF_SELECTED, "self", [["parity-self", env.PARITY_SELF]]);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const found = problems(process.env);
  for (const p of found) console.log(`check: ${p}`);
  console.log(
    found.length === 0
      ? "check: every job that was chosen succeeded"
      : `check: ${found.length} problems`,
  );
  process.exitCode = found.length === 0 ? 0 : 1;
}
