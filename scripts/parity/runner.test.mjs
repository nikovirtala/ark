// The runner with sides that are small scripts, so that what it must notice (a mode, a flag, a
// date, a file left in the temporary directory) and what it must refuse (a side that crashes twice,
// times out or can't start) are each a few lines.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { describeFailure } from "./report.mjs";
import { prepareRepos } from "./repos.mjs";
import { plan, runAll } from "./run.mjs";

let work;
let bases;
before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-parity-runner-"));
  bases = await prepareRepos({
    baseline: { commands: {} },
    root: join(work, "bases"),
    names: ["empty", "no-repository"],
  });
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

let n = 0;
/** A side whose `issues` is this script, run by node. */
async function side(name, source, extra = {}) {
  const path = join(work, `side-${n++}.mjs`);
  await writeFile(path, source);
  return {
    name,
    commands: { issues: [process.execPath, path], adr: [process.execPath, path] },
    versions: [],
    ...extra,
  };
}

/** Runs `issues list` (whatever the scripts do) on `empty` and returns the one result. */
async function compare(baseline, candidate, { repo = "empty", steps } = {}) {
  const testCase = {
    tool: "issues",
    command: "list",
    args: ["list"],
    repos: [repo],
    json: false,
    steps,
  };
  const { runs } = plan(
    [{ id: `run-${n++}`, repo, format: "text", json: false, index: 0 }],
    [testCase],
    bases,
  );
  const { results } = await runAll({
    runs,
    sides: { baseline, candidate, allowed: [] },
    workRoot: join(work, "runs"),
    concurrency: 1,
  });
  return results[0];
}

const say = (text) => `console.log(${JSON.stringify(text)});`;
const SHELL = `import { execFileSync } from "node:child_process"; import { chmodSync, mkdirSync, writeFileSync } from "node:fs"; import { join } from "node:path";\n`;

describe("what the runner notices", () => {
  it("nothing, for two sides that do the same", async () => {
    const r = await compare(await side("a", say("hi")), await side("b", say("hi")));
    assert.equal(r.error, null);
    assert.equal(r.equal, true);
  });

  it("a file left in the temporary directory", async () => {
    const leave = `${SHELL}writeFileSync(join(process.env.TMPDIR, "leftover"), "x");${say("hi")}`;
    const r = await compare(await side("a", say("hi")), await side("b", leave));
    assert.equal(r.equal, false);
    assert.match(describeFailure(r), /^\+A 0644 tmp\/leftover$/m);
  });

  it("each run has a temporary directory of its own, inside its copy", async () => {
    const show =
      "import { dirname } from 'node:path'; console.log(process.env.TMPDIR === dirname(process.cwd()) + '/tmp' ? 'own' : process.env.TMPDIR);";
    const r = await compare(await side("a", show), await side("b", show));
    assert.equal(r.equal, true, describeFailure(r));
    assert.match(r.baseline, /^\| own$/m);
  });

  it("the mode of a directory that was already there", async () => {
    const chmod = `${SHELL}chmodSync(".git/hooks", 0o700);${say("hi")}`;
    const r = await compare(await side("a", say("hi")), await side("b", chmod));
    assert.equal(r.equal, false);
    assert.match(describeFailure(r), /^\+M 0700 repo\/\.git\/hooks$/m);
  });

  it("the mode of a new directory", async () => {
    const make = (mode) => `${SHELL}mkdirSync("d"); chmodSync("d", ${mode});${say("hi")}`;
    const r = await compare(await side("a", make("0o755")), await side("b", make("0o700")));
    assert.match(describeFailure(r), /^-A 0755 repo\/d$/m);
  });

  it("the assume-unchanged flag on a tracked file", async () => {
    const flag = `${SHELL}execFileSync("git", ["update-index", "--assume-unchanged", "README.md"]);${say("hi")}`;
    const r = await compare(await side("a", say("hi")), await side("b", flag));
    assert.equal(r.equal, false);
    assert.match(describeFailure(r), /^\+h README\.md$/m);
  });

  it("the skip-worktree flag on a tracked file", async () => {
    const flag = `${SHELL}execFileSync("git", ["update-index", "--skip-worktree", "README.md"]);${say("hi")}`;
    const r = await compare(await side("a", say("hi")), await side("b", flag));
    assert.match(describeFailure(r), /^\+S README\.md$/m);
  });

  it("the date of a commit", async () => {
    const commit = (date) =>
      `${SHELL}execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "x"], { env: { ...process.env, GIT_AUTHOR_DATE: ${date}, GIT_COMMITTER_DATE: ${date} } });${say("hi")}`;
    const now = "new Date().toISOString()";
    const same = await compare(await side("a", commit(now)), await side("b", commit(now)));
    assert.equal(same.error, null);
    assert.equal(same.equal, true, describeFailure(same));
    const late = await compare(
      await side("a", commit(now)),
      await side("b", commit(`new Date(Date.now() + 86400000).toISOString()`)),
    );
    assert.equal(late.equal, false);
    assert.match(describeFailure(late), /^\+author: .* 20\d\d-\d\d-\d\dT/m);
  });

  it("the same lines in another order, when no events were written in one second", async () => {
    const r = await compare(await side("a", say("a\nb")), await side("b", say("b\na")));
    assert.equal(r.equal, false);
  });

  it("nothing, for two branches committed in one second in either order", async () => {
    const branches = (first, second) =>
      `${SHELL}const g = (...a) => execFileSync("git", a, { env: { ...process.env, GIT_AUTHOR_DATE: "2030-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2030-01-01T00:00:00Z" } });` +
      `for (const b of [${JSON.stringify(first)}, ${JSON.stringify(second)}]) { g("checkout", "-q", "-b", b, "main"); g("commit", "-q", "--allow-empty", "-m", b); }${say("hi")}`;
    const r = await compare(
      await side("a", branches("x", "y")),
      await side("b", branches("y", "x")),
    );
    assert.equal(r.error, null);
    assert.equal(r.equal, false, "HEAD is on another branch");
    const commits = (doc) => doc.slice(doc.indexOf("--- commit 1"), doc.indexOf("--- staged"));
    assert.match(commits(r.baseline), /--- commit 2/);
    assert.equal(commits(r.baseline), commits(r.candidate), "the commits are listed in one order");
  });

  it("a commit's message and the identity that made it", async () => {
    const commit = (m) =>
      `${SHELL}execFileSync("git", ["commit", "-q", "--allow-empty", "-m", ${JSON.stringify(m)}]);${say("hi")}`;
    const r = await compare(await side("a", commit("one")), await side("b", commit("two")));
    assert.equal(r.equal, false);
  });
});

describe("what the runner refuses", () => {
  const killSelf = "process.kill(process.pid, 'SIGKILL');";

  it("a side that is killed twice", async () => {
    const r = await compare(await side("a", say("hi")), await side("b", killSelf));
    assert.equal(r.equal, false);
    assert.match(String(r.error), /killed by SIGKILL, twice/);
  });

  it("two sides that are both killed twice are not 'equal'", async () => {
    const r = await compare(await side("a", killSelf), await side("b", killSelf));
    assert.equal(r.equal, false);
    assert.notEqual(r.error, null);
  });

  it("a side that is killed once and runs fine again, with a warning", async () => {
    const marker = join(work, `marker-${n++}`);
    const once = `import { existsSync, writeFileSync } from "node:fs"; if (!existsSync(${JSON.stringify(marker)})) { writeFileSync(${JSON.stringify(marker)}, ""); ${killSelf} } ${say("hi")}`;
    const r = await compare(await side("a", say("hi")), await side("b", once));
    assert.equal(r.error, null);
    assert.equal(r.equal, true);
    assert.match(r.warnings.join("\n"), /b was killed by SIGKILL and run again/);
  });

  it("a command that doesn't end by itself", async () => {
    const hang = "setTimeout(() => {}, 60000);";
    const r = await compare(
      await side("a", hang, { timeoutMs: 300 }),
      await side("b", hang, { timeoutMs: 300 }),
    );
    assert.equal(r.equal, false);
    assert.match(String(r.error), /timed out/);
  });

  it("two sides whose program can't be found", async () => {
    const gone = {
      name: "gone",
      commands: { issues: [process.execPath, join(work, "nosuchscript.mjs")] },
      versions: [],
    };
    const r = await compare(gone, { ...gone, name: "gone too" });
    assert.equal(r.equal, false);
    assert.match(String(r.error), /is missing/);
  });

  it("two sides whose program can't load a module", async () => {
    const broken = `import "nosuchpackage-anywhere";`;
    const r = await compare(await side("a", broken), await side("b", broken));
    assert.equal(r.equal, false);
    assert.match(String(r.error), /could not start/);
  });

  it("no result is a failure that returns a list of problems: runAll has none to return", async () => {
    const { runs } = plan(
      [{ repo: "empty", format: "text", json: false, index: 0 }],
      [{ tool: "issues", command: "list", args: ["list"], json: false }],
      bases,
    );
    const sides = {
      baseline: await side("a", say("hi")),
      candidate: await side("b", say("hi")),
      allowed: [],
    };
    const out = await runAll({ runs, sides, workRoot: join(work, "runs"), concurrency: 1 });
    assert.deepEqual(Object.keys(out).sort(), ["results", "used"]);
  });
});

describe("runs made again for the order of events", () => {
  // Two events of one record in one second, whose files come out in the order of a random end.
  const events = (extra) => `${SHELL}
const d = ".git/../docs/issues/events/aaaaaaaa"; mkdirSync(d, { recursive: true });
const t = new Date(); t.setMilliseconds(0); const at = t.toISOString().replace(".000", "");
const stamp = at.replace(/[-:]/g, "");
const ends = Math.random() < 0.5 ? ["0000", "zzzz"] : ["zzzz", "0000"];
const C = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; let time = ""; for (let ms = t.getTime(), i = 0; i < 10; i++, ms = Math.floor(ms / 32)) time = C[ms % 32] + time;
["started", "assigned"].forEach((type, i) => writeFileSync(\`\${d}/\${stamp}-\${ends[i].toLowerCase()}-\${type}.yaml\`, \`id: \${time}AAAAAAAAAAAA\${ends[i].toUpperCase()}\\nsubject: aaaaaaaa\\ntype: \${type}\\nat: \${at}\\n\`));
${extra}`;

  it("count, and the summary says so", async () => {
    let found = null;
    for (let i = 0; i < 20 && found === null; i++) {
      const r = await compare(
        await side("a", events(say("hi"))),
        await side("b", events(say("hi"))),
      );
      assert.equal(r.equal, true, describeFailure(r));
      if (r.repeated > 0) found = r;
    }
    assert.notEqual(found, null, "no run was made again in 20");
  });

  it("show a tool that is wrong only sometimes, in a run that isn't the compared one", async () => {
    // b prints a second line, and exits 1, but only when its events came out in one of the orders.
    const flaky = events(
      'if (ends[0] === "zzzz") { console.log("hi"); console.log("again"); process.exit(1); } else console.log("hi");',
    );
    let seen = false;
    for (let i = 0; i < 30 && !seen; i++) {
      const r = await compare(await side("a", events(say("hi"))), await side("b", flaky));
      if (
        r.repeated > 0 &&
        !r.equal &&
        /made again for the order of its events/.test(r.diff.join("\n"))
      )
        seen = true;
    }
    assert.ok(seen, "in 30 runs, no run made again showed its other exit");
  });
});

describe("a directory that isn't a repository", () => {
  it("is run, and compared", async () => {
    const r = await compare(await side("a", say("hi")), await side("b", say("hi")), {
      repo: "no-repository",
    });
    assert.equal(r.error, null);
    assert.equal(r.equal, true);
  });
});

describe("steps", () => {
  it("run in order, each with the side's own command or git, and are all compared", async () => {
    const steps = [
      { tool: "issues", args: ["one"] },
      { tool: "git", args: ["--version"] },
      { write: "file.txt", text: "x" },
      { replace: "file.txt", from: "x", to: "y" },
      { remove: "file.txt" },
      { tool: "issues", args: ["two"] },
    ];
    const echo = "console.log(process.argv.slice(2).join(' '));";
    const r = await compare(await side("a", echo), await side("b", echo), { steps });
    assert.equal(r.equal, true, describeFailure(r));
    assert.match(r.baseline, /exit 0 \(step 1: issues one\)/);
    assert.match(r.baseline, /exit 0 \(step 2: git --version\)/);
    assert.match(r.baseline, /exit 0 \(step 3: issues two\)/);
    const different = await compare(
      await side("a", echo),
      await side("b", "console.log('other');"),
      { steps },
    );
    assert.equal(different.equal, false);
  });

  it("run the side's own adr and issues where git hooks look: on the PATH", async () => {
    const show = `${SHELL}execFileSync("sh", ["-c", "command -v issues >/dev/null && issues from-path"], { stdio: "inherit" });`;
    const marker =
      "if (process.argv[2] === 'from-path') { console.log('from the path'); process.exit(0); }\n";
    const r = await compare(
      await side("a", `${marker}${show}`),
      await side("b", `${marker}${show}`),
    );
    assert.equal(r.equal, true, describeFailure(r));
    assert.match(r.baseline, /^\| from the path/m);
  });
});
