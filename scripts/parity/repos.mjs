// The repositories that cases run on. Each is a directory holding `repo/` (the work tree) and
// `home/` (the case's home, with an empty git config), prepared once and copied for every case.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GITCONFIG, hermeticEnv } from "./env.mjs";
import { Builder, buildFixture, buildUpstream } from "./fixture.mjs";
import { readFacts } from "./normalise.mjs";
import { allCommits, git, runProcess } from "./observe.mjs";
import { copyTree } from "./runner.mjs";

export const REPOSITORIES = Object.freeze([
  "ark",
  "fixture",
  "fixture-no-config",
  "fixture-index-committed",
  "fixture-shallow",
  "fixture-index-shallow",
  "fixture-source-unfetched",
  "fixture-source-fetched",
  "empty",
  "empty-unborn",
  "no-repository",
]);

const WORKSPACE = fileURLToPath(new URL("../..", import.meta.url));

/** Appends a [[sources]] entry to a config file. */
async function addSource(path, kind, url) {
  const text = await readFile(path, "utf8");
  await writeFile(
    path,
    `${text}${text.endsWith("\n") ? "" : "\n"}\n[[sources]]\nname = "platform"\nkind = "${kind}"\nurl = "${url}"\nref = "main"\n`,
  );
}

/** Sets `index = "committed"` in a config file's [log] table. */
async function commitIndex(path) {
  const text = await readFile(path, "utf8");
  if (/^index = /m.test(text)) {
    await writeFile(path, text.replace(/^index = .*$/m, 'index = "committed"'));
  } else if (/^\[log\]$/m.test(text)) {
    await writeFile(path, text.replace(/^\[log\]$/m, '[log]\nindex = "committed"'));
  } else {
    throw new Error(`${path}: no [log] table to set index in`);
  }
}

async function withHome(dir) {
  await mkdir(join(dir, "home"), { recursive: true });
  await writeFile(join(dir, "home", ".gitconfig"), GITCONFIG);
}

/** What a case needs to know about a repository: its commits and the values its logs hold. */
async function describe(name, dir, extra = {}) {
  const repo = join(dir, "repo");
  // Each run's own temporary directory (TMPDIR), empty, so that what a command leaves in it shows.
  await mkdir(join(dir, "tmp"), { recursive: true });
  const env = hermeticEnv(join(dir, "home"));
  return {
    name,
    dir,
    facts: await readFacts(repo),
    commits: await allCommits(repo, env),
    ...extra,
  };
}

/**
 * The generic values of a repository, found with the baseline's own list commands: an open issue,
 * a closed one, a decision that was superseded, and so on, with the numbers that display for them.
 */
export async function discoverMeta(dir, baseline, { requireNumbering = false } = {}) {
  const repo = join(dir, "repo");
  const env = hermeticEnv(join(dir, "home"));
  const json = async (tool, args) => {
    const [command, ...lead] = baseline.commands[tool];
    const r = await runProcess(command, [...lead, ...args, "--json"], { cwd: repo, env });
    return JSON.parse(r.stdout);
  };
  const meta = {};
  const put = (key, item, number) => {
    if (item === undefined || Object.hasOwn(meta, key)) return;
    meta[key] = item.id;
    if (item[number] !== null && item[number] !== undefined) meta[`${key}.n`] = item[number];
  };
  const listed = await json("issues", ["list", "--all"]);
  if (requireNumbering && listed.numbering?.available !== true) {
    throw new Error(
      `the repository in ${repo} has no numbers (${listed.numbering?.reason}); issues are compared without them`,
    );
  }
  const issues = listed.issues ?? [];
  const decisions = (await json("adr", ["list"])).decisions ?? [];
  // The newest one that has a number. A pull request's own records get theirs on main, so without
  // this, one that opens an issue would leave the cases that need a number without a value.
  const pick = (list, test) => {
    const found = [...list].reverse().filter(test);
    return found.find((r) => r.number !== null && r.number !== undefined) ?? found[0];
  };
  const any = () => true;
  put(
    "issue.open",
    pick(
      issues,
      (i) => i.state === "open" && !i.blocked && i.parent === null && i.children.length === 0,
    ),
    "number",
  );
  put(
    "issue.progress",
    pick(issues, (i) => i.state === "in-progress"),
    "number",
  );
  put(
    "issue.closed",
    pick(issues, (i) => i.state === "closed" && i.resolution === "done"),
    "number",
  );
  put(
    "issue.wontfix",
    pick(issues, (i) => i.resolution === "wontfix"),
    "number",
  );
  put(
    "issue.obsolete",
    pick(issues, (i) => i.resolution === "obsolete"),
    "number",
  );
  put(
    "issue.duplicate",
    pick(issues, (i) => i.resolution === "duplicate"),
    "number",
  );
  put(
    "issue.parent",
    pick(issues, (i) => i.children.length > 0),
    "number",
  );
  put(
    "issue.child",
    pick(issues, (i) => i.parent !== null),
    "number",
  );
  put(
    "issue.blocked",
    pick(issues, (i) => i.blocked),
    "number",
  );
  put(
    "issue.implements",
    pick(issues, (i) => i.implements.length > 0),
    "number",
  );
  put(
    "issue.labeled",
    pick(issues, (i) => i.labels.length > 0),
    "number",
  );
  put(
    "issue.assigned",
    pick(issues, (i) => i.assignees.length > 0),
    "number",
  );
  put("issue.any", pick(issues, any), "number");
  const withStatus = (s) => pick(decisions, (d) => d.status === s);
  put(
    "decision.accepted",
    pick(decisions, (d) => d.status === "accepted" && d.links.length === 0),
    "number",
  );
  for (const s of ["proposed", "superseded", "rejected", "withdrawn", "deprecated"]) {
    put(`decision.${s}`, withStatus(s), "number");
  }
  put("decision.any", pick(decisions, any), "number");
  const dup = pick(issues, (i) => i.resolution === "duplicate");
  if (dup?.duplicate_of) meta["issue.canonical"] = dup.duplicate_of;
  const commits = (await allCommits(repo, env)).reverse();
  if (commits.length > 0) {
    meta["commit.first"] = commits[0];
    meta["commit.mid"] = commits[Math.floor(commits.length / 2)];
    meta["commit.prev"] = commits.at(-2) ?? commits[0];
    meta["commit.head"] = commits.at(-1);
  }
  return meta;
}

/**
 * Prepares the named repositories under `root`; returns name → base.
 * @param {object} o
 * @param {{ commands: Record<string, string[]> }} o.baseline  Builds everything, so no build differs.
 * @param {string} o.root  A scratch directory (never the workspace).
 * @param {readonly string[]} [o.names]
 */
export async function prepareRepos({
  baseline,
  root,
  names = REPOSITORIES,
  workspace = WORKSPACE,
}) {
  const want = new Set(names);
  const out = new Map();
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  const needsFixture = names.some((n) => n.startsWith("fixture"));

  // Repositories with no log at all: one with a commit, one without (an unborn branch).
  if (want.has("no-repository")) {
    // A directory that git knows nothing about.
    const dir = join(root, "no-repository");
    await withHome(dir);
    await mkdir(join(dir, "repo"), { recursive: true });
    await writeFile(join(dir, "repo/README.md"), "# Not a repository\n");
    out.set("no-repository", await describe("no-repository", dir, { meta: {} }));
  }
  for (const name of ["empty", "empty-unborn"]) {
    if (!want.has(name)) continue;
    const dir = join(root, name);
    await withHome(dir);
    const env = hermeticEnv(join(dir, "home"));
    await mkdir(join(dir, "repo"), { recursive: true });
    await git(join(dir, "repo"), env, ["init", "-q", "-b", "main"]);
    if (name === "empty") {
      await writeFile(join(dir, "repo/README.md"), "# Empty\n");
      await writeFile(
        join(dir, "repo/package.json"),
        '{\n  "name": "empty",\n  "private": true\n}\n',
      );
      await git(join(dir, "repo"), env, ["add", "-A"]);
      await git(join(dir, "repo"), env, ["commit", "-q", "-m", "initial"]);
    }
    out.set(name, await describe(name, dir, { meta: {} }));
  }

  const prepareArk = async () => {
    const dir = join(root, "ark");
    await withHome(dir);
    // A local clone of the committed state: the working tree may have changes that aren't part of
    // the repository, and nothing may be written there.
    await git(root, hermeticEnv(join(dir, "home")), [
      "clone",
      "-q",
      "--no-hardlinks",
      workspace,
      join(dir, "repo"),
    ]);
    // Numbers come from main's first-parent history. A checkout of a pull request in CI has no
    // local main, only origin/main, so the clone gets one.
    const env = hermeticEnv(join(dir, "home"));
    const hasMain = await git(join(dir, "repo"), env, [
      "rev-parse",
      "--verify",
      "-q",
      "refs/heads/main",
    ]).then(
      () => true,
      () => false,
    );
    if (!hasMain) {
      await git(join(dir, "repo"), env, [
        "fetch",
        "-q",
        workspace,
        "+refs/remotes/origin/main:refs/heads/main",
      ]).catch(() => {
        throw new Error(
          "the workspace has neither a branch main nor origin/main, so ark's issues would have no numbers; fetch origin first",
        );
      });
    }
    const meta = await discoverMeta(dir, baseline, { requireNumbering: true });
    meta["path.governed"] = "packages/ledger/src/index.ts";
    meta["path.other"] = "README.md";
    out.set("ark", await describe("ark", dir, { meta }));
  };
  // The slow parts don't depend on each other: ark's clone, the fixture and the upstream repository.
  const ark = want.has("ark") ? prepareArk() : Promise.resolve();
  const wantsSources = want.has("fixture-source-unfetched") || want.has("fixture-source-fetched");
  const upstream = wantsSources
    ? buildUpstream({ dir: join(root, "upstream"), baseline })
    : Promise.resolve(null);
  if (!needsFixture) {
    await Promise.all([ark, upstream]);
    return out;
  }

  const dir = join(root, "fixture");
  const [built] = await Promise.all([buildFixture({ dir, baseline }), ark, upstream]);
  const fixtureMeta = {
    ...(await discoverMeta(dir, baseline)),
    "path.governed": "src/app.ts",
    "path.other": "README.md",
  };
  const named = async (tool, kind, names) => {
    const [command, ...lead] = baseline.commands[tool];
    const r = await runProcess(
      command,
      [...lead, "list", ...(tool === "issues" ? ["--all"] : []), "--json"],
      {
        cwd: join(dir, "repo"),
        env: hermeticEnv(join(dir, "home")),
      },
    );
    const list = JSON.parse(r.stdout)[kind];
    for (const [name, id] of Object.entries(names)) {
      fixtureMeta[`fx.${tool === "issues" ? "issue" : "decision"}.${name}`] = id;
      const found = list.find((x) => x.id === id);
      if (found?.body_path)
        fixtureMeta[`fx.${tool === "issues" ? "issue" : "decision"}.${name}.body`] =
          found.body_path;
      if (found?.number !== null && found?.number !== undefined) {
        fixtureMeta[`fx.${tool === "issues" ? "issue" : "decision"}.${name}.n`] = found.number;
      }
    }
  };
  await named("issues", "issues", built.issues);
  await named("adr", "decisions", built.decisions);
  Object.assign(fixtureMeta, {
    "commit.hand": built.commits.hand,
    "commit.initial": built.commits.first,
  });
  const share = () => ({ meta: { ...fixtureMeta } });
  out.set("fixture", await describe("fixture", dir, share()));

  const derive = async (name, change) => {
    const target = join(root, name);
    await copyTree(dir, target);
    const b = new Builder({ dir: target, baseline });
    b.step = 1000;
    await change(b, target);
    await b.commitAll(`test: ${name}`);
    out.set(name, await describe(name, target, share()));
    return target;
  };

  if (want.has("fixture-no-config")) {
    await derive("fixture-no-config", async (_b, target) => {
      await rm(join(target, "repo/docs/adr/adr.toml"));
      await rm(join(target, "repo/docs/issues/issues.toml"));
    });
  }
  let indexed = null;
  if (want.has("fixture-index-committed") || want.has("fixture-index-shallow")) {
    indexed = await derive("fixture-index-committed", async (b, target) => {
      await commitIndex(join(target, "repo/docs/issues/issues.toml"));
      await commitIndex(join(target, "repo/docs/adr/adr.toml"));
      await b.tool("issues", ["index"], { json: false });
      await b.tool("adr", ["index"], { json: false });
    });
    if (!want.has("fixture-index-committed")) out.delete("fixture-index-committed");
  }
  const shallow = async (name, from) => {
    const target = join(root, name);
    await withHome(target);
    await git(root, hermeticEnv(join(target, "home")), [
      "clone",
      "-q",
      "--depth",
      "1",
      "--no-hardlinks",
      `file://${join(from, "repo")}`,
      join(target, "repo"),
    ]);
    out.set(name, await describe(name, target, share()));
  };
  if (want.has("fixture-shallow")) await shallow("fixture-shallow", dir);
  if (want.has("fixture-index-shallow")) await shallow("fixture-index-shallow", indexed);

  if (want.has("fixture-source-unfetched") || want.has("fixture-source-fetched")) {
    const upDir = join(root, "upstream");
    const up = await upstream;
    const url = `file://${join(upDir, "repo")}`;
    const crossLinks = async (b) => {
      const { issues, decisions } = built;
      const i = (type, data) =>
        b.event({ kind: "issue", root: "docs/issues", subject: issues.cross, type, data });
      const d = (data) =>
        b.event({
          kind: "decision",
          root: "docs/adr",
          subject: decisions.cross,
          type: "linked",
          data,
        });
      await i("linked", { to: `platform:${up.issue}`, rel: "relates-to" });
      await i("linked", { to: "platform:zzzzzzzz", rel: "depends-on" });
      await i("linked", { to: `platform:${up.decision}`, rel: "implements" });
      await d({ to: `platform:${up.decision}`, rel: "relates-to" });
      await d({ to: "platform:zzzzzzzz", rel: "refines" });
    };
    const withSources = async (b, target) => {
      await addSource(join(target, "repo/docs/issues/issues.toml"), "issues", url);
      await addSource(join(target, "repo/docs/adr/adr.toml"), "adr", url);
      await crossLinks(b);
    };
    const sourceMeta = {
      "source.name": "platform",
      "source.issue": up.issue,
      "source.decision": up.decision,
    };
    const addMeta = (name) => {
      const base = out.get(name);
      base.meta = { ...base.meta, ...sourceMeta };
    };
    if (want.has("fixture-source-unfetched")) {
      await derive("fixture-source-unfetched", withSources);
      addMeta("fixture-source-unfetched");
    }
    if (want.has("fixture-source-fetched")) {
      const target = await derive("fixture-source-fetched", withSources);
      for (const tool of ["issues", "adr"]) {
        const [command, ...lead] = baseline.commands[tool];
        const b = new Builder({ dir: target, baseline });
        b.step = 2000;
        const r = await runProcess(
          command,
          [
            "--import",
            fileURLToPath(new URL("./clock.mjs", import.meta.url)),
            ...lead,
            "sources",
            "fetch",
          ],
          { cwd: join(target, "repo"), env: b.env() },
        );
        if (r.code !== 0) throw new Error(`sources fetch failed: ${r.stderr}`);
      }
      // The cache is outside the work tree, so describe again to pick up nothing new but the facts.
      out.set(
        "fixture-source-fetched",
        await describe("fixture-source-fetched", target, {
          meta: { ...fixtureMeta, ...sourceMeta },
        }),
      );
    }
  }
  return out;
}
