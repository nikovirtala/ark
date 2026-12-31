/**
 * Test-only: the refusals of `adr mcp` and `issues mcp` (scripts/parity/cases-refusals.mjs) as
 * steps, run against `ark mcp` and against the kind's own server on identical copies of one
 * repository. The two must answer every step the same, to the character, and the answer must be
 * the one the step expects: a call that was refused is refused with the rule or the reason that
 * the step names.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { type Fixture, suiteRepo } from "./ark-fixture.js";
import { connectKind } from "./ark-kind-servers.js";
import { type Connection, connect, copyRepo, type Repo } from "./ark-mcp.js";
import { answer, settle } from "./ark-observe.js";

export type Expect = "ok" | "refused" | "error" | "rpc-error";

export type Step =
  | {
      readonly call: string;
      readonly args: Record<string, unknown>;
      readonly expect: Expect;
      /** Text the answer must hold: the rule of a refusal, or the reason a tool isn't listed. */
      readonly says?: string;
    }
  /** Replaces a file (a config) while the servers run. */
  | { readonly write: string; readonly content: string };

/** What a client got from a call. */
export type Outcome = Awaited<ReturnType<typeof answer>>;

/** The class of an answer, as the parity cases name them. */
export function classify(o: Outcome): Expect {
  if ("rpcError" in o) return "rpc-error";
  if (o.isError) return "error";
  const refused = (o.document as { ok?: unknown } | null)?.ok === false;
  return refused ? "refused" : "ok";
}

/** Runs `steps` on `c`; one outcome for each call, `null` for a write of a file. */
export async function runSteps(
  repo: Repo,
  c: Connection,
  steps: readonly Step[],
): Promise<(Outcome | null)[]> {
  const out: (Outcome | null)[] = [];
  for (const step of steps) {
    if ("write" in step) {
      await writeFile(join(repo.root, step.write), step.content);
      out.push(null);
    } else {
      out.push(await answer(c.client, step.call, step.args));
    }
  }
  return out;
}

/** What `refusalParity` takes. */
export interface ParityCase {
  readonly kind: "adr" | "issues";
  /** `ARK_AGENT` and `ARK_ON_BEHALF_OF` of both servers. */
  readonly env: NodeJS.ProcessEnv;
  readonly steps: readonly Step[];
  /** Changes both copies before the servers start: the config, usually. */
  readonly prepare?: (repo: Repo) => Promise<void>;
  /** The names of the tools that `ark mcp` lists, besides the kind's own (nothing else expected). */
  readonly tools?: (names: readonly string[]) => void;
}

/**
 * Starts `ark mcp` on one copy of `base` and the kind's own server on another, runs the steps on
 * both, and checks that every answer is the same and is the one that its step expects.
 */
export async function refusalParity(base: Repo, c: ParityCase): Promise<Outcome[]> {
  const [a, b] = [await copyRepo(base), await copyRepo(base)];
  try {
    await c.prepare?.(a);
    await c.prepare?.(b);
    const ark = await connect(a, { env: c.env });
    const own = await connectKind(c.kind, b, { env: c.env });
    try {
      if (c.tools !== undefined) {
        c.tools((await ark.client.listTools()).tools.map((t) => t.name));
      }
      const fromArk = await runSteps(a, ark, c.steps);
      const fromOwn = await runSteps(b, own, c.steps);
      const calls: Outcome[] = [];
      c.steps.forEach((step, i) => {
        const x = fromArk[i];
        const y = fromOwn[i];
        if ("write" in step || x === null || x === undefined || y === null || y === undefined)
          return;
        const where = `${step.call} ${JSON.stringify(step.args)}`;
        expect(classify(x), `ark mcp: ${where}: ${JSON.stringify(x).slice(0, 300)}`).toBe(
          step.expect,
        );
        if (step.says !== undefined) expect(JSON.stringify(x), where).toContain(step.says);
        // The one difference: a message that tells the user to restart names the server's own command.
        const restarts = JSON.stringify(x).includes("restart ");
        if (restarts) {
          expect(JSON.stringify(x), where).toContain("restart ark mcp");
          expect(JSON.stringify(y), where).toContain(`restart ${c.kind} mcp`);
        }
        expect(
          settle(x).replaceAll("restart ark mcp", `restart ${c.kind} mcp`),
          `${c.kind} mcp and ark mcp differ for ${where}`,
        ).toBe(settle(y));
        calls.push(x);
      });
      expect(ark.stderr(), "startup warnings").toBe(own.stderr());
      return calls;
    } finally {
      await ark.close();
      await own.close();
    }
  } finally {
    await a.dispose();
    await b.dispose();
  }
}

export { type Fixture, suiteRepo };
