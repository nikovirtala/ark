# The git hooks fail where the tools run only through npx

## Summary
The git hooks that `<tool> hooks install` writes (pre-commit, pre-push, commit-msg, post-merge) look for `node_modules/.bin/<tool>` or `<tool>` on PATH. A repository that runs the tools only through `npx @nikovirtala/<tool>@<pin>`, as its MCP config does, has neither, so every commit and push fails. ?97 is the same gap in the index merge driver.

## Steps to reproduce
1. In a repository with no package.json (nikovirtala/skills), with adr and issues 0.10.0 set up and their hooks installed, and with neither tool installed globally.
2. Run `git push`.

## Expected
The hooks run `adr verify` and `issues verify` with the pinned version and the push goes through.

## Actual
```
ark hooks: 'adr' is registered for pre-push but not installed; install it or run 'adr hooks uninstall'
ark hooks: 'issues' is registered for pre-push but not installed; install it or run 'issues hooks uninstall'
error: failed to push some refs to 'https://github.com/nikovirtala/skills.git'
```

The only fixes today are to hand-edit the generated hooks, which `hooks install` overwrites, or to put wrapper scripts in a gitignored `node_modules/.bin`, which each clone has to repeat.

## Done when
- `git commit` and `git push` run every registered step in a repository with no `node_modules` and no global install.
- Reinstalling the hooks keeps that working.
- A test covers a repository whose only way to run the tool is the version the setup pinned.
