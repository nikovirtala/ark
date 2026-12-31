/**
 * Test-only: the own-proposal rule of adr's MCP policy (ADR-0013) for the people an agent can act
 * for, as `refusalParity` cases. See `src/mcp/refusals.adr-owner*.test.ts`.
 */
import { expect } from "vitest";
import type { Fixture } from "./ark-fixture.js";
import { connectKind } from "./ark-kind-servers.js";
import {
  ALICE,
  ALICE_OTHER_AGENT,
  BOB,
  connect,
  copyRepo,
  type Repo,
  structured,
} from "./ark-mcp.js";
import { withAdr } from "./ark-refusal-cases.js";
import { type Expect, refusalParity, type Step } from "./ark-refusals.js";

export const GIT_PERSON = "ledger-test@example.com";
const AGENT_ONLY = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: undefined };
const NOBODY = { ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined };
// A placeholder that nobody filled in, as a harness leaves it in an environment.
// biome-ignore lint/suspicious/noTemplateCurlyInString: that is the value
const UNEXPANDED = "${ARK_ON_BEHALF_OF}";

/** Who an agent acts for, in every way `ARK_ON_BEHALF_OF` can say it, and whose proposals that is. */
export const PEOPLE: readonly (readonly [
  string,
  NodeJS.ProcessEnv,
  "owner" | "other" | "invalid",
])[] = [
  ["the same person and the same agent", ALICE, "owner"],
  ["the same person, another agent", ALICE_OTHER_AGENT, "owner"],
  [
    "the same person, with capitals in the address",
    { ...ALICE, ARK_ON_BEHALF_OF: "Alice@Example.COM" },
    "owner",
  ],
  ["another person", BOB, "other"],
  ["an agent for nobody (the git identity)", AGENT_ONLY, "other"],
  ["no ARK_AGENT and no ARK_ON_BEHALF_OF", NOBODY, "other"],
  ["ARK_ON_BEHALF_OF blank", { ...ALICE, ARK_ON_BEHALF_OF: "   " }, "other"],
  ["ARK_ON_BEHALF_OF empty", { ...ALICE, ARK_ON_BEHALF_OF: "" }, "other"],
  ["ARK_ON_BEHALF_OF unexpanded", { ...ALICE, ARK_ON_BEHALF_OF: UNEXPANDED }, "other"],
  ["ARK_ON_BEHALF_OF not an address", { ...ALICE, ARK_ON_BEHALF_OF: "alice" }, "invalid"],
  [
    "ARK_ON_BEHALF_OF with two addresses",
    { ...ALICE, ARK_ON_BEHALF_OF: "a@example.com b@example.com" },
    "invalid",
  ],
  [
    "the git identity of the person who proposed",
    { ...ALICE, ARK_ON_BEHALF_OF: GIT_PERSON },
    "other",
  ],
];

/** A copy of the fixture in which Alice's agent has proposed two decisions for her, over ark mcp. */
export async function aliceProposals(fx: Fixture) {
  const repo = await copyRepo(fx.repo);
  const c = await connect(repo, { env: ALICE });
  const sections = { context: "c", decision: "d", scope: "s", consequences: "q" };
  const ids: string[] = [];
  for (const title of ["Use Rust", "Use Go"]) {
    const r = await c.client.callTool({ name: "adr_propose", arguments: { title, sections } });
    ids.push((structured(r).decision as { id: string }).id);
  }
  await c.close();
  const [one = "", two = ""] = ids;
  return { repo, one, two };
}

/** What each person does to Alice's proposals: scope and edit the first, withdraw the second. */
export function ownerSteps(one: string, two: string, answer: Expect, says?: string): Step[] {
  const also = says === undefined ? {} : { says };
  return [
    { call: "adr_scope", args: { id: one, set: ["lib/**"] }, expect: answer, ...also },
    {
      call: "adr_update_draft",
      args: { id: one, sections: { context: "Changed." } },
      expect: answer,
      ...also,
    },
    { call: "adr_withdraw", args: { id: two, reason: "No." }, expect: answer, ...also },
  ];
}

/** One person against Alice's proposals, with `mcp_can_decide` as `decide` says. */
export async function checkPerson(
  base: Repo,
  proposals: { one: string; two: string },
  decide: boolean,
  env: NodeJS.ProcessEnv,
  kind: "owner" | "other" | "invalid",
): Promise<void> {
  if (kind === "invalid") {
    // Neither server starts: the same address is refused, before anything is served.
    const copy = await copyRepo(base);
    try {
      const started = (c: { close(): Promise<void> }) => c.close().then(() => "started");
      const ark = await connect(copy, { env, transport: "memory" }).then(
        started,
        (e: Error) => e.message,
      );
      const own = await connectKind("adr", copy, { env }).then(started, (e: Error) => e.message);
      expect(ark).not.toBe("started");
      expect(ark).toBe(own);
    } finally {
      await copy.dispose();
    }
    return;
  }
  const allowed = kind === "owner" || decide;
  await refusalParity(base, {
    kind: "adr",
    env,
    prepare: withAdr({ accept_requires_human: true, mcp_can_decide: decide }),
    steps: ownerSteps(
      proposals.one,
      proposals.two,
      allowed ? "ok" : "refused",
      allowed ? undefined : "decision/mcp-cannot-decide",
    ),
  });
}
