import { UsageError } from "@nikovirtala/ledger/cli";
import { KINDS } from "../kinds.js";

/** What `ark help mcp` and `ark mcp --help` print. */
export function arkMcpHelp(): string {
  return [
    "Usage: ark mcp",
    "",
    `Serve the kinds this repository has (${KINDS.map((k) => k.name).join(", ")}) as one MCP server over stdio, until the`,
    "client goes. Start it from an MCP client, in the repository. A kind the repository doesn't",
    "have, because it has neither the kind's config file nor an event under its default root,",
    "adds no tools, prompts, resources or skills. A repository with no kind exits 2.",
    "",
    "Who a write is recorded for comes from the environment: ARK_ON_BEHALF_OF (an email address,",
    "else the git identity) and ARK_AGENT (the agent name when the client sends none).",
    "",
    "At start it checks npm's latest dist-tag of @nikovirtala/ark in the background and, when it is",
    "behind, says so in the text of its answers. ARK_REGISTRY_URL sets another registry, or `off`",
    "for no check and no request.",
    "",
    "Options:",
    "  -h, --help     show help",
    "  -V, --version  print the version",
    "",
    "It takes no --json (stdout carries JSON-RPC), no --ref and no --root. To keep a log elsewhere,",
    "set [log] root in <kind>.toml at the repository root, or use `ark <kind> --root <dir>`.",
    "",
  ].join("\n");
}

/**
 * What `ark mcp [args…]` was asked: `help`, `version`, or `serve`. `args` are the tokens of the
 * command line besides `mcp`, those before it too. Throws `UsageError` for an option or argument
 * it doesn't take, and for the ones it names to refuse: `--json`, `--ref` and `--root`.
 */
export function parseMcpArgs(args: readonly string[]): "help" | "version" | "serve" {
  let help = false;
  let version = false;
  const refusals: UsageError[] = [];
  const refuse = (e: UsageError) => void refusals.push(e);
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    const flag = token.split("=")[0] ?? token;
    if (token === "-h" || token === "--help") help = true;
    else if (token === "-V" || token === "--version") version = true;
    else if (token === "--json") {
      refuse(new UsageError("ark mcp speaks JSON-RPC on stdout; it takes no --json"));
    } else if (flag === "--ref") {
      if (token === "--ref") i++;
      refuse(new UsageError("ark mcp does not take --ref: it serves the work tree as it is"));
    } else if (flag === "--root") {
      if (token === "--root") i++;
      refuse(
        new UsageError(
          "ark mcp does not take --root: it serves every kind the repository has, and --root names one log; set [log] root in <kind>.toml at the repository root, or use `ark <kind> --root <dir>`",
        ),
      );
    } else if (token.startsWith("-") && token !== "-") {
      throw new UsageError(`unknown option ${JSON.stringify(token)} for ark mcp`);
    } else {
      throw new UsageError(`unexpected argument ${JSON.stringify(token)}; ark mcp takes none`);
    }
  }
  if (help) return "help";
  if (version) return "version";
  if (refusals[0] !== undefined) throw refusals[0];
  return "serve";
}
