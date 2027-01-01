import type { TreeReader } from "../git/tree.js";
import { mergeDriverAttributeLine } from "../hooks/merge-driver.js";
import { EXACT_VERSION } from "../hooks/shim.js";
import { normalizeLayout } from "../identity/layout.js";
import { readToolConfig } from "../sources/config.js";
import { stringifyJson } from "./setup.js";
import type { Harness, HarnessShared, McpServerEntry } from "./setup-claude.js";
import { mcpStdioServer } from "./setup-claude.js";
import { readSetupConfig } from "./setup-config.js";
import {
  beforeEditScript,
  type HookLog,
  hasReady,
  protectedPatterns,
  protectLogsScript,
  recordsOf,
  sessionStartScript,
} from "./setup-hook-scripts.js";
import type { ToolSetup } from "./tool-init.js";
import { commitsIndex, type ToolLog } from "./tool-log.js";

/**
 * The agent setup the ark tools write, built per tool: each tool pins its own running version,
 * writes its own MCP server, and the shared hook scripts and deny rules cover every ark tool whose
 * config is in the repository. Nothing here is particular to ark's own repository: what is (its
 * previous-release pins, its build-safe `prepare`, a note about why) comes from the `[setup]` table
 * of the tool's own config ({@link readSetupConfig}), so `init` reproduces ark's committed setup
 * (R9) while any other repository gets the generic one (R10; docs/03-setup-v1.md "Every other
 * repository").
 *
 * A new tool or harness is a row in {@link ARK_TOOLS} or a harness module; no function below
 * names `adr` or `issues`.
 */
export type SetupPins = Readonly<Record<string, string>>;

/** The `ARK_AGENT` value each harness's MCP config carries. */
const AGENT: Readonly<Record<Harness, string>> = { claude: "claude-code", kiro: "kiro" };

/** One ark tool, as the shared setup knows it. */
export interface ArkTool {
  readonly tool: string;
  readonly pkg: string;
  readonly defaultRoot: string;
  /** Paths below the log root only the tool writes, besides `events/` and `index.md`. */
  readonly also: readonly string[];
  /** What the log holds, in the hooks' words. */
  readonly records: string;
  /** Commands the session-start hook runs after `list --since`. */
  readonly sessionCommands: readonly string[];
}

/** The ark tools the shared setup serves, in the order the shared files list them. */
export const ARK_TOOLS: readonly ArkTool[] = [
  {
    tool: "adr",
    pkg: "@nikovirtala/adr",
    defaultRoot: "docs/adr",
    // Decision bodies freeze when accepted, so they change only through the tool (ADR-0021).
    also: ["decisions/"],
    records: "decisions",
    sessionCommands: [],
  },
  {
    tool: "issues",
    pkg: "@nikovirtala/issues",
    defaultRoot: "docs/issues",
    also: [],
    records: "issues",
    sessionCommands: ["ready"],
  },
];

/** The README section on the agent setup, which the generated scripts link. */
function readmeLink(tool: string): string {
  return `https://github.com/nikovirtala/ark/tree/main/packages/${tool}#agent-setup`;
}

/** The exact version `pkg` is pinned at in a harness's MCP config, or `null`. */
export async function pinInMcpConfig(
  tree: TreeReader,
  tool: Pick<ArkTool, "tool" | "pkg">,
): Promise<string | null> {
  for (const file of [".mcp.json", ".kiro/settings/mcp.json"]) {
    const bytes = await tree.read(file);
    if (bytes === null) continue;
    try {
      const doc = JSON.parse(new TextDecoder().decode(bytes)) as {
        mcpServers?: Record<string, { args?: unknown }>;
      };
      const args = doc.mcpServers?.[tool.tool]?.args;
      for (const a of Array.isArray(args) ? args : []) {
        const m = typeof a === "string" ? new RegExp(`^${tool.pkg}@(\\S+)$`).exec(a) : null;
        if (m?.[1] !== undefined) return m[1];
      }
    } catch {
      // a config that isn't JSON pins nothing
    }
  }
  return null;
}

/**
 * The exact version of `tool` the repository pins, which its git hooks and merge driver run through
 * `npx` when the tool is neither in `node_modules/.bin` nor on the PATH: `[setup.pins]` in the
 * tool's config, else the version its MCP config pins, else `running`, the version of the tool
 * that asks (`null` when that isn't an exact version, so nothing is pinned). So a commit, a push and an index merge run the version the agents run over MCP. The
 * one place that decides it: `hooks install`, `doctor` and the setup call it.
 */
export async function toolPin(log: ToolLog, tool: string, running: string): Promise<string | null> {
  const pinned = readSetupConfig(log.config, log.configPath, tool).pins[tool];
  if (pinned !== undefined) return pinned;
  const known = ARK_TOOLS.find((t) => t.tool === tool);
  const inMcp = known === undefined ? null : await pinInMcpConfig(log.tree, known);
  if (inMcp !== null && EXACT_VERSION.test(inMcp)) return inMcp;
  return EXACT_VERSION.test(running) ? running : null;
}

/**
 * The logs the shared hooks and deny rules cover: this tool's own log (at the root it opened), and
 * every sibling tool whose config is in the repository, at the root that config names (`[log] root`
 * in a repo-level `<tool>.toml`, else the default root with its config). A tool with no config
 * here is not in the list, so the hooks never run it. Every tool derives the same list, so
 * whichever runs init first writes byte-identical shared pieces (R9), and the protected paths
 * follow each tool's configured root, never a fixed `docs/`.
 *
 * `versions` are the exact versions the hooks call: this tool's own, and `[setup.pins]` for a
 * sibling. A sibling without a pin there is pinned only if its own setup wrote its MCP entry in
 * this repository; else it is listed with `version: null`, so its log is protected and the hooks
 * run none of its commands.
 */
export async function arkLogs(
  log: Pick<ToolLog, "layout" | "tree">,
  tool: string,
  versions: SetupPins,
  tools: readonly ArkTool[] = ARK_TOOLS,
): Promise<readonly HookLog[]> {
  const logs: HookLog[] = [];
  for (const t of tools) {
    let root: string | null = null;
    if (t.tool === tool) {
      root = log.layout.root;
    } else {
      const repo = await readToolConfig(log.tree, `${t.tool}.toml`);
      const named = (repo?.raw.log as { root?: unknown } | undefined)?.root;
      if (typeof named === "string") root = normalizeLayout({ root: named }).root;
      else if (repo !== null || (await log.tree.read(`${t.defaultRoot}/${t.tool}.toml`)) !== null) {
        root = t.defaultRoot;
      }
    }
    if (root !== null) {
      logs.push({
        tool: t.tool,
        root,
        also: t.also,
        pkg: t.pkg,
        version: versions[t.tool] ?? (t.tool === tool ? null : await pinInMcpConfig(log.tree, t)),
        records: t.records,
        readme: readmeLink(t.tool),
        sessionCommands: t.sessionCommands,
      });
    }
  }
  return logs;
}

/** The default logs, for tests and callers without a repository: every tool at its default root. */
export function arkDefaultLogs(
  versions: SetupPins,
  tools: readonly ArkTool[] = ARK_TOOLS,
): readonly HookLog[] {
  return tools.map((t) => ({
    tool: t.tool,
    root: t.defaultRoot,
    also: t.also,
    pkg: t.pkg,
    version: versions[t.tool] ?? null,
    records: t.records,
    readme: readmeLink(t.tool),
    sessionCommands: t.sessionCommands,
  }));
}

/** The deny rule for each path a tool alone writes, anchored at the project with a leading `/`. */
export function claudeDenyRules(logs: readonly HookLog[]): string[] {
  return logs.flatMap(protectedPatterns).map((p) => `Edit(/${p.endsWith("/") ? `${p}**` : p})`);
}

/**
 * ark's `.claude/settings.json`: the two harness hooks and the permission deny rules. `Edit` rules
 * cover every file-editing tool (`Edit`, `Write`, `NotebookEdit`); `Write(path)` rules are accepted
 * and never match. A leading `/` anchors a path at the project, whatever directory the session
 * starts in (code.claude.com/docs/en/permissions).
 */
function claudeSettings(logs: readonly HookLog[]): string {
  const value = {
    hooks: {
      SessionStart: [
        {
          matcher: "*",
          hooks: [
            {
              type: "command",
              command: 'sh "$CLAUDE_PROJECT_DIR"/.claude/hooks/session-start.sh',
            },
          ],
        },
      ],
      PreToolUse: [
        {
          matcher: "Edit|Write|NotebookEdit",
          hooks: [
            {
              type: "command",
              command: 'sh "$CLAUDE_PROJECT_DIR"/.claude/hooks/before-edit.sh',
            },
          ],
        },
      ],
    },
    permissions: { deny: claudeDenyRules(logs) },
  };
  return stringifyJson(value);
}

/** A Kiro standalone hook definition file. */
function kiroHook(o: {
  readonly name: string;
  readonly description: string;
  readonly trigger: string;
  readonly matcher?: string;
  readonly command: string;
  readonly timeout?: number;
}): string {
  const hook: Record<string, unknown> = {
    name: o.name,
    description: o.description,
    trigger: o.trigger,
    ...(o.matcher === undefined ? {} : { matcher: o.matcher }),
    action: { type: "command", command: o.command },
    ...(o.timeout === undefined ? {} : { timeout: o.timeout }),
  };
  return stringifyJson({ version: "v1", hooks: [hook] });
}

/**
 * The `prepare` script `--prepare` writes when the config names none: it installs this tool's git
 * hooks when dependencies install. A failure never fails the install (`|| true`): a checkout
 * without `.git`, as on some build hosts, has no hooks to install.
 */
export function defaultPrepare(pkg: string, version: string): string {
  return `npx -y ${pkg}@${version} hooks install || true`;
}

/**
 * The shared file contents per harness, identical whichever tool writes them. `note` is `[setup]
 * note`: a line the scripts' headers carry for a repository that has something to say about them.
 */
export function arkShared(
  logs: readonly HookLog[],
  note: string | null = null,
): Record<Harness, HarnessShared> {
  const base = { logs, note };
  const these = recordsOf(logs);
  return {
    claude: {
      settings: claudeSettings(logs),
      sessionStartScript: sessionStartScript({ ...base, harness: "Claude Code" }),
      beforeEditScript: beforeEditScript({
        ...base,
        harness: "Claude Code",
        format: "claude-json",
      }),
    },
    kiro: {
      sessionStartHook: kiroHook({
        name: "ark session start",
        description: `Install git hooks, list ${these} changed since last session${hasReady(logs) ? ", and what is ready" : ""}.`,
        trigger: "SessionStart",
        command: "sh .kiro/hooks/session-start.sh",
        // A cold npm cache downloads the tools first (about 2 s here); the default is 60 s.
        timeout: 120,
      }),
      beforeEditHook: kiroHook({
        name: "ark before edit",
        description: `Before an edit, report the ${these} that govern the file.`,
        trigger: "PreToolUse",
        matcher: "write",
        command: "sh .kiro/hooks/before-edit.sh",
      }),
      protectHook: kiroHook({
        name: "ark protect logs",
        description: `Refuse a direct edit to the ${these} logs; they change through the tools.`,
        trigger: "PreToolUse",
        matcher: "write",
        command: "sh .kiro/hooks/protect-logs.sh",
      }),
      sessionStartScript: sessionStartScript({ ...base, harness: "Kiro" }),
      beforeEditScript: beforeEditScript({ ...base, harness: "Kiro", format: "plain" }),
      protectScript: protectLogsScript({ ...base, harness: "Kiro" }),
    },
  };
}

/** This tool's MCP server entry per harness, keyed by the server name. */
export function arkServers(o: {
  readonly pkg: string;
  readonly name: string;
  readonly version: string;
}): Record<Harness, McpServerEntry> {
  return {
    claude: {
      name: o.name,
      value: mcpStdioServer({ pkg: o.pkg, version: o.version, agent: AGENT.claude }),
    },
    kiro: {
      name: o.name,
      value: mcpStdioServer({
        pkg: o.pkg,
        version: o.version,
        agent: AGENT.kiro,
        kiroFields: true,
      }),
    },
  };
}

/**
 * The `.gitattributes` lines for one tool's own log: its events marked `linguist-generated`, so
 * GitHub folds them in pull request diffs as it does generated code. The events are the tool's to
 * write and verify; a reviewer reads the change through `index.md` and the commit messages. A log
 * that commits its index (`indexCommitted`) also names its merge driver for `index.md`
 * (`<root>/index.md merge=<tool>-index`), which git reads only once the clone has installed the
 * driver (`<tool> hooks install`); without it the line changes nothing. Each tool writes only its
 * own log's lines, so a repository that uses one tool gets its lines only.
 */
export function gitattributesLines(
  logs: readonly HookLog[],
  tool: string,
  o: { readonly indexCommitted?: boolean } = {},
): string[] {
  return logs
    .filter((l) => l.tool === tool)
    .flatMap((l) => [
      `${l.root}/events/** linguist-generated=true`,
      ...(o.indexCommitted === true ? [mergeDriverAttributeLine({ tool, root: l.root })] : []),
    ]);
}

/**
 * The {@link ToolSetup} for one tool, from what is known without a repository: its own MCP server
 * entry per harness, the shared pieces, the `prepare` script (`null` writes none) and its
 * `.gitattributes` lines. The version must be an exact published one, never `workspace:*` (R8).
 */
export function arkSetup(o: {
  readonly harnesses: readonly Harness[];
  readonly pkg: string;
  readonly name: string;
  readonly version: string;
  /** The logs the hooks and deny rules cover; see {@link arkLogs}. */
  readonly logs: readonly HookLog[];
  readonly prepare?: string | null;
  readonly note?: string | null;
  /** The tool's log commits its `index.md` (`[log] index = "committed"`); see {@link gitattributesLines}. */
  readonly indexCommitted?: boolean;
  readonly skip?: ReadonlySet<string>;
  readonly force?: ReadonlySet<string>;
}): ToolSetup {
  return {
    harnesses: o.harnesses,
    servers: arkServers({ pkg: o.pkg, name: o.name, version: o.version }),
    shared: arkShared(o.logs, o.note ?? null),
    prepare: o.prepare ?? null,
    gitattributes: {
      tool: o.name,
      lines: gitattributesLines(o.logs, o.name, { indexCommitted: o.indexCommitted === true }),
    },
    ...(o.skip === undefined ? {} : { skip: o.skip }),
    ...(o.force === undefined ? {} : { force: o.force }),
  };
}

/**
 * The {@link ToolSetup} `<tool> init --setup` and `<tool> doctor` use: generic unless the tool's
 * config has a `[setup]` table. The tool pins `version`, the one that is running, unless
 * `[setup.pins]` names another. It writes a `prepare` script only when `[setup] prepare` names one
 * or `prepare` asks (`--prepare`, with {@link defaultPrepare}). `[setup] note` lands in the
 * scripts' headers.
 */
export async function toolSetup(
  log: ToolLog,
  o: {
    readonly tool: string;
    /** The version of the running tool, from its own package. */
    readonly version: string;
    readonly harnesses: readonly Harness[];
    /** `--prepare`: write a prepare script even when the config names none. */
    readonly prepare?: boolean;
    readonly skip?: ReadonlySet<string>;
    readonly force?: ReadonlySet<string>;
  },
): Promise<ToolSetup> {
  const tool = ARK_TOOLS.find((t) => t.tool === o.tool);
  if (tool === undefined) throw new Error(`no setup is defined for the tool ${o.tool}`);
  const config = readSetupConfig(log.config, log.configPath, o.tool);
  const version = config.pins[o.tool] ?? o.version;
  const prepare = config.prepare ?? (o.prepare === true ? defaultPrepare(tool.pkg, version) : null);
  return arkSetup({
    harnesses: o.harnesses,
    pkg: tool.pkg,
    name: o.tool,
    version,
    logs: await arkLogs(log, o.tool, { ...config.pins, [o.tool]: version }),
    prepare,
    note: config.note,
    indexCommitted: commitsIndex(log),
    ...(o.skip === undefined ? {} : { skip: o.skip }),
    ...(o.force === undefined ? {} : { force: o.force }),
  });
}
