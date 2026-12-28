# Bind promote.yml's npm identity to main with a GitHub environment

## Goal
npm's trusted publisher for promote.yml names the repository and the workflow file, not the branch, so a branch with an edited promote.yml that is started by hand can ask npm for the dist-tag token. Make that impossible.

## Notes
Found while building ?130 (docs: https://docs.npmjs.com/trusted-publishers, the optional Environment name field). The jobs of promote.yml refuse to run off main (`if` on both jobs, and the script checks GITHUB_REF), but a branch that deletes those lines is not bound by them. A GitHub environment (for example `promote`) whose deployment branches are restricted to main, named in the move job (`environment: promote`) and typed into the npm configuration, makes npm refuse a token for any other ref. It also allows required reviewers. The owner steps and the workflow change belong together, so RELEASING.md's setup changes too.

## Done when
A run of promote.yml started from a branch other than main can't get an npm token, shown in the steps of RELEASING.md and the workflow. The ledger test of promote.yml checks the environment on the move job.
