import { readdir, rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ConfigError, InvalidArgumentError, UsageError } from "../errors.js";
import { withGitOperation } from "../git/operation.js";
import { indexReader, overlayTree, worktreeReader } from "../git/tree.js";
import { mergeDriverName, mergeDriverState } from "../hooks/merge-driver.js";
import { replaceFile, writeNewFile } from "../log/write.js";
import { firstLine, headBytes, headTree, writeIndexCopy } from "../log-index/copies.js";
import { indexPath } from "../log-index/tool-render.js";
import { readToolConfig } from "../sources/config.js";
import { renderCommitMessage } from "./commit-message.js";
import { commitWithRecovery } from "./commit-recovery.js";
import { applySetup, type SetupPiece } from "./setup.js";
import {
  claudePieces,
  type Harness,
  type HarnessShared,
  type McpServerEntry,
} from "./setup-claude.js";
import { kiroPieces } from "./setup-kiro.js";
import { toolRootArgs } from "./tool-hooks.js";
import type { LogIndexRender } from "./tool-index.js";
import type { SharedKeys, ToolLog } from "./tool-log.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const AGENTS = "AGENTS.md";

/** What a tool's init passes in: its domain (config text, templates, skill, titles). */
export interface ToolInitSpec {
  /** The tool's name: its config file is `<tool>.toml`, and the notes name `<tool> init`. */
  readonly tool: string;
  /** The log's `[log] index`, `[policy] auto_commit` and `[commit] subject`. */
  readonly config: Pick<SharedKeys, "index" | "autoCommit" | "commitSubject">;
  /** The starter config; `root` only for a repo-level file naming a log elsewhere. */
  readonly starterConfig: (o: {
    readonly root: string | null;
    readonly template: string;
  }) => string;
  /** The built-in templates by name. */
  readonly builtins: Readonly<Record<string, string>>;
  /** The templates written without `templates`; the first one is the config's fallback. */
  readonly defaultTemplates: readonly string[];
  /** Whether an empty `templates` list also means `defaultTemplates`; default `false`. */
  readonly defaultWhenEmpty?: boolean;
  /** The names an unknown template's error offers: `use <templateChoices>`. */
  readonly templateChoices: string;
  /** The agent skill's SKILL.md text. */
  readonly skillText: string;
  /** The line AGENTS.md gets for tools that don't load skills, naming the skill's path. */
  readonly agentsPointer: (skill: string) => string;
  /**
   * Where the committed-index step runs: before the skill step, so `index.md` counts as a log
   * file, or after it, so it doesn't and an unusable AGENTS.md is refused before rendering.
   */
  readonly indexStep: "before-skill" | "after-skill";
  /** The tool's index render (`renderLogIndex` with its spec bound). */
  readonly renderIndex: LogIndexRender;
  /** The note when a shallow clone can't number the index at `at`. */
  readonly shallowNote: (at: string) => string;
  /** The recovery hint's step after the manual commit when the commit carried the index. */
  readonly indexAfter: (root: string) => string;
  /** What the recovery hint says about rerunning init after `git commit` failed. */
  readonly rerun: string;
  /** The commit's `{action}`. */
  readonly action: string;
  /** The commit's `{title}`, from what init wrote (`logFiles`: the log files among them). */
  readonly commitTitle: (o: {
    readonly logFiles: number;
    readonly written: readonly string[];
    readonly removed: readonly string[];
    readonly skill: string | null;
  }) => string;
  /**
   * Remove an empty `<root>/.gitkeep` placeholder once init writes a log file, and stage and
   * commit the deletion; a non-empty one is kept with a note. Default `false`.
   */
  readonly removePlaceholder?: boolean;
}

/** What the user asked init for. */
export interface ToolInitOptions {
  readonly templates?: readonly string[];
  /** Commit what init writes; default `[policy] auto_commit`. */
  readonly commit?: boolean;
  readonly message?: string | null;
  /**
   * Also write the agent skill as `<dir>/SKILL.md` and the AGENTS.md pointer. A single `dir`
   * writes one skill; `dirs` writes one SKILL.md per directory (a harness each, e.g.
   * `.claude/skills/<tool>` and `.kiro/skills/<tool>`). A directory is repo-relative, `""` for
   * the root. The AGENTS.md pointer names the first directory's skill, or `served` (the skill's
   * MCP URI) when no directory is asked for. `version` is the tool's, for the note on a SKILL.md
   * that differs.
   */
  readonly skill?: {
    readonly dir?: string;
    readonly dirs?: readonly string[];
    readonly version: string;
    /** What the pointer names when no file is written: the served skill's URI. */
    readonly served?: string;
    /**
     * Copies an earlier init wrote for harnesses that no longer get a file. Each `<dir>/SKILL.md`
     * is removed (and its emptied directories, and the staged deletion) when `owns` says init
     * wrote its text, or when `--force <id>` names it; a copy someone edited stays, with a note.
     * An AGENTS.md pointer line init wrote for one of them is replaced by the current pointer.
     */
    readonly retire?: {
      readonly copies: readonly { readonly id: string; readonly dir: string }[];
      readonly owns: (text: string) => boolean;
      /** Every pointer line a release wrote for a skill path, the current wording included. */
      readonly pointers?: (skill: string) => readonly string[];
    };
  };
  /**
   * Also write the agent setup (MCP config, harness hooks, permission rules and a `prepare`
   * script) for the harnesses in {@link ToolSetup.harnesses}, owning only what init wrote and safe
   * to rerun (design "init: complete by default, safe to rerun"). Omitted means no setup is
   * written, so the existing log/skill behaviour is unchanged.
   */
  readonly setup?: ToolSetup;
}

/**
 * The agent-setup content a tool's init writes, supplied by the tool because it is tool- and
 * repo-specific (the pins, the `ARK_AGENT` value, the hook scripts and the deny globs). init turns
 * it into the per-harness pieces and applies them with {@link applySetup}.
 */
export interface ToolSetup {
  /** The harnesses to write, after detection and `--harness`/`--no-*` opt-outs. */
  readonly harnesses: readonly Harness[];
  /** This tool's MCP server entry per harness (merged under `mcpServers.<name>`). */
  readonly servers: Readonly<Record<Harness, McpServerEntry>>;
  /** The exact file contents of the shared, ark-specific pieces per harness. */
  readonly shared: Readonly<Record<Harness, HarnessShared>>;
  /** The `scripts.prepare` value for `package.json`, or `null` to write none. */
  readonly prepare?: string | null;
  /**
   * This tool's `.gitattributes` lines (e.g. its events marked `linguist-generated`, so GitHub
   * folds them in pull request diffs), owned line by line as the piece `gitattributes.<tool>`.
   * Written whatever the harnesses, since it is for the forge, not an agent.
   */
  readonly gitattributes?: { readonly tool: string; readonly lines: readonly string[] };
  /** Opt out of a piece/harness: piece ids (e.g. `mcp`, `hooks`) or harness names, pre-expanded. */
  readonly skip?: ReadonlySet<string>;
  /** Overwrite a piece even when someone changed it, by piece id (`init --force <piece>`). */
  readonly force?: ReadonlySet<string>;
}

/** The SKILL.md path a skill directory writes (`""` is the repo root). */
function skillPath(dir: string): string {
  return dir === "" ? "SKILL.md" : `${dir}/SKILL.md`;
}

/** The setup pieces a {@link ToolSetup} asks for: the per-harness pieces plus the prepare script. */
export function setupPieces(setup: ToolSetup): SetupPiece[] {
  const pieces: SetupPiece[] = [];
  for (const h of setup.harnesses) {
    const server = setup.servers[h];
    const shared = setup.shared[h];
    const built =
      h === "claude" ? claudePieces({ server, shared }) : kiroPieces({ server, shared });
    pieces.push(...built);
  }
  if (setup.prepare !== undefined && setup.prepare !== null) {
    pieces.push({
      id: "prepare",
      file: "package.json",
      ownership: {
        kind: "merge",
        scaffold: { scripts: {} },
        entries: { "scripts.prepare": setup.prepare },
        front: ["scripts.prepare"],
      },
    });
  }
  if (setup.gitattributes !== undefined && setup.gitattributes.lines.length > 0) {
    pieces.push({
      id: `gitattributes.${setup.gitattributes.tool}`,
      file: ".gitattributes",
      ownership: { kind: "lines", lines: setup.gitattributes.lines },
    });
  }
  return pieces;
}

/** The groups a piece id belongs to, for `--no-mcp` / `--no-hooks` / `--no-gitattributes`. */
function pieceGroups(id: string): readonly string[] {
  if (id.startsWith("gitattributes.")) return ["gitattributes"];
  if (id.includes(".mcp.")) return ["mcp"];
  if (id.includes(".hook.") || id === "prepare") return ["hooks"];
  if (id.endsWith(".settings")) return ["hooks"];
  return [];
}

/**
 * Expands the opt-out `skip` groups (`mcp`, `hooks`) and raw piece ids into the concrete piece ids
 * {@link applySetup} skips. A group name opts out every piece in it; a piece id opts out that one.
 */
function expandSkip(
  skip: ReadonlySet<string> | undefined,
  pieces: readonly SetupPiece[],
): ReadonlySet<string> {
  const out = new Set<string>();
  if (skip === undefined) return out;
  for (const piece of pieces) {
    if (skip.has(piece.id) || pieceGroups(piece.id).some((g) => skip.has(g))) out.add(piece.id);
  }
  return out;
}

/** The skill directories a {@link ToolInitOptions.skill} asks for, in order, de-duplicated. */
function skillDirs(skill: ToolInitOptions["skill"]): readonly string[] {
  if (skill === undefined) return [];
  const dirs = skill.dirs ?? (skill.dir === undefined ? [] : [skill.dir]);
  return [...new Set(dirs)];
}

export interface ToolInitResult {
  readonly root: string;
  /** The config file of the log after init, repo-relative. */
  readonly config: string | null;
  /** Repo-relative paths written, in write order. */
  readonly written: readonly string[];
  /** Files that were already there and were left as they are. */
  readonly kept: readonly string[];
  /** Placeholders removed (only with `removePlaceholder`), and retired SKILL.md copies deleted. */
  readonly removed: readonly string[];
  /** With `skill`, the SKILL.md path (written or kept); else `null`. */
  readonly skill: string | null;
  readonly commit: string | null;
  readonly notes: readonly string[];
}

/**
 * Removes `dir` and then its parent, up to `levels` directories, each only when empty: the
 * `.claude/skills/<tool>` left by a deleted SKILL.md, and `.claude/skills` when nothing else is in it.
 */
async function removeEmptyDirs(top: string, dir: string, levels: number): Promise<void> {
  let at = dir;
  for (let i = 0; i < levels && at !== "." && at !== ""; i++) {
    const entries = await readdir(join(top, at)).catch(() => null);
    if (entries === null || entries.length > 0) return;
    await rmdir(join(top, at)).catch(() => undefined);
    at = dirname(at);
  }
}

/** `text` with `line` appended after one blank line, ending with a newline. */
function appendLine(text: string, line: string): string {
  if (text === "") return `${line}\n`;
  const ended = text.endsWith("\n") ? text : `${text}\n`;
  return `${ended.endsWith("\n\n") ? ended : `${ended}\n`}${line}\n`;
}

/**
 * Whether a line of `text` names `skill` as a whole path, optionally after `./`: not as the end of
 * a longer path (`SKILL.md` in `.claude/skills/adr/SKILL.md`) or the start of one (`SKILL.md.bak`).
 * A `.` right after it, ending a sentence, still counts.
 */
export function namesSkill(text: string, skill: string): boolean {
  const path = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}_./-])(?:\\./)?${path}(?![\\p{L}\\p{N}_/-]|\\.[\\p{L}\\p{N}_/-])`,
    "u",
  );
  return text.split("\n").some((line) => re.test(line));
}

/**
 * `<tool> init`: writes a config for the log, unless one is found, and each chosen built-in
 * template to `<root>/templates/<name>.md`, never overwriting a file. A root other than the
 * kind's default gets a repo-level `<tool>.toml` naming it, so later commands find the log
 * without `--root`; when that file exists for another log, the config goes in the root, with a
 * note. With `[log] index = "committed"` it also writes `<root>/index.md` unless one exists,
 * rendered from the tree the commit (or the work tree) will hold, and refreshes it after the
 * commit. With `o.skill` it also writes the agent skill to each requested directory (one `dir`,
 * or several `dirs`, one SKILL.md per harness), unless a SKILL.md is there, and adds one pointer
 * line to `AGENTS.md` naming the first directory's skill, unless a line already names it (see
 * {@link namesSkill}); an AGENTS.md with unstaged changes or not tracked is refused with a commit
 * and left unstaged without one. A failed write removes what init wrote.
 * With a commit (default `[policy] auto_commit`) only what init wrote and removed is committed;
 * nothing written means nothing committed. No events are written.
 */
export async function initToolLog(
  log: ToolLog,
  t: ToolInitSpec,
  o: ToolInitOptions = {},
): Promise<ToolInitResult> {
  return withGitOperation(async () => {
    if (log.ref !== null || log.tree.label !== "worktree") {
      throw new InvalidArgumentError("init writes the work tree; open the log without a ref");
    }
    const known = Object.keys(t.builtins);
    const useDefault =
      o.templates === undefined || (t.defaultWhenEmpty === true && o.templates.length === 0);
    // The default templates start a log; a rerun on a log that has its config writes none, so a
    // template the repository removed stays removed. `--template` names the ones to add.
    const templates = [
      ...new Set(
        useDefault ? (log.configPath === null ? t.defaultTemplates : []) : (o.templates ?? []),
      ),
    ];
    for (const name of templates) {
      if (!known.includes(name)) {
        throw new UsageError(`unknown built-in template ${name}; use ${t.templateChoices}`);
      }
    }
    const file = `${t.tool}.toml`;
    const defaultRoot = log.kind.def.defaultRoot;
    const root = log.layout.root;
    const notes = [...log.notes];
    const files: [string, string][] = [];
    const kept: string[] = [];
    let config = log.configPath;
    if (config !== null) {
      kept.push(config);
    } else {
      const template = templates[0] ?? t.defaultTemplates[0] ?? "";
      const repo = await readToolConfig(log.tree, file);
      if (root === defaultRoot) {
        config = `${root}/${file}`;
        files.push([config, t.starterConfig({ root: null, template })]);
      } else if (repo === null) {
        config = file;
        files.push([config, t.starterConfig({ root, template })]);
      } else {
        // The repo file names another log (openToolLog ignored it with a note); leave it alone.
        const section = repo.raw.log as { root?: unknown } | undefined;
        const other = typeof section?.root === "string" ? section.root : defaultRoot;
        config = `${root}/${file}`;
        files.push([config, t.starterConfig({ root: null, template })]);
        notes.push(`${file} names ${other}; pass --root ${root} to use this log`);
      }
    }
    for (const name of templates) {
      const path = `${root}/templates/${name}.md`;
      if ((await log.tree.read(path)) !== null) kept.push(path);
      else files.push([path, t.builtins[name] ?? ""]);
    }
    const commitRequested = o.commit ?? t.config.autoCommit;

    const at = indexPath(log.layout);
    let indexed = false;
    // Rendered before anything is written, from the tree the commit (or the work tree) will hold.
    const indexStep = async () => {
      if (t.config.index !== "committed") return;
      if ((await log.tree.read(at)) !== null) {
        kept.push(at);
        return;
      }
      const head = await log.git.resolveCommit("HEAD");
      const added = Object.fromEntries(files.map(([p, text]) => [p, encoder.encode(text)]));
      const base = commitRequested ? await headTree(log.git, head) : log.tree;
      const text = await t.renderIndex(log.git, { tree: overlayTree(base, added), history: head });
      if (text === null) {
        notes.push(t.shallowNote(at));
      } else {
        files.push([at, text]);
        indexed = true;
      }
    };
    if (t.indexStep === "before-skill") await indexStep();
    const logFiles = files.length;

    // The skill: each SKILL.md is never overwritten; AGENTS.md gets one pointer line naming the
    // first directory's skill. Checked before anything is written.
    const dirs = skillDirs(o.skill);
    const skillPaths = dirs.map(skillPath);
    const skill = skillPaths[0] ?? null;
    // What the pointer names: the first file init writes, else the served skill's URI.
    const target = skill ?? o.skill?.served ?? null;
    let agents: {
      readonly bytes: Uint8Array;
      readonly expected: Uint8Array | null;
      readonly stage: boolean;
    } | null = null;
    // The retired copies to delete, once the writes have succeeded.
    const retiring: string[] = [];
    if (o.skill !== undefined) {
      for (const path of skillPaths) {
        const current = await log.tree.read(path);
        if (current === null) {
          files.push([path, t.skillText]);
        } else {
          kept.push(path);
          if (decoder.decode(current) !== t.skillText) {
            notes.push(
              `${path} differs from ${t.tool} ${o.skill?.version ?? ""}'s skill; delete it and run ${t.tool} init --skill again to replace it`,
            );
          }
        }
      }
      const stale: string[] = [];
      for (const copy of o.skill.retire?.copies ?? []) {
        const path = skillPath(copy.dir);
        const current = await log.tree.read(path);
        if (current === null) {
          stale.push(path);
          continue;
        }
        if (
          o.skill.retire?.owns(decoder.decode(current)) === true ||
          o.setup?.force?.has(copy.id)
        ) {
          retiring.push(path);
          stale.push(path);
        } else {
          notes.push(
            `${path} differs from the skill ${t.tool} wrote, so it stays; ${t.tool} ${o.skill.version} serves the skill through MCP and this harness needs no file; remove it with ${t.tool} init --setup --force ${copy.id}`,
          );
        }
      }
      const old = await log.tree.read(AGENTS);
      const text = old === null ? null : decoder.decode(old);
      const wanted = target === null ? null : t.agentsPointer(target);
      // Pointer lines init wrote for a file it no longer writes (or, once a file is written, for
      // the served URI): exactly the lines `agentsPointer` makes, never a hand-written one.
      const retire = o.skill.retire;
      const served = o.skill.served;
      const wordings = (p: string) => [t.agentsPointer(p), ...(retire?.pointers?.(p) ?? [])];
      const staleLines = new Set(
        [...stale, ...(served === undefined ? [] : [served])]
          .filter((p) => p !== target)
          .flatMap(wordings),
      );
      const lines = text === null ? [] : text.split("\n");
      const isStale = (l: string) => staleLines.has(l);
      const next =
        text === null || wanted === null
          ? null
          : lines.some(isStale)
            ? namesSkill(lines.filter((l) => !isStale(l)).join("\n"), target ?? "")
              ? lines.filter((l) => !isStale(l)).join("\n")
              : (() => {
                  const at = lines.findIndex(isStale);
                  return lines
                    .flatMap((l, i) => (i === at ? [wanted] : isStale(l) ? [] : [l]))
                    .join("\n");
                })()
            : null;
      if (text !== null && target !== null) {
        // A pointer line that names a retired copy but isn't what init wrote stays, with a note.
        for (const path of stale) {
          if (lines.some((l) => !isStale(l) && namesSkill(l, path))) {
            notes.push(
              `${AGENTS} names ${path}, which ${t.tool} no longer writes; the line isn't the one init wrote, so it stays; point it at ${target}`,
            );
          }
        }
      }
      if (target === null) {
        // Nothing to point at.
      } else if (next === null && namesSkill(text ?? "", target)) {
        kept.push(AGENTS);
      } else {
        let stage = true;
        if (old !== null) {
          const unstaged = (await log.git.unstagedPaths([AGENTS])).length > 0;
          const untracked = (await log.git.untrackedPaths([AGENTS])).length > 0;
          if (commitRequested && unstaged) {
            throw new UsageError(
              `${AGENTS} has unstaged changes; stage or discard them, or run without --commit`,
            );
          }
          if (commitRequested && untracked) {
            throw new UsageError(`${AGENTS} is not tracked; git add it, or run without --commit`);
          }
          if (unstaged || untracked) {
            stage = false;
            notes.push(
              untracked
                ? `${AGENTS} is not tracked, so the pointer is added but not staged; review it and git add it`
                : `${AGENTS} had unstaged changes, so the pointer is added but not staged; review it and git add it`,
            );
          }
        }
        agents = {
          bytes: encoder.encode(next ?? appendLine(text ?? "", wanted ?? "")),
          expected: old,
          stage,
        };
      }
    }
    if (t.indexStep === "after-skill") await indexStep();
    // With no harness, only the forge's pieces (.gitattributes) apply; the agent pieces need one.
    // A prepare script needs a package.json to put it in; init never creates one for it.
    const hasPackageJson = (await log.tree.read("package.json")) !== null;
    if (o.setup?.prepare != null && !hasPackageJson) {
      notes.push("no prepare script written: there is no package.json to put it in");
    }
    const setupPieceList =
      o.setup === undefined
        ? []
        : setupPieces(o.setup).filter(
            (p) =>
              (o.setup?.harnesses.length !== 0 || p.id.startsWith("gitattributes.")) &&
              (p.id !== "prepare" || hasPackageJson),
          );

    const commit =
      (files.length > 0 || agents !== null || setupPieceList.length > 0) && commitRequested;
    if (
      commit &&
      ((await log.git.identity()) === null || (await log.git.committerIdentity()) === null)
    ) {
      throw new ConfigError("--commit needs a git identity; set git user.name and user.email");
    }
    const written: string[] = [];
    try {
      for (const [path, text] of files) {
        await writeNewFile(log.git, path, encoder.encode(text));
        written.push(path);
      }
      if (agents !== null) {
        if (agents.expected === null) await writeNewFile(log.git, AGENTS, agents.bytes);
        else await replaceFile(log.git, AGENTS, agents.bytes, { expected: agents.expected });
        written.push(AGENTS);
      }
    } catch (err) {
      const top = log.git.root ?? "";
      for (const path of written) {
        await rm(join(top, path), { force: true });
      }
      throw err;
    }
    const staged = written.filter((p) => p !== AGENTS || agents?.stage === true);
    if (staged.length > 0) await log.git.add(staged);

    // The agent setup: MCP config, harness hooks, permission rules and a prepare script, owned by
    // init and safe to rerun. Its written files are staged and committed with the rest.
    const setupStaged: string[] = [];
    if (o.setup !== undefined && setupPieceList.length > 0) {
      const pieces = setupPieceList;
      const skip = expandSkip(o.setup.skip, pieces);
      const r = await applySetup(log.git, pieces, {
        tool: t.tool,
        skip,
        ...(o.setup.force === undefined ? {} : { force: o.setup.force }),
      });
      for (const path of r.written) {
        if (!written.includes(path)) written.push(path);
        setupStaged.push(path);
      }
      await log.git.add(setupStaged);
      // The index records 100755 even where the file system can't keep the bit (core.fileMode off).
      if (r.executable.length > 0) {
        await log.git.run(["update-index", "--chmod=+x", "--", ...r.executable]);
      }
      notes.push(...r.notes);
      // The attribute line names a driver that only this clone's config can define.
      const driver = mergeDriverName(t.tool);
      if (
        !skip.has("gitattributes") &&
        o.setup.gitattributes?.lines.some((l) => l.endsWith(` merge=${driver}`)) === true &&
        (await mergeDriverState(log.git, { tool: t.tool, argv: toolRootArgs(log, t.tool) }))
          .state !== "current"
      ) {
        notes.push(
          `.gitattributes names the merge driver ${driver} for ${at}, which this clone doesn't have; run ${t.tool} hooks install (or ${t.tool} doctor --fix-clone) so rebases and merges resolve it`,
        );
      }
    }

    // Copies of the skill an earlier init wrote for a harness that no longer gets one: deleted,
    // their emptied directories too, and the deletion staged like the placeholder's.
    const retired: string[] = [];
    const retiredTracked: string[] = [];
    for (const path of retiring) {
      const head = await headBytes(log.git, path);
      const inIndex = await (await indexReader(log.git)).read(path);
      await rm(join(log.git.root ?? "", path), { force: true });
      if (inIndex !== null) await log.git.add([path]);
      retired.push(path);
      if (head !== null) retiredTracked.push(path);
      await removeEmptyDirs(log.git.root ?? "", dirname(path), 2);
    }

    // The placeholder goes once the log has real files (not for the skill alone): after the
    // writes, so a failed write leaves it alone.
    const removed: string[] = [];
    const tracked: string[] = [];
    if (t.removePlaceholder === true && logFiles > 0) {
      const keep = `${root}/.gitkeep`;
      const work = await worktreeReader(log.git).read(keep);
      const head = await headBytes(log.git, keep);
      const inIndex = await (await indexReader(log.git)).read(keep);
      const bytes = work ?? inIndex ?? head;
      if (bytes !== null && bytes.byteLength > 0) {
        notes.push(`kept ${keep}: it isn't empty`);
      } else if (bytes !== null) {
        if (work !== null) await rm(join(log.git.root ?? "", keep), { force: true });
        if (inIndex !== null) await log.git.add([keep]);
        removed.push(keep);
        // Only HEAD's placeholder has a deletion to commit; a new or untracked one is just gone.
        if (head !== null) tracked.push(keep);
      }
    }
    let sha: string | null = null;
    const only = [...staged, ...setupStaged, ...tracked, ...retiredTracked];
    // A setup rerun with nothing to update writes nothing, so there is nothing to commit.
    if (commit && only.length > 0) {
      const message =
        o.message ??
        renderCommitMessage(t.config.commitSubject, {
          title: t.commitTitle({ logFiles, written, removed, skill }),
          vars: { action: t.action, id: "", display: "", command: "init" },
        }).message;
      sha = await commitWithRecovery(log.git, {
        message,
        only,
        rerun: t.rerun,
        after: indexed ? t.indexAfter(root) : null,
      });
      if (indexed) {
        // The commit's index leaves out uncommitted log changes; the work tree and the index get
        // them back (design 2b §4.5 step 5).
        try {
          const again = await t.renderIndex(log.git, {
            tree: worktreeReader(log.git),
            history: sha,
          });
          if (again !== null) {
            const r = await writeIndexCopy(log.git, at, again);
            if (r.stage) await log.git.add([at]);
          }
        } catch (err) {
          notes.push(`${at} may be stale: ${firstLine(err)}; run ${t.tool} index`);
        }
      }
    }
    return {
      root,
      config,
      written,
      kept,
      removed: [...removed, ...retired],
      skill,
      commit: sha,
      notes,
    };
  });
}
