import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/kinds/adr/index.ts",
    kind: "src/kinds/adr/kind.ts",
    cli: "src/kinds/adr/cli.ts",
    "issues-index": "src/kinds/issues/index.ts",
    "issues-kind": "src/kinds/issues/kind.ts",
    "issues-cli": "src/kinds/issues/cli.ts",
  },
  format: "esm",
  platform: "node",
  target: "node24",
  // Declarations come from `tsc -b` (dist/types), which already ran: keep them. Clean only the
  // bundles, so stale hashed chunks from earlier builds are never packed.
  dts: false,
  clean: ["dist/*.js", "dist/*.js.map"],
  fixedExtension: false,
  sourcemap: true,
});
