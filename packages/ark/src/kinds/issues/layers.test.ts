import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// issues' import rules (design "Module layout"), copied from adr's layers.test.ts:
// - kind.ts and kind/** import only @nikovirtala/ledger and ./kind/**, so the ./kind entry stays
//   free of CLI and MCP code, and of adr;
// - only cli.ts and cli/** import @nikovirtala/ledger/cli or ./cli/**;
// - only tests and test-support/** import @nikovirtala/ledger/testing or ./test-support/**;
// - the library imports adr only as ../adr/kind.ts (adr's kind entry); tests and test-support/**
//   may import ../adr/ to set up decision logs;
// - only mcp/**, tests and test-support/** import @nikovirtala/ledger/mcp or the MCP SDK, and only
//   cli/mcp.ts, tests and test-support/** import ./mcp/**, so only `issues mcp` loads MCP code.

const SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const isTest = (file: string) => file.endsWith(".test.ts");
const isKindFile = (file: string) => file === "kind.ts" || file.startsWith("kind/");
const isCliFile = (file: string) => file === "cli.ts" || file.startsWith("cli/");
const isTestSupport = (file: string) => file.startsWith("test-support/");
const isAdrPackage = (spec: string) =>
  spec.startsWith("../adr/") || spec === "@nikovirtala/ark" || spec.startsWith("@nikovirtala/ark/");
const isMcpFile = (file: string) => file.startsWith("mcp/");
const isMcpPackage = (spec: string) =>
  spec === "@nikovirtala/ledger/mcp" || /^@modelcontextprotocol\/sdk(?:\/|$)/.test(spec);

/**
 * Import targets: relative ones as `.ts` paths relative to issues' own folder (adr's files are
 * `../adr/…` however the specifier climbs and re-enters), packages as given.
 */
function importsOf(file: string, source: string): string[] {
  return [...source.matchAll(SPECIFIER)].map((m) => {
    const spec = m[1] ?? "";
    if (!spec.startsWith(".")) return spec;
    const resolved = relative(src, resolve(src, posix.dirname(file), spec))
      .split("\\")
      .join("/");
    return resolved.endsWith(".js") ? `${resolved.slice(0, -3)}.ts` : resolved;
  });
}

/** The rules over a map of src-relative file → its import targets. */
function violations(graph: ReadonlyMap<string, readonly string[]>): string[] {
  const out: string[] = [];
  for (const [file, targets] of graph) {
    const testing = isTest(file) || isTestSupport(file);
    for (const target of targets) {
      if (isKindFile(file) && !isTest(file)) {
        const ok = target === "@nikovirtala/ledger" || target.startsWith("kind/");
        if (!ok)
          out.push(
            `${file}: the kind may import only @nikovirtala/ledger and kind/, not ${target}`,
          );
      }
      if (!isCliFile(file) && (target === "@nikovirtala/ledger/cli" || isCliFile(target))) {
        out.push(`${file}: only cli.ts and cli/ may import ${target}`);
      }
      const testOnly = target === "@nikovirtala/ledger/testing" || isTestSupport(target);
      if (testOnly && !testing) {
        out.push(`${file}: only tests and test-support/ may import ${target}`);
      }
      if (isAdrPackage(target) && target !== "../adr/kind.ts" && !testing) {
        out.push(`${file}: the library may import adr only as ../adr/kind.ts, not ${target}`);
      }
      if (target.startsWith("../") && !target.startsWith("../adr/") && !testing) {
        out.push(`${file}: the library may not import ${target}, which is outside issues`);
      }
      if (isMcpPackage(target) && !isMcpFile(file) && !testing) {
        out.push(`${file}: only mcp/ may import ${target}`);
      }
      if (isMcpFile(target) && !isMcpFile(file) && file !== "cli/mcp.ts" && !testing) {
        out.push(`${file}: only cli/mcp.ts may import ${target}`);
      }
    }
  }
  return out;
}

const src = fileURLToPath(new URL(".", import.meta.url));

function sourceGraph(): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const file = relative(src, join(entry.parentPath, entry.name)).split("\\").join("/");
    graph.set(file, importsOf(file, readFileSync(join(src, file), "utf8")));
  }
  return graph;
}

describe("issues layering", () => {
  it("holds for the sources", () => {
    const graph = sourceGraph();
    expect(graph.has("kind.ts")).toBe(true);
    expect(violations(graph)).toEqual([]);
  });

  it("reports each rule on a synthetic graph", () => {
    const graph = new Map<string, string[]>([
      ["kind.ts", ["@nikovirtala/ledger", "kind/schemas.ts", "log.ts"]],
      ["kind/rules.ts", ["../adr/kind.ts", "kind/reduce.ts"]],
      ["kind/graph.ts", ["@nikovirtala/ledger/cli"]],
      ["log.ts", ["cli/text.ts", "../adr/index.ts", "../adr/kind.ts"]],
      ["views.ts", ["@nikovirtala/ledger/testing", "test-support/events.ts"]],
      ["cli/list.ts", ["@nikovirtala/ledger/cli", "log.ts"]],
      ["cli.ts", ["cli/commands.ts"]],
      ["test-support/cli.ts", ["@nikovirtala/ledger/testing", "../adr/index.ts", "kind.ts"]],
      ["e2e.test.ts", ["test-support/events.ts", "../adr/index.ts"]],
      ["write.ts", ["@nikovirtala/ledger/mcp", "@modelcontextprotocol/sdk/types.js"]],
      ["cli/show.ts", ["mcp/server.ts"]],
      ["cli/mcp.ts", ["mcp/server.ts", "@nikovirtala/ledger/cli"]],
      ["mcp/server.ts", ["@nikovirtala/ledger/mcp", "mcp/tools.ts", "cli/text.ts"]],
      ["mcp/read-tools.test.ts", ["@modelcontextprotocol/sdk/client/index.js", "mcp/server.ts"]],
      ["apply.ts", ["../../ledger/src/index.ts", "../adr/kind.ts"]],
    ]);
    expect(violations(graph)).toEqual([
      "kind.ts: the kind may import only @nikovirtala/ledger and kind/, not log.ts",
      "kind/rules.ts: the kind may import only @nikovirtala/ledger and kind/, not ../adr/kind.ts",
      "kind/graph.ts: the kind may import only @nikovirtala/ledger and kind/, not @nikovirtala/ledger/cli",
      "kind/graph.ts: only cli.ts and cli/ may import @nikovirtala/ledger/cli",
      "log.ts: only cli.ts and cli/ may import cli/text.ts",
      "log.ts: the library may import adr only as ../adr/kind.ts, not ../adr/index.ts",
      "views.ts: only tests and test-support/ may import @nikovirtala/ledger/testing",
      "views.ts: only tests and test-support/ may import test-support/events.ts",
      "write.ts: only mcp/ may import @nikovirtala/ledger/mcp",
      "write.ts: only mcp/ may import @modelcontextprotocol/sdk/types.js",
      "cli/show.ts: only cli/mcp.ts may import mcp/server.ts",
      "mcp/server.ts: only cli.ts and cli/ may import cli/text.ts",
      "apply.ts: the library may not import ../../ledger/src/index.ts, which is outside issues",
    ]);
  });

  it("sees adr's files whichever way a specifier climbs out of issues and comes back", () => {
    const from = (spec: string) => importsOf("log.ts", `import { x } from "${spec}";`);
    expect(from("../adr/index.js")).toEqual(["../adr/index.ts"]);
    expect(from("../../kinds/adr/index.js")).toEqual(["../adr/index.ts"]);
    expect(from("../../../src/kinds/adr/index.js")).toEqual(["../adr/index.ts"]);
    expect(importsOf("kind/rules.ts", 'import "../../../kinds/adr/kind.js";')).toEqual([
      "../adr/kind.ts",
    ]);
    expect(from("./kind/rules.js")).toEqual(["kind/rules.ts"]);
    expect(violations(new Map([["log.ts", from("../../kinds/adr/index.js")]]))).toEqual([
      "log.ts: the library may import adr only as ../adr/kind.ts, not ../adr/index.ts",
    ]);
  });

  it("imports adr's kind in one module of the library", () => {
    // `link-kinds.ts` names the kinds an issue can link to and hands them over; log.ts, sources.ts
    // and verify.ts read what they need of adr from it (ark-package 1.5, and 3.6 after it).
    const importers = [...sourceGraph()]
      .filter(([file]) => !isTest(file) && !isTestSupport(file))
      .filter(([, targets]) => targets.some(isAdrPackage))
      .map(([file]) => file);
    expect(importers).toEqual(["link-kinds.ts"]);
  });
});
