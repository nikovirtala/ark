import { defineConfig } from "vitest/config";

// Every `src/**/*.test.ts` belongs to exactly one project (src/vitest-projects.test.ts checks it):
// the kinds that need a setting of their own have a project, and `ark` takes everything else.
const ADR = "src/kinds/adr/**/*.test.ts";
const ISSUES = "src/kinds/issues/**/*.test.ts";

export default defineConfig({
  test: {
    // The property suites of issues fold hundreds of generated logs; under a full parallel run they
    // need more than the default 5 seconds. adr's tests keep the default.
    projects: [
      { test: { name: "ark", include: ["src/**/*.test.ts"], exclude: [ADR, ISSUES] } },
      { test: { name: "adr", include: [ADR] } },
      { test: { name: "issues", include: [ISSUES], testTimeout: 60_000 } },
    ],
  },
});
