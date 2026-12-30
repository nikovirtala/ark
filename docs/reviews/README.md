# Reviews

This folder holds three forms of review. Tell them apart by the front matter, not by the file name.

| Form | File name | What it is | Read it as |
| --- | --- | --- | --- |
| Code review | `<date>-pr-<number>.md`, such as `2026-12-30-pr-171.md` | The record of the review of one pull request, with YAML front matter that starts `schema: code-review/v1`. Written by the reviewer when the rounds end, by the `code-review` skill's `references/review-file.md`. | Evidence of what was checked, found and left unchecked in that pull request. It is learning material for the review kind (issue `0t30esh1`). |
| Design review | `<date>-<design>.md`, such as `2026-11-27-factory-v1.md` | A dated review of a design doc, pinned to the commit it reviewed. | A record, not guidance. Its findings were settled in the revision that followed; the design doc says what holds now. |
| Late report | `<date>-pr-<number>.md`: `2026-12-29-pr-180.md`, `2026-12-29-pr-181.md`, `2026-12-29-pr-185.md` and `2026-12-30-pr-187.md` | A report written after the merge, from chat, because the review prompts told the reviewers to write no file. It has no front matter and says that it doesn't follow `code-review/v1`. | Input for the review kind (issue `0t30esh1`), showing what a record needs. Not a code review file: it has no verdict, patch id or requirement count to read. The four stay where they are. |

A code review file starts with the front matter line `schema: code-review/v1`; the other two forms have none. A program that reads `docs/reviews/` reads only the files that start with that line, and never goes by the name: the four late reports match `*-pr-<number>.md` and aren't code reviews.

Every review of a pull request ends in a code review file here (AGENTS.md, "Review findings"). Design reviews are written by hand, and don't file issues.
