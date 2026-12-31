import type { SharedVerb, SharedVerbName } from "./types.js";

/**
 * The entry of a verb that isn't built yet: neither on the CLI nor over MCP. The task that builds
 * the verb replaces this call with its own entry in the verb's file, and sets `visible` when the
 * CLI command is ready (and, in the task that lists the tools, `mcp.visible`).
 */
export function notBuilt(name: SharedVerbName, summary: string): SharedVerb {
  const missing = (what: string) => new Error(`ark ${name}: the ${what} isn't built yet`);
  return {
    name,
    cli: {
      name,
      summary,
      visible: false,
      help() {
        throw missing("command");
      },
      async run() {
        throw missing("command");
      },
    },
    mcp: {
      name: `ark_${name}`,
      visible: false,
      build() {
        throw missing("tool");
      },
    },
  };
}
