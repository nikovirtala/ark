import {
  Git,
  type GitOptions,
  readSetupConfig,
  readToolConfig,
  type TreeReader,
  worktreeReader,
} from "@nikovirtala/ledger";

/** The tools whose `[setup.pins]` name an exact version of the package this server is part of. */
const PIN_TOOLS = ["ark", "adr", "issues"] as const;

/** Where each tool's config may be: at the repository root or in the tool's default log root. */
const CONFIGS = [
  ["adr", "adr.toml"],
  ["adr", "docs/adr/adr.toml"],
  ["issues", "issues.toml"],
  ["issues", "docs/issues/issues.toml"],
] as const;

/** The MCP configs of the harnesses that run `ark mcp` through `npx`. */
const MCP_CONFIGS = [".mcp.json", ".kiro/settings/mcp.json"] as const;

// `@nikovirtala/ark@1.2.3`, and not `@latest`, `@next` or a range, in the arguments of an entry.
const EXACT_ENTRY = /@nikovirtala\/ark@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?![0-9A-Za-z.@-])/;

async function pinsInConfigs(tree: TreeReader): Promise<boolean> {
  for (const [tool, path] of CONFIGS) {
    try {
      const config = await readToolConfig(tree, path);
      if (config === null) continue;
      const pins = readSetupConfig(config, path, tool).pins;
      if (PIN_TOOLS.some((t) => pins[t] !== undefined)) return true;
    } catch {
      // A config that doesn't parse is the kind's loader's to report, not this note's.
    }
  }
  return false;
}

async function pinInMcpConfigs(tree: TreeReader): Promise<boolean> {
  const decoder = new TextDecoder();
  for (const path of MCP_CONFIGS) {
    const bytes = await tree.read(path).catch(() => null);
    if (bytes !== null && EXACT_ENTRY.test(decoder.decode(bytes))) return true;
  }
  return false;
}

/** Whether `tree` pins an exact version of ark, in `[setup.pins]` or in an MCP config. */
export async function pinnedIn(tree: TreeReader): Promise<boolean> {
  return (await pinsInConfigs(tree)) || (await pinInMcpConfigs(tree));
}

/**
 * Whether the repository at `cwd` pins an exact version, read once from its work tree: `ark`,
 * `adr` or `issues` under `[setup.pins]` in `adr.toml` or `issues.toml`, or an MCP entry that runs
 * `@nikovirtala/ark@<x.y.z>` (not `@latest` or `@next`). A repository that can't be read isn't pinned.
 */
export async function isPinned(cwd: string, gitOptions?: GitOptions): Promise<boolean> {
  try {
    return await pinnedIn(worktreeReader(await Git.open(cwd, gitOptions)));
  } catch {
    return false;
  }
}
