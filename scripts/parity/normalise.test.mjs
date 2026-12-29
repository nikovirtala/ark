import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BASELINE_VERSION } from "./baseline.mjs";
import { createNormaliser } from "./normalise.mjs";
import { git, runProcess } from "./observe.mjs";
import { candidateSide } from "./sides.mjs";

const NOW = Date.parse("2026-12-28T14:27:17Z");
const facts = {
  iso: new Set(["2026-03-01T09:00:00Z"]),
  stamp: new Set(["20260301T090000Z"]),
  ulid: new Set(["01KJMDEB80P934QNAEF2VVYEP4"]),
  subject: new Set(["aaaaaaaa", "bbbbbbbb"]),
  text: "# Ship 0.12.0 to everyone\nuses @nikovirtala/adr@0.12.0 already\n",
};
const make = (o = {}) =>
  createNormaliser({
    facts,
    freshObjects: new Map(),
    freshSubjects: [],
    texts: [],
    paths: [],
    versions: { adr: "0.12.0", issues: "0.12.0", ledger: "0.21.1" },
    window: { from: NOW - 5000, to: NOW + 5000 },
    ...o,
  });
const FULL = "5375053077bb16e2cb0e86ca383fefa418ad5ce4";
const object = (sha, type = "commit") => [sha, { sha: FULL, type }];

describe("normalise: ids", () => {
  it("numbers fresh ids by first appearance, the same id twice getting the same number", () => {
    const n = make({ freshSubjects: ["zk3m9x2q", "p8w2v4nd"] });
    assert.equal(
      n.text("opened zk3m9x2q, linked p8w2v4nd, then zk3m9x2q"),
      "opened <id1>, linked <id2>, then <id1>",
    );
  });

  it("leaves ids that the repository already had as they are, so a swapped link shows", () => {
    assert.equal(make().text("aaaaaaaa depends on bbbbbbbb"), "aaaaaaaa depends on bbbbbbbb");
    assert.notEqual(make().text("aaaaaaaa -> bbbbbbbb"), make().text("bbbbbbbb -> aaaaaaaa"));
  });

  it("tells a link to the wrong fresh record from a link to the right one", () => {
    const ids = { freshSubjects: ["zk3m9x2q", "p8w2v4nd"] };
    assert.notEqual(
      make(ids).text("new zk3m9x2q\nto: zk3m9x2q"),
      make(ids).text("new zk3m9x2q\nto: p8w2v4nd"),
    );
  });

  it("makes two runs of different ids alike when they relate the same way", () => {
    const a = make({ freshSubjects: ["zk3m9x2q"] }).text("opened zk3m9x2q: zk3m9x2q-title.md");
    const b = make({ freshSubjects: ["p8w2v4nd"] }).text("opened p8w2v4nd: p8w2v4nd-title.md");
    assert.equal(a, b);
  });

  it("finds the new id in a refused draft's file name", () => {
    const n = make({
      texts: ["docs/adr/decisions/pwcswxek-use-rust.md: bad", "docs/issues/events/tmcw9rdg/x"],
    });
    assert.equal(n.text("pwcswxek tmcw9rdg"), "<id1> <id2>");
  });

  it("changes nothing else: a word of eight letters is still a word", () => {
    const n = make({ freshSubjects: ["zk3m9x2q"] });
    assert.equal(n.text("template guidance elsewhere"), "template guidance elsewhere");
    assert.notEqual(n.text("whenever"), n.text("whatever"));
  });

  it("sorts by a key that doesn't depend on the numbers", () => {
    const a = make({ freshSubjects: ["zk3m9x2q"] });
    const b = make({ freshSubjects: ["p8w2v4nd"] });
    assert.equal(a.sortKey("docs/zk3m9x2q-a.md"), b.sortKey("docs/p8w2v4nd-a.md"));
  });

  it("gives each fresh event id its own number, and keeps known ones", () => {
    assert.equal(
      make().text(
        "01MAYGRV3GHPETW5Q5SVKXNQQZ 01MAYGRV3GHPETW5Q5SVKXNQQY 01MAYGRV3GHPETW5Q5SVKXNQQZ 01KJMDEB80P934QNAEF2VVYEP4",
      ),
      "<ulid1> <ulid2> <ulid1> 01KJMDEB80P934QNAEF2VVYEP4",
    );
  });
});

describe("normalise: a fresh id that YAML would read as a number", () => {
  it("is quoted in one run and not in another, which is no difference", () => {
    const a = make({ freshSubjects: ["1e234567"] }).text('subject: "1e234567"\nto: "1e234567"');
    const b = make({ freshSubjects: ["k3f9q8a1"] }).text("subject: k3f9q8a1\nto: k3f9q8a1");
    assert.equal(a, b);
  });
  it("shows an id that needs quotes and has none, and quotes that aren't needed", () => {
    assert.match(
      make({ freshSubjects: ["12345678"] }).content("e.yaml", "subject: 12345678"),
      /unquoted, which YAML reads as a number/,
    );
    assert.equal(
      make({ freshSubjects: ["k3f9q8a1"] }).text('subject: "k3f9q8a1"'),
      'subject: "<id1>"',
    );
    assert.equal(make({ freshSubjects: ["0x12ab34"] }).text('to: "0x12ab34"'), "to: <id1>");
  });
  it("needs quotes in YAML only: not in a commit's trailer, nor below a Markdown file's front matter", () => {
    const n = make({ freshSubjects: ["12345678"] });
    assert.equal(n.text("ADR: 12345678\nADR-Event: proposed"), "ADR: <id1>\nADR-Event: proposed");
    assert.equal(
      n.content("d.md", '---\nid: "12345678"\n---\nIssue: 12345678\n'),
      "---\nid: <id1>\n---\nIssue: <id1>\n",
    );
    assert.match(n.content("d.md", "---\nid: 12345678\n---\n"), /unquoted/);
  });
  it("keeps the quotes of JSON", () => {
    assert.equal(make({ freshSubjects: ["1e234567"] }).text('"id": "1e234567"'), '"id": "<id1>"');
  });
});

describe("normalise: git objects", () => {
  it("numbers an object once, and says how many characters were printed", () => {
    const n = make({ freshObjects: new Map([object(FULL), object("5375053")]) });
    assert.equal(
      n.text(`committed 5375053 (${FULL}) after 1234567`),
      "committed <commit1:7> (<commit1:40>) after 1234567",
    );
  });

  it("tells a hash of 7 characters from one of 12 and one of 40", () => {
    const short = make({ freshObjects: new Map([object("5375053")]) }).text("committed 5375053");
    const long = make({ freshObjects: new Map([object("5375053077bb")]) }).text(
      "committed 5375053077bb",
    );
    const full = make({ freshObjects: new Map([object(FULL)]) }).text(`committed ${FULL}`);
    assert.equal(new Set([short, long, full]).size, 3);
  });

  it("names the type, so a tree isn't a commit", () => {
    assert.equal(make({ freshObjects: new Map([object(FULL, "tree")]) }).text(FULL), "<tree1:40>");
  });

  it("numbers a new commit whose short hash is digits only, as any other", () => {
    // About 1 in 27 short hashes (10/16 per character, seven times). It reads as a number, and the
    // word pattern takes it all the same; a number that names no new object stays as it is.
    const n = make({ freshObjects: new Map([object("2026122")]) });
    assert.equal(n.text("committed 2026122, 2026123 left"), "committed <commit1:7>, 2026123 left");
    assert.equal(
      make({ freshObjects: new Map([object("5375053")]) }).text("committed 5375053"),
      n.text("committed 2026122"),
    );
  });

  it("leaves a hash that the repository already had", () => {
    assert.equal(make().text(`was ${FULL}`), `was ${FULL}`);
  });
});

describe("normalise: times", () => {
  const at = "2026-12-28T14:27:17Z";
  const text = (t, o) => make({ texts: [t], ...o }).text(t);

  it("replaces a time in the run's window and keeps its precision and zone", () => {
    assert.equal(text(at), "<time:0:Z>");
    assert.equal(text("2026-12-28T14:27:17.123Z"), "<time:3:Z>");
    assert.equal(text("2026-12-28T14:27:17+00:00"), "<time:0:+00:00>");
    assert.equal(text("2026-12-28T16:27:17+02:00"), "<time:0:+02:00>");
  });

  it("tells a time that lost its milliseconds", () => {
    assert.notEqual(text("2026-12-28T14:27:17.123Z"), text("2026-12-28T14:27:17Z"));
  });

  it("leaves a time outside the window as it is, so one late by an hour or a year ahead shows", () => {
    assert.equal(text("2026-12-28T15:27:17Z"), "2026-12-28T15:27:17Z");
    assert.equal(text("2027-12-28T14:27:17Z"), "2027-12-28T14:27:17Z");
  });

  it("keeps the repository's own times, stamps and dates", () => {
    assert.equal(
      text("was 2026-03-01T09:00:00Z, 20260301T090000Z-1234-x.yaml"),
      "was 2026-03-01T09:00:00Z, 20260301T090000Z-1234-x.yaml",
    );
  });

  it("replaces a fresh stamp with its tail numbered, and a fresh date", () => {
    const t = `${at} opened 2026-12-28, 20261228T142717Z-nqqz-opened.yaml`;
    assert.equal(text(t), "<time:0:Z> opened <date>, <stamp>-<tail1>-opened.yaml");
  });

  it("leaves a stamp outside the window", () => {
    assert.equal(
      text(`${at} 20261228T152717Z-nqqz-x.yaml`),
      "<time:0:Z> 20261228T152717Z-nqqz-x.yaml",
    );
  });
});

describe("normalise: version", () => {
  it("replaces the version where a tool writes about itself, as that tool's", () => {
    const n = make({ tool: "issues" });
    assert.equal(n.text("0.12.0\n"), "<version of issues>\n");
    assert.equal(n.text("0.12.0\n", "adr"), "<version of adr>\n");
    assert.equal(
      n.text("npx -y @nikovirtala/issues@0.12.0 mcp"),
      "npx -y @nikovirtala/issues@<version of issues> mcp",
    );
    assert.equal(n.text('"version":"0.12.0"'), '"version":"<version of issues>"');
    assert.equal(n.text("      adr) pin=0.12.0 ;;"), "      adr) pin=<version of adr> ;;");
    assert.equal(
      n.text('# ark-register: {"tool":"adr","argv":["list"],"version":"0.12.0"}'),
      '# ark-register: {"tool":"adr","argv":["list"],"version":"<version of adr>"}',
    );
  });

  it("tells one tool's version from another's when they differ", () => {
    const n = make({
      tool: "issues",
      versions: { adr: "0.13.0", issues: "0.12.1", ledger: "0.21.2" },
    });
    assert.equal(
      n.text("@nikovirtala/issues@0.12.1 @nikovirtala/adr@0.13.0"),
      "@nikovirtala/issues@<version of issues> @nikovirtala/adr@<version of adr>",
    );
    // issues that printed adr's version as its own, or names adr with issues' version.
    assert.equal(n.text("0.13.0\n"), "0.13.0\n");
    assert.equal(n.text("@nikovirtala/adr@0.12.1"), "@nikovirtala/adr@0.12.1");
  });

  it("leaves a version that is in the repository's own text: a title, or a pin it already holds", () => {
    const n = make();
    assert.equal(n.text("# Ship 0.12.0 to everyone"), "# Ship 0.12.0 to everyone");
    assert.equal(
      n.text("uses @nikovirtala/adr@0.12.0 already"),
      "uses @nikovirtala/adr@0.12.0 already",
    );
  });

  it("leaves a version that the repository's config pins", () => {
    const pinnedFacts = { ...facts, text: '[setup.pins]\nissues = "0.12.0"\n' };
    const n = make({ facts: pinnedFacts });
    assert.equal(n.text("      issues) pin=0.12.0 ;;"), "      issues) pin=0.12.0 ;;");
    assert.equal(n.text("      adr) pin=0.12.0 ;;"), "      adr) pin=<version of adr> ;;");
  });

  it("only replaces whole version numbers", () => {
    assert.equal(make({ tool: "adr" }).text("adr@0.12.01 adr@10.12.0"), "adr@0.12.01 adr@10.12.0");
  });
});

describe("normalise: the hashes of a setup lock", () => {
  const h = "ec62e8accb1429c9aa105636e1b86e6a5b0669b065f96ff42c5cc98258e9fa4e";
  const zeros = "0".repeat(64);
  it("are compared as they are without a check", () => {
    assert.equal(make().text(`"hash": "${h}"`), `"hash": "${h}"`);
  });
  it("become the result of their check, so 64 zeros show however the versions are", () => {
    const setupChecks = [
      { hash: h, id: "claude.mcp.adr", result: "ok" },
      { hash: zeros, id: "claude.mcp.issues", result: "wrong" },
    ];
    const n = make({ setupChecks });
    assert.equal(n.text(`"hash": "${h}"`), '"hash": "<setup hash ok>"');
    assert.equal(
      n.text(`"hash": "${zeros}"`),
      '"hash": "<setup hash wrong for claude.mcp.issues>"',
    );
    assert.equal(n.text(`other ${h}`), `other ${h}`);
  });
});

describe("normalise: paths and escaped text", () => {
  it("replaces the copy's own path", () => {
    const n = make({ paths: [["/tmp/ark-parity/run-1/baseline", "<copy>"]] });
    assert.equal(n.text("/tmp/ark-parity/run-1/baseline/repo/docs"), "<copy>/repo/docs");
  });

  it("finds an id, a hash and a time right after an escaped newline in JSON text", () => {
    const n = make({
      freshSubjects: ["zk3m9x2q"],
      freshObjects: new Map([object(FULL)]),
      texts: ["2026-12-28T14:27:17Z"],
    });
    const json = String.raw`"text": "first\nzk3m9x2q\n${FULL}\n2026-12-28T14:27:17Z\n01MAYGRV3GHPETW5Q5SVKXNQQZ"`;
    assert.equal(
      n.text(json),
      String.raw`"text": "first\n<id1>\n<commit1:40>\n<time:0:Z>\n<ulid1>"`,
    );
  });
});

// The normaliser writes a tool's own version in a package spec as `<version of adr>` on both
// sides, so the comparison can't see which number the workspace pins. A setup that the workspace
// writes must still pin the release that is on npm, the baseline's: a pin of another version (such
// as the private ark package's) would make npx fetch something else. Needs `pnpm build`.
describe("the version the workspace pins", () => {
  for (const tool of ["adr", "issues"]) {
    it(`is the baseline's, ${BASELINE_VERSION}, in what \`${tool} init --setup\` writes`, async () => {
      const side = await candidateSide();
      const dir = await mkdtemp(join(tmpdir(), "ark-parity-pin-"));
      try {
        const repo = join(dir, "repo");
        await mkdir(join(dir, "home"), { recursive: true });
        const env = { ...process.env, HOME: join(dir, "home"), GIT_CONFIG_NOSYSTEM: "1" };
        await mkdir(repo);
        await git(repo, env, ["init", "-q", "-b", "main"]);
        const [cmd, ...args] = side.commands[tool];
        const r = await runProcess(cmd, [...args, "init", "--setup", "--no-commit"], {
          cwd: repo,
          env,
        });
        assert.equal(r.code, 0, r.stderr);
        const mcp = await readFile(join(repo, ".mcp.json"), "utf8");
        const pins = [...mcp.matchAll(new RegExp(`@nikovirtala/${tool}@([^"]+)"`, "g"))].map(
          (m) => m[1],
        );
        assert.deepEqual(pins, [BASELINE_VERSION]);
        assert.equal(side.versions[tool], BASELINE_VERSION, `${tool}'s package version`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
});
