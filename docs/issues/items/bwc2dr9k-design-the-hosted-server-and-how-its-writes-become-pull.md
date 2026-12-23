# Design the hosted server and how its writes become pull requests

## Problem
Two things keep a person from deciding away from a computer.

**The tools need a checkout.** ark's server runs next to a clone, with Node. In a chat on the web or a phone, a person can read a decision and talk it through with an agent, but the answer has to wait for a terminal: a design whose seven decisions are read and agreed on a phone still waits for seven `adr accept` commands on a computer.

**Agents open pull requests as the person.** With `accept_requires_human = "review"` ([ADR-0020](../../adr/decisions/yv3sfp9m-let-a-code-owners-pull-request-approval-stand-for-a-humans.md), to be built in ?63) the yes that counts is a code owner's approval, which a phone can give. But GitHub doesn't let the author of a pull request [approve it](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews). An agent that pushes with the person's credentials makes the person the author, so in a repository with one owner nobody can approve. The history doesn't show who proposed and who decided, either.

The single-package design ([#160](https://github.com/nikovirtala/ark/pull/160), a draft) makes ark's server something a host can mount, and leaves running it to a design of its own. No issue holds that work yet.

## Proposal
Write the hosted server's design, and settle in it how writes become pull requests, and whose they are. The three belong together: the hosted server is what reaches a phone, it has no checkout, so its writes must become pull requests, and those are only approvable when an agent's identity opens them.

What it should make possible, from start to end:

1. In a chat on a phone, a person asks for a decision and reads it, as text or as a view (drbn3222, opened in [#163](https://github.com/nikovirtala/ark/pull/163)).
2. They ask the agent to accept it. The server writes the accepted event to a branch, as the agent acting for the signed-in person, and opens a pull request under an identity of its own.
3. The person approves that pull request on GitHub. That approval is the yes. The decision takes effect when it merges.

**Already listed in #160,** under "What the hosted design must settle", and not repeated here: the branch a session works on, the order of writes, which version runs where, who the person is, committed indexes, and access.

**To settle as well:**

1. **Whose pull request.** A GitHub App of ark's own, one that each person or organization runs, or a machine account? What permissions does it need, and who is the author of its commits?
2. **What the approval rests on.** ADR-0020 holds only where branch protection requires a code owner's review. In a repository with one owner, the same rule blocks the pull requests that the owner opens. How do those merge?
3. **Accepting some, not all.** A design often brings several decisions in one pull request. How does a person accept five of seven from a phone?
4. **Pull requests from elsewhere.** Agents on a laptop and in cloud sessions push with the person's credentials today. Do they open pull requests through the server too, or get the identity another way?
5. **What the server must never do.** Approve, or merge on its own word. A tool call can't show that a person tapped a button (ADR-0013), so no path through the server may count as the approval.
6. **What an injected instruction could reach.** The server can write to repositories for the people who use it. What limits that, given that record text is untrusted until a person accepts it ([ADR-0027](../../adr/decisions/teyqf2j9-trust-an-issues-text-once-a-person-accepts-the-change-that.md))?

## Alternatives
- **Only ?63, without a server:** the shortest path, and worth doing first. It already works for pull requests that Kiro's GitHub App opens. But a chat without a checkout still can't write to a log, and pull requests opened as the person stay unapprovable by them.
- **Let a button in a view write the accept:** one tap, and no pull request to open. But the server can't tell it from an agent's call, so the accept would rest on an agent's word.
- **Have the server ask for a passkey before an accept:** it would show that a person was there. But the proof would be the server's own record rather than one the forge keeps and checks, and it adds a second way to approve beside code review.
- **Keep accepting on a computer:** nothing to build, and the strongest link between a person and an accept. But it makes the terminal the bottleneck for work that is otherwise done from anywhere.

## Done when
- #160 is accepted, so there is one package and a server that a host can mount.
- A design document under docs/ answers the six questions above and the six listed in #160, names the prior art it builds on (GitHub's own hosted MCP server and kiro-remote among them), and is reviewed.
- The decisions it makes are recorded as ADRs and accepted, including the resolver for the signed-in person that #160 asks for.
- The implementation work is planned as issues that this one parents.
