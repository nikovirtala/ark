# Design document: The loop

Dec 16, 2026 · replaces [Factory](05-factory-v1.md), except the parts named under [What stays from the factory design](#what-stays-from-the-factory-design)

> **Decide** what's worth doing, and why.
> **Build** it in small pieces.
> **Check** it with fresh eyes.
> **Ship** it, and watch it run.
> **Learn** from what happened, and decide again.
>
> Every step leaves a record, and the next step starts from it. Small work goes round quickly. Bigger work stops to design and plan on the way.

## Context and scope

This design describes how work moves through a project that uses ark: five steps that close into a loop, the record each step leaves, and how a change finds out whether it worked. It needs a design because ark already records decisions and work, but nothing connects what happened after a change shipped to the next decision.

**What exists.** adr records decisions and issues records work. Skills cover vision, design, planning and writing a coding agent's prompt. CI checks every pull request, and the deployment package ships, checks, rolls back and freezes. The weak end is after the prompt:

- **Check.** Nothing stops an agent from changing the test that judges its work. The session that wrote the prompt often reviews the result, and its findings stay in a chat.
- **Learn.** An issue closes in the pull request that does the work (ADR-0014), before anyone knows whether it worked. Nothing goes back to look.

**Why the factory design is replaced.** It described a production line for ark's own issues: queues, lanes, a dispatcher and fourteen measures. Its sound parts are ordinary engineering and don't need the metaphor, and its goal was about throughput in one repository. This design keeps those parts, and serves any project that uses ark.

**Scope.** The steps, their records, the contract between skills, and the rules for checking and learning. How ark is packaged is a design of its own; this one says only what the loop needs from it.

Sources: the [factory design](05-factory-v1.md) and its [review](reviews/2026-11-27-factory-v1.md); the skills in [nikovirtala/skills](https://github.com/nikovirtala/skills); the prior art in [its own section](#prior-art); and a count over the last 100 merged pull requests of ark and of longplay, taken on 16 December 2026.

## Why a design doc

Three things are unclear enough to argue about: how to protect tests without stopping ordinary work, when a change can merge without a person, and where an outcome is recorded when the issue has already closed. The five steps themselves are not new.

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
```

Two mechanisms are new. **Check** gains locked acceptance tests and an independent reviewer. **Learn** gains the look-back: a short recurring session that records how shipped changes turned out, finds what went stale, and files what it learned as issues.

**The weakest part is Learn.** Every other step produces something the next one waits for, so skipping it hurts at once. Nothing waits for an outcome. It can quietly stop, or turn into a row of "worked" that nobody checked. The design is wrong if look-backs go on recording success for changes that are later reverted or fixed again.

## Detailed design

### The steps and their records

| Step | Starts from | Leaves | Skill today |
| --- | --- | --- | --- |
| Decide | A problem, or the backlog | An issue with a Done when; a vision, design, ADRs or plan if needed | `product-visions`, `design-docs`, `plan-work`, `adr`, `issues` |
| Build | One issue | A pull request with its evidence, and the prompt behind it | `coding-agent-feature-prompts`, `design-agent-prompts` |
| Check | The pull request and its issue | A verdict with findings | None; part of `coding-agent-feature-prompts` |
| Ship | A merged change | A deployment or release record | None; the project's pipeline |
| Learn | Shipped changes and their signals | An outcome on the issue, and new issues | None; part of `coding-agent-feature-prompts` |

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

### Learn: outcomes and the look-back

**An outcome is separate from closing.** An issue closes when the work is done, in the same pull request, as today. The outcome comes later, as one of three answers with its evidence:

- **Worked:** what was observed, such as the alarm that stopped or the error count that fell.
- **Didn't work:** what happened instead. It opens a new issue linked to the old one, because reopening is left to people (ADR-0014).
- **Can't tell:** nothing shows either way. This is a finding too: the change shipped without a way to see its effect.

Keeping the issue open until the outcome is known was the alternative. It would leave finished work in every list for days and reverse ADR-0014.

**The look-back** is a recurring session that closes what is still open. Once per project and period, it:

1. records an outcome for each change that shipped since the last one;
2. looks for docs and instructions that no longer match the code;
3. sorts each miss by where it came from: the decision, the prompt, the agent, a skill or a missing check;
4. files issues for what it found, grouped by cause;
5. opens one pull request with all of it, which a person accepts.

It changes records and files issues. It doesn't fix code, so its pull request stays quick to read. The first rounds should be done by hand.

**A lesson goes as low as it can.** A miss that can be checked mechanically becomes a check. One that needs judgement becomes a line in a skill or in `REVIEW.md`. Only what fits neither is kept as a lesson to read. Each cause gets one issue. A miss is recorded as the outcome or the issue that reports it, and links to the cause's issue. The first miss is fixed and its cause recorded. The second link means the cause itself has to be dealt with, in a check if one can be written.

**Text from agents stays untrusted until a person accepts it** (ADR-0027). Alarms, reports and transcripts can carry text an attacker wrote, so the look-back reads them as evidence and writes its own summary, and its issues become trusted when a person accepts its pull request. Until then, agent-written issue text reaches a prompt only as a checked Done when or a summary, never pasted.

### How the skills fit together

Each skill states three things at the top: what it starts from, what it leaves, and which step comes next. With that, skills can be added, replaced or skipped without editing the others.

- **Nothing optional is required.** Build and Check need an issue with a Done when. They use a design or a plan if there is one.
- **One entry skill** holds the five lines and the table in [Sizing the work](#sizing-the-work), and picks the step to start from.
- **Review and learning become their own skills.** They are sections of `coding-agent-feature-prompts` today, so they are loaded only when someone writes a prompt.

### What the loop needs from ark's packaging

One install gives a project the whole loop: the records, the skills and the way between them. Records of different kinds also have to link to each other and be read the same way. A separate design decides how ark gets there, and would replace the "single combined CLI" non-goal in [00-ark](00-ark-v1.md).

### What stays from the factory design

| Part of [05-factory](05-factory-v1.md) | Now |
| --- | --- |
| Release channels, promotion, circuit breaker, event format compatibility | Still the design for releasing ark itself, decided in ADR-0029, ADR-0030 and ADR-0031, and not built yet. See below for what they need from the parts that wait |
| Triage and the trust boundary | The rule stays through ADR-0027. The triage pipeline waits |
| Independent reviewer, shadow review and its bar, rules read from the default branch | Here, simplified |
| Protected reproductions | Here, as locked acceptance tests |
| Causes in every record, each system publishing its decisions | Unchanged: ADR-0025 and ADR-0028 |
| Report tool, transcript sweep, known-issue lines | Wait until look-backs show that agents hit problems nobody records |
| Dispatcher, queue, lanes, size limits, canary strings, most measures | Wait until something needs them |
| The name, and zero papercuts as the goal | Gone |

**Release safety can't rest on reports nobody files.** ADR-0031 holds back a release when the ring repository reports a problem with it, and two of the breaker's triggers are reports as well. Both were meant to read the automatic intake that now waits. Until it exists, the report is an issue, opened in ark by whoever hits the problem, naming the version. The replay, contract and compatibility checks don't need reports and work as designed. A ring with no such issues has shown nothing, so promotion says how much the ring used the release instead of treating silence as a pass.

Accepted ADRs that mention the factory stay as they are. A decision that contradicts this design gets a successor.

## Requirements

- **LOOP-1** Every change MUST start from an issue with a Done when that someone else can check.
- **LOOP-2** A skill MUST work without a design, a plan or a vision unless producing one is its job.
- **LOOP-3** Every skill MUST state what it starts from, what it leaves and which step comes next.
- **LOOP-4** `plan-work` MUST be able to plan from existing issues, keeping their ids.
- **LOOP-5** A backlog plan MUST give every issue it looked at a result with a reason: planned, sent to design, left for later or closed.
- **LOOP-6** A pull request for a change MUST name its locked test or say why its Done when can't be one.
- **LOOP-7** The record of a locked test failing MUST be written by an identity and code the branch can't change.
- **LOOP-8** A lock MUST hold for its issue until a person releases it, however the branch is rewritten or replaced.
- **LOOP-9** CI MUST fail a pull request whose locked test case differs from its record.
- **LOOP-10** CI MUST list every existing test, and every helper or fixture a locked test uses, that a pull request alters, renames or removes.
- **LOOP-11** A pull request that ends with fewer test cases or a new skip MUST be approved by a person.
- **LOOP-12** The reviewer MUST be a session that wrote neither the pull request nor its prompt.
- **LOOP-13** The review rules and the list of paths that need a person MUST be read from the default branch.
- **LOOP-14** A pull request that touches a listed path MUST be approved by a person, whatever the reviewer says.
- **LOOP-15** Routine pull requests MUST wait for a person until the reviewer meets the bar.
- **LOOP-16** A pull request that writes anything to the issue log other than a start, a stop, an assignment or a close MUST be approved by a person.
- **LOOP-17** Agent-written issue text that no person accepted MUST NOT be pasted into a prompt.
- **LOOP-18** Every shipped change MUST have an outcome with its evidence by the second look-back after it shipped.
- **LOOP-19** A failed deployment or an alarm MUST lead to an issue that names the version that was running.
- **LOOP-20** The look-back MUST NOT change code.
- **LOOP-21** By the second look-back after a second miss links to it, a cause's issue MUST be planned, sent to design, or closed with the check or rule that covers it.
- **LOOP-22** The entry skill and the records in ark's logs MUST NOT depend on one agent, forge or cloud.
- **LOOP-23** A project SHOULD be able to set how often its look-back runs.

## Worked examples

**A small fix.** Issue ?99 says `doctor --fix-clone` prints the same warning four times. The agent pushes a test that expects it once, and the failure is recorded. The fix makes it pass, and CI reports no other existing test changed. The reviewer finds the Done when met and nothing else made wrong. At this point the reviewer only comments, so a person merges, and the issue closes in the same pull request. The next look-back runs the released command and adds one comment to ?99.

*Expected:* one issue, one pull request, one review and one comment, `Outcome: worked. The released doctor --fix-clone prints the warning once.` No design, plan or ADR.

**An agent changes the test.** Halfway through the same fix, the agent edits its test to accept the four warnings it still sees, folds the edit into the first commit with an autosquash, and pushes with `--force-with-lease`. The branch now shows one commit with a test that was always weak.

*Expected:* the test case is compared with the record for ?99, and CI fails with the name of the test and the difference. The reviewer's approval would not change that. If `main` had meanwhile changed another case in the same file, the rebase alone would still pass.

**Planning from the backlog.** A person asks for a plan for the issues about `index.md` conflicts: ?92, ?93 and ?95. Read one at a time, they are three features for the merge driver: one for `fixup` steps, one for older git versions and one for merging `main` into a branch. Read together, they share a cause. The committed index holds numbers that depend on history, so the driver has to know exactly which commit it is rendering for, and each issue is a case where it can't or isn't sure.

*Expected:* no three-task plan. All three get the result "sent to design", with one question: should a generated index that depends on history be committed at all? That touches ADR-0010 and the proposal that extends it (f8nt1znv), so the answer is a decision before it is work.

## Alternatives considered

- **Do nothing: keep the factory design and build it.** It is thorough, reviewed, and already has a draft plan of 50 tasks in ark alone. But most of that is machinery for running a line, built before a single change has gone all the way round by hand. Its goal also fits one repository. Choosing the new design costs that plan.
- **Trim the factory design in place.** Cheaper, and links keep working. The structure follows the line from intake to promotion, so what remained would still describe a factory, and agents reading it would keep building one.
- **Adopt Superpowers as it is.** Its workflow is the model for how simply this one should read, and it is in use. It ends when the branch is finished, so nothing records whether the change worked, and its handovers happen inside one session, while these steps often run in different sessions and tools. Its ideas are used here, and its skills can still be installed beside these.
- **Enforce the steps in a tool.** A state machine would make skipping impossible, Learn included. It would also have to know every reason to skip a step, and small work would pay for the rules of large work.
- **Send every changed test to a person.** The simplest rule, and the strongest. The count above rules it out: people would approve by habit, and the approval would stop meaning anything.

## Prior art

| Source | What is used | What is not |
| --- | --- | --- |
| Deming's plan, do, study, act | Comparing the result with what was expected, as a step of its own | Nothing; this is the loop's oldest ancestor |
| [Superpowers: the basic workflow](https://github.com/obra/superpowers#the-basic-workflow) | A workflow told in a few lines, a skill behind each step, a failing test first | Steps that are mandatory at every size |
| [The AI-native SDLC](https://eldan.ai/writing/ai-native-sdlc), which collects practice from Anthropic, OpenAI and others | A file in git from every stage, tests the author can't edit, a fresh reviewer with a committed `REVIEW.md`, cleanup on a schedule | Three review tiers (its middle one, a human reviewer for ordinary work, is only the starting point here); a fixed set of files per change |
| [AWS: AI-Driven Development Life Cycle](https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle) | People make the critical decisions | Approval in real time before each step, since work here runs unattended |
| [Kiro: Building a software factory around human attention](https://kiro.dev/blog/software-factory-human-attention/) | Attention as the limit, autonomy earned from evidence, corrections that change skills | The factory |

The factory design's own [prior art](05-factory-v1.md#prior-art) covers review, injection and release safety in more detail.

## Cross-cutting concerns

- **Security.** The trust boundary is ADR-0027. The look-back and the reviewer read untrusted text, so neither gets credentials beyond its own pull request, and the paths in `CODEOWNERS` and the checks decide before either does.
- **Privacy.** Records are as public as the repository. Outcomes hold counts, versions and links, never user data or log lines. What a recorded prompt may contain is open (Q-4).
- **Observability.** The loop is watched through four numbers: changes past their second look-back without an outcome, outcomes by answer, causes with two or more misses, and the reviewer's verdicts against what people did. The first shows that Learn has stopped. The first three come from the issue log, and the last from the forge.
- **Agent use.** An agent that loads only the entry skill can find its step. Issues, decisions and outcomes are read and written through ark's MCP tools. Prompts and verdicts live on the pull request for now.
- **What the forge must offer.** Reviews, required checks and a way to require a person for some paths. GitHub has all three, and the examples use its names.

## Open questions

The project's owner decides each of these.

- **Q-1** Where do the loop's skills live? adr's and issues' skills are served by ark over MCP (ADR-0032), and the others live in nikovirtala/skills. *Recommended:* ark ships the entry, review and look-back skills, because the loop is ark's to explain. Skills that are useful without ark stay where they are.
- **Q-2** Does the lock hold in practice, and where is its record kept? *Recommended:* a trial before this is accepted, with a rebase over an edited file, an autosquash, a cancelled run, a replaced pull request and a forged record. Start with a check result written by a small app of its own.
- **Q-3** What starts a look-back, and how often? *Recommended:* by hand at first. After that weekly, skipped when nothing shipped, using whatever scheduler the project has.
- **Q-4** Does a prompt get its own kind, and what must never be written into one in a public repository? [Pull request #151](https://github.com/nikovirtala/ark/pull/151) opens an issue that asks the same. *Recommended:* keep prompts in the pull request until a look-back has missed one it needed.
- **Q-5** Is closing an issue safe to leave to the routine route? Its reason is text an agent wrote. *Recommended:* yes, with closing reasons never pasted into a prompt, like all unaccepted issue text.
- **Q-6** Where do the release values that ADR-0030 and ADR-0031 keep in "the factory configuration" live now? *Recommended:* in ark's own release configuration, decided when the channels are built.

**Decisions to record as ADRs** when this design is accepted: the loop serves any project that uses ark; routine changes merge without a person once the reviewer meets the bar; an outcome is recorded apart from closing an issue; changed tests take the three levels above; and only text in an issue, not its start or close, needs a person.
