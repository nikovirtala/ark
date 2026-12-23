# Record the reviews a change goes through, as an ark kind

## Problem
A review decides whether a change is ready, and little of it is kept. An agent's review mostly lives in a chat: at best the pull request's description sums it up. What was checked, what was found, which findings were rejected and why, and what nobody could check are gone with the session. When a bug turns up later, nobody can tell whether a review missed it, or whether there was one, so nobody can learn whether reviews work.

The [loop design](https://github.com/nikovirtala/ark/pull/159) (a draft) names this as a weak end: the reviewer's findings stay in a chat. Decisions and issues are already records in the repository; the check that let a change through is not.

## Proposal
A `review` kind: one record for the review of one change, kept in the repository the change lands in.

- The record says what was reviewed, against what (the design, the decisions, the issue and the prompt), by whom, and with what result: each requirement as met, not met or not checked, with how that is known.
- Rounds, findings and what became of each finding are events on the same record, so its state is a fold over its events, like every ark kind.
- A bug found later in a reviewed change is added to its review as a miss. That is what makes the learning loop possible: what reviews catch, what gets past them, and which findings were false alarms.
- The record links to the pull request, to the issue, and to the prompt that produced the change, once the prompt kind (r3gkqnvs, opened in [#151](https://github.com/nikovirtala/ark/pull/151)) exists. A miss can then be traced to the prompt, the agent or the skill.

The [code-review design](https://github.com/nikovirtala/skills/blob/feat/code-review/docs/design/code-review.md) in nikovirtala/skills (proposed) starts with plain files, `docs/reviews/<date>-pr-<number>.md`, whose fields a program can read. The loop design starts with a review on the pull request. Whichever is chosen, about ten real reviews come before this kind is designed, so that use shows what a record must hold. The prompt kind is designed together with it, because each review points back to a prompt, and both are cheaper to build once ark is one package ([#160](https://github.com/nikovirtala/ark/pull/160), a draft).

To settle in a design document before building:

1. **The record and the pull request.** Does the verdict live in the record, in a review on the pull request, or in both, and which one counts when they differ?
2. **What was reviewed.** A rebase merge rewrites every commit, so a commit hash points at nothing on `main`. A patch id survives that, but differs when the lines around the change move. What identifies a reviewed change, and when does a review stop holding?
3. **Who writes it, and when.** The reviewer, or the agent that judges its findings? A record committed to the branch changes the pull request after its review and runs CI again. What happens on a pull request the agent can't push to?
4. **Which reviews count.** A fresh agent's, the author's own check of a tiny change, a person's? And the design reviews ark already keeps as dated files in `docs/reviews/`?
5. **The shape.** Body and events, or events only; how rounds and findings are recorded; and what the folded state is (ready, open, waiting for the owner).
6. **Misses.** Who adds a miss, how a bug is traced to the review that let it through, and how that fits the loop design's `Returned to <step>:` notes.
7. **Public repositories.** A record is public with its repository. An unfixed security weakness, and private text from a prompt, must stay out. How does the record say that something was left out without giving it away?
8. **Provenance.** Which model and which version of the review skill made the review, so that a change to the skill can be told from other causes. This is the same question as the prompt kind's, and should get the same answer.

## Alternatives
- **Keep plain files in `docs/reviews/`:** enough to start with, and where the record's needs will show. But nothing checks them, a miss or a round is an edit rather than an event, and links to issues and prompts are only text.
- **Reviews on the pull request only:** no commit after the review, and the place people look. But they live on GitHub and not in the repository, can't be read together with decisions and issues, and are gone with the host.
- **Build it now, before the plain files:** no import later. But no review has been recorded yet, so the shape would be a guess, and it would be built as a tool of its own just before ark becomes one package.
- **One kind for prompts and reviews:** one record for the whole way from request to verdict. But a change can have a prompt and no review, or a review and no prompt, and they are written by different agents at different times.

## Done when
- About ten real reviews have been recorded in the plain form, and what they needed is summed up on this issue.
- A design document under docs/ answers the eight questions above, covers the prompt kind too or says why not, names the prior art it builds on, and is reviewed.
- The decisions it makes are recorded as ADRs and accepted.
- The implementation work is planned as issues that this one parents, including how the plain files are imported.
