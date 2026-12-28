# ark-package/6.2 Write the documentation for one package

## Goal
The READMEs, the pages and the agent instructions describe ark as it is.

## Notes
ARK-26, and every page that names the two packages: `README.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`, `docs/README.md`, `docs/00` to `03`, the issue and pull request templates, the packages' READMEs. Read the documentation skill in nikovirtala/skills first. `CONTRIBUTING.md` says that a changeset for ark names the kinds it changes.

## Done when
- One README for `@nikovirtala/ark`, with install, the commands, the server, config, and moving from adr and issues
- Every command in it runs, checked against the packed package
- Links resolve, and no page but the root README tells anyone to install the old packages. The root README changes with 6.14, because `latest` is the placeholder until 6.5
- The links that the published 0.12.0 prints (`packages/adr#agent-setup`, `packages/issues#…`) still lead somewhere useful
