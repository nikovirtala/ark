/**
 * Test-only: one `ark mcp` of a policy, observed over real stdio and over the SDK's HTTP handler,
 * for the files of `src/mcp/transports.*.test.ts` (one policy each, so they run side by side).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { type Fixture, suiteRepo } from "./ark-fixture.js";
import {
  ADR_CONFIG,
  ARK_VERSION,
  adrToml,
  connect,
  copyRepo,
  ISSUES_CONFIG,
  issuesToml,
  type TransportName,
} from "./ark-mcp.js";
import { observeReads, observeWrites, settle } from "./ark-observe.js";

export interface Policy {
  readonly label: string;
  readonly adr: Parameters<typeof adrToml>[0];
  readonly issues: Parameters<typeof issuesToml>[0];
  readonly tools: number;
}

export const POLICIES: Readonly<Record<"on" | "decideOff" | "closeOff", Policy>> = {
  on: {
    label: "every policy on",
    adr: { accept_requires_human: false, mcp_can_decide: true },
    issues: { mcp_can_close: true, close_requires_human: false },
    tools: 32,
  },
  decideOff: {
    label: "mcp_can_decide off",
    adr: { accept_requires_human: true, mcp_can_decide: false },
    issues: { mcp_can_close: true, close_requires_human: false },
    tools: 28,
  },
  closeOff: {
    label: "mcp_can_decide and mcp_can_close off",
    adr: { accept_requires_human: true, mcp_can_decide: false },
    issues: { mcp_can_close: false, close_requires_human: false },
    tools: 27,
  },
};

/** The caller of every connection here: the same for both transports. */
export const CALLER = { ARK_AGENT: "caller-agent", ARK_ON_BEHALF_OF: "caller@example.com" };

/** Everything a client reads from `ark mcp` of `policy` over `transport`, on its own copy of `fx`. */
export async function observeOver(
  fx: Fixture,
  transport: TransportName,
  policy: Policy,
  bin?: string,
) {
  const repo = await copyRepo(fx.repo);
  try {
    await writeFile(join(repo.root, ADR_CONFIG), adrToml(policy.adr));
    await writeFile(join(repo.root, ISSUES_CONFIG), issuesToml(policy.issues));
    // A client with no usable name, so both transports record the caller's agent name.
    const c = await connect(repo, {
      transport,
      env: CALLER,
      clientName: "!!!",
      ...(bin === undefined ? {} : { bin }),
    });
    try {
      const reads = await observeReads(c.client, fx);
      const writes = await observeWrites(c.client, fx);
      return { reads, writes, stderr: c.stderr() };
    } finally {
      await c.close();
    }
  } finally {
    await repo.dispose();
  }
}

/** The parity of ARK-29 and ARK-30 for `policy`: stdio and HTTP give the same server and documents. */
export async function expectParity(fx: Fixture, policy: Policy, bin?: string) {
  const stdio = await observeOver(fx, "stdio", policy, bin);
  const http = await observeOver(fx, "http", policy, bin);
  const names = stdio.reads.tools.tools.map((t) => t.name);
  expect(names).toHaveLength(policy.tools);
  expect(http.reads.tools.tools.map((t) => t.name)).toEqual(names);
  expect(stdio.reads.server).toEqual({ name: "ark", version: ARK_VERSION });
  expect(http.reads.server).toEqual({ name: "ark", version: ARK_VERSION });
  // Each part of the server on its own, so a difference names itself.
  for (const key of Object.keys(stdio.reads) as (keyof typeof stdio.reads)[]) {
    expect(settle(http.reads[key]), key).toBe(settle(stdio.reads[key]));
  }
  expect(settle(http.writes)).toBe(settle(stdio.writes));
  expect(stdio.stderr).toBe(http.stderr);
  // The whole of it, byte for byte.
  expect(settle(http)).toBe(settle(stdio));
  return { stdio, http };
}

export { suiteRepo };
