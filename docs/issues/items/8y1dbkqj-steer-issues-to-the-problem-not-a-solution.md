# Steer issues to the problem, not a solution

## Goal
An issue someone files, person or agent, says what is wrong, for whom, and what will be true once it is solved, with the evidence. The person who takes it up decides how to solve it after checking the facts. Today issues often prescribe a solution instead, and the solution can rest on an assumption nobody checked, which then misleads whoever picks the issue up.

It happened with ?89 (yzeb0ghr). Its Proposal said a merge driver would render `index.md` "from the events in the work tree (which git has already merged)". A test on git 2.56 showed that during a rebase or merge the other side's events are in neither the work tree, nor the index, nor HEAD, so the proposed design could not work as written. Its Done when was also phrased around the solution ("With the driver installed…", "A decision records the driver…"), so an implementer following it would have built toward the wrong design. The mistake surfaced only because the prompt writer tested the premise before handing the issue to a coding agent.

## Notes
What pushes issues toward solutions today:

- The `feature` template, built in (`packages/issues/src/templates/builtin.ts`) and ark's own copy (`docs/issues/templates/feature.md`), has a required Proposal section whose guidance is "What to build, from the user's side". Every feature issue has to name a solution.
- The skill the tool ships (`packages/issues/src/skill.ts`, written as `.claude/skills/issues/SKILL.md`) tells agents when to open an issue, not how to write one.

Decided with Niko on 2026-11-28:

- The guidance on writing an issue belongs to the issues tool, which ships it to every repository that uses it: as a file, over MCP, or both.
- The templates change too. Solution ideas still have a place, an optional section for suggestions that a reader can tell apart from the problem and the goal.

Ideas (not checked):

- Each suggestion could name the assumption it rests on, so the implementer knows what to verify first. In ?89 that was "the events are already merged in the work tree".
- `packages/issues/src/mcp/prompts.ts` already serves MCP prompts and may be one way to ship the guidance.

## Done when
- No template the issues tool ships, built in or ark's own, requires a solution. Solution ideas have an optional section, and its guidance says they are suggestions to verify.
- An agent in a repository set up with `issues init --setup` gets the guidance on writing an issue from what the tool ships, without anything ark-specific.
- Given the notes ?89 was filed from, an agent following that guidance files an issue whose goal and Done when name an outcome, not a mechanism, and keeps the merge-driver idea in the optional section with the assumption it rests on.
- Issues opened from the current templates still render, verify and edit as before.
