// A client for the runner's dialogue steps: it starts a side's `<tool> mcp`, speaks MCP to it over
// the child's stdin and stdout, and returns what the server did as a text that the runner compares
// like the output of any other command.
//
// It is written on Node's own modules, and not with the MCP client that the workspace has (the
// 1.x SDK, a dev dependency of ledger's tests), for three reasons. The root of the workspace has no
// dependency on an SDK, and this task adds none. An SDK client parses what it reads and builds what
// it sends, so it would hide what the comparison is for: the order of keys, a line on stdout that
// isn't a message, an answer that is missing a field its schema makes optional, a client that
// sends a name the SDK would refuse. And the protocol over stdio is one JSON message per line, which
// is less code than the glue that would make an SDK client send a malformed request on purpose.
//
// A dialogue is plain data (see `dialogueOf` in cases-mcp.mjs for how cases build them):
//
//   title            what it is, for reports
//   protocolVersion  what `initialize` offers (default: the newest the SDK supports)
//   client           clientInfo of `initialize`: { name, version }, or `null` to leave it out
//   initialize       false: send no `initialize` and no `initialized` (default true)
//   initializeExpect what the answer to `initialize` must be (default "result")
//   requests         in order, each sent after the answer to the one before:
//                      { method, params?, expect?, says? }   a request; `expect` says what the answer
//                                                     must be, and `says` a text it must contain
//                                                     (the rule of a refusal, the reason of an error)
//                      { notify, params? }            a notification (nothing to wait for)
//                      { replace, from, to }          change a file of the repository (a log's
//                                                     config) before the next message
//                      { write, text }                put a file in the repository
//                    `params` may take a value from an answer already received, or from a step
//                    that kept its output: `ref("this", "3.result.structuredContent.decision.id")`
//                    (refs.mjs)
//   expectExit       the server may end before the last answer (a refusal at start): not a failure
//   timeoutMs        the whole dialogue (default 60 s); one answer may take a third of it
//
// `expect` is one of: "ok" (a result, no isError, and no `ok: false` in the document), "refused"
// (a result with `ok: false` in its document, no isError), "error" (a result with isError),
// "rpc-error" (a JSON-RPC error), "result" (any result). A case that expects what doesn't happen
// fails on both sides, so a case can't go on passing after it stopped testing what it names.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveRefs } from "./refs.mjs";

/** The newest protocol revision that the server's SDK supports (ledger's pinned SDK says so). */
export const PROTOCOL_LATEST = "2025-11-25";
/** The one before it, which clients still send. */
export const PROTOCOL_PREVIOUS = "2025-06-18";
/**
 * The revision that has no handshake: each request says what it speaks and who the client is in its
 * `_meta`, and `server/discover` tells what the server is (ADR-0032: one factory answers both eras).
 */
export const PROTOCOL_STATELESS = "2026-07-28";

const DEFAULT_TIMEOUT_MS = 60_000;
/** How long the server has to end once the client has closed its input. */
const EXIT_GRACE_MS = 10_000;

// ---- showing JSON the way the server wrote it --------------------------------------------------

/**
 * A JSON text as lines, with the keys in the order of the text (an object in JavaScript would
 * move keys that look like numbers, and merge a key that appears twice). Strings that hold
 * newlines are shown line by line (`| line`), which loses nothing and lets a diff point at the
 * line of a text that changed. Throws on text that isn't JSON.
 */
export function showJson(text) {
  let at = 0;
  const fail = (why) => {
    throw new SyntaxError(`${why} at ${at}`);
  };
  const blank = () => {
    while (at < text.length && " \t\r\n".includes(text[at])) at++;
  };
  const string = () => {
    const start = at++;
    while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    if (at >= text.length) fail("unterminated string");
    at++;
    return JSON.parse(text.slice(start, at));
  };
  function value() {
    blank();
    const c = text[at];
    if (c === "{") {
      at++;
      const entries = [];
      blank();
      if (text[at] === "}") {
        at++;
        return { object: entries };
      }
      for (;;) {
        blank();
        if (text[at] !== '"') fail("expected a key");
        const key = string();
        blank();
        if (text[at++] !== ":") fail("expected :");
        entries.push([key, value()]);
        blank();
        if (text[at] === ",") at++;
        else if (text[at] === "}") {
          at++;
          return { object: entries };
        } else fail("expected , or }");
      }
    }
    if (c === "[") {
      at++;
      const items = [];
      blank();
      if (text[at] === "]") {
        at++;
        return { array: items };
      }
      for (;;) {
        items.push(value());
        blank();
        if (text[at] === ",") at++;
        else if (text[at] === "]") {
          at++;
          return { array: items };
        } else fail("expected , or ]");
      }
    }
    if (c === '"') return { string: string() };
    const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)/.exec(text.slice(at));
    if (m === null) fail("expected a value");
    at += m[0].length;
    return { scalar: m[0] };
  }
  const root = value();
  blank();
  if (at !== text.length) fail("text after the value");

  const out = [];
  const lines = (node, pad, prefix) => {
    if (node.object !== undefined) {
      if (node.object.length === 0) return out.push(`${pad}${prefix}{}`);
      out.push(`${pad}${prefix}{`);
      for (const [key, child] of node.object) lines(child, `${pad}  `, `${JSON.stringify(key)}: `);
      return out.push(`${pad}}`);
    }
    if (node.array !== undefined) {
      if (node.array.length === 0) return out.push(`${pad}${prefix}[]`);
      out.push(`${pad}${prefix}[`);
      for (const child of node.array) lines(child, `${pad}  `, "");
      return out.push(`${pad}]`);
    }
    if (node.string !== undefined && /[\n\r]/.test(node.string)) {
      out.push(`${pad}${prefix}"""`);
      for (const l of node.string.split("\n")) out.push(`${pad}| ${l.replaceAll("\r", "\\r")}`);
      return out.push(`${pad}"""`);
    }
    return out.push(
      `${pad}${prefix}${node.string !== undefined ? JSON.stringify(node.string) : node.scalar}`,
    );
  };
  lines(root, "", "");
  return out.join("\n");
}

// ---- the dialogue --------------------------------------------------------------------------------

const isMessage = (m) =>
  m !== null && typeof m === "object" && !Array.isArray(m) && m.jsonrpc === "2.0";

/** Whether an answer is what `expect` asked for; the reason when it isn't, else null. */
export function expectationFailure(expect, answer, says) {
  const failure = kindFailure(expect, answer);
  const said =
    says === undefined || JSON.stringify(answer).includes(JSON.stringify(says).slice(1, -1));
  if (failure === null && said) return null;
  return `${failure ?? describeExpected(expect)}${says === undefined ? "" : ` that says ${JSON.stringify(says)}`}`;
}

/** What each `expect` asks for, in words. */
function describeExpected(expect) {
  return kindFailure(expect, {}) ?? "an answer";
}

function kindFailure(expect, answer) {
  if (expect === undefined) return null;
  const hasResult = Object.hasOwn(answer, "result");
  const result = hasResult ? answer.result : undefined;
  const document = result?.structuredContent;
  const refusedByLog = document !== null && typeof document === "object" && document.ok === false;
  switch (expect) {
    case "rpc-error":
      return Object.hasOwn(answer, "error") ? null : "an error response";
    case "result":
      return hasResult ? null : "a result";
    case "ok":
      return hasResult && result?.isError !== true && !refusedByLog
        ? null
        : "a result that succeeded";
    case "refused":
      return hasResult && result?.isError !== true && refusedByLog
        ? null
        : "a result whose document says ok: false";
    case "error":
      return hasResult && result?.isError === true ? null : "a result with isError";
    default:
      throw new Error(`unknown expectation ${JSON.stringify(expect)}`);
  }
}

/** What an answer was, in a few words, for the report of an answer that wasn't expected. */
export function describeAnswer(answer) {
  if (Object.hasOwn(answer, "error")) {
    return `an error ${answer.error?.code}: ${String(answer.error?.message).slice(0, 160)}`;
  }
  const result = answer.result;
  const text = (result?.content ?? []).find((c) => c.type === "text")?.text;
  const first =
    typeof text === "string" ? text.split("\n").find((l) => l.trim() !== "") : undefined;
  const flags = [
    result?.isError === true ? "isError" : null,
    result?.structuredContent?.ok === false ? "ok: false" : null,
  ].filter((f) => f !== null);
  const findings = (result?.structuredContent?.findings ?? [])
    .filter((f) => f?.severity === "error")
    .map((f) => `${f.rule}: ${String(f.message).slice(0, 120)}`);
  return `a result${flags.length === 0 ? "" : ` with ${flags.join(", ")}`}${first === undefined ? "" : `: ${first.slice(0, 160)}`}${findings.length === 0 ? "" : ` (${findings.join("; ")})`}`;
}

/** What `initialize` sends. */
function initializeOf(dialogue) {
  const params = {
    protocolVersion: dialogue.protocolVersion ?? PROTOCOL_LATEST,
    capabilities: {},
  };
  if (dialogue.client !== null) {
    params.clientInfo = dialogue.client ?? { name: "parity", version: "1" };
  }
  return { jsonrpc: "2.0", id: 1, method: "initialize", params };
}

/** The `_meta` that every request of the stateless revision carries. */
function statelessMeta(dialogue) {
  return {
    "io.modelcontextprotocol/protocolVersion": PROTOCOL_STATELESS,
    ...(dialogue.client === null
      ? {}
      : {
          "io.modelcontextprotocol/clientInfo": dialogue.client ?? { name: "parity", version: "1" },
        }),
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

/** The messages the client sends, in order, with the id of each request. */
export function messagesOf(dialogue) {
  const out = [];
  let id = 0;
  const stateless = dialogue.protocolVersion === PROTOCOL_STATELESS;
  if (stateless) {
    id++;
    out.push({
      message: {
        jsonrpc: "2.0",
        id,
        method: "server/discover",
        params: { _meta: statelessMeta(dialogue) },
      },
      expect: "result",
    });
  } else if (dialogue.initialize !== false) {
    id++;
    out.push({ message: initializeOf(dialogue), expect: dialogue.initializeExpect ?? "result" });
    out.push({ message: { jsonrpc: "2.0", method: "notifications/initialized" } });
  }
  for (const r of dialogue.requests ?? []) {
    if (r.replace !== undefined || r.write !== undefined) {
      out.push({ edit: r });
      continue;
    }
    if (r.notify !== undefined) {
      out.push({
        message: {
          jsonrpc: "2.0",
          method: r.notify,
          ...(r.params === undefined ? {} : { params: r.params }),
        },
      });
      continue;
    }
    id++;
    const params = stateless ? { ...r.params, _meta: statelessMeta(dialogue) } : r.params;
    out.push({
      message: {
        jsonrpc: "2.0",
        id,
        method: r.method,
        ...(params === undefined ? {} : { params }),
      },
      expect: r.expect,
      says: r.says,
    });
  }
  return out;
}

/**
 * Runs the dialogue against `command args` and returns what `runProcess` returns (`code`,
 * `signal`, `timedOut`, `stdout`, `stderr`), where `stdout` is the transcript, plus `problems`:
 * what the dialogue noticed that no comparison would (a server that died, that never answered,
 * that printed something that isn't a message, an answer other than the one expected).
 */
export function runDialogue(command, args, { cwd, env, dialogue, timeoutMs, kept = new Map() }) {
  const total = Math.min(dialogue.timeoutMs ?? DEFAULT_TIMEOUT_MS, timeoutMs ?? Infinity);
  const sends = messagesOf(dialogue);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const transcript = [];
    const problems = [];
    const err = [];
    let buffered = "";
    let timedOut = false;
    let closed = false;
    let next = 0;
    let waiting = null;
    let finished = false;

    const say = (line) => transcript.push(line);
    const problem = (text) => problems.push(text);
    const kill = () => child.kill("SIGKILL");
    const deadline = setTimeout(() => {
      timedOut = true;
      kill();
    }, total);

    child.on("error", (e) => {
      clearTimeout(deadline);
      reject(e);
    });
    child.stderr.on("data", (d) => err.push(d));
    child.stdin.on("error", () => {});

    // The answers so far, by the id of their request: what later requests and later steps can use.
    const answers = {};
    const edit = (e) => {
      const path = join(cwd, e.replace ?? e.write);
      if (e.write !== undefined) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, e.text);
        say(`=== the client writes ${e.write}`);
        return;
      }
      const text = readFileSync(path, "utf8");
      if (!text.includes(e.from))
        throw new Error(`${e.replace} has no ${JSON.stringify(e.from)} to change`);
      writeFileSync(
        path,
        text.replace(e.from, () => e.to),
      );
      say(
        `=== the client edits ${e.replace}: ${JSON.stringify(e.from)} becomes ${JSON.stringify(e.to)}`,
      );
    };
    const send = ({ message: given, expect, says, edit: change }) => {
      if (change !== undefined) return edit(change);
      const message = resolveRefs(given, new Map([...kept, ["this", answers]]));
      const text = JSON.stringify(message);
      say(
        `>>> ${message.id === undefined ? "notification" : "request"} ${message.method}${message.id === undefined ? "" : ` (id ${message.id})`}\n${showJson(text)}`,
      );
      child.stdin.write(`${text}\n`);
      if (message.id !== undefined) {
        waiting = { id: message.id, method: message.method, params: message.params, expect, says };
      }
    };
    const advance = () => {
      while (next < sends.length && waiting === null && !closed) {
        try {
          send(sends[next++]);
        } catch (e) {
          kill();
          reject(e);
          return;
        }
      }
      if (next >= sends.length && waiting === null && !finished) {
        finished = true;
        say("=== the client closes its input");
        child.stdin.end();
        const grace = setTimeout(() => {
          problem(`the server did not end within ${EXIT_GRACE_MS / 1000} s of its input closing`);
          kill();
        }, EXIT_GRACE_MS);
        child.on("close", () => clearTimeout(grace));
      }
    };

    const line = (raw) => {
      if (raw.trim() === "") {
        problem("an empty line on stdout, which is not a message");
        say("<<< an empty line, not a message");
        return;
      }
      let message;
      let shown;
      try {
        message = JSON.parse(raw);
        shown = showJson(raw);
      } catch {
        problem(`stdout holds something that isn't JSON: ${raw.slice(0, 200)}`);
        say(`<<< not JSON: ${JSON.stringify(raw)}`);
        return;
      }
      if (!isMessage(message)) {
        problem(`stdout holds JSON that isn't a JSON-RPC 2.0 message: ${raw.slice(0, 200)}`);
        say(`<<< not a message:\n${shown}`);
        return;
      }
      const isAnswer = message.id !== undefined && message.method === undefined;
      if (isAnswer && waiting !== null && message.id === waiting.id) {
        const kind = Object.hasOwn(message, "error") ? "error" : "response";
        say(`<<< ${kind} to ${waiting.method} (id ${message.id})\n${shown}`);
        const why = expectationFailure(waiting.expect, message, waiting.says);
        if (why !== null) {
          const what = waiting.params?.name ?? waiting.params?.uri;
          problem(
            `${waiting.method}${what === undefined ? "" : ` ${what}`} (id ${message.id}) should have answered with ${why}, and answered with ${describeAnswer(message)}`,
          );
        }
        answers[message.id] = message;
        waiting = null;
        advance();
        return;
      }
      say(
        `<<< ${isAnswer ? "an answer nobody asked for" : message.id === undefined ? "notification" : "request"}${message.method === undefined ? "" : ` ${message.method}`}\n${shown}`,
      );
      if (isAnswer)
        problem(`an answer with id ${JSON.stringify(message.id)} that no request is waiting for`);
    };

    child.stdout.on("data", (d) => {
      buffered += d.toString("utf8");
      for (let i = buffered.indexOf("\n"); i >= 0; i = buffered.indexOf("\n")) {
        const raw = buffered.slice(0, i);
        buffered = buffered.slice(i + 1);
        line(raw);
      }
    });

    child.on("close", (code, signal) => {
      clearTimeout(deadline);
      closed = true;
      if (buffered !== "") {
        problem(`stdout ends with text that isn't a whole line: ${buffered.slice(0, 200)}`);
        say(`<<< unfinished line: ${JSON.stringify(buffered)}`);
      }
      if (waiting !== null) {
        const how = signal === null ? `exit ${code}` : `killed by ${signal}`;
        say(`=== no answer to ${waiting.method} (id ${waiting.id}): the server ended (${how})`);
        if (timedOut)
          problem(
            `the server did not answer ${waiting.method} (id ${waiting.id}) within ${total / 1000} s`,
          );
        else if (dialogue.expectExit !== true)
          problem(
            `the server ended (${how}) before it answered ${waiting.method} (id ${waiting.id})`,
          );
      } else if (next < sends.length) {
        say(`=== the server ended before the client sent ${sends.length - next} more message(s)`);
        if (dialogue.expectExit !== true && !timedOut)
          problem(
            `the server ended before the dialogue was over (${sends.length - next} messages not sent)`,
          );
      } else if (timedOut) {
        problem(`the server did not end within ${total / 1000} s`);
      }
      resolve({
        code,
        signal,
        timedOut,
        stdout: `${transcript.join("\n")}\n`,
        stderr: Buffer.concat(err).toString("utf8"),
        problems,
        answers,
      });
    });

    advance();
  });
}
