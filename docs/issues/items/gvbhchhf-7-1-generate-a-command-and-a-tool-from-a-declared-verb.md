# ark-package/7.1 Generate a command and a tool from a declared verb

## Goal
A kind can declare a write verb, and ark builds the CLI command, the MCP tool and its input schema from it. adr's `note` and `withdraw` go first.

## Notes
docs/design/ark-package.md, "Verbs" and "Policies". ARK-4, ARK-5, ADR-0035. Touches `packages/ark/src/verbs/` (new) and adr's two verbs.

- `note` is one event and nothing else. `withdraw` has a call check, the own-proposal rule, so the two together show whether a declaration can name a policy without holding it.
- The comparison of 1.1 and 1.2 gets the published 0.1 as a second baseline, which the rest of the phase is held to.
- A verb without a handler appends its event through ledger's write path.

## Done when
- `--help` and `tools/list` for both verbs are the same as 0.1's, byte for byte
- Their tests pass unchanged, refusals included
- The hand-written command and tool of both are gone
- A declaration that names an unknown policy, handler or event fails a test
