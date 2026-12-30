// The cases of the two MCP servers follow the servers: every tool, prompt, resource and resource
// template that a server with every policy open lists has a case, every optional argument of
// every tool is used by a call that succeeds, every tool has a call with invalid arguments, every
// policy has its combinations, and every reason that a server gives for a tool it doesn't list is
// covered. A new tool, a new option or a new reason with no case fails here.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { CASES } from "./cases.mjs";
import { COMBINATIONS, PEOPLE } from "./cases-refusals.mjs";
import { hermeticEnv } from "./env.mjs";
import { runDialogue } from "./mcp-client.mjs";
import { resolveSides } from "./sides.mjs";
import { WORKSPACE_ROOT } from "./workspace.mjs";

const execFileP = promisify(execFile);
const TOOLS = ["adr", "issues"];
/** The cases of cases-mcp.mjs and cases-refusals.mjs: those with a dialogue, and the command line ones beside them. */
const MCP = CASES.filter((c) => c.mcp !== undefined);

/** Every request of every dialogue of a tool's cases: { case, dialogue, request }. */
function requests(tool) {
  return MCP.filter((c) => c.tool === tool).flatMap((c) =>
    c.steps
      .filter((s) => s.mcp !== undefined)
      .flatMap((s) =>
        s.mcp.requests
          .filter((r) => r.method !== undefined)
          .map((request) => ({ case: c, step: s, request })),
      ),
  );
}
const calls = (tool) =>
  requests(tool)
    .filter((r) => r.request.method === "tools/call")
    .map((r) => ({ ...r, name: r.request.params.name, args: r.request.params.arguments ?? {} }));

let work;
let sides;
/** What each side's server lists with every policy open, by tool: { tools, prompts, resources, templates }. */
const listed = { baseline: {}, candidate: {} };

async function listing(side, tool, policy) {
  const repo = join(work, `${side.name}-${tool}-${policy}`);
  await mkdir(join(repo, `docs/${tool}`), { recursive: true });
  await mkdir(join(repo, "home"), { recursive: true });
  await writeFile(join(repo, "home", ".gitconfig"), "");
  await writeFile(
    join(repo, `docs/${tool}/${tool}.toml`),
    policy === "open"
      ? tool === "adr"
        ? "[policy]\nmcp_can_decide = true\naccept_requires_human = false\n"
        : "[policy]\nmcp_can_close = true\nclose_requires_human = false\n"
      : tool === "adr"
        ? "[policy]\nmcp_can_decide = false\n"
        : "[policy]\nmcp_can_close = false\n",
  );
  const env = hermeticEnv(join(repo, "home"));
  await execFileP("git", ["init", "-q", "-b", "main"], { cwd: repo, env });
  const [command, ...lead] = side.commands[tool];
  const d = {
    requests: [
      { method: "tools/list" },
      { method: "prompts/list" },
      { method: "resources/list" },
      { method: "resources/templates/list" },
      { method: "skills/list" },
    ],
  };
  const r = await runDialogue(command, [...lead, "mcp"], { cwd: repo, env, dialogue: d });
  assert.deepEqual(r.problems, [], r.stderr);
  const answers = r.answers;
  return {
    tools: answers[2].result.tools,
    prompts: answers[3].result.prompts,
    resources: answers[4].result.resources,
    templates: answers[5].result.resourceTemplates,
    skills: answers[6].result.skills,
    repo,
    env,
    side,
  };
}

before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-parity-cases-mcp-"));
  sides = await resolveSides();
  for (const key of ["baseline", "candidate"]) {
    for (const tool of TOOLS) listed[key][tool] = await listing(sides[key], tool, "open");
  }
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

describe("the cases follow what the servers list, every policy open", () => {
  for (const key of ["baseline", "candidate"]) {
    for (const tool of TOOLS) {
      it(`${tool} on the ${key} side: every tool is called`, () => {
        const called = new Set(calls(tool).map((c) => c.name));
        const missing = listed[key][tool].tools.map((t) => t.name).filter((n) => !called.has(n));
        assert.deepEqual(missing, [], `tools of ${tool} mcp with no case that calls them`);
      });

      it(`${tool} on the ${key} side: every prompt is got`, () => {
        const got = new Set(
          requests(tool)
            .filter((r) => r.request.method === "prompts/get")
            .map((r) => r.request.params.name),
        );
        const missing = listed[key][tool].prompts.map((p) => p.name).filter((n) => !got.has(n));
        assert.deepEqual(missing, [], `prompts of ${tool} mcp with no case`);
      });

      it(`${tool} on the ${key} side: every prompt argument is given in some case`, () => {
        const given = new Set(
          requests(tool)
            .filter((r) => r.request.method === "prompts/get")
            .flatMap((r) =>
              Object.keys(r.request.params.arguments ?? {}).map(
                (a) => `${r.request.params.name}.${a}`,
              ),
            ),
        );
        const missing = listed[key][tool].prompts
          .flatMap((p) => (p.arguments ?? []).map((a) => `${p.name}.${a.name}`))
          .filter((a) => !given.has(a));
        assert.deepEqual(missing, [], "prompt arguments no case gives");
      });

      it(`${tool} on the ${key} side: every resource and resource template is read`, () => {
        const uris = requests(tool)
          .filter((r) => r.request.method === "resources/read")
          .map((r) => r.request.params.uri);
        const missing = [
          ...listed[key][tool].resources.map((r) => r.uri).filter((u) => !uris.includes(u)),
          ...listed[key][tool].templates
            .map((t) => t.uriTemplate)
            .filter((t) => {
              // `adr://decision/{id}` is read as `adr://decision/<anything>`.
              const prefix = t.slice(0, t.indexOf("{"));
              return !uris.some((u) => u.startsWith(prefix) && !u.endsWith("/"));
            }),
        ];
        assert.deepEqual(missing, [], `resources of ${tool} mcp that no case reads`);
      });

      it(`${tool} on the ${key} side: every skill is listed and read`, () => {
        const uris = requests(tool)
          .filter((r) => ["resources/read", "skills/get"].includes(r.request.method))
          .map((r) => r.request.params.uri);
        for (const skill of listed[key][tool].skills) {
          assert.ok(uris.includes(skill.uri), `${skill.uri} is read by no case`);
        }
        assert.ok(
          requests(tool).some((r) => r.request.method === "skills/list"),
          "skills/list is asked by no case",
        );
      });
    }
  }
});

describe("every tool is called with each optional argument, and with invalid arguments", () => {
  for (const key of ["baseline", "candidate"]) {
    for (const tool of TOOLS) {
      it(`${tool} on the ${key} side`, () => {
        const missing = [];
        for (const t of listed[key][tool].tools) {
          const optional = Object.keys(t.inputSchema.properties ?? {}).filter(
            (p) => !(t.inputSchema.required ?? []).includes(p),
          );
          const mine = calls(tool).filter((c) => c.name === t.name);
          for (const p of optional) {
            if (!mine.some((c) => Object.hasOwn(c.args, p) && c.request.expect === "ok")) {
              missing.push(`${t.name}: no successful call with ${p}`);
            }
          }
          if (!mine.some((c) => c.request.expect === "ok"))
            missing.push(`${t.name}: no successful call`);
          if (
            !mine.some(
              (c) => c.request.expect === "error" && c.step.mcp.title === "invalid arguments",
            )
          ) {
            missing.push(`${t.name}: no call with invalid arguments`);
          }
        }
        assert.deepEqual(missing, []);
      });
    }
  }

  it("every call says what it expects, and every case is one run in text", () => {
    for (const c of MCP) {
      assert.equal(c.json, false, `${c.args.join(" ")}`);
      assert.equal(c.args[0], "mcp");
      for (const s of c.steps.filter((x) => x.mcp !== undefined)) {
        for (const r of s.mcp.requests.filter((x) => x.method === "tools/call")) {
          assert.ok(
            ["ok", "refused", "error", "rpc-error"].includes(r.expect),
            `${s.mcp.title}: ${r.params.name} has no expectation`,
          );
        }
      }
    }
  });

  it("every value that a step takes from another is kept by an earlier step of its case", () => {
    const refs = (value, out = []) => {
      if (value !== null && typeof value === "object") {
        if (typeof value.$from === "string") out.push(value.$from);
        else for (const v of Object.values(value)) refs(v, out);
      }
      return out;
    };
    for (const c of MCP) {
      const kept = new Set(["this"]);
      for (const s of c.steps) {
        for (const from of refs([s.args, s.env, s.mcp])) {
          assert.ok(kept.has(from), `${c.args.join(" ")}: "${from}" isn't kept before it is used`);
        }
        if (s.keep !== undefined) kept.add(s.keep);
      }
    }
  });
});

describe("the policies of adr.toml and issues.toml", () => {
  const read = (path) => readFile(join(WORKSPACE_ROOT, path), "utf8");
  /** The `[policy]` keys that a package's config reads. */
  const policyKeys = async (path) =>
    [
      ...(await read(path)).matchAll(/\b(?:bool|oneOf|str|num)\(policy, "policy", "([a-z_]+)"/g),
    ].map((m) => m[1]);
  /** auto_commit decides whether a write commits, and is read from the shared keys; it refuses nothing to an agent. */
  const WHERE = {
    adr: ["packages/ark/src/kinds/adr/config.ts", ["accept_requires_human", "mcp_can_decide"]],
    issues: ["packages/ark/src/kinds/issues/config.ts", ["close_requires_human", "mcp_can_close"]],
  };

  for (const tool of TOOLS) {
    const [path, expected] = WHERE[tool];

    it(`${tool}: the config reads no [policy] key that this list lacks (${path})`, async () => {
      const keys = (await policyKeys(path)).filter((k) => k !== "auto_commit");
      assert.deepEqual(
        [...keys].sort(),
        [...expected].sort(),
        `${path} reads another [policy] key: add its combinations to cases-refusals.mjs and name it here`,
      );
    });

    it(`${tool}: every combination of its keys has a case over MCP and on the command line, for an agent and a person`, () => {
      const [, keys] = WHERE[tool];
      const combos = COMBINATIONS[tool].filter(
        ([, policy]) => Object.keys(policy).length === keys.length,
      );
      assert.equal(combos.length, 4, "two keys, two values each");
      for (const [label] of combos) {
        for (const surface of ["mcp", "cli"]) {
          assert.ok(
            MCP.some(
              (c) =>
                c.mcp.title.startsWith(`${tool} ${surface}:`) &&
                c.mcp.title.includes(`under ${label}`),
            ),
            `${tool} ${surface} under ${label}`,
          );
        }
        for (const person of ["an agent", "a person", "an agent for nobody"]) {
          assert.ok(
            MCP.some(
              (c) =>
                c.mcp.title.startsWith(`${tool} cli:`) &&
                c.mcp.title.includes(`by ${person} under ${label}`),
            ),
            `${tool} cli by ${person} under ${label}`,
          );
        }
      }
      assert.ok(COMBINATIONS[tool][0][0] === "the defaults");
    });
  }

  it("each of the four keys is set to each value by some case, and to something that isn't one", () => {
    const text = JSON.stringify(MCP.map((c) => c.steps));
    for (const key of [
      "accept_requires_human",
      "mcp_can_decide",
      "close_requires_human",
      "mcp_can_close",
    ]) {
      for (const value of ["true", "false", '\\"yes\\"']) {
        assert.ok(text.includes(`${key} = ${value}`), `${key} = ${value}`);
      }
    }
  });

  it("the own-proposal rule is tried for the same person, another person, another agent of the same person, and every kind of ARK_ON_BEHALF_OF", () => {
    const titles = MCP.map((c) => c.mcp.title);
    const wanted = [
      "the same person and the same agent",
      "the same person, another agent",
      "another person",
      "an agent for nobody",
      "ARK_ON_BEHALF_OF blank",
      "ARK_ON_BEHALF_OF empty",
      "ARK_ON_BEHALF_OF unexpanded",
      "ARK_ON_BEHALF_OF not an address",
    ];
    assert.ok(
      wanted.every((w) => PEOPLE.some(([who]) => who.startsWith(w))),
      "the list of people",
    );
    for (const [who] of PEOPLE) {
      for (const decide of [false, true]) {
        assert.ok(
          titles.some((t) => t.includes(`and ${who}, with mcp_can_decide = ${decide}`)),
          `${who}, mcp_can_decide = ${decide}`,
        );
      }
    }
  });

  it("an accepted decision is rescoped over MCP and on the command line", () => {
    const rescopes = calls("adr").filter((c) => c.name === "adr_scope");
    assert.ok(
      rescopes.some((c) => c.request.expect === "refused" && /pairB/.test(JSON.stringify(c.args))),
    );
    assert.ok(
      rescopes.some((c) => c.request.expect === "ok" && /pairB/.test(JSON.stringify(c.args))),
    );
    assert.ok(
      MCP.some((c) =>
        c.steps.some((s) => s.tool === "adr" && s.args?.[0] === "scope" && /pairB/.test(s.args[1])),
      ),
    );
  });
});

describe("every reason that a server gives for a tool it doesn't list", () => {
  const source = (path) => readFile(join(WORKSPACE_ROOT, path), "utf8");

  /**
   * The code's own list. The reasons are made in the two servers' start-up code, which fills the
   * `unavailable` record of the server's spec (ledger answers a call of a name in it with
   * "<name> is not available: <reason>"); neither package exports its list, and the built files
   * have hashed names, so the list is read from the source: adr's `DECISION_TOOLS`
   * (packages/ark/src/kinds/adr/mcp/policy.ts) and, in issues, the keys of the record in
   * packages/ark/src/kinds/issues/mcp/server.ts (`issues_reopen` by name, `issues_close` by CLOSE_TOOL).
   */
  async function reasons() {
    const adrPolicy = await source("packages/ark/src/kinds/adr/mcp/policy.ts");
    const adrServer = await source("packages/ark/src/kinds/adr/mcp/server.ts");
    const issuesPolicy = await source("packages/ark/src/kinds/issues/mcp/policy.ts");
    const issuesServer = await source("packages/ark/src/kinds/issues/mcp/server.ts");
    const decisionTools = [
      ...adrPolicy.match(/DECISION_TOOLS = \[([^\]]*)\]/)[1].matchAll(/"([a-z_]+)"/g),
    ].map((m) => m[1]);
    const closeTool = /CLOSE_TOOL = "([a-z_]+)"/.exec(issuesPolicy)[1];
    const record = /const unavailable[^=]*= \{([\s\S]*?)\n {2}\};/.exec(issuesServer)[1];
    const named = [...record.matchAll(/^\s*([a-z_]+): [A-Z_]+,/gm)].map((m) => m[1]);
    const computed = [...record.matchAll(/\[([A-Z_]+)\]:/g)].map((m) => m[1]);
    assert.deepEqual(
      computed,
      ["CLOSE_TOOL"],
      "issues' server.ts makes a reason for another computed name",
    );
    return {
      adr: { names: decisionTools, mentions: adrServer.match(/^.*\bunavailable\b.*$/gm) },
      issues: {
        names: [...named, closeTool],
        mentions: issuesServer.match(/^.*\bunavailable\b.*$/gm),
      },
    };
  }

  it("are all in the places that this test reads", async () => {
    const r = await reasons();
    // Every line of the two servers that mentions the record: a new place that makes a reason (a
    // loop over other names, another record) is another line, and fails here until it is covered.
    assert.deepEqual(
      r.adr.mentions.map((l) => l.trim()),
      ["const unavailable: Record<string, string> = {};", "unavailable[name] =", "unavailable,"],
    );
    assert.deepEqual(
      r.issues.mentions.map((l) => l.trim()),
      ["const unavailable: Record<string, string> = {", "unavailable,"],
    );
    assert.deepEqual(r.adr.names.sort(), [
      "adr_accept",
      "adr_deprecate",
      "adr_reject",
      "adr_supersede",
    ]);
    assert.deepEqual(r.issues.names.sort(), ["issues_close", "issues_reopen"]);
  });

  for (const key of ["baseline", "candidate"]) {
    it(`each name is answered with its reason on the ${key} side, and not listed`, async () => {
      const r = await reasons();
      for (const tool of TOOLS) {
        // Every policy closed: the names the code says it makes reasons for are the ones not listed.
        const closed = await listing(sides[key], tool, "closed");
        const names = closed.tools.map((t) => t.name);
        for (const name of r[tool].names) assert.ok(!names.includes(name), `${name} is listed`);
        const [command, ...lead] = sides[key].commands[tool];
        const d = {
          requests: r[tool].names.map((name) => ({
            method: "tools/call",
            params: { name, arguments: {} },
            expect: "rpc-error",
          })),
        };
        const run = await runDialogue(command, [...lead, "mcp"], {
          cwd: closed.repo,
          env: closed.env,
          dialogue: d,
        });
        assert.deepEqual(run.problems, []);
        r[tool].names.forEach((name, i) => {
          assert.match(
            run.answers[i + 2].error.message,
            new RegExp(`^${name} is not available: (\\[policy\\]|reopening)`),
          );
        });
      }
    });
  }

  it("each name has a case that calls it, in a log with a config and in one without", async () => {
    const r = await reasons();
    for (const tool of TOOLS) {
      for (const name of r[tool].names) {
        const rejected = calls(tool).filter(
          (c) => c.name === name && c.request.expect === "rpc-error",
        );
        assert.ok(rejected.length > 0, `${name}: no case calls it unlisted`);
      }
      // The reason names the config file, or says there is none.
      const without = calls(tool).filter(
        (c) => c.request.expect === "rpc-error" && c.case.repos.includes("fixture-no-config"),
      );
      const withConfig = calls(tool).filter(
        (c) => c.request.expect === "rpc-error" && c.case.repos.includes("fixture"),
      );
      assert.ok(
        without.length > 0 && withConfig.length > 0,
        `${tool}: reasons with and without a config`,
      );
    }
    const unlisted = (tool, name, policy) =>
      MCP.some(
        (c) =>
          c.tool === tool &&
          c.steps.some(
            (s) =>
              s.mcp?.requests.some((q) => q.params?.name === name && q.expect === "rpc-error") &&
              (policy === undefined || JSON.stringify(c.steps).includes(policy)),
          ),
      );
    for (const name of ["adr_accept", "adr_reject", "adr_deprecate", "adr_supersede"]) {
      assert.ok(
        unlisted("adr", name, "mcp_can_decide = false"),
        `${name} with mcp_can_decide = false`,
      );
    }
    assert.ok(unlisted("issues", "issues_close", "mcp_can_close = false"));
    assert.ok(unlisted("issues", "issues_reopen", "close_requires_human = true"));
    assert.ok(unlisted("issues", "issues_reopen", "mcp_can_close = false"));
  });
});
