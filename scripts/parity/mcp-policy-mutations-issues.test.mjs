// The same for issues' policies: close_requires_human, mcp_can_close, the reason that a close needs
// from an agent, and the tool that has no tool. Taken out of a copy of the build one at a time, the
// comparison with the unchanged build fails and its report names the refusal that is gone.
import { after, before, describe, it } from "node:test";
import { openSuite } from "./mcp-mutation-support.mjs";

let suite;
before(async () => {
  suite = await openSuite();
});
after(async () => {
  await suite.close();
});

describe("a check of issues' policies taken out", () => {
  const close = "options.closeRequiresHuman || !options.mcpCanClose";

  it("close_requires_human, in the log's rules: an agent's close is refused (issue/agent-closed)", async () => {
    await suite.found(
      (b) => b.change("issues", close, "!options.mcpCanClose"),
      [
        /^issues (mcp: close and reopen under mcp_can_close = true, close_requires_human = true|cli: close and reopen by an agent under mcp_can_close = true, close_requires_human = true)$/,
      ],
      [/issue\/agent-closed/, /close_requires_human = true needs a human/],
    );
  });

  it("mcp_can_close, in the log's rules: an agent's close is refused on the command line (issue/agent-closed)", async () => {
    await suite.found(
      (b) => b.change("issues", close, "options.closeRequiresHuman"),
      [
        /^issues cli: close and reopen by an agent under mcp_can_close = false, close_requires_human = false$/,
      ],
      [/issue\/agent-closed/, /mcp_can_close = false forbids agent closes/],
    );
  });

  it("mcp_can_close, where issues_close is listed", async () => {
    await suite.found(
      (b) => b.change("issues", "const listed = issues.mcpCanClose;", "const listed = true;"),
      [
        /^issues mcp: close and reopen under mcp_can_close = false, close_requires_human = (true|false)$/,
      ],
      [/issues_close/],
    );
  });

  it("verify reports a close by an agent once the policy forbids it", async () => {
    await suite.found(
      (b) => b.change("issues", close, "false"),
      ["issues verify: a close by an agent, then mcp_can_close is turned off"],
      [/issue\/agent-closed/, /mcp_can_close = false forbids agent closes/],
    );
  });

  it("the reason that an agent's close needs (issue/agent-reason-required)", async () => {
    await suite.found(
      (b) =>
        b.change(
          "issues",
          'if (blank(event.reason)) add("issue/agent-reason-required"',
          'if (false) add("issue/agent-reason-required"',
        ),
      [
        /^issues cli: close and reopen by an agent under mcp_can_close = true, close_requires_human = false$/,
      ],
      [/agent-reason-required|without a reason/],
    );
  });

  it("the reason that issues_reopen isn't a tool", async () => {
    await suite.found(
      (b) => b.change("issues", "issues_reopen: REOPEN_REASON,", ""),
      [/^issues mcp: issues_reopen, with and without issues\.toml/],
      [/reopening is left to people/],
    );
  });

  it("the reason that issues_close isn't listed", async () => {
    await suite.found(
      (b) =>
        b.change(
          "issues",
          "reason: listed ? null : `[policy] mcp_can_close is false in",
          "reason: null && `[policy] mcp_can_close is false in",
        ),
      [/^issues mcp: issues_close with mcp_can_close = false$/],
      [/is not available: \[policy\] mcp_can_close is false/],
    );
  });
});
