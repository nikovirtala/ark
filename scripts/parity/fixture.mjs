// Builds the fixture repository with the baseline's own commands, then adds the events that those
// commands refuse to write, by hand. Every command runs under clock.mjs, so the fixture's events and
// commits are dated in the past.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GITCONFIG, hermeticEnv } from "./env.mjs";
import { git, runProcess } from "./observe.mjs";

const CLOCK = fileURLToPath(new URL("./clock.mjs", import.meta.url));
const START = Date.parse("2026-03-01T09:00:00Z");
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ULID with this time and a counter as its random part, so a fixture is made the same way each time. */
export function ulid(ms, n) {
  let time = "";
  for (let t = ms, i = 0; i < 10; i++, t = Math.floor(t / 32)) time = CROCKFORD[t % 32] + time;
  let rest = "";
  for (let r = n, i = 0; i < 16; i++, r = Math.floor(r / 32)) rest = CROCKFORD[r % 32] + rest;
  return time + rest;
}

/** A comment that points at a record; built here so that this file holds no anchor of its own. */
const anchor = (keyword, id) => `// ${keyword}:${id}`;

const compact = (iso) => iso.replace(/[-:]/g, "").replace(/\.\d+/, "");

/** Drives the baseline's tools in one repository, and writes events by hand. */
export class Builder {
  constructor({ dir, baseline }) {
    this.dir = dir;
    this.repo = join(dir, "repo");
    this.home = join(dir, "home");
    this.baseline = baseline;
    this.step = 0;
    this.hand = 0;
  }

  now() {
    return new Date(START + this.step * 60_000);
  }

  env(extra = {}) {
    const at = this.now().toISOString();
    return hermeticEnv(this.home, {
      ARK_PARITY_NOW: at,
      GIT_AUTHOR_DATE: at,
      GIT_COMMITTER_DATE: at,
      ...extra,
    });
  }

  async init() {
    await mkdir(this.repo, { recursive: true });
    await mkdir(this.home, { recursive: true });
    await writeFile(join(this.home, ".gitconfig"), GITCONFIG);
    await git(this.repo, this.env(), ["init", "-q", "-b", "main"]);
  }

  async git(...args) {
    this.step++;
    return (await git(this.repo, this.env(), args)).toString("utf8");
  }

  async write(path, content) {
    const full = join(this.repo, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }

  async commitAll(message) {
    await this.git("add", "-A");
    await this.git("commit", "-q", "-m", message);
  }

  /** Runs a baseline tool; returns the parsed `--json` document unless `json` is false. */
  async tool(name, args, { json = true, fail = false, env } = {}) {
    this.step++;
    const [command, ...lead] = this.baseline.commands[name];
    const r = await runProcess(
      command,
      ["--import", CLOCK, ...lead, ...args, ...(json ? ["--json"] : [])],
      {
        cwd: this.repo,
        env: this.env(env),
      },
    );
    if (!fail && r.code !== 0) {
      throw new Error(
        `fixture: ${name} ${args.join(" ")} exited ${r.code}\n${r.stdout}${r.stderr}`,
      );
    }
    if (!json) return r;
    try {
      return JSON.parse(r.stdout);
    } catch {
      throw new Error(
        `fixture: ${name} ${args.join(" ")} printed no JSON:\n${r.stdout}${r.stderr}`,
      );
    }
  }

  /** Writes a file under a subject's events as it is, however wrong; `name` is the file's name. */
  async rawEvent({ root, subject, name, content }) {
    await this.write(`${root}/events/${subject}/${name}`, content);
  }

  /** Writes one event file in ledger's envelope, as no tool would have. */
  async event({
    kind,
    root,
    subject,
    type,
    data = {},
    reason,
    at,
    envelope = "ledger/v1",
    schema,
    atText,
  }) {
    this.hand++;
    const ms = (at === undefined ? this.now() : new Date(at)).getTime() + this.hand * 1000;
    const iso = new Date(ms).toISOString().replace(".000", "");
    const id = ulid(ms, this.hand);
    const schemaName = schema ?? (kind === "issue" ? "issue/v1" : "decision/v1");
    const lines = [
      `envelope: ${envelope}`,
      `kind: ${kind}`,
      `schema: ${schemaName}`,
      `id: ${id}`,
      `subject: ${subject}`,
      `type: ${type}`,
      `at: ${atText ?? iso}`,
      "actor:",
      "  kind: human",
      "  name: Hand Writer",
      "  email: hand@example.com",
      "  agent: null",
      "  on_behalf_of: null",
    ];
    if (reason !== undefined) lines.push(`reason: ${reason}`);
    const entries = Object.entries(data);
    if (entries.length === 0) lines.push("data: {}");
    else {
      lines.push("data:");
      for (const [k, v] of entries) lines.push(`  ${k}: ${v}`);
    }
    const path = `${root}/events/${subject}/${compact(iso)}-${id.slice(-4).toLowerCase()}-${type}.yaml`;
    await this.write(path, `${lines.join("\n")}\n`);
    return path;
  }
}

const ADR_SECTIONS = (title) => [
  "--section",
  `context=Why ${title}.`,
  "--section",
  `decision=We decided on ${title}.`,
  "--section",
  "scope=The whole repository.",
  "--section",
  "consequences=Some things get easier.",
];
const TASK_SECTIONS = (what) => [
  "--section",
  `goal=${what}.`,
  "--section",
  `done=${what} is done.`,
];

/**
 * Builds the fixture in `dir` (holding `repo/` and `home/`). Returns the names it gave its parts:
 * { issues: {name: id}, decisions: {name: id}, commits: {...} }.
 */
export async function buildFixture({ dir, baseline }) {
  const b = new Builder({ dir, baseline });
  await b.init();
  await b.write("README.md", "# Fixture\n");
  await b.write("src/app.ts", "export const app = 1;\n");
  await b.write("src/util.ts", "export const util = 2;\n");
  await b.write("lib/index.ts", "export const lib = 3;\n");
  await b.write("scripts/run.sh", "#!/bin/sh\necho run\n");
  await b.git("add", "-A");
  await b.git("update-index", "--chmod=+x", "scripts/run.sh");
  await b.git("commit", "-q", "-m", "initial");
  const first = (await b.git("rev-parse", "HEAD")).trim();

  await b.tool("adr", ["init", "--commit"], { json: false });
  await b.tool(
    "issues",
    ["init", "--commit", "--template", "task", "--template", "bug", "--template", "feature"],
    { json: false },
  );

  // Decisions, with the baseline's commands.
  const d = {};
  const propose = async (name, title, extra = []) => {
    const r = await b.tool("adr", ["new", title, ...ADR_SECTIONS(title), ...extra, "--commit"]);
    d[name] = r.decision.id;
  };
  await propose("base", "Use PostgreSQL");
  await b.tool("adr", ["accept", d.base, "--commit"]);
  await b.tool("adr", ["scope", d.base, "--set", "src/**", "--commit"]);
  await b.tool("adr", ["note", d.base, "Revisit when traffic doubles.", "--commit"]);
  await propose("v1", "Use REST v1");
  await b.tool("adr", ["accept", d.v1, "--commit"]);
  await propose("v2", "Use REST v2", ["--supersedes", d.v1]);
  await b.tool("adr", ["accept", d.v2, "--commit"]);
  await propose("v3", "Use GraphQL", ["--supersedes", d.v2]);
  await b.tool("adr", ["accept", d.v3, "--commit"]);
  await b.tool("adr", ["link", d.v3, d.base, "--rel", "refines", "--commit"]);
  await propose("proposed", "Use Redis");
  await propose("rejected", "Use MongoDB");
  await b.tool("adr", ["reject", d.rejected, "--reason", "Does not fit.", "--commit"]);
  await propose("withdrawn", "Use Kafka");
  await b.tool("adr", ["withdraw", d.withdrawn, "--reason", "Not needed yet.", "--commit"]);
  await propose("deprecated", "Use Webpack");
  await b.tool("adr", ["accept", d.deprecated, "--commit"]);
  await b.tool("adr", [
    "deprecate",
    d.deprecated,
    "--reason",
    "Replaced by the platform.",
    "--commit",
  ]);
  await propose("loopA", "Use cache A");
  await propose("loopB", "Use cache B");
  await b.tool("adr", ["accept", d.loopA, "--commit"]);
  await b.tool("adr", ["accept", d.loopB, "--commit"]);
  await propose("unknownType", "Use a message bus");
  await propose("cross", "Use a shared platform");
  // A proposal that replaces a decision that has a scope, for accept --copy-scope.
  await propose("replacer", "Use Aurora", ["--supersedes", d.base]);
  // Two accepted decisions with two globs each, and a proposal that replaces both, for
  // accept and accept --copy-scope on more than one decision and more than one glob.
  await propose("pairA", "Use pair A");
  await propose("pairB", "Use pair B");
  await b.tool("adr", ["accept", d.pairA, "--commit"]);
  await b.tool("adr", ["accept", d.pairB, "--commit"]);
  await b.tool("adr", [
    "scope",
    d.pairA,
    "--set",
    "src/app.ts",
    "--set",
    "src/util.ts",
    "--commit",
  ]);
  await b.tool("adr", ["scope", d.pairB, "--set", "lib/**", "--set", "scripts/*.sh", "--commit"]);
  await propose("merger", "Use one pair", ["--supersedes", d.pairA, "--supersedes", d.pairB]);
  await propose("badlinks", "Use feature flags");
  await propose("malformed", "Has events that aren't events");
  await propose("newer", "Has an event of a newer schema");
  await b.tool("adr", ["accept", d.unknownType, "--commit"]);
  await b.tool("adr", ["accept", d.cross, "--commit"]);
  await b.tool("adr", ["accept", d.badlinks, "--commit"]);

  // Issues, with the baseline's commands.
  const i = {};
  const open = async (name, title, extra = []) => {
    const r = await b.tool("issues", ["new", title, ...TASK_SECTIONS(title), ...extra, "--commit"]);
    i[name] = r.issue.id;
  };
  await open("root", "Plan the release");
  await open("c1", "Write the notes", ["--parent", i.root]);
  await open("c2", "Ship the build", ["--parent", i.root, "--depends-on", i.c1]);
  await open("leaf", "Fix the login", ["--label", "priority:high"]);
  await b.tool("issues", ["assign", i.leaf, "--set", "alice", "--commit"]);
  await b.tool("issues", ["scope", i.leaf, "--set", "src/**", "--commit"]);
  await b.tool("issues", ["comment", i.leaf, "Reproduced on staging.", "--commit"]);
  await b.tool("issues", ["link", i.leaf, d.base, "--rel", "implements", "--commit"]);
  await b.tool("issues", ["link", i.leaf, i.c1, "--rel", "relates-to", "--commit"]);
  await open("progress", "Move the queue");
  await b.tool("issues", ["start", i.progress, "--commit"]);
  await open("done", "Update the logo");
  await b.tool("issues", ["close", i.done, "--commit"]);
  await open("wontfix", "Support IE");
  await b.tool("issues", [
    "close",
    i.wontfix,
    "--resolution",
    "wontfix",
    "--reason",
    "Out of scope.",
    "--commit",
  ]);
  await open("obsolete", "Port to Python 2");
  await b.tool("issues", [
    "close",
    i.obsolete,
    "--resolution",
    "obsolete",
    "--reason",
    "No longer used.",
    "--commit",
  ]);
  await open("dup", "Login broken");
  await b.tool("issues", [
    "close",
    i.dup,
    "--resolution",
    "duplicate",
    "--duplicate-of",
    i.leaf,
    "--reason",
    "Same as the login fix.",
    "--commit",
  ]);
  await open("reopened", "Flaky test");
  await b.tool("issues", ["close", i.reopened, "--commit"]);
  await b.tool("issues", ["reopen", i.reopened, "--reason", "It came back.", "--commit"]);
  await open("blocked", "Deploy", ["--depends-on", i.leaf]);
  await open("bug", "Crash on save", ["--label", "type:bug"]);
  await open("many", "Many things", ["--label", "area:api", "--label", "area:ui"]);
  await b.tool("issues", ["assign", i.many, "--set", "alice", "--set", "bob", "--commit"]);
  // An issue with labels of two priorities (with [labels] priority set), and one with several
  // relations to one issue and one decision, for unlink without --rel.
  await open("twoPriorities", "Two priorities", ["--label", "type:feature", "--label", "area:ui"]);
  await open("related", "Many relations", ["--depends-on", i.c1]);
  await b.tool("issues", ["link", i.related, i.c1, "--rel", "relates-to", "--commit"]);
  await b.tool("issues", ["link", i.related, d.base, "--rel", "implements", "--commit"]);
  await b.tool("issues", ["link", i.related, d.base, "--rel", "relates-to", "--commit"], {
    fail: true,
  });

  // Subjects for the hand-written events (their own opened events come from the tool).
  await open("cycleA", "Cycle A");
  await open("cycleB", "Cycle B", ["--depends-on", i.cycleA]);
  await open("partP", "Part P");
  await open("partQ", "Part Q", ["--parent", i.partP]);
  await open("twoParents", "Two parents", ["--parent", i.root]);
  await open("broken", "Broken links");
  await open("dupOfDup", "Duplicate of a duplicate");
  await open("lateImpl", "Implements a proposal");
  await open("unknownType", "Has an event of a type nobody knows");
  await open("cross", "Links into another log");
  await open("malformed", "Has events that aren't events");
  await open("newer", "Has an event of a newer schema");
  // A title that names a version, as ark's own issues do: it is the repository's, not the tool's.
  await open("versioned", "Ship 0.12.0 to everyone");

  // Code that points at records: an issue that is closed, one that is open, one and a decision
  // that don't exist, and a decision that isn't in force.
  await b.write(
    "src/anchors.ts",
    [
      anchor("issue", i.done),
      "export const closed = 1;",
      anchor("issue", i.leaf),
      "export const open = 2;",
      anchor("issue", "zzzzzzzz"),
      "export const missingIssue = 3;",
      anchor("adr", d.rejected),
      "export const rejected = 4;",
      anchor("adr", "zzzzzzzz"),
      "export const missingDecision = 5;",
      "",
    ].join("\n"),
  );
  await b.commitAll("feat: point code at issues and decisions");

  // What the tools refuse to write, written by hand and committed in one go.
  const ISSUES = "docs/issues";
  const ADR = "docs/adr";
  const issue = (subject, type, data, reason) =>
    b.event({ kind: "issue", root: ISSUES, subject, type, data, reason });
  const decision = (subject, type, data) =>
    b.event({ kind: "decision", root: ADR, subject, type, data });
  await issue(i.cycleA, "linked", { to: i.cycleB, rel: "depends-on" });
  await issue(i.partP, "linked", { to: i.partQ, rel: "part-of" });
  await issue(i.twoParents, "linked", { to: i.leaf, rel: "part-of" });
  await issue(i.broken, "linked", { to: "zzzzzzzz", rel: "depends-on" });
  await issue(i.broken, "linked", { to: d.base, rel: "depends-on" });
  await issue(i.broken, "linked", { to: i.leaf, rel: "implements" });
  await issue(i.broken, "linked", { to: "nosuch:abcd1234", rel: "relates-to" });
  await issue(
    i.dupOfDup,
    "closed",
    { resolution: "duplicate", of: i.dup },
    "Same as the duplicate.",
  );
  await issue(i.lateImpl, "linked", { to: `adr:${d.proposed}`, rel: "implements" });
  // implements to a decision that is superseded, and to one that is deprecated.
  await issue(i.lateImpl, "linked", { to: `adr:${d.v1}`, rel: "implements" });
  await issue(i.lateImpl, "linked", { to: `adr:${d.deprecated}`, rel: "implements" });
  await issue(i.unknownType, "frobnicated", { power: "9000" });
  await decision(d.loopA, "superseded", { by: d.loopB });
  await decision(d.loopB, "superseded", { by: d.loopA });
  await decision(d.badlinks, "linked", { to: "zzzzzzzz", rel: "relates-to" });
  await decision(d.badlinks, "linked", { to: i.leaf, rel: "depends-on" });
  await decision(d.badlinks, "linked", { to: "nosuch:abcd1234", rel: "relates-to" });
  await decision(d.badlinks, "superseded", { by: d.proposed });
  await decision(d.unknownType, "frobnicated", { power: "9000" });
  // Event files that are not events: not a mapping, an envelope or a time that nobody knows, bytes
  // that are not text, YAML that does not parse; and an event of a newer schema.
  for (const [kind, root, subject] of [
    ["issue", ISSUES, i.malformed],
    ["decision", ADR, d.malformed],
  ]) {
    const raw = (name, content) => b.rawEvent({ root, subject, name, content });
    await raw("20260301T120000Z-aaaa-scoped.yaml", "- not\n- a mapping\n");
    await raw("20260301T120001Z-bbbb-scoped.yaml", "type: [unclosed\n");
    await raw("20260301T120002Z-cccc-scoped.yaml", Buffer.from([0xff, 0xfe, 0x00, 0x41]));
    await b.event({
      kind,
      root,
      subject,
      type: "scoped",
      data: { set: "[]" },
      envelope: "ledger/v9",
    });
    await b.event({
      kind,
      root,
      subject,
      type: "scoped",
      data: { set: "[]" },
      atText: "yesterday",
    });
    await b.event({
      kind,
      root,
      subject: kind === "issue" ? i.newer : d.newer,
      type: "scoped",
      data: { set: "[]" },
      schema: `${kind}/v2`,
    });
  }
  await b.commitAll("test: add the events that the tools refuse to write");
  const handCommit = (await b.git("rev-parse", "HEAD")).trim();

  // A last decision and issue on top, so that --ref and --since have something to differ from.
  const before = (await b.git("rev-parse", "HEAD")).trim();
  await b.tool("issues", ["comment", i.root, "One more comment.", "--commit"]);
  return {
    builder: b,
    issues: i,
    decisions: d,
    commits: { first, hand: handCommit, beforeLast: before },
  };
}

/** A small upstream repository with both logs, for the [[sources]] variants. */
export async function buildUpstream({ dir, baseline }) {
  const b = new Builder({ dir, baseline });
  await b.init();
  await b.write("README.md", "# Platform\n");
  await b.commitAll("initial");
  await b.tool("adr", ["init", "--commit"], { json: false });
  await b.tool("issues", ["init", "--commit"], { json: false });
  const one = await b.tool("issues", [
    "new",
    "Platform outage",
    ...TASK_SECTIONS("Fix the outage"),
    "--commit",
  ]);
  await b.tool("issues", ["new", "Platform upgrade", ...TASK_SECTIONS("Upgrade"), "--commit"]);
  const dec = await b.tool("adr", [
    "new",
    "Use the platform",
    ...ADR_SECTIONS("the platform"),
    "--commit",
  ]);
  await b.tool("adr", ["accept", dec.decision.id, "--commit"]);
  return { issue: one.issue.id, decision: dec.decision.id };
}
