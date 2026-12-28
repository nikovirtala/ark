# Design document: Plans as a kind of record

## 1. Context and scope

A plan says in which order a design gets built, and how anyone can tell that a stretch of it is done. It has phases, each ending at a gate, and tasks that people and agents pick up. This design makes the plan a kind of its own in ark, beside decisions and issues, with its phases and gates as properties, and lets tasks stay issues that link to it.

Today a plan is written as issues, by the conventions of the [plan-work skill](https://github.com/nikovirtala/skills/blob/main/plan-work/SKILL.md): one issue titled `Plan: session-views — …`, one for each phase, one for each task, with the task's number in its title. ark doesn't know any of this. kiro-remote built two designs that way in December 2026, `session-views` and `delete-during-a-turn`, and their logs show what it costs:

- **A title is no contract.** What an issue is, and its number, stand in a line of text that anyone can rewrite. Each repository carries a copy of the script that reads those titles, 997 lines with its page.
- **Two plans look alike.** While both ran, the list held two issues that began with 1.4.
- **What was found on the way counted as part of the plan.** 14 of the 42 issues under the two plans are neither phases nor tasks but bugs and leftovers. Because they hung under a phase, `issues ready` didn't offer phase 2 of `session-views` when its last task was done.
- **Nobody picks up a plan or a phase.** They sit in the issue log as work that is open for weeks and never started.
- **A plan is written twice.** `docs/plan/<name>.md` repeats each phase's gate and holds the rules, since an issue has no place for them.

The design covers the plan's record, the link from a task, numbers, gates, and the commands and tools. It builds on the single ark package ([ark-package](https://github.com/nikovirtala/ark/pull/160), a draft), where a new kind is a declaration and not another tool. The delivery board, a picture of plans together with pull requests, is a design of its own.

**Sources.** [issues v1](../02-issues-v1.md), [ark v1](../00-ark-v1.md), the ark-package draft, the code of `@nikovirtala/issues` 0.12.0, ADRs 0j5y197e (format changes), wkq8vyps (freezing a decision's body), 8gs2s4at (agents closing issues) and teyqf2j9 (trust in a record's text), the plan-work skill, and kiro-remote's log at `3a42c1a`.

## 2. Why a design doc

Where a plan ends and an issue begins is a choice that stays in append-only logs. The same facts could be kept in the plan or in its tasks, stored or derived, and frozen or editable. Each has a cost that shows only later, when two branches meet.

## 3. Goals and non-goals

**Goals**

- A plan has an id and a number like every other record, and its phases and gates are data.
- Progress is read from the tasks and never written down.
- A gate that has been met says what was checked, by whom, and with what evidence.
- Two branches can add tasks at the same time, without agreeing on anything first.
- A person reads `session-views/2.4` wherever a task is shown.

**Non-goals**

- **The board.** It gets its data from here, and pull requests from elsewhere.
- **Moving old plans.** Plans written as issues are finished as issues. Turning them over would be possible, but the two in kiro-remote have no open task left.
- **Checking a plan against its design.** Whether each requirement has a task depends on how a design is written. The skill checks that, and reads the plan from here.
- **Dates and estimates.** Order and gates carry a plan. Dates would have users, but not here.
- **Plans for more than one repository.** A plan and its tasks are in one repository.

## 4. Overview

A **plan** is a record with an id, a number, a name, a text, and a list of phases. A **phase** is a property of the plan: a title, what it delivers, and its **gate**, the condition that ends it. A **task** is an issue with a link to the plan and the phase. The plan holds no list of its tasks; ark finds them by their links, as it finds the issues that carry out a decision.

Nobody accepts a plan. What is accepted is the design. A plan is open until it is finished or dropped, and may be changed on the way. Letting the change onto `main` is the yes, as for an issue. The one thing that can't change is the wording of a gate that has been met.

Ids are made on the machine that writes, as for every record. Numbers are worked out from the order in which things reached `main`, as `?42` and `ADR-0007` are today. So 2.4 is the fourth task of phase 2 that landed. It isn't chosen by anyone, isn't stored, and is never given to another task.

**The weakest part is that number.** On a branch a new task has none yet, and a clone without `main`'s history can't work it out. That is also true of issues and decisions today, but a task's number is used more: in branch names and in speech. If people miss it often, the tasks of a plan can land before the work on them starts, which is what the skill asks for anyway.

## 5. Detailed design

### The record

Plans live in `docs/plans/`, laid out as the other logs are: `items/` with one text for each plan, `events/` with its history, and `plan.toml`.

```yaml
# docs/plans/events/7hq2nx4c/20261225T093000Z-m2kd-opened.yaml
type: opened
data:
  name: session-views
  title: Kiro sessions as a view inside the conversation
  template: plan
  template_version: 1
  phases:
    - { id: k3f9, title: See, delivers: "The page, the list and two tools", gate: "In Claude, one card follows a running turn to its end", person: true }
    - { id: w7ax, title: Act, delivers: "Follow-ups and pull requests", gate: "A follow-up from the card runs word for word", person: true }
```

| Event | `data` | Moves state |
| --- | --- | --- |
| `opened` | name, title, template, phases | to `open` |
| `phased` | a phase's id and the fields that change; all of them for a new phase | no |
| `met` | the phase's id, and the gate's words and `person` mark as they were checked | no |
| `cut` | the phase's id; needs a reason | no |
| `closed` | `resolution`: `done` or `dropped`; `dropped` needs a reason | to `closed` |
| `linked`, `unlinked` | `relates-to` toward plans and issues, `implements` toward decisions | no |

The text holds what is prose: the goal, a link to the design, what keeps running, the ground rules and how work is handed over. It can be edited, as an issue's can. The built-in template has these sections, and requires the goal and the design. The separate plan document is no longer needed.

*Trade-off:* phases are data and not headings in the text. Reading them from the text would let people edit a plan in one file, but a heading is as weak a contract as a title.

**The name** is unique in the log, short, lower-case and hyphenated. It is given once and never changes, because branches and speech use it. Two branches that both open `session-views` are caught by `verify` on the second one. If both reach `main`, the name belongs to the plan that landed first, and dropping the other settles it. A name that could be read as another ref, such as `payments`, which is a valid id, or `adr-12`, is refused.

**A closed plan stays closed.** `done` needs every phase met or cut, and neither way of closing is possible while a task is open. New work on the same thing is a new plan. The one thing a closed plan still takes is a `met` or `cut` that settles an error `verify` reports. If another branch changed a phase while this one closed the plan, that change counts, also when its time is later than the closing.

**A phase can be cut** when it turns out not to be needed. It keeps its number, is shown as cut, and isn't counted. A phase with an open task, or one whose gate is met, can't be cut. When two branches do both, `met` wins.

### A task

A task is an issue whose `part-of` link points at a plan and names the phase:

```yaml
# docs/issues/events/m4p8x2kd/…-linked.yaml
type: linked
data: { to: "plan:7hq2nx4c", rel: part-of, phase: w7ax }
```

People and agents write the phase as part of the target, `session-views/2`, so no command or tool gets a new input: `ark link ?57 session-views/2 --rel part-of`, or `parent: "session-views/2"` when the issue is opened.

`opened` carries the same in its `parent`, so a task is opened in one event. An issue has at most one parent, as today, so a task belongs to one plan. A later link to another phase of the same plan moves it; when two branches move it, the later link wins. Its own sub-issues are part of the task and not of the plan.

An issue that was found on the way is linked `relates-to` the task or the plan. It is shown with the plan and counted nowhere.

*Trade-off:* a task can join a plan without an event on the plan. Whoever reads only the plan's history doesn't see it. In return the plan changes only when the plan changes, and two people adding tasks never touch the same record.

### Numbers

- **A plan** has a number in the order in which plans landed, `PLAN-3`, and its name, which people use.
- **A phase** that the plan was opened with has its place in the list: 1, 2, 3. That holds on a branch too. A phase added later takes the next number when it lands, and until then goes by its id, `session-views/w7ax`. So a phase put in between 1 and 2 may be 4: the number is a name, and the order is what depends on what.
- **A task** has its phase's number and its place among the links to that phase, in the order they landed. Links of one commit follow the time in their events, and then the event's id.

A place is taken once, by one issue in one phase. A task that is dropped or moves away leaves a gap. If it comes back, it has its old number.

ark writes the name and the number before the title wherever it shows a task: `session-views/2.4 Pull requests from the card`. Titles don't repeat them. A task that hasn't landed is shown as `session-views/2` and its id. So is every task in a shallow clone: plans have no committed index in the first version, because each write to an issue could make it stale.

Refs are `PLAN-3`, the ids, `session-views`, `session-views/2` or `session-views/w7ax`, and `session-views/2.4`. A phase's id always starts with a letter, so it can't be read as a number. So everything can be named in the branch that makes it.

These numbers hold on the condition that issue numbers rest on today: `main` moves by rebase or squash merges. Merging `main` into a branch and then moving `main` to it can change them.

### Gates

`ark plan met session-views/2 --evidence "…"` says that a gate is met. The evidence is required. It is the event's reason, so it carries who said it and when.

- **A gate marked `person` is a person's.** An agent can't meet it, take the mark away, cut its phase, or drop a plan that still has one open. All four are refused on every surface. One that gets into the log anyway changes nothing: the gate and the plan stay open, and `verify` reports it until a person has settled that gate. The mark is for gates that no test and no log can show, such as how something looks in an app. Agents may meet every other gate, and cut and drop the rest, with a reason that is read in the pull request.
- **A gate can be met when its phase has a task and none of its tasks is open.** A task closed as a duplicate counts as open for as long as the issue it points to is, as it does for a dependency today. The refusal names the tasks.
- **Nothing is left open behind it.** An open task in a phase that is met or cut, or in a closed plan, is an error, whichever came first. Here only the task's own state counts, so an issue that is reopened elsewhere never turns a finished plan red. The way out is to move the task to another phase, or to unlink it.
- **A met gate keeps its words.** `met` records the words that were checked, and changing them or the mark afterwards is refused. The title, and what the phase delivers, can still be corrected.

Two branches can get past the last rule: one changes the gate of phase 2, the other says that it is met. A branch has to be up to date before it is merged, as the adr and issues designs ask, so CI normally catches it there. `verify` compares the gate as it is now with every `met` of that phase that counts, which an agent's on a person's gate doesn't, and reports a gate that none of them matches. Which came first doesn't matter, because times on two machines say little. Someone then checks the gate as it is written and says `met` again, which is allowed exactly when none matches.

*Trade-off:* a gate that was met by mistake can't be taken back. That is stricter than for an issue, which can be reopened, and it is what makes the evidence worth reading later.

### Commands and tools

| Verb | CLI | MCP |
| --- | --- | --- |
| open | `ark plan new` | `plan_open` |
| update the text or title | `ark plan edit` | `plan_update` |
| add, change or cut a phase | `ark plan phase` | `plan_phase` |
| say that a gate is met | `ark plan met` | `plan_met` |
| finish or drop | `ark plan close` | `plan_close` |

Reading and linking use the shared verbs. `ark show session-views` returns the plan with its phases, each with its gate, its tasks and their states, and what relates to it. `ark list --kind plan` returns the open plans with their progress and the gates that can be met now. A task that is closed as done is *done*; one closed any other way is *dropped* and isn't in the total.

`issues ready` stays as it is. It offers tasks, and no longer holds plans and phases that aren't work.

### What it needs from ark

- **The relation layer moves into ledger.** ark v1 leaves it in the issue kind until a third kind needs it, and this is the third. A kind declares which relations it may start, toward which kinds, and what a link keeps besides its target, here the phase. ledger lets each kind follow links in both directions and see the state of what it finds, with how a closed record was closed. So the plan kind counts its tasks, and finds what relates to them, without importing the issue kind.
- **Refs that name more than a record.** `session-views/2` is a plan and one of its phases, and `session-views/2.4` is an issue. The plan kind resolves both, and ark keeps the phase in the link.
- **Numbers within a group.** ledger numbers records by the paths of the files that landed. For tasks it also has to read the `opened` and `linked` events, 176 in kiro-remote today, and count them for each phase.
- **Two releases.** To a version that doesn't know plans, a `part-of` link toward one is an error, and a second link that moves a task to another phase is ignored. By ADR 0j5y197e, one release reads it, and one that comes at least seven days after that has reached `latest` writes it. If ark's first release reads plans, the wait runs while repositories move to it.

### The skill

plan-work opens a plan and its tasks with these tools, and writes neither `docs/plan/<name>.md` nor phase issues. How to cut a design into phases and tasks, when a gate is a good gate, and which work needs a person stay in the skill. ark holds what was decided, and the skill how to decide it.

## 6. Requirements

| Id | Requirement |
| --- | --- |
| PLN-1 | A plan MUST be a kind declared as every other kind is, with no command, tool or server of another shape. |
| PLN-2 | A phase MUST have an id made on the machine that writes it. |
| PLN-3 | What a phase is MUST be read from events and never from the plan's text. |
| PLN-4 | A plan's name MUST be unique in its log, closed plans included, except one dropped because its name was taken. |
| PLN-5 | A name that parses as another ref MUST be refused. |
| PLN-6 | An issue's `part-of` link toward a plan MUST name one of its phases. |
| PLN-7 | The plan's record MUST NOT hold a list of its tasks, or their state. |
| PLN-8 | The number of a plan, an added phase or a task MUST be derived from the first-parent history of `main` and never stored in an event. |
| PLN-9 | A number given on `main` MUST NOT be given to another record, phase or task. |
| PLN-10 | A task without a number MUST be shown with its id. |
| PLN-11 | `met` MUST be refused without evidence. |
| PLN-12 | An agent's event that meets an open gate marked `person`, removes its mark, cuts its phase or drops its plan MUST be refused on every surface. |
| PLN-13 | Such an event found in the log MUST NOT change the state of the plan. |
| PLN-14 | `verify` MUST report such an event until a person has met the gate, cut the phase or dropped the plan. |
| PLN-15 | `met` MUST be refused while the phase has no task or an open one. |
| PLN-16 | `verify` MUST report an open task in a phase that is met or cut, or in a closed plan, as an error. |
| PLN-17 | `verify` MUST report a met gate whose words and mark match no `met` that counts. |
| PLN-18 | `met` MUST be refused while an earlier one that counts matches the gate as it is. |
| PLN-19 | Closing a plan as done MUST be refused, and reported by `verify`, while a phase is neither met nor cut. |
| PLN-20 | A closed plan MUST NOT take another event that changes it, except a `met` or `cut` that settles a finding of `verify`. |
| PLN-21 | An issue that relates to a plan or its tasks MUST be shown with the plan. |
| PLN-22 | An issue that relates to a plan or its tasks MUST NOT count toward its progress. |
| PLN-23 | `cut` and `closed` MUST be refused while a task they concern is open. |
| PLN-24 | `cut` MUST be refused on a phase whose gate is met. |

## 7. Worked examples

**The delete plan, written this way.** `delete-during-a-turn` had 24 issues: the plan, 2 phases, 10 tasks and 11 leftovers.

- Expected: one plan with two phases, and 21 issues, of which 10 are tasks. `ark show delete-during-a-turn` says 10 of 10 tasks done and 2 of 2 gates met, with the 11 leftovers listed as related. Closing it raises no warning about the leftovers that are still open.

**Two branches add a task.** On `main`, phase 2 has tasks 2.1 to 2.3. Branch A opens "Pull requests from the card", branch B "A note for the model". A lands first.

- Expected: on their branches both are shown with their ids. After A lands, A's task is `session-views/2.4`. After B lands, B's is `session-views/2.5`. Neither branch was changed for it, and `verify` has nothing to report.

**A gate is met in the branch that opens the plan.** A small plan is opened with one phase and one task, built, and finished in a single pull request.

- Expected: `ark plan met small-plan/1 --evidence "…"` works on the branch, since the phase is first in the list. The task is shown with its id until the branch lands, and is `small-plan/1.1` after that.

**A gate changes while it is met.** Phase 2's gate says "A follow-up runs word for word". Branch A changes it to "A follow-up runs and a pull request can be linked". Branch B says that the gate is met. Both are merged, A first.

- Expected: `verify` on B, rebased, exits 1: the gate of `session-views/2` was met with other words than it has. B checks the new words and says `met` again. If both had reached `main`, the same second `met` would settle it there.

**An agent and a gate for a person.** Phase 1 of `session-views` is marked `person`. All its tasks are closed. An agent calls `plan_met`, then `plan_phase` without the mark, then `plan_close` with `dropped`.

- Expected: all three are refused, with the gate's words and that a person has to judge it. `ark list --kind plan` shows the gate among those that can be met now.

## 8. Alternatives considered

- **Do nothing: plans stay issues.** Two plans were built so, and the skill could at least link leftovers the right way today. But the titles remain the only contract, and ark would have to learn to read them before it could show a board.
- **Issues that are marked as a plan, a phase or a task.** Less to build, and it doesn't wait for the single package. It was drafted first. It keeps things in the issue log that nobody picks up, and gives an issue fields that mean nothing for most issues.
- **Phases as records of their own.** A phase would have an id everywhere, and could be linked from anything. But it has no life outside its plan, and a plan would be spread over several records that have to be read together.
- **The plan lists its tasks.** Everything stands in one record, and its history shows each task that joined. Every new task then changes the plan, two branches collide on it, and the list has to be kept in step with the issues.
- **Stored task numbers.** They would be there on a branch too. Two branches can choose the same one, which is why ark derives the numbers of issues and decisions.
- **A plan that is accepted, as a decision is.** It would fix what was agreed. But plans change as work teaches something, and each change would need a new acceptance or a plan that supersedes the old one.

## 9. Cross-cutting concerns

- **Trust.** A plan's text steers agents, so it is trusted as an issue's is: once a person has let it onto `main` (teyqf2j9). Until then it is a proposal.
- **Agents.** Opening a plan with ten tasks takes eleven calls: one for the plan with its phases, and one for each task. An agent that asks where a plan stands gets one document.
- **Observability.** Who changed a phase or met a gate, and on what evidence, is in the events.
- **Privacy.** Evidence is text in a repository, which may be public. The skill says so, as it does for an issue's reason.
- **Cost.** Beside the walk through `main`'s history that ark makes already, task numbers need the contents of the issues' `opened` and `linked` events.

## 10. Open questions

None. How a plan is kept, what belongs to it, how it is numbered and who may meet a gate are settled above.
