/**
 * Test-only: the combinations, answers and people of scripts/parity/cases-refusals.mjs, as data for
 * `refusalParity`. The comparison of ark-package/1.2 holds them for `adr mcp` and `issues mcp`
 * against 0.12.0; the tests of `src/mcp/refusals.*.test.ts` hold `ark mcp` to the same answers.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Fixture } from "./ark-fixture.js";
import { ADR_CONFIG, adrToml, ISSUES_CONFIG, issuesToml, type Repo } from "./ark-mcp.js";
import type { Expect, Step } from "./ark-refusals.js";

/** The policies of `adr.toml` that an agent can tell apart, with the label of each. */
export const ADR_COMBINATIONS: readonly (readonly [string, Parameters<typeof adrToml>[0]])[] = [
  ["the defaults", {}],
  ...[true, false].flatMap((accept) =>
    [false, true].map(
      (decide) =>
        [
          `accept_requires_human = ${accept}, mcp_can_decide = ${decide}`,
          { accept_requires_human: accept, mcp_can_decide: decide },
        ] as const,
    ),
  ),
];

/** The policies of `issues.toml` that an agent can tell apart. */
export const ISSUES_COMBINATIONS: readonly (readonly [string, Parameters<typeof issuesToml>[0]])[] =
  [
    ["the defaults", {}],
    ...[true, false].flatMap((close) =>
      [false, true].map(
        (human) =>
          [
            `mcp_can_close = ${close}, close_requires_human = ${human}`,
            { mcp_can_close: close, close_requires_human: human },
          ] as const,
      ),
    ),
  ];

/** Writes the config of one kind into a copy. */
export const withAdr = (p: Parameters<typeof adrToml>[0]) => (repo: Repo) =>
  writeFile(join(repo.root, ADR_CONFIG), adrToml(p));
export const withIssues = (p: Parameters<typeof issuesToml>[0]) => (repo: Repo) =>
  writeFile(join(repo.root, ISSUES_CONFIG), issuesToml(p));

/** What an agent's call gets under a combination of adr's policies. */
export function adrAnswers({
  accept_requires_human: accept = true,
  mcp_can_decide: decide = false,
}: Parameters<typeof adrToml>[0]) {
  const unlisted = "is not available: [policy] mcp_can_decide is false";
  return {
    accept: (!decide ? "rpc-error" : accept ? "refused" : "ok") as Expect,
    others: (!decide ? "rpc-error" : "ok") as Expect,
    // Writes the own-proposal rule and the scope rule judge: another person's proposal, an accepted decision.
    rescope: (decide ? "ok" : "refused") as Expect,
    acceptSays: !decide ? unlisted : accept ? "decision/agent-accepted" : undefined,
    othersSays: !decide ? unlisted : undefined,
    rescopeSays: decide ? undefined : "decision/mcp-cannot-decide",
    // `adr_update_draft` of a proposal of someone else's: refused unless deciding is allowed and the
    // proposal is still a proposal (accepting it first makes it something to refuse for another reason).
    update: (decide && accept ? "ok" : "refused") as Expect,
    updateSays: decide ? undefined : "decision/mcp-cannot-decide",
  };
}

/** The decision tools of one combination, in the order the comparison calls them. */
export function adrDecisionSteps(
  d: Fixture["decision"],
  policy: Parameters<typeof adrToml>[0],
): Step[] {
  const a = adrAnswers(policy);
  const call = (
    name: string,
    args: Record<string, unknown>,
    expect: Expect,
    says?: string,
  ): Step => ({ call: name, args, expect, ...(says === undefined ? {} : { says }) });
  return [
    call("adr_accept", { id: d.proposed }, a.accept, a.acceptSays),
    call("adr_reject", { id: d.replacer, reason: "No." }, a.others, a.othersSays),
    call("adr_deprecate", { id: d.v3, reason: "Old." }, a.others, a.othersSays),
    call("adr_supersede", { id: d.base, by: d.pairA }, a.others, a.othersSays),
    call("adr_withdraw", { id: d.merger, reason: "No." }, a.rescope, a.rescopeSays),
    call(
      "adr_update_draft",
      { id: d.proposed, sections: { context: "x" } },
      a.update,
      a.updateSays,
    ),
  ];
}

/** The scope tool of one combination: another person's proposals, accepted and deprecated decisions. */
export function adrScopeSteps(
  d: Fixture["decision"],
  policy: Parameters<typeof adrToml>[0],
): Step[] {
  const a = adrAnswers(policy);
  const call = (args: Record<string, unknown>, expect: Expect, says?: string): Step => ({
    call: "adr_scope",
    args,
    expect,
    ...(says === undefined ? {} : { says }),
  });
  return [
    call({ id: d.pairB, set: ["lib/**"] }, a.rescope, a.rescopeSays),
    call({ id: d.pairA, add: ["docs/**"] }, a.rescope, a.rescopeSays),
    call({ id: d.deprecated, set: ["src/**"] }, a.rescope, a.rescopeSays),
    call({ id: d.base, set: ["src/**"] }, a.rescope, a.rescopeSays),
    // A rejected decision can't be rescoped, whoever asks.
    call({ id: d.rejected, set: ["src/**"] }, "refused"),
    call({ id: d.proposed, set: ["src/**"] }, a.rescope, a.rescopeSays),
    call({ id: d.merger, remove: ["lib/**"] }, a.rescope, a.rescopeSays),
  ];
}

/** What an agent's close gets under a combination of issues' policies. */
export function issuesAnswers({
  mcp_can_close: close = true,
  close_requires_human: human = false,
}: Parameters<typeof issuesToml>[0]) {
  const unlisted = "is not available: [policy] mcp_can_close is false";
  return {
    close: (!close ? "rpc-error" : human ? "refused" : "ok") as Expect,
    closeSays: !close ? unlisted : human ? "issue/agent-closed" : undefined,
    withoutReason: (!close ? "rpc-error" : "refused") as Expect,
    withoutReasonSays: !close ? unlisted : "issue/agent-reason-required",
    // A blank reason fails the tool's own check before the log's rule sees it.
    blankReason: (!close ? "rpc-error" : "error") as Expect,
    blankReasonSays: !close ? unlisted : "--reason must not be empty",
  };
}

/** The close and reopen calls of one combination. */
export function issuesCloseSteps(
  i: Fixture["issue"],
  policy: Parameters<typeof issuesToml>[0],
): Step[] {
  const a = issuesAnswers(policy);
  const step = (
    name: string,
    args: Record<string, unknown>,
    expect: Expect,
    says?: string,
  ): Step => ({ call: name, args, expect, ...(says === undefined ? {} : { says }) });
  return [
    step("issues_close", { id: i.open, reason: "Every condition met." }, a.close, a.closeSays),
    step(
      "issues_close",
      { id: i.other, resolution: "wontfix", reason: "Not worth it." },
      a.close,
      a.closeSays,
    ),
    step("issues_close", { id: i.third }, a.withoutReason, a.withoutReasonSays),
    step("issues_close", { id: i.third, reason: "   " }, a.blankReason, a.blankReasonSays),
    step(
      "issues_reopen",
      { id: i.fourth, reason: "Again." },
      "rpc-error",
      "reopening is left to people",
    ),
    step("issues_comment", { id: i.fourth, text: "Why it should be reopened." }, "ok"),
  ];
}
