# issues new reports an empty required section as leftover guidance

## Summary
`issues new` without `--section` for a required section fails with `section Done when still contains its guidance text [template/guidance-left]`. Nothing was written there, and the message does not say which `--section` id to pass.

## Steps to reproduce
1. `issues new "x" --no-edit --section goal=y` with the task template.

## Expected
An error naming the empty required section and the flag that fills it, such as `required section done (Done when) is empty: pass --section done=<markdown>`.

## Actual
`not opened`, then the guidance-left finding, which reads as if the person had left template text in.

## Done when
- The case above names the section id and the flag; `template/guidance-left` stays for text that really is the guidance.
