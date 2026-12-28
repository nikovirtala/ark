# ark-package/5.2 Write one server entry with ark init

## Goal
`ark init` writes one `ark` entry per harness for every kind the repository has, in place of the pieces that adr's and issues' init wrote.

## Notes
docs/design/ark-move.md, "Moving a repository over". ARK-22, ARK-46 (init's half), and `@latest` entries for ARK-43. Touches `packages/ledger/src/surfaces/{ark-setup,setup,setup-*,tool-init}.ts` and ark's `init`.

- The entry is `npx -y --prefer-online @nikovirtala/ark@latest mcp`, and an exact version where `[setup.pins]` names one, as ark's own will. The `@latest` form is built only here and not in the old two-entry setup: a repository then changes once, and the old setup reads the other tool's version from its MCP entry, so it would stop running that tool's hooks.
- The lock loses the pieces that are replaced. A piece someone edited is kept, with the `--force` that replaces it. `[setup]` tables that differ are an error naming the key.
- One commit when every log has `auto_commit`, otherwise staged. The commit is `chore: set up ark` unless `-m` says otherwise.
- It takes the flags that the old inits take with `--setup`. `adr init` and `issues init` still start a log, and with `--setup` they do what `ark init` does.
- R4, R9 and R10 of `docs/03-setup-v1.md` change with this.

## Done when
- On a fixture with 0.12.0's setup: one MCP entry per harness, the old pieces gone from `ark-setup.lock`
- The commit's message, and staging without a commit when one log has `auto_commit` off
- `adr init --setup` and `issues init --setup` give the same files as `ark init`
- A second run changes nothing
- Nothing under the logs is written, and a log without a config stays without one
- An edited piece is kept and named
- With no kind, exit 2 with the two commands that start one
