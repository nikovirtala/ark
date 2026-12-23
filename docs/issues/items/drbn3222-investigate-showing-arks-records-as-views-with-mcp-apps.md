# Investigate showing ark's records as views with MCP Apps

## Goal
Find out whether ark's MCP server should show interactive views in the conversation with [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview), and which view would be worth building first. The result is a recommendation with evidence, and a design only if it says yes.

It waits for two things: the single package ([#160](https://github.com/nikovirtala/ark/pull/160)), so that there is one server and one set of views, and what kiro-remote learns from its own first view ([kiro-remote#52](https://github.com/nikovirtala/kiro-remote/pull/52)).

## Notes
**What it is.** A tool names an HTML page (a `ui://` resource), and the host shows it in a sandboxed iframe in the conversation when the tool is called. The page can call tools of the same server through the host, and can put a message in the conversation. It has been an official MCP extension since January 2026. A client without it treats the tool as an ordinary one.

**Ideas, none of them decided**

1. **Read a record and accept it.** A decision rendered with its status, its links and what it supersedes. It picks up the October idea of approving an ADR from a page. The button need not write the accept: with `accept_requires_human = "review"` ([ADR-0020](../../adr/decisions/yv3sfp9m-let-a-code-owners-pull-request-approval-stand-for-a-humans.md)) the approval that counts is the code owner's on the pull request, so the view could open that pull request.
2. **Triage the backlog.** Go through ready issues, pick some, and hand their ids to the conversation, for plan-work to plan from.
3. **Follow the loop.** Walk the links from a decision to its issues, pull requests and what came back ([#159](https://github.com/nikovirtala/ark/pull/159)). It crosses kinds, so it builds on the shared reads of #160.
4. **The index as a view.** Status and numbers folded from the log when it is opened, where the committed `index.md` conflicts between branches ([ADR-0010](../../adr/decisions/btjpf9g1-keep-generated-indexes-committed-and-fresh-in-every-commit.md), and the hosted server's open points in #160). ark v1 planned the same as an artifact page ([docs/00-ark-v1.md](../../00-ark-v1.md)).

**What is known**

- **A click proves nothing to the server.** A tool can be marked for views only, but it is the host that keeps the model from calling it, and the server sees an ordinary call. So a view is no way around [ADR-0013](../../adr/decisions/htb7aax6-gate-agents-deciding-and-rescoping-behind-mcp-can-decide.md), and an accept from a button is no better attributed than one from an agent. Idea 1 through the pull request avoids the question.
- **It doesn't need the hosted server.** Claude Desktop runs apps from local stdio servers. Claude on the web and on a phone needs the hosted one.
- **Kiro is not on the client list** (October 2026 copy). Views are for people in Claude and similar hosts; the text results must stay complete for agents.
- **The model may see what the view gets.** The specification says `structuredContent` stays out of the model's context, but kiro-remote found that claude.ai shows the model exactly that ([docs/mcp.md](https://github.com/nikovirtala/kiro-remote/blob/main/docs/mcp.md), "Tasks"). Large data belongs in calls that the view makes itself.
- **Listing depends on the client.** Tools with views should be listed only for clients that declare the extension. On the 2025 protocol, a server built per HTTP request can't see that when it lists its tools. This matters for the hosted server.
- **Record text is untrusted in a view too.** It must be shown as text, and a message that a view puts in the conversation counts as the person's, so it should carry ids and not record text ([ADR-0027](../../adr/decisions/teyqf2j9-trust-an-issues-text-once-a-person-accepts-the-change-that.md)).
- **The SDK is close.** adr and issues are on the v2 MCP SDK since [ADR-0032](../../adr/decisions/afxyze6v-serve-adrs-and-issues-skills-through-the-mcp-skills.md). `@modelcontextprotocol/ext-apps` 2.2.0 works with it, and a bundled page with only its connection is 225 KB (60 KB compressed).
- **The draft specification adds** a way for the person to open a view from the host's own menu (`entrypoints`), and state that a view keeps between visits. Neither is in the stable version.

**Questions to answer**

1. Which of the four does a view do better than the text answer, GitHub's own pages, or an artifact page? "None" is a fine answer.
2. Does idea 1 save anything over opening the pull request from a link in the text?
3. Does a kind declare its view next to its verbs (#160), or does the server have one view for every kind?
4. What did kiro-remote's first view show about approval prompts, polling, reopened conversations and the model's context?

**Links**

- [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview), [specification 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), [draft](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx), [patterns](https://github.com/modelcontextprotocol/ext-apps/blob/main/docs/patterns.md), [examples](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples)
- [Client support matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- Claude: [getting started](https://claude.com/docs/connectors/building/mcp-apps/getting-started), [troubleshooting](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting)

## Done when
- Each of the four ideas has a verdict, with what it was compared to.
- The questions above are answered, or dropped with a reason.
- A comment here holds the recommendation. If it is to build a view, a design document for the first one is open as a pull request; if not, this issue is closed with the reason.
