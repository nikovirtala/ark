# Comments in ci.yml and check-commit.sh say the root depends on adr

## Goal
Two comments say what no longer is true, and say it correctly.

## Notes
Found in ark-package/3.3 (pull request #189), where the workspace's last package folder named after a tool went away. .github/workflows/ci.yml (the select step: "the root depends on adr for its git hooks") and scripts/check-commit.sh ("ledger -> adr -> issues. The root depends on adr for its git hooks") name packages that were folders of their own. Since ark-package/3.2 and 3.3, adr and issues are kinds of @nikovirtala/ark, which the root depends on for its git hooks (and for the adr and issues binaries); the dependents of ledger are ark. Only comments are wrong: the filters work. Not fixed in the move, which changes no behaviour.

## Done when
- Both comments name @nikovirtala/ark as what the root depends on, and the dependents as ledger and ark
- No line other than a comment changes
