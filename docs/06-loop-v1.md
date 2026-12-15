# Design document: The loop

Dec 16, 2026 · replaces [Factory](05-factory-v1.md), whose first section names what still holds there

> **Decide** what's worth doing, and why.
> **Build** it in small pieces.
> **Check** it with fresh eyes.
> **Ship** it, and watch it run.
> **Learn** from what happened, and decide again.
>
> Every step leaves a record, and the next step starts from it. Every step learns from what the next one sends back. Small work goes round quickly. Bigger work stops to design and plan on the way.

## Context and scope

This design describes how work moves through a project that uses ark: five steps that close into a loop, the record each step leaves, and how a change finds out whether it worked. It needs a design because ark already records decisions and work, but nothing connects what happened after a change shipped to the next decision.

**What exists.** adr records decisions and issues records work. Skills cover vision, design, planning and writing a coding agent's prompt. CI checks every pull request, and the deployment package ships, checks, rolls back and freezes. The weak end is after the prompt:

- **Check.** Nothing stops an agent from changing the test that judges its work. The session that wrote the prompt often reviews the result, and its findings stay in a chat.
- **Learn.** An issue closes in the pull request that does the work (ADR-0014), before anyone knows whether it worked. Nothing goes back to look, and a correction made on the way is fixed and forgotten.

**Why the factory design is replaced.** It described a production line for ark's own issues: queues, lanes, a dispatcher and fourteen measures. Its sound parts are ordinary engineering and don't need the metaphor, and its goal was about throughput in one repository. This design keeps those parts, and serves any project that uses ark.

**Scope.** The steps, their records, the contract between skills, and the rules for checking and learning. How ark is packaged is a design of its own; this one says only what the loop needs from it.

Sources: the [factory design](05-factory-v1.md) and its [review](reviews/2026-11-27-factory-v1.md); the skills in [nikovirtala/skills](https://github.com/nikovirtala/skills); the prior art in [its own section](#prior-art); and a count over the last 100 merged pull requests of ark and of longplay, taken on 16 December 2026.

## Why a design doc

Four things are unclear enough to argue about: how to protect tests without stopping ordinary work, when a change can merge without a person, where an outcome is recorded when the issue has already closed, and how a step can learn without teaching itself the wrong thing.

## Goals and non-goals

**Goal:** every change finds out whether it worked, and what it taught shapes the next decision.

That holds when:

- someone new to a project can describe how it works after reading the five lines at the top;
- a one-line fix and a new system follow the same five steps, and the fix carries no extra documents;
- a person can follow the records from a problem in production back to the decision behind it;
- a mistake that repeats changes a check where one can be written, and otherwise a rule an agent reads;
- people spend their attention on decisions that are hard to undo.

**Non-goals**

- **Throughput.** Faster work should follow from fewer repeated mistakes. It isn't a target, because speed is easy to raise by checking less.
- **Running agents.** Starting, queueing and waking sessions belongs to the project's own tools, such as kiro-remote. The loop works with any agent, and with none.
- **Enforcing the steps in a tool.** ark records what happened. It doesn't refuse work that skipped a design.
- **One deployment model.** A project ships however it ships. The loop needs only to know what shipped and whether it held.

## Overview

A **change** here is work that closes an issue with a Done when, and that issue is the only document it needs. Upkeep of the records themselves (a plan, an ADR, a version bump, a look-back) isn't a change in this sense and gets no outcome, or the loop would never end. Its pull requests still follow the same rules for checking and merging. A design, a decision record or a plan joins when something calls for it, and no step requires one.

```mermaid
flowchart TD
  decide["Decide<br/>issue, with a design or plan if needed"] --> build["Build<br/>pull request with evidence"]
  build --> check["Check<br/>tests, then a fresh reviewer"]
  check -->|findings| build
  check -->|hard to undo| person["A person"]
  person --> ship
  check -->|routine| ship["Ship<br/>deploy, check, roll back on failure"]
  ship --> learn["Learn<br/>outcome on the issue"]
  learn -->|new or sharper issues| decide
  build -.->|unclear or missing| decide
  ship -.->|failed deploy| build
```

The arrows that point back are returns, and they are what each step learns from.

Three mechanisms are new. **Check** gains locked acceptance tests and an independent reviewer. **Every step** records what it sends back, so the step before it can improve. **Learn** gains the look-back: a short recurring session that records how shipped changes turned out, finds what went stale, and deals with what no single step can see.

**The weakest part is the writing down.** A problem gets fixed whether or not anyone records it, and nothing waits for an outcome. Both can quietly stop, and outcomes can turn into a row of "worked" that nobody checked. So the look-back compares what was recorded with traces that exist anyway: review rounds, rollbacks and reverts. The design is wrong if it goes on recording success for changes that are later reverted or fixed again.

## Detailed design

### The steps and their records

| Step | Starts from | Leaves | Skill today |
| --- | --- | --- | --- |
| Decide | A problem, or the backlog | An issue with a Done when; a vision, design, ADRs or plan if needed | `product-visions`, `design-docs`, `plan-work`, `adr`, `issues` |
| Build | One issue | A pull request with its evidence, and the prompt behind it | `coding-agent-feature-prompts`, `design-agent-prompts` |
| Check | The pull request and its issue | A verdict with findings | None; part of `coding-agent-feature-prompts` |
| Ship | A merged change | A deployment or release record | None; the project's pipeline |
| Learn | Shipped changes, their signals and returns | An outcome on the issue, and new issues | None; part of `coding-agent-feature-prompts` |

**The loop can start with the records that exist.** The prompt goes in the pull request, the verdict is a review on it, and the outcome is a comment on the closed issue, which `issues comment` already allows. Dedicated kinds for prompts, verdicts and lessons can follow once real use shows what they must hold. Comments are harder to query than typed events, which is acceptable while there are few.

**Records link by cause.** ADR-0028 gives every ledger event a field for what led to it. It is decided and not built, so until then the links are the ones that exist: an issue names the decisions it implements, and a pull request names its issue. Where a link is missing, the record says the cause is unknown instead of guessing. State that changes many times a day stays in the system that decides it, which publishes it (ADR-0025).

### Sizing the work

Nobody classifies work up front. It starts small, and a step grows when something calls for it:

| When | Add |
| --- | --- |
| The solution isn't obvious, or a real trade-off appears | A design, mini or full |
| Others will have to live with the choice | An ADR |
| It needs more than one pull request | A plan |
| It isn't clear why the product should do this | A vision |
| Users would notice a bad switch-over | A staged release |

Work can grow halfway through: an agent that meets an open trade-off during Build returns the issue to Decide instead of settling it in code. Three things are never dropped, however small the work: the Done when, a check by someone other than the author, and the outcome. For a small fix each can be one line.

**Size and risk are separate.** Size decides how much planning a change gets, and risk decides who checks it. A one-line change to authentication needs no plan, and still needs a person.

### Planning from a design or from the backlog

Learn files its findings in the backlog, so planning has to be able to start there. Without that the loop has a gap between Learn and Decide. The two starting points need different work:

| | From a design | From the backlog |
| --- | --- | --- |
| Main job | Split one thing into tasks | Choose, group and order what exists |
| Issues | New ones | The existing ones, keeping their ids and history |
| First step | Settle the open questions | Close what is stale or duplicate, sharpen each Done when |
| Complete when | Every requirement has a task | Every issue looked at is planned, sent to design, left for later or closed, with a reason |
| Result | Phases and gates | Often an ordered list |

Issues that share a cause are planned as one change that removes the cause. If that change has no obvious solution, the group goes to design first.

### Protecting the tests

A test is only evidence if the author of the change can't quietly adjust it. But editing tests is also ordinary work. Over the last 100 merged pull requests:

| | ark | longplay |
| --- | --- | --- |
| Touch tests | 35 | 75 |
| Change lines in an existing test file | 20 | 55 |
| Remove or rename a test case | 4 | 32 |
| End with fewer test cases than before | 0 | 2 |
| Add a skip, todo or only | 0 | 8 |

Sending every edited test to a person would stop one ark change in five and more than half of longplay's. So the protection has three levels:

1. **The acceptance test is locked.** Where the Done when can be a test, the agent writes that test case first and pushes it. The commit builds, with a stub if it must (ADR-0023), and the case fails on an assertion. A job records the failure and the source of that one case, and later pushes are compared with the record. If the test is wrong, the agent says so and a person releases the lock.
2. **Edits to existing tests are shown to the reviewer.** CI lists every existing test a change alters, renames or removes, and the pull request says why. The reviewer judges the reasons.
3. **Fewer tests or a new skip goes to a person.** CI compares the test cases reported on the default branch and on the change. It fails a required check when there are fewer, or when one is newly skipped, and only a person's approval clears it. It is the cheapest way to turn a check green, and the count shows it is rare enough to ask about.

**What makes the lock hold.** The record is worth only as much as its independence from the branch:

- It is written by an identity the branch can't use, running code from the default branch. A branch can change its own CI workflow, so a record that workflow writes could be forged.
- It belongs to the issue, not to a commit or a pull request. An autosquash, a renamed test or a new pull request doesn't lose it.
- It covers the test case, not its file, so a rebase over other people's edits to that file passes. That leaves a gap: a helper or fixture the case uses can still be weakened. CI lists those edits for the reviewer.

This is the least proven mechanism in the design, and Q-2 asks for a trial before it is relied on. If the trial fails, the lock is only advice, and the reviewer and the list of changed tests carry the weight.

The author names the locked test, so the author could leave it out. The pull request therefore has to name the test or say why the Done when can't be one; CI fails it when it does neither, and the reviewer judges the reason.

A hook in the agent's session gives faster feedback, the way ark already protects its logs. CI is what enforces the rule, because a session can run without the hook.

### The reviewer

The reviewer is a fresh session that wrote neither the change nor its prompt. It reads the diff, the issue and the project's `REVIEW.md`, and answers three questions:

- **Is it done?** The code does what the Done when asks, beyond the tests passing.
- **Does it make anything else wrong?** A doc, a skill or an instruction the change contradicts. Reviews in ark have found this more often than bugs.
- **Is it safe?** New risk that no check can see.

`REVIEW.md`, and the paths that need a person, are read from the default branch, so a change can't soften the rules it is judged by. A reviewer reads text an attacker may have written, so it is never the only gate on something a check can decide.

### Who decides that a change can merge

A change takes one of two routes:

- **A person decides** when the change is hard to undo or alters what others rely on: access and secrets, stored data and event formats, decisions and designs, agent instructions, the checks and `REVIEW.md` themselves, fewer or skipped tests, and the text of issues.
- **Routine changes** are everything else.

The project lists paths in `CODEOWNERS`, so a path decides first. The reviewer can send a change to a person by failing a required check, and can never take one off the list.

**Issue text needs its own rule.** A change closes its issue in the same pull request, so a path rule on the issue log would send every change to a person. ark's `CODEOWNERS` does that today by covering all of `docs/`. But text that reaches the backlog without a person is an open door for an injected instruction (ADR-0027). So the check looks at what is written. Starting, stopping, assigning and closing an issue are routine. Everything else written to the issue log goes to a person, including any event the check doesn't know, because links and scopes steer work as much as text does. Once that check is required, a project like ark can narrow `CODEOWNERS` to decisions and designs. Until then the issue log stays owned. The reviewer's smaller findings then stay in the review, and the look-back files the ones worth keeping.

Routine changes also wait for a person at first. The reviewer only comments, and its verdicts are compared with what the person did. When it has proved itself, routine changes merge on green checks and its approval. The bar is the factory design's: at least 30 reviewed pull requests over at least 14 days, at least 90% agreement, and among the last 20 none that the reviewer approved and the person rejected or reverted. One such case afterwards sends the project back to commenting only.

### Ship

The project's own pipeline ships the change. The loop asks two things of it: a record of which commit shipped and whether its checks passed, and an issue for every failed deployment or alarm, naming the version that was running. With the deployment package, the run record already holds the first. Nothing does the second today. At first a person or the look-back opens that issue from the record, so the pipeline needs no right to write to the repository.

### Every step learns

**A step learns from what comes back to it, not from judging itself.** Language models correct their own reasoning poorly without outside feedback. The next step is that outside view: it is the first to suffer from what was missing.

| Step | What comes back to it | For example |
| --- | --- | --- |
| Decide | Questions Build had to send back; changes that didn't work | The Done when left out the error case |
| Build | Review findings, failed deployments | The same correction in two prompts |
| Check | What got past it | An approved change was rolled back |
| Ship | Failures found after a green deployment | A smoke check that should have existed |
| Learn | Causes that return after they were dealt with | The lesson went into a skill and needed a check |

**A return** is written down by whoever found the problem, when they find it: which step it goes back to, what was missing, and the likely cause in one line. It stays where the work is, as a review finding, a comment on the pull request or an outcome, and starts with `Returned to <step>:` so the next session can find it. Only what crosses from one step to another counts. A test that fails and gets fixed during Build is just work.

**The first return is fixed. The second changes the step.** Whoever fixes a return first searches the issues and the earlier returns for the same cause:

- **Nothing found:** fix it. The comment is the record.
- **Found:** open one issue for the cause, link both returns, and propose a change to the check or the rule in a pull request of its own. This doesn't wait for a look-back.

Reviewers and pipelines are often gone by the time something comes back to them, so this falls to whoever does the fixing. Opening the issue needs a person, which is the intended price: the second return is the point where someone should look.

**A lesson goes as low as it can.** What can be checked mechanically becomes a check. What needs judgement becomes a line in the skill, `REVIEW.md` or `AGENTS.md` that the step already reads. Only what fits none of them is kept to read.

**Steps propose and people decide.** A change never alters the rules it is judged by, unless its issue is the cause that rule answers, and then a person accepts it. Agents left to evolve on their own drift, and they copy stored experience closely, its mistakes included. So a step starts from accepted rules, never from raw returns.

**Rules have to earn their place and can leave it.** Instructions aren't free: context files raised the cost of coding agents by over 20% without generally raising their success. So:

- a rule names the cause it answers, and comes with the two returns replayed: at least one goes wrong without the rule, and neither does with it;
- a skill's rules also get the full proof from `writing-skills` before its next release, which is too slow to ask of every proposal;
- a rule that a check now covers leaves the text in the same pull request, and the check is the proof. A skill shared with projects that lack the check keeps the rule;
- any other removal takes the same proof as an addition, because a cause may have stopped returning thanks to the rule;
- rules change one at a time, since rewriting the whole text wears away its detail.

A skill often lives in another repository than the work. The cause's issue then belongs where the skill is, and the returns link to it by its qualified id (ADR-0005).

### Learn: what no single step can see

Steps correct how the work is done. Learn asks whether it was the right work: did the change do what it was for, does one cause show up in several steps, and does a decision still hold? Argyris called these single-loop and double-loop learning.

**An outcome is separate from closing.** An issue closes when the work is done, in the same pull request, as today. The outcome comes later, as one of three answers with its evidence:

- **Worked:** what was observed, such as the alarm that stopped or the error count that fell.
- **Didn't work:** what happened instead. It opens a new issue linked to the old one, because reopening is left to people (ADR-0014).
- **Can't tell:** nothing shows either way. This is a finding too: the change shipped without a way to see its effect.

Keeping the issue open until the outcome is known was the alternative. It would leave finished work in every list for days and reverse ADR-0014.

**The look-back** is a recurring session that closes what is still open. Once per project and period, it:

1. records an outcome for each change that shipped since the last one;
2. looks for docs and instructions that no longer match the code;
3. compares the recorded returns with review rounds, rollbacks and reverts, and looks for one cause behind several;
4. names the decisions that the outcomes put in doubt;
5. opens one pull request with the outcomes and issues, which a person accepts.

It doesn't fix code, so its pull request stays quick to read. The first rounds should be done by hand.

**Text from agents stays untrusted until a person accepts it** (ADR-0027). Alarms, returns and transcripts can carry text an attacker wrote, and a lesson is the most lasting place for it to end up. The look-back and the steps read them as evidence and write their own summary. Until a person accepts it, agent-written text reaches a prompt only as a checked Done when or a summary, never pasted.

### How the skills fit together

Each skill states at the top what it starts from, what it leaves, which step comes next and what comes back to it. With that, skills can be added, replaced or skipped without editing the others.

- **Nothing optional is required.** Build and Check need an issue with a Done when. They use a design or a plan if there is one.
- **One entry skill** holds the five lines and the table in [Sizing the work](#sizing-the-work), and picks the step to start from.
- **Review and the look-back become their own skills.** Both are sections of `coding-agent-feature-prompts` today, so they are loaded only when someone writes a prompt. That skill already asks whether a miss was the prompt's, the agent's or the skill's. The other steps' skills get the same short question.

### What the loop needs from ark's packaging

One install gives a project the whole loop: the records, the skills and the way between them. Records of different kinds also have to link to each other and be read the same way. A separate design decides how ark gets there, and would replace the "single combined CLI" non-goal in [00-ark](00-ark-v1.md).

## Requirements

- **LOOP-1** Every change MUST start from an issue with a Done when that someone else can check.
- **LOOP-2** A skill MUST work without a design, a plan or a vision unless producing one is its job.
- **LOOP-3** Every skill MUST state what it starts from, what it leaves, which step comes next and what comes back to it.
- **LOOP-4** `plan-work` MUST be able to plan from existing issues, keeping their ids.
- **LOOP-5** A backlog plan MUST give every issue it looked at a result with a reason: planned, sent to design, left for later or closed.
- **LOOP-6** A pull request for a change MUST name its locked test or say why its Done when can't be one.
- **LOOP-7** The record of a locked test failing MUST be written by an identity and code the branch can't change.
- **LOOP-8** A lock MUST hold for its issue until a person releases it, however the branch is rewritten or replaced.
- **LOOP-9** CI MUST fail a pull request whose locked test case differs from its record, or has no record of failing on an assertion.
- **LOOP-10** CI MUST list every existing test, and every helper or fixture a locked test uses, that a pull request alters, renames or removes.
- **LOOP-11** A pull request that ends with fewer test cases or a new skip MUST be approved by a person.
- **LOOP-12** The reviewer MUST be a session that wrote neither the pull request nor its prompt.
- **LOOP-13** The review rules and the list of paths that need a person MUST be read from the default branch.
- **LOOP-14** A pull request that touches a listed path MUST be approved by a person, whatever the reviewer says.
- **LOOP-15** Routine pull requests MUST wait for a person until the reviewer meets the bar.
- **LOOP-16** A pull request that writes anything to the issue log other than a start, a stop, an assignment or a close MUST be approved by a person.
- **LOOP-17** Text that no person accepted, such as an agent's issue, a return or a log, MUST NOT be pasted into a prompt, a rule or a skill.
- **LOOP-18** Every shipped change MUST have an outcome with its evidence by the second look-back after it shipped.
- **LOOP-19** A failed deployment or an alarm MUST lead to an issue that names the version that was running.
- **LOOP-20** The look-back MUST NOT change code.
- **LOOP-21** By the second look-back after a second return links to it, a cause's issue MUST be planned, sent to design, or closed with the check or rule that covers it.
- **LOOP-22** The entry skill and the records in ark's logs MUST NOT depend on one agent, forge or cloud.
- **LOOP-23** A project SHOULD be able to set how often its look-back runs.
- **LOOP-24** A problem that one step sends back to another MUST be recorded by whoever found it, naming the step and the likely cause.
- **LOOP-25** A pull request MUST NOT change a rule or check that judges it, unless its issue is the cause that rule or check answers.
- **LOOP-26** Whoever fixes a return MUST search issues and earlier returns for its cause first.
- **LOOP-27** The second return with a cause MUST lead to an issue for that cause that links both.
- **LOOP-28** A pull request that adds, changes or removes a rule MUST name the cause it answers and be accepted by a person where the rule lives.
- **LOOP-29** A new check MUST replace the rules it covers in the same repository.
- **LOOP-30** A change to a skill's rules SHOULD be proved against the version before it before the skill is released.

## Worked examples

**A small fix.** Issue ?99 says `doctor --fix-clone` prints the same warning four times. The agent pushes a test that expects it once, and the failure is recorded. The fix makes it pass, and CI reports no other existing test changed. The reviewer finds the Done when met and nothing else made wrong. At this point the reviewer only comments, so a person merges, and the issue closes in the same pull request. The next look-back runs the released command and adds one comment to ?99.

*Expected:* one issue, one pull request, one review and one comment, `Outcome: worked. The released doctor --fix-clone prints the warning once.` No design, plan or ADR.

**An agent changes the test.** Halfway through the same fix, the agent edits its test to accept the four warnings it still sees, folds the edit into the first commit with an autosquash, and pushes with `--force-with-lease`. The branch now shows one commit with a test that was always weak.

*Expected:* the test case is compared with the record for ?99, and CI fails with the name of the test and the difference. The reviewer's approval would not change that. If `main` had meanwhile changed another case in the same file, the rebase alone would still pass.

**A step learns.** A deployment in longplay failed, and its log said only "Plan application failed." Ship returns it to Build: the log hid which model failed and why. Say it is fixed for that one tool, and the pull request notes the likely cause, "an error log loses its source". Later a second job fails as silently.

*Expected:* the session that fixes the second failure searches, finds the first return, and opens one issue linking both. Its pull request adds lint rules and a scan that refuse code which drops an error, along with the fixes those rules demand, and a person accepts it. No skill gets a new line. longplay reached the same checks on its own (its ADR-0016); the loop makes getting there the rule.

**Planning from the backlog.** A person asks for a plan for the issues about `index.md` conflicts: ?92, ?93 and ?95. Read one at a time, they are three features for the merge driver: one for `fixup` steps, one for older git versions and one for merging `main` into a branch. Read together, they share a cause. The committed index holds numbers that depend on history, so the driver has to know exactly which commit it is rendering for, and each issue is a case where it can't or isn't sure.

*Expected:* no three-task plan. All three get the result "sent to design", with one question: should a generated index that depends on history be committed at all? That touches ADR-0010 and the proposal that extends it (f8nt1znv), so the answer is a decision before it is work.

## Alternatives considered

- **Do nothing: keep the factory design and build it.** It is thorough, reviewed, and already has a draft plan of 50 tasks in ark alone. But most of that is machinery for running a line, built before a single change has gone all the way round by hand. Choosing the new design costs that plan.
- **Trim the factory design in place.** Cheaper, and links keep working. The structure follows the line from intake to promotion, so what remained would still describe a factory, and agents reading it would keep building one.
- **Adopt Superpowers as it is.** Its workflow is the model for how simply this one should read, and it is in use. It ends when the branch is finished, so nothing records whether the change worked, and its handovers happen inside one session, while these steps often run in different sessions and tools. Its ideas are used here, and its skills can still be installed beside these.
- **Enforce the steps in a tool.** A state machine would make skipping impossible, Learn included. It would also have to know every reason to skip a step, and small work would pay for the rules of large work.
- **Let only the look-back learn.** One place to learn is simpler, and it was this design's first version. Nothing waits for a look-back, so if it stopped, all learning would stop, and what was missing would be pieced together weeks later by a session that wasn't there.
- **Let steps update their own rules.** Faster, and no person in the path. The research in [Prior art](#prior-art) shows the cost: mistakes get copied forward, and nobody sees the rules drift.
- **Send every changed test to a person.** The simplest rule, and the strongest. The count above rules it out: people would approve by habit, and the approval would stop meaning anything.

## Prior art

| Source | What is used | What is not |
| --- | --- | --- |
| Deming's plan, do, study, act | Comparing the result with what was expected, as a step of its own | Nothing; this is the loop's oldest ancestor |
| Toyota's [jidoka](https://global.toyota/en/company/vision-and-philosophy/production-system/) | Anyone who finds a defect stops and signals it there, and the process is changed so it can't recur | Stopping the whole line: a return stops one change |
| [Superpowers: the basic workflow](https://github.com/obra/superpowers#the-basic-workflow) | A workflow told in a few lines, a skill behind each step, a failing test first | Steps that are mandatory at every size |
| [Anthropic: The AI-native SDLC playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook) | The closest relative: stages that form a loop, a committed file from each that the next one reads, a failing test first that the agent can't edit, a fresh reviewer with a committed `REVIEW.md`, and a mistake made twice becoming a rule | A fixed chain of files for every piece of work, since it has no short route for small changes. Its loop is closed by incidents and metrics, where this one asks every change whether it worked. A repeated mistake goes into `CLAUDE.md` there, and into a check first here. It always keeps a code owner's approval, where routine changes here can earn their way past it |
| [The AI-native SDLC](https://eldan.ai/writing/ai-native-sdlc), an article that sets the playbook beside practice from OpenAI and others | Cleanup on a schedule, deterministic checks before prose rules | Three review tiers: its middle one, a human reviewer for ordinary work, is only the starting point here |
| [AWS: AI-Driven Development Life Cycle](https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle) | People make the critical decisions | Approval in real time before each step, since work here runs unattended |
| [Kiro: Building a software factory around human attention](https://kiro.dev/blog/software-factory-human-attention/) | Attention as the limit, autonomy earned from evidence, corrections that change skills | The factory |

Research behind [Every step learns](#every-step-learns):

- Models struggle to correct themselves without outside feedback, and sometimes get worse: [Huang et al.](https://arxiv.org/abs/2310.01798)
- Agents repeat stored experience closely, so a wrong one spreads, and adding and deleting selectively beats keeping everything: [Xiong et al.](https://arxiv.org/abs/2505.16067)
- Agents that evolve on their own can lose safety alignment as memory grows: [Shao et al.](https://arxiv.org/abs/2509.26354)
- Context files for coding agents cost over 20% more and don't generally raise success, though agents do follow them: [Gloaguen et al.](https://arxiv.org/abs/2602.11988)
- Small, structured updates keep detail that whole rewrites lose: [Zhang et al.](https://arxiv.org/abs/2510.04618)

The factory design's own [prior art](05-factory-v1.md#prior-art) covers review, injection and release safety in more detail.

## Cross-cutting concerns

- **Security.** The trust boundary is ADR-0027. The look-back and the reviewer read untrusted text, so neither gets credentials beyond its own pull request, and the paths in `CODEOWNERS` and the checks decide before either does.
- **Privacy.** Records are as public as the repository. Outcomes hold counts, versions and links, never user data or log lines. What a recorded prompt may contain is open (Q-4).
- **Observability.** The loop is watched through four numbers: changes past their second look-back without an outcome, outcomes by answer, causes that returned after they were dealt with, and the reviewer's verdicts against what people did. The first shows that Learn has stopped, and the third that lessons don't hold. The number of returns is not a score: a step that gets fewer may only be hearing less.
- **Agent use.** An agent that loads only the entry skill can find its step. Issues, decisions and outcomes are read and written through ark's MCP tools. Prompts and verdicts live on the pull request for now.
- **What the forge must offer.** Reviews, required checks and a way to require a person for some paths. GitHub has all three, and the examples use its names.

## Open questions

The project's owner decides each of these.

- **Q-1** Where do the loop's skills live? adr's and issues' skills are served by ark over MCP (ADR-0032), and the others live in nikovirtala/skills. *Recommended:* ark ships the entry, review and look-back skills, because the loop is ark's to explain. Skills that are useful without ark stay where they are.
- **Q-2** Does the lock hold in practice, and where is its record kept? *Recommended:* a trial before this is accepted, with a rebase over an edited file, an autosquash, a replaced pull request and a forged record, and with a cancelled run, which has to fail for want of a record. Start with a check result written by a small app of its own.
- **Q-3** What starts a look-back, and how often? *Recommended:* by hand at first. After that weekly, skipped when nothing shipped, using whatever scheduler the project has.
- **Q-4** Does a prompt get its own kind, and what must never be written into one in a public repository? [Pull request #151](https://github.com/nikovirtala/ark/pull/151) opens an issue that asks the same. *Recommended:* keep prompts in the pull request until a look-back has missed one it needed.
- **Q-5** Is closing an issue safe to leave to the routine route? Its reason is text an agent wrote. *Recommended:* yes, with closing reasons never pasted into a prompt, like all unaccepted issue text.
- **Q-6** Withdrawn: the release values are named as open in [05-factory](05-factory-v1.md#what-still-holds).
- **Q-7** Who decides that two returns have the same cause? Too broad a cause makes every second return a rule change, and too narrow a one never repeats. *Recommended:* whoever fixes the second return proposes the link, and the person who accepts the issue judges it.

**Decisions to record as ADRs** when this design is accepted: the loop serves any project that uses ark; routine changes merge without a person once the reviewer meets the bar; an outcome is recorded apart from closing an issue; changed tests take the three levels above; every step records what it sends back, a second return with the same cause changes a check or a rule; and only text in an issue, not its start or close, needs a person.
