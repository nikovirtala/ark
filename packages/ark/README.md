# @nikovirtala/ark

ark's kinds in one package, as [ADR-0034](../../docs/adr/decisions/hdfh4bjh-ship-ark-as-one-package-with-ledger-bundled-inside-it.md) decides. It is `private` and isn't released yet. Its version is adr's, 0.12.0, because adr writes its own version into the pins of the setup it writes, and 0.12.0 is the release on npm; ark-package/6.3 sets the first released version, 0.1.0. From here on `main` publishes neither adr nor issues, and `@nikovirtala/adr` and `@nikovirtala/issues` 0.12.0 stay what people run.

adr is in [`src/kinds/adr`](src/kinds/adr), with its [README](src/kinds/adr/README.md) and [changelog](src/kinds/adr/CHANGELOG.md), and issues is in [`src/kinds/issues`](src/kinds/issues), with its [README](src/kinds/issues/README.md) and [changelog](src/kinds/issues/CHANGELOG.md). For now the package builds the binaries `adr` and `issues`, and the library entries of adr (`.` and `./kind`, which issues imports) and of issues (`./issues` and `./issues/kind`).
