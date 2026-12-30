import { defineConfig } from "tsdown";

// The package exports only its binaries and ./package.json (ADR-0036), so the bundles are the CLIs.
export default defineConfig({
  entry: {
    cli: "src/kinds/adr/cli.ts",
    "issues-cli": "src/kinds/issues/cli.ts",
    ark: "src/cli.ts",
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
