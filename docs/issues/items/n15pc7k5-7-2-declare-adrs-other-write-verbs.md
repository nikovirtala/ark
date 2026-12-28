# ark-package/7.2 Declare adr's other write verbs

## Goal
`propose`, `update-draft`, `accept`, `reject`, `deprecate`, `supersede` and `scope` are declared.

## Notes
docs/design/ark-package.md, "Verbs". ARK-4, ARK-5, ARK-6, ARK-14, ARK-16, ARK-17. Touches `packages/ark/src/kinds/adr/` only.

The design calls this its weakest part. Count the verbs that need a handler and put the number in the pull request. If it is more than half, the declaration shrinks to names, input, policies and description, as the design says, and 7.3 follows that.

## Done when
- As in 7.1 for each verb
- Every refusal in the comparison of 1.2 is still refused
- The number of verbs with a handler, and what each handler does
