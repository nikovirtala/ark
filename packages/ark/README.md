# @nikovirtala/ark

ark's kinds in one package, as [ADR-0034](../../docs/adr/decisions/hdfh4bjh-ship-ark-as-one-package-with-ledger-bundled-inside-it.md) decides. It is `private` and isn't released yet. Its version is adr's, 0.12.0, because adr writes its own version into the pins of the setup it writes, and 0.12.0 is the release on npm; ark-package/6.3 sets the first released version, 0.1.0. From here on `main` publishes neither adr nor issues, and `@nikovirtala/adr` and `@nikovirtala/issues` 0.12.0 stay what people run.

adr is in [`src/kinds/adr`](src/kinds/adr), with its [README](src/kinds/adr/README.md) and [changelog](src/kinds/adr/CHANGELOG.md), and issues is in [`src/kinds/issues`](src/kinds/issues), with its [README](src/kinds/issues/README.md) and [changelog](src/kinds/issues/CHANGELOG.md). For now the package builds the binaries `ark`, `adr` and `issues`. It exports only `./package.json`: no library entry and no kind subpath, as [ADR-0036](../../docs/adr/decisions/xg56zcmw-keep-each-kind-apart-from-cli-and-mcp-code-inside-the-ark.md) decides, and `src/kind-boundaries.test.ts` fails when a kind module reaches another kind, a CLI module or an MCP module.

## The `ark` command

`ark adr …` and `ark issues …` run the tools `adr` and `issues`, and the binaries `adr` and `issues` run the same code: `ark adr list` and `adr list` print, exit and write the same. Each kind's code is loaded only when it is named, so `ark adr …` never loads issues' code, `ark issues …` never loads adr's CLI, and neither loads MCP code unless its `mcp` command runs.

- `ark`, `ark --help`, `ark -h` and `ark help` print the commands and exit 0. `ark help adr` and `ark help issues [command]` print the kind's help.
- `ark --version` and `ark -V` print the version.
- An unknown command or flag (`ark bogus`, `ark --bogus`, `ark help bogus`) exits 2 and names the commands that exist; with `--json` it also writes an `ark-error/v1` document on stdout.
- Flags before the kind (`ark --json adr list`, `ark --root <dir> --ref HEAD issues list`) go to the kind in front of its own arguments, and the tools take globals anywhere. `-h`, `--help`, `-V` and `--version` before a kind print ark's help or version instead, but an unknown command still exits 2 (`ark --help bogus`), and so does a `--root` or `--ref` with no value after it (`ark --root`, `ark help --ref`). `ark help [flags] <kind> [command]` takes the same flags, `--root` and `--ref` with their values.
- `ark mcp` and the commands that work over every kind (`show`, `list`, `verify` and the rest) come later.
