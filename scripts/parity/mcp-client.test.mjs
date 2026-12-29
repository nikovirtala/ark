// The client of the runner's dialogues: that it shows what a server wrote the way it wrote it, and
// that it notices a server that dies, prints what isn't a message, never answers, or answers
// otherwise than the case expects. The servers here are a few lines of Node each.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  describeAnswer,
  expectationFailure,
  messagesOf,
  runDialogue,
  showJson,
} from "./mcp-client.mjs";
import { ref } from "./refs.mjs";

let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ark-parity-client-"));
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * A server of a few lines: `answer(message)` is code that returns the lines to print for a message
 * (an array of strings), and `exit` code that ends the process.
 */
async function server(name, body) {
  const path = join(dir, `${name}.mjs`);
  await writeFile(
    path,
    `import { createInterface } from "node:readline";
const out = (m) => process.stdout.write((typeof m === "string" ? m : JSON.stringify(m)) + "\\n");
const result = (message, result) => out({ jsonrpc: "2.0", id: message.id, result });
const rl = createInterface({ input: process.stdin });
${body}
`,
  );
  return path;
}

const run = (script, dialogue, o = {}) =>
  runDialogue(process.execPath, [script], {
    cwd: dir,
    env: { PATH: process.env.PATH ?? "" },
    dialogue,
    ...o,
  });

/** A server that answers every request with a result that says what it was asked. */
const ECHO = `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  result(message, message.method === "initialize"
    ? { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "echo", version: "1.0.0" } }
    : { echo: message.method, params: message.params ?? null });
});`;

describe("showJson", () => {
  it("keeps the order of keys, which an object would change", () => {
    const text = showJson('{"b":1,"a":2,"10":3,"2":4}');
    assert.deepEqual(
      text.split("\n").map((l) => l.trim()),
      ["{", '"b": 1', '"a": 2', '"10": 3', '"2": 4', "}"],
    );
  });

  it("keeps a key that appears twice", () => {
    assert.match(showJson('{"a":1,"a":2}'), /"a": 1\n\s+"a": 2/);
  });

  it("shows two texts that differ in the order of their keys as two documents", () => {
    assert.notEqual(showJson('{"a":1,"b":2}'), showJson('{"b":2,"a":1}'));
  });

  it("keeps the order of a list", () => {
    assert.notEqual(showJson('{"t":["a","b"]}'), showJson('{"t":["b","a"]}'));
  });

  it("shows a text of several lines line by line, and tells it from lines of the object", () => {
    const shown = showJson('{"text":"one\\ntwo\\n","next":1}');
    assert.match(shown, /"text": """\n\s+\| one\n\s+\| two\n\s+\| \n\s+"""\n\s+"next": 1/);
    assert.notEqual(shown, showJson('{"text":"one\\ntwo","next":1}'));
  });

  it("shows numbers, booleans, null, empty objects and empty lists as they are", () => {
    assert.equal(
      showJson('{"n":-1.5e3,"t":true,"f":false,"z":null,"o":{},"a":[]}'),
      '{\n  "n": -1.5e3\n  "t": true\n  "f": false\n  "z": null\n  "o": {}\n  "a": []\n}',
    );
  });

  it("refuses what isn't JSON", () => {
    for (const bad of ["", "{", '{"a"}', "[1,]", "nope", '{"a":1} x', '"open']) {
      assert.throws(() => showJson(bad), SyntaxError, bad);
    }
  });
});

describe("what a dialogue sends", () => {
  it("is initialize, initialized, then the requests with ids in order", () => {
    const sent = messagesOf({
      requests: [{ method: "tools/list" }, { notify: "notifications/x" }, { method: "ping" }],
    }).map((s) => s.message);
    assert.deepEqual(
      sent.map((m) => [m.method, m.id]),
      [
        ["initialize", 1],
        ["notifications/initialized", undefined],
        ["tools/list", 2],
        ["notifications/x", undefined],
        ["ping", 3],
      ],
    );
  });

  it("offers the protocol version and the client that the dialogue names", () => {
    const [{ message }] = messagesOf({
      protocolVersion: "2025-06-18",
      client: { name: "x", version: "9" },
    });
    assert.deepEqual(message.params, {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "x", version: "9" },
    });
  });

  it("leaves clientInfo out when the client is null, and initialize out when told to", () => {
    assert.equal(messagesOf({ client: null })[0].message.params.clientInfo, undefined);
    assert.equal(
      messagesOf({ initialize: false, requests: [{ method: "ping" }] })[0].message.id,
      1,
    );
  });
});

describe("what a dialogue expects", () => {
  const ok = { result: { structuredContent: { ok: true } } };
  const refused = { result: { structuredContent: { ok: false, findings: [] } } };
  const error = { result: { isError: true, content: [{ type: "text", text: "usage: no" }] } };
  const rpc = { error: { code: -32602, message: "no" } };

  it("tells each kind of answer from the others", () => {
    const table = { ok: [ok], refused: [refused], error: [error], "rpc-error": [rpc] };
    for (const [expect, answers] of Object.entries(table)) {
      for (const answer of answers) assert.equal(expectationFailure(expect, answer), null, expect);
    }
    for (const answer of [ok, refused, error, rpc]) {
      assert.equal(
        expectationFailure("result", answer) === null,
        answer !== rpc,
        JSON.stringify(answer),
      );
    }
    for (const [expect, wrong] of [
      ["ok", [refused, error, rpc]],
      ["refused", [ok, error, rpc]],
      ["error", [ok, refused, rpc]],
      ["rpc-error", [ok, refused, error]],
    ]) {
      for (const answer of wrong) assert.notEqual(expectationFailure(expect, answer), null, expect);
    }
  });

  it("asks for nothing when no expectation is given, and refuses one it doesn't know", () => {
    assert.equal(expectationFailure(undefined, rpc), null);
    assert.throws(() => expectationFailure("maybe", ok), /unknown expectation/);
  });

  it("says what an answer was, with the rules of a refusal", () => {
    assert.match(describeAnswer(rpc), /an error -32602: no/);
    assert.match(describeAnswer(error), /isError.*usage: no/);
    assert.match(
      describeAnswer({
        result: {
          structuredContent: {
            ok: false,
            findings: [{ severity: "error", rule: "decision/agent-accepted", message: "no" }],
          },
        },
      }),
      /ok: false.*decision\/agent-accepted: no/,
    );
  });
});

describe("a dialogue with a server", () => {
  it("returns the transcript, the exit and stderr of a server that ends when its input does", async () => {
    const script = await server(
      "echo",
      `${ECHO}
rl.on("close", () => { process.stderr.write("bye\\n"); process.exit(3); });`,
    );
    const r = await run(script, { requests: [{ method: "tools/list", expect: "result" }] });
    assert.deepEqual(r.problems, []);
    assert.equal(r.code, 3);
    assert.equal(r.stderr, "bye\n");
    assert.match(r.stdout, />>> request initialize \(id 1\)/);
    assert.match(r.stdout, /<<< response to initialize \(id 1\)/);
    assert.match(r.stdout, />>> notification notifications\/initialized/);
    assert.match(r.stdout, /<<< response to tools\/list \(id 2\)[\s\S]*"echo": "tools\/list"/);
    assert.match(r.stdout, /=== the client closes its input\n$/);
  });

  it("sends each request after the answer to the one before", async () => {
    // The server answers "first" late. A client that sent "second" without waiting would reach the
    // server while "first" is still unanswered, and the server says so.
    const script = await server(
      "slow",
      `let pending = false;
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") return result(message, { protocolVersion: "2025-11-25", capabilities: {} });
  if (message.method === "first") {
    pending = true;
    return setTimeout(() => { pending = false; result(message, { first: true }); }, 150);
  }
  result(message, { arrivedBeforeTheAnswerToTheFirst: pending });
});`,
    );
    const r = await run(script, { requests: [{ method: "first" }, { method: "second" }] });
    assert.deepEqual(r.problems, []);
    assert.match(r.stdout, /"arrivedBeforeTheAnswerToTheFirst": false/);
  });

  it("records a notification of the server where it arrived, and a request of the server's own", async () => {
    const script = await server(
      "chatty",
      `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  out({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info" } });
  out({ jsonrpc: "2.0", id: 99, method: "roots/list" });
  result(message, message.method === "initialize" ? { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "c", version: "1" } } : {});
});`,
    );
    const r = await run(script, { requests: [{ method: "ping" }] });
    assert.deepEqual(r.problems, []);
    assert.match(
      r.stdout,
      /<<< notification notifications\/message[\s\S]*<<< request roots\/list[\s\S]*<<< response to initialize/,
    );
  });

  it("notices a server that dies before it answers", async () => {
    const script = await server(
      "dies",
      `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") { result(message, { protocolVersion: "2025-11-25", capabilities: {} }); return; }
  if (message.id !== undefined) { process.stderr.write("crash\\n"); process.exit(7); }
});`,
    );
    const r = await run(script, { requests: [{ method: "tools/list" }] });
    assert.equal(r.code, 7);
    assert.match(
      r.problems.join("\n"),
      /the server ended \(exit 7\) before it answered tools\/list \(id 2\)/,
    );
    assert.match(r.stdout, /=== no answer to tools\/list \(id 2\): the server ended \(exit 7\)/);
    assert.equal(r.stderr, "crash\n");
  });

  it("lets a server end early when the dialogue says it may", async () => {
    const script = await server("refuses", `process.stderr.write("refused\\n"); process.exit(2);`);
    const r = await run(script, { expectExit: true, requests: [{ method: "tools/list" }] });
    assert.deepEqual(r.problems, []);
    assert.equal(r.code, 2);
    assert.match(r.stdout, /no answer to initialize \(id 1\): the server ended \(exit 2\)/);
  });

  it("notices a server that prints what isn't a message", async () => {
    for (const [name, line, pattern] of [
      ["text", "hello", /isn't JSON: hello/],
      ["json", '{"a":1}', /isn't a JSON-RPC 2.0 message/],
      ["empty", "", /an empty line/],
      ["array", "[1]", /isn't a JSON-RPC 2.0 message/],
    ]) {
      const script = await server(
        `junk-${name}`,
        `${ECHO.replace("rl.on", `out(${JSON.stringify(line)});\nrl.on`)}`,
      );
      const r = await run(script, { requests: [] });
      assert.match(r.problems.join("\n"), pattern, name);
      assert.match(r.stdout, /<<< (not JSON|not a message|an empty line)/, name);
    }
  });

  it("notices text that ends without a newline", async () => {
    const script = await server(
      "unfinished",
      `${ECHO}\nrl.on("close", () => { process.stdout.write("{\\"jsonrpc\\":"); });`,
    );
    const r = await run(script, { requests: [] });
    assert.match(r.problems.join("\n"), /isn't a whole line/);
  });

  it("notices a server that never answers, and stops it", async () => {
    const script = await server("silent", `rl.on("line", () => {}); setInterval(() => {}, 1000);`);
    const started = Date.now();
    const r = await run(script, { timeoutMs: 400, requests: [{ method: "tools/list" }] });
    assert.ok(Date.now() - started < 5000, "it gave up when its time was up");
    assert.equal(r.timedOut, true);
    assert.equal(r.signal, "SIGKILL");
    assert.match(r.problems.join("\n"), /did not answer initialize \(id 1\)/);
  });

  it("notices a server that doesn't end when its input does", async () => {
    const script = await server("stays", `${ECHO}\nsetInterval(() => {}, 1000);`);
    const r = await run(script, { timeoutMs: 600, requests: [{ method: "ping" }] });
    assert.equal(r.timedOut, true);
    assert.match(r.problems.join("\n"), /did not end within/);
  });

  it("notices an answer nobody asked for", async () => {
    const script = await server(
      "stray",
      `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  out({ jsonrpc: "2.0", id: 42, result: {} });
  result(message, {});
});`,
    );
    const r = await run(script, { requests: [] });
    assert.match(r.problems.join("\n"), /answer with id 42 that no request is waiting for/);
  });

  it("notices an answer other than the one expected, and says what it was", async () => {
    const script = await server(
      "wrong",
      `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "tools/call") return out({ jsonrpc: "2.0", id: message.id, result: { isError: true, content: [{ type: "text", text: "usage: nope" }] } });
  result(message, message.method === "initialize" ? { protocolVersion: "2025-11-25", capabilities: {} } : {});
});`,
    );
    const r = await run(script, {
      requests: [{ method: "tools/call", params: { name: "x_get", arguments: {} }, expect: "ok" }],
    });
    assert.match(
      r.problems.join("\n"),
      /tools\/call x_get \(id 2\) should have answered with a result that succeeded, and answered with a result with isError: usage: nope/,
    );
  });

  it("takes a value from an earlier answer, and from a step that kept its output", async () => {
    const script = await server(
      "refs",
      `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") return result(message, { protocolVersion: "2025-11-25", capabilities: {} });
  result(message, { structuredContent: { thing: { id: "abc123" } }, params: message.params ?? null });
});`,
    );
    const kept = new Map([["before", { id: "from-a-step", list: ["a", "b"] }]]);
    const r = await run(
      script,
      {
        requests: [
          { method: "make" },
          {
            method: "use",
            params: {
              id: ref("this", "2.result.structuredContent.thing.id"),
              other: ref("before", "list.1"),
            },
          },
        ],
      },
      { kept },
    );
    assert.deepEqual(r.problems, []);
    assert.match(r.stdout, /"id": "abc123"\n\s+"other": "b"/);
    assert.deepEqual(Object.keys(r.answers), ["1", "2", "3"]);
  });

  it("fails, naming what is missing, when a value can't be taken", async () => {
    const script = await server("norefs", ECHO);
    await assert.rejects(
      run(script, { requests: [{ method: "use", params: { id: ref("nothing", "a.b") } }] }),
      /no earlier step kept/,
    );
  });

  it("changes a file of the repository between two requests", async () => {
    const file = join(dir, "edited.txt");
    await writeFile(file, "policy = true\n");
    const script = await server(
      "reads",
      `import { readFileSync } from "node:fs";
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  result(message, message.method === "initialize" ? { protocolVersion: "2025-11-25", capabilities: {} } : { file: readFileSync(${JSON.stringify(file)}, "utf8") });
});`,
    );
    const r = await run(script, {
      requests: [
        { method: "read" },
        { replace: "edited.txt", from: "true", to: "false" },
        { method: "read" },
      ],
    });
    assert.deepEqual(r.problems, []);
    assert.match(
      r.stdout,
      /\| policy = true[\s\S]*the client edits edited\.txt[\s\S]*\| policy = false/,
    );
    assert.equal(await readFile(file, "utf8"), "policy = false\n");
  });

  it("shows two servers that differ only in the order of their keys as different", async () => {
    const make = (name, order) =>
      server(
        name,
        `rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const text = message.method === "initialize"
    ? '{"protocolVersion":"2025-11-25","capabilities":{}}'
    : ${JSON.stringify(order)};
  process.stdout.write('{"jsonrpc":"2.0","id":' + message.id + ',"result":' + text + '}\\n');
});`,
      );
    const a = await run(await make("order-a", '{"x":1,"y":2}'), { requests: [{ method: "m" }] });
    const b = await run(await make("order-b", '{"y":2,"x":1}'), { requests: [{ method: "m" }] });
    assert.deepEqual([a.problems, b.problems], [[], []]);
    assert.notEqual(a.stdout, b.stdout);
  });

  it("is the same transcript each time for a server that answers the same", async () => {
    const script = await server("same", ECHO);
    const dialogue = { requests: [{ method: "tools/list" }, { method: "ping" }] };
    const [a, b] = [await run(script, dialogue), await run(script, dialogue)];
    assert.equal(a.stdout, b.stdout);
  });
});
