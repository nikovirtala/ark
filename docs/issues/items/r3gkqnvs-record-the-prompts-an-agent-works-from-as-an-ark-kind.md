# Record the prompts an agent works from, as an ark kind

## Problem
The prompt is the most consequential input to a change an agent makes, and the least recorded. A prompt sent to a Kiro cloud session lives in the sender's chat and in kiro-remote, where each one is a `QPROMPT#` row with a 7-day TTL (kiro-remote ADR j1mv4n4a). The follow-up prompts sent after a review, which say most clearly what the first prompt missed, disappear the same way. A week after a change merges, nobody can read what the agent was asked to do, so nobody can learn which prompts needed fixing and why.

Decisions and issues are already records in the repository; the request that produced the code is not.

## Proposal
A `prompt` kind, written into the repository by the agent that receives the work, in the same pull request as the change:

- The prompt the agent was given is recorded verbatim, as an immutable body with its hash, the way an accepted decision's body is.
- Follow-up prompts in the same session (review fixes) are appended to the same record as events, so one record holds the request and every correction to it.
- The record links to what it is about: the issues it implements or closes, and the pull request it produced. Its state is a fold over its events, like every ark kind.

Because the record ships and merges with the change, it outlives any session store, and it doesn't matter who sent the prompt or through which harness. Over time the records allow a learning loop: follow-ups per prompt, what the follow-ups have in common, and which kinds of prompt needed none. What they have in common belongs in the prompt-writing skills, and in ark's planned lessons member.

To settle in a design document before building:

1. **Faithfulness.** The agent must record the prompt word for word, not a summary. Can the sender's side check it? kiro-remote knows what it delivered and could publish each prompt's hash on its change feed, for a contract test against the recorded hash.
2. **Instructing the agent.** A skill and an AGENTS.md pointer, like adr's and issues', installed as files while the harnesses that matter can't load served skills (?106).
3. **Public repositories.** Recorded prompts become public with the repository. What must never go into a record, and how does the agent keep it out?
4. **What counts.** Which prompts get a record: those that start a change or correct it after review, not status checks. How does a receiving agent tell them apart?
5. **The shape.** Body and events, or events only; what the folded state is (open, merged, abandoned); and how a record refers to a session in another system without depending on it.

## Alternatives
- **Keep prompts in kiro-remote longer, or forever:** one harness only, and the record still sits outside the repository the change landed in. kiro-remote should publish what it delivers (ADR 9t6n5jc6's rule), not become the archive.
- **The sender records the prompt:** the sender knows what it meant to send, not what the agent received, and every sender (chat, a scheduler, a person) would need the same tooling.

## Done when
- A design document under docs/ answers the five questions above, names the prior art it builds on, and is reviewed.
- The decisions it makes are recorded as ADRs and accepted.
- The implementation work is planned as issues that this one parents.
