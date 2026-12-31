// The decision of the required `check` job, over every combination of results that matters: green
// only when everything that select chose succeeded, and everything else was skipped because select
// said "false". Twice: the decision itself over the whole table, and the step of ci.yml, run as
// GitHub runs it (`bash --noprofile --norc -eo pipefail`), over every single wrong result.
// ARK_PARITY_CHECK_WORKFLOW names another workflow file to run the second part on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, it } from "node:test";
import { problems } from "./check-results.mjs";
import { runProcess } from "./observe.mjs";
import { PACKAGE_DIRS, WORKSPACE_ROOT } from "./workspace.mjs";

const RESULTS = ["success", "failure", "cancelled", "skipped"];
const ANSWERS = ["true", "false", "", "maybe"];
const JOBS = [
  "SELECT",
  "VERIFY",
  "TEST",
  "DOCS_LINT",
  "PARITY_SHARDS",
  "PARITY",
  "PARITY_TESTS",
  "PACKED",
  "PARITY_SELF",
];
const PARITY_JOBS = ["PARITY_SHARDS", "PARITY", "PARITY_TESTS", "PACKED"];

/** The one green set of results for select's answers, or null when no set is green. */
function ideal(parity, self, packages) {
  if (!["true", "false"].includes(parity) || !["true", "false"].includes(self) || packages === "")
    return null;
  const env = {
    SELECT: "success",
    VERIFY: "success",
    DOCS_LINT: "success",
    TEST: packages === "[]" ? "skipped" : "success",
  };
  for (const j of PARITY_JOBS) env[j] = parity === "true" ? "success" : "skipped";
  env.PARITY_SELF = self === "true" ? "success" : "skipped";
  return env;
}

const answersOf = (parity, self, packages) => ({
  PARITY_SELECTED: parity,
  SELF_SELECTED: self,
  PACKAGES: packages,
});

/** Every single wrong result, for every pair of answers: what the step of ci.yml is run on. */
function singleDeviations() {
  const rows = [];
  for (const parity of ANSWERS) {
    for (const self of ANSWERS) {
      for (const packages of ['["adr"]', "[]", ""]) {
        const good = ideal(parity, self, packages) ?? ideal("true", "true", '["adr"]');
        const base = { ...good, ...answersOf(parity, self, packages) };
        rows.push({ env: base, green: ideal(parity, self, packages) !== null });
        for (const job of JOBS) {
          for (const result of RESULTS) {
            if (result === good[job]) continue;
            rows.push({ env: { ...base, [job]: result }, green: false });
          }
        }
      }
    }
  }
  return rows;
}

describe("the decision of check", () => {
  it("is green for exactly one set of results per answer of select, over all 4^9 sets", () => {
    let greens = 0;
    for (const parity of ANSWERS) {
      for (const self of ANSWERS) {
        for (const packages of ['["adr"]', "[]", ""]) {
          const want = ideal(parity, self, packages);
          const env = answersOf(parity, self, packages);
          for (let n = 0; n < RESULTS.length ** JOBS.length; n++) {
            let k = n;
            for (const job of JOBS) {
              env[job] = RESULTS[k % RESULTS.length];
              k = Math.floor(k / RESULTS.length);
            }
            const green = problems(env).length === 0;
            const expected = want !== null && JOBS.every((j) => env[j] === want[j]);
            if (green !== expected)
              assert.fail(
                `${JSON.stringify(env)}: ${green ? "green" : "red"}, should be ${expected ? "green" : "red"}`,
              );
            if (green) greens++;
          }
        }
      }
    }
    // Answers true or false for both, and packages to test or none: 2 × 2 × 2.
    assert.equal(greens, 8);
  });

  it("says what is wrong", () => {
    const env = {
      ...ideal("true", "false", '["adr"]'),
      ...answersOf("true", "false", '["adr"]'),
      PARITY_SHARDS: "failure",
      PARITY_SELF: "success",
    };
    assert.deepEqual(problems(env), [
      "parity-shard is failure, not success (select said parity=true)",
      "parity-self is success, not skipped (select said self=false)",
    ]);
    assert.match(
      problems({ ...env, PARITY_SELECTED: "" }).join("\n"),
      /select gave no answer for parity: ""/,
    );
  });
});

describe("the step of check in ci.yml, run as GitHub runs it", () => {
  const yaml = createRequire(join(WORKSPACE_ROOT, PACKAGE_DIRS.ledger, "package.json"))("yaml");
  const file =
    process.env.ARK_PARITY_CHECK_WORKFLOW ?? join(WORKSPACE_ROOT, ".github/workflows/ci.yml");
  const workflow = yaml.parse(readFileSync(file, "utf8"));
  const steps = workflow.jobs.check.steps.filter((s) => s.run !== undefined);

  it("needs every job whose result it reads", () => {
    const needs = new Set(workflow.jobs.check.needs);
    for (const s of steps) {
      for (const v of Object.values(s.env ?? {})) {
        const m = /needs\.([\w-]+)\./.exec(v);
        if (m !== null) assert.ok(needs.has(m[1]), m[1]);
      }
    }
    assert.match(workflow.jobs.check.if, /^\$\{\{ always\(\) \}\}$/);
  });

  it("is red for every single wrong result, and green only for the right ones", async () => {
    // The names that ci.yml gives the variables, and what each stands for.
    const env = steps.at(-1).env;
    const names = Object.fromEntries(Object.entries(env).map(([name, value]) => [name, value]));
    const run = steps.map((s) => s.run).join("\n");
    const wrong = [];
    for (const row of singleDeviations()) {
      const vars = {};
      for (const name of Object.keys(names)) vars[name] = row.env[name] ?? "";
      const r = await runProcess("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], {
        cwd: WORKSPACE_ROOT,
        env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...vars },
      });
      if ((r.code === 0) !== row.green)
        wrong.push(`${row.green ? "red" : "green"} for ${JSON.stringify(vars)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length} wrong decisions`);
  });
});
