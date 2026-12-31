/**
 * Test-only: which sources the built chunks of `dist/` hold, from their source maps. ledger is
 * bundled into ark's chunks, so its MCP code is no file of its own; a chunk is MCP code when its
 * sources say so.
 */
import { readFileSync } from "node:fs";
import { posix } from "node:path";

/**
 * Sources that are MCP code: ledger's MCP entry (bundled from its build, `ledger/dist/mcp.js`, or
 * from its source), ark's `src/mcp/` and a kind's `mcp/` folder. The loader of `<kind> mcp`
 * (`cli/mcp.ts`) and `cli/mcp-args.ts` are not MCP code: they run before anything is loaded.
 */
export const MCP_SOURCE: readonly RegExp[] = [
  /(?:^|\/)ledger\/(?:src\/mcp\/|dist\/mcp\.js$)/,
  /(?:^|\/)src\/mcp\//,
  /(?:^|\/)kinds\/[^/]+\/mcp\//,
];

/** The sources that the source map of each of `files` (built `.js` files) names; none for a file with no map. */
export function sourcesOf(files: readonly string[]): string[] {
  return files.flatMap((f) => {
    try {
      const map = JSON.parse(readFileSync(`${f}.map`, "utf8")) as { sources: string[] };
      return map.sources.map((s) => posix.normalize(s));
    } catch {
      return [];
    }
  });
}

/** The sources of `sources` that are MCP code. */
export const mcpSources = (sources: readonly string[]): string[] =>
  sources.filter((s) => MCP_SOURCE.some((re) => re.test(s)));
