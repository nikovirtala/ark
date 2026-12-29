// The runner with dialogue steps and sides that are small MCP servers: that everything a server
// sends and writes is compared, in the order it came, and that a server that can't be compared
// (it died, never answered, printed what isn't the protocol) is an error and not a pass.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { resolveCase } from "./cases-core.mjs";
import { Dialogue, ref, serve } from "./cases-mcp-core.mjs";
import { describeFailure } from "./report.mjs";
import { prepareRepos } from "./repos.mjs";
import { plan, runAll } from "./run.mjs";

let work;
let bases;
before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-parity-mcp-runner-"));
  bases = await prepareRepos({
    baseline: { commands: {} },
    root: join(work, "bases"),
    names: ["empty"],
  });
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

/**
 * The code of a server: it answers `initialize`, and every other request with `reply(message)`
 * (an expression), then runs `extra` (statements) once for each request.
 */
const code = ({ reply = "{ ok: true }", extra = "", start = "", end = "" } = {}) => `
import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
const out = (m) => process.stdout.write((typeof m === "string" ? m : JSON.stringify(m)) + "\\n");
${start}
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  ${extra}
  const result = message.method === "initialize"
    ? { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "s", version: "1" } }
    : ${reply};
  out({ jsonrpc: "2.0", id: message.id, result });
});
rl.on("close", () => { ${end} });
`;

let n = 0;
async function side(name, source, extra = {}) {
  const path = join(work, `server-${n++}.mjs`);
  await writeFile(path, source);
  return {
    name,
    commands: { adr: [process.execPath, path], issues: [process.execPath, path] },
    versions: {},
    ...extra,
  };
}

/** The dialogue on `empty`, run on both sides. */
async function compare(baseline, candidate, dialogue, { before: setup = [], env, keep } = {}) {
  const testCase = {
    tool: "adr",
    command: "mcp",
    args: ["mcp"],
    repos: ["empty"],
    json: false,
    steps: [...setup, serve("adr", dialogue, { keep })],
    ...(env === undefined ? {} : { env }),
  };
  const resolved = resolveCase(testCase, bases.get("empty").meta).case;
  const { runs } = plan(
    [{ id: `run-${n++}`, repo: "empty", format: "text", json: false, index: 0 }],
    [resolved],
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

const dialogue = () => {
  const d = new Dialogue("a dialogue");
  d.request("tools/list");
  return d;
};

describe("a dialogue, run on two sides", () => {
  it("shows no difference for two servers that answer alike", async () => {
    const r = await compare(await side("a", code()), await side("b", code()), dialogue());
    assert.equal(r.error, null);
    assert.equal(r.equal, true, describeFailure(r));
    assert.match(r.baseline, /^\| <<< response to tools\/list \(id 2\)$/m);
  });

  const BASE = "{ text: 'a', structuredContent: { ok: true } }";
  for (const [what, reply, pattern] of [
    [
      "the text of an answer",
      "{ text: 'b', structuredContent: { ok: true } }",
      /^\+.*"text": "b"$/m,
    ],
    [
      "a flag",
      "{ text: 'a', isError: true, structuredContent: { ok: true } }",
      /^\+.*"isError": true$/m,
    ],
    [
      "a field of the structured content",
      "{ text: 'a', structuredContent: { ok: false } }",
      /^\+.*"ok": false$/m,
    ],
    ["a field that isn't there", "{ text: 'a', structuredContent: {} }", /^-.*"ok": true$/m],
    [
      "the place of a key",
      "{ structuredContent: { ok: true }, text: 'a' }",
      /^[-+].*"text": "a"$/m,
    ],
  ]) {
    it(`notices ${what}`, async () => {
      const r = await compare(
        await side("a", code({ reply: BASE })),
        await side("b", code({ reply })),
        dialogue(),
      );
      assert.equal(r.error, null);
      assert.equal(r.equal, false, "no difference");
      assert.match(describeFailure(r), pattern);
    });
  }

  it("notices the order of two keys, and only that", async () => {
    const a = await side("a", code({ reply: 'JSON.parse(\'{"x":1,"y":2}\')' }));
    const b = await side("b", code({ reply: 'JSON.parse(\'{"y":2,"x":1}\')' }));
    const r = await compare(a, b, dialogue());
    assert.equal(r.equal, false);
    const report = describeFailure(r);
    assert.match(report, /^-.*"x": 1$/m);
    assert.match(report, /^\+.*"x": 1$/m);
  });

  it("notices the order of two entries of a list", async () => {
    const a = await side("a", code({ reply: "{ tools: ['a', 'b'] }" }));
    const b = await side("b", code({ reply: "{ tools: ['b', 'a'] }" }));
    const r = await compare(a, b, dialogue());
    assert.equal(r.equal, false);
  });

  it("notices a notification that one side sends and the other doesn't", async () => {
    const note = `if (message.method !== "initialize") out({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info" } });`;
    const r = await compare(
      await side("a", code()),
      await side("b", code({ extra: note })),
      dialogue(),
    );
    assert.equal(r.equal, false);
    assert.match(describeFailure(r), /^\+.*<<< notification notifications\/message$/m);
  });

  it("notices a line on stderr, and the exit code", async () => {
    const r = await compare(
      await side("a", code()),
      await side(
        "b",
        code({ start: 'process.stderr.write("warning: x\\n");', end: "process.exit(4);" }),
      ),
      dialogue(),
    );
    assert.equal(r.equal, false);
    const report = describeFailure(r);
    assert.match(report, /^\+\| warning: x$/m);
    assert.match(report, /^\+exit 4$/m);
  });

  it("notices a file that one side writes in the repository", async () => {
    const write = `writeFileSync("written.txt", "from the server");`;
    const r = await compare(
      await side("a", code()),
      await side("b", code({ extra: write })),
      dialogue(),
    );
    assert.equal(r.equal, false);
    assert.match(describeFailure(r), /^\+A 0644 repo\/written\.txt$/m);
  });

  it("is an error, and not a pass, when both servers die", async () => {
    const dies = code({ extra: 'if (message.method !== "initialize") process.exit(9);' });
    const r = await compare(await side("a", dies), await side("b", dies), dialogue());
    assert.notEqual(r.error, null);
    assert.equal(r.equal, false);
    assert.match(
      r.error.message,
      /a: adr mcp \(a dialogue\): the server ended \(exit 9\) before it answered tools\/list/,
    );
    assert.match(r.error.message, /b: adr mcp \(a dialogue\): the server ended/);
  });

  it("is an error when a server prints what isn't the protocol", async () => {
    const junk = code({ start: 'out("starting up");' });
    const r = await compare(await side("a", code()), await side("b", junk), dialogue());
    assert.notEqual(r.error, null);
    assert.match(
      r.error.message,
      /b: adr mcp \(a dialogue\): stdout holds something that isn't JSON: starting up/,
    );
  });

  it("is an error when a server never answers", async () => {
    const silent = `process.stdin.resume(); setInterval(() => {}, 1000);`;
    const r = await compare(
      await side("a", code()),
      await side("b", silent, { timeoutMs: 700 }),
      dialogue(),
    );
    assert.notEqual(r.error, null);
    assert.match(r.error.message, /b: adr mcp \(a dialogue\) timed out/);
  });

  it("is an error when an answer isn't the one the case expects, on both sides", async () => {
    const d = new Dialogue("an expectation");
    d.call("x_get", {}, "refused");
    const r = await compare(await side("a", code()), await side("b", code()), d);
    assert.notEqual(r.error, null);
    assert.match(
      r.error.message,
      /tools\/call x_get \(id 2\) should have answered with a result whose document says ok: false/,
    );
  });

  it("takes the id that a step kept from the step that made it, on each side's own run", async () => {
    // Each side makes a different id; the next request names it, so each side is asked about its own.
    const makes = (id) =>
      code({
        reply: `message.method === "make" ? { structuredContent: { thing: { id: "${id}" } } } : { got: message.params.id }`,
      });
    const d = new Dialogue("ids made by the build under test");
    const made = d.request("make");
    d.request("use", { id: d.out(made, "thing.id") });
    const r = await compare(await side("a", makes("aaaa")), await side("b", makes("bbbb")), d);
    assert.equal(r.error, null);
    assert.equal(r.equal, false);
    const report = describeFailure(r);
    assert.match(report, /^-.*"got": "aaaa"$/m);
    assert.match(report, /^\+.*"got": "bbbb"$/m);
  });

  it("gives a step its own variables, over the case's", async () => {
    const show = code({ reply: "{ agent: process.env.ARK_AGENT ?? null }" });
    const d = dialogue();
    const testCase = {
      tool: "adr",
      command: "mcp",
      args: ["mcp"],
      repos: ["empty"],
      json: false,
      env: { ARK_AGENT: "of-the-case" },
      steps: [serve("adr", d, { env: { ARK_AGENT: "of-the-step" } })],
    };
    const { runs } = plan(
      [{ id: `run-${n++}`, repo: "empty", format: "text", json: false, index: 0 }],
      [resolveCase(testCase, {}).case],
      bases,
    );
    const { results } = await runAll({
      runs,
      sides: { baseline: await side("a", show), candidate: await side("b", show), allowed: [] },
      workRoot: join(work, "runs"),
      concurrency: 1,
    });
    assert.equal(results[0].equal, true);
    assert.match(results[0].baseline, /"agent": "of-the-step"/);
  });

  it("fills the placeholders of a dialogue from the repository", async () => {
    const d = new Dialogue("placeholders");
    d.request("echo", { id: "{decision.accepted}", ref: ref("none", "x") });
    const resolved = resolveCase(
      { tool: "adr", command: "mcp", args: ["mcp"], steps: [serve("adr", d)] },
      { "decision.accepted": "abc12345" },
    );
    assert.equal(resolved.case.steps[0].mcp.requests[0].params.id, "abc12345");
    assert.deepEqual(resolved.case.steps[0].mcp.requests[0].params.ref, ref("none", "x"));
    assert.equal(
      resolveCase({ tool: "adr", command: "mcp", args: ["mcp"], steps: [serve("adr", d)] }, {})
        .missing,
      "decision.accepted",
    );
  });
});
