import { worktreeReader } from "../git/tree.js";
import { installHooks, readHookRegistry } from "../hooks/install.js";
import {
  installMergeDriver,
  type MergeDriverOptions,
  mergeDriverState,
} from "../hooks/merge-driver.js";
import { ARK_TOOL } from "../hooks/shim.js";
import { isUnexpandedPlaceholder } from "./actor.js";
import { applyArkHooks, arkDriverOptions, arkPin } from "./ark-hooks.js";
import { ARK_TOOLS, toolPin } from "./ark-setup.js";
import { type PieceState, pieceStates, type SetupPiece } from "./setup.js";
import {
  HARNESSES,
  type Harness,
  harnessSkillDir,
  loadsServedSkills,
  servedSkillUri,
} from "./setup-claude.js";
import { foreignDriverNote, toolHookCommands, toolRootArgs } from "./tool-hooks.js";
import { commitsIndex, type ToolLog } from "./tool-log.js";

/**
 * Why a setup piece is a gap (design "doctor"):
 * - `missing`: the piece is not there at all (the only kind that makes doctor exit 1, R5).
 * - `outdated`: the piece is there and is what init last wrote, but an older version of the tool
 *   wrote it, so it differs from what the installed tool would write now.
 * - `changed`: the piece is there but someone edited it, so it differs from both what init last
 *   wrote and what the installed tool would write.
 * - `wrong-version`: the MCP config points at a version other than the one installed.
 * - `not-executable`: a hook script is what init writes but lacks its execute bit (a checkout or
 *   copy dropped it). The configs run scripts as `sh <script>`, so the hook still runs; the fix
 *   restores the mode.
 * - `clone-hooks`: this clone lacks the tool's git hooks. They can't be committed, so every clone
 *   installs its own, and a fresh checkout (CI, a build host) has none. It never makes doctor exit
 *   1: the fix is per clone, and the session-start hook already does it (R6).
 * - `clone-merge-driver`: this clone lacks the merge driver for the log's `index.md` (or has an
 *   out-of-date one), so a rebase or merge of two branches that wrote the log stops on the index.
 *   Per clone like the hooks, and fixed with them: never exit 1.
 * - `skill-differs`: an installed SKILL.md (in the skills directory of a harness that needs the
 *   file) differs from the one the installed tool serves and writes. Never exit 1: the file is a
 *   copy, and a client that lists served skills reads the served one.
 * - `skill-redundant`: a SKILL.md sits in the skills directory of a harness whose client loads
 *   the served skill (Claude Code), left by an earlier init. Never exit 1: init --setup removes it.
 * - `skill-pointer`: the AGENTS.md pointer line init wrote names a SKILL.md that isn't there.
 *   Never exit 1: init --setup writes a pointer that names what exists.
 */
export type GapKind =
  | "missing"
  | "outdated"
  | "changed"
  | "wrong-version"
  | "not-executable"
  | "clone-hooks"
  | "clone-merge-driver"
  | "skill-differs"
  | "skill-redundant"
  | "skill-pointer";

/**
 * What `ARK_ON_BEHALF_OF` looks like in the environment doctor runs in, per harness, since the
 * harness hands the MCP server this variable and a gap there makes agent writes fail or be
 * attributed to the git identity. `ok` is set; `unset` and `placeholder` say what to do; `approve`
 * is Kiro's reminder: Kiro expands the variable only once the person approves it, a setting
 * outside the repository that doctor cannot read.
 */
export interface EnvReport {
  readonly harness: Harness;
  readonly state: "ok" | "unset" | "placeholder" | "approve";
  readonly message: string;
}

/** One piece that is not what the installed tool would write, with the command that fixes it. */
export interface Gap {
  readonly id: string;
  readonly file: string;
  readonly kind: GapKind;
  /** One line: what is wrong and the command that fixes it. */
  readonly message: string;
}

/** `<tool> doctor --json` (design "doctor"). */
export interface DoctorResult {
  readonly format: string;
  /** Every piece checked, in table order, whether a gap or not. */
  readonly pieces: readonly {
    readonly id: string;
    readonly file: string;
    readonly ok: boolean;
    readonly kind: GapKind | null;
  }[];
  readonly gaps: readonly Gap[];
  /** `ARK_ON_BEHALF_OF` per harness with an MCP piece; informational, never changes the exit code. */
  readonly environment: readonly EnvReport[];
  /** 1 when any piece is missing (R5), else 0. */
  readonly exit: 0 | 1;
  /**
   * With `--fix-clone`: the git-hook shims written and the merge driver installed (`merge driver
   * <name>`); none when they were already installed.
   */
  readonly fixedClone: readonly string[];
  readonly notes: readonly string[];
}

/** What a tool passes to {@link runDoctor}: its name, JSON format, pieces and the installed version. */
export interface DoctorSpec {
  /** The tool's name: the fixing commands read `<tool> init …`, hook install `<tool> hooks install`. */
  readonly tool: string;
  /** The `--json` document's `format`, e.g. `adr-doctor/v1`. */
  readonly format: string;
  /** The setup pieces to check — the same pieces init would write (reused from the setup engine). */
  readonly pieces: readonly SetupPiece[];
  /** The exact version the installed tool pins, for the wrong-version message. */
  readonly installedVersion: string;
  /** The environment to report `ARK_ON_BEHALF_OF` from; without it that report is skipped. */
  readonly env?: NodeJS.ProcessEnv;
  /** Also report git hooks this clone lacks (a `clone-hooks` gap); default `false`. */
  readonly gitHooks?: boolean;
  /**
   * The SKILL.md text the installed tool serves and `init` writes. Doctor reports a copy in any
   * harness's skills directory (`.claude/skills/<tool>`, `.kiro/skills/<tool>`) that differs.
   */
  readonly skill?: {
    readonly text: string;
    /** Whether a text is a SKILL.md some release of the tool wrote; default: only `text`. */
    readonly shipped?: (text: string) => boolean;
    /** The AGENTS.md pointer line for a skill path, to find lines init wrote naming a missing one. */
    readonly pointer?: (skill: string) => string;
  };
}

/** The fixing command a gap names, after `<tool>`. */
function fix(tool: string, id: string, kind: GapKind): string {
  // A changed piece is only overwritten with --force; the rest are a plain rerun of init --setup.
  return kind === "changed" ? `${tool} init --setup --force ${id}` : `${tool} init --setup`;
}

/** The gap for a piece state, or `null` when the piece is what the installed tool would write. */
function gapFor(tool: string, s: PieceState): Gap | null {
  if (!s.present) {
    return {
      id: s.id,
      file: s.file,
      kind: "missing",
      message: `${s.file}: ${s.id} is missing; run ${fix(tool, s.id, "missing")} to write it`,
    };
  }
  if (s.matchesTarget) {
    if (s.needsExecutable && !s.executable) {
      return {
        id: s.id,
        file: s.file,
        kind: "not-executable",
        message: `${s.file}: ${s.id} is not executable; run chmod +x ${s.file} (or ${fix(tool, s.id, "not-executable")}) to restore the mode`,
      };
    }
    return null;
  }
  if (s.changed) {
    return {
      id: s.id,
      file: s.file,
      kind: "changed",
      message: `${s.file}: ${s.id} was changed since init wrote it; run ${fix(tool, s.id, "changed")} to overwrite it`,
    };
  }
  // Not changed by anyone, but differs from the target: init wrote it with an older tool. When the
  // difference is a pinned version, say which versions, so the gap is actionable.
  if (s.version !== null && s.targetVersion !== null && s.version !== s.targetVersion) {
    return {
      id: s.id,
      file: s.file,
      kind: "wrong-version",
      message: `${s.file}: ${s.id} pins ${s.version}, not the installed ${s.targetVersion}; run ${fix(tool, s.id, "wrong-version")} to update it`,
    };
  }
  return {
    id: s.id,
    file: s.file,
    kind: "outdated",
    message: `${s.file}: ${s.id} is out of date (written by an older ${tool}); run ${fix(tool, s.id, "outdated")} to update it`,
  };
}

/**
 * Each installed SKILL.md of `tool`, with a gap when it is a leftover (a harness that loads the
 * served skill needs no file) or differs from `text` (a harness that needs the file). A harness
 * with no copy has none.
 */
async function skillCopies(
  log: ToolLog,
  tool: string,
  version: string,
  skill: NonNullable<DoctorSpec["skill"]>,
): Promise<{ piece: DoctorResult["pieces"][number]; gap: Gap | null }[]> {
  const reader = worktreeReader(log.git);
  const decoder = new TextDecoder();
  const out: { piece: DoctorResult["pieces"][number]; gap: Gap | null }[] = [];
  const shipped = skill.shipped ?? ((t: string) => t === skill.text);
  for (const harness of HARNESSES) {
    const file = `${harnessSkillDir(tool, harness)}/SKILL.md`;
    const bytes = await reader.read(file);
    if (bytes === null) continue;
    const text = decoder.decode(bytes);
    const id = `${harness}.skill.${tool}`;
    if (loadsServedSkills(harness)) {
      const own = shipped(text);
      out.push({
        piece: { id, file, ok: false, kind: "skill-redundant" },
        gap: {
          id,
          file,
          kind: "skill-redundant",
          message: own
            ? `${file}: ${tool} ${version} serves this skill through MCP and ${harness} loads it, so the file is not needed; run ${tool} init --setup to remove it`
            : `${file}: ${tool} ${version} serves this skill through MCP and ${harness} loads it, so the file is not needed; it differs from the one ${tool} wrote, so run ${tool} init --setup --force ${id} to remove it`,
        },
      });
      continue;
    }
    if (text === skill.text) {
      out.push({ piece: { id, file, ok: true, kind: null }, gap: null });
      continue;
    }
    out.push({
      piece: { id, file, ok: false, kind: "skill-differs" },
      gap: {
        id,
        file,
        kind: "skill-differs",
        message: `${file}: this SKILL.md differs from the one ${tool} ${version} serves; delete it and run ${tool} init --setup to write the current one (a client that lists served skills needs no file)`,
      },
    });
  }
  return out;
}

/**
 * The gaps for AGENTS.md lines that are exactly the pointer init writes (`pointer`) and name a
 * SKILL.md that isn't there. A served URI needs no file; a hand-written line is not checked.
 */
async function pointerGaps(
  log: ToolLog,
  tool: string,
  pointer: (skill: string) => string,
): Promise<Gap[]> {
  const reader = worktreeReader(log.git);
  const bytes = await reader.read("AGENTS.md");
  if (bytes === null) return [];
  const [pre = "", post = ""] = pointer("\u0000").split("\u0000");
  const gaps: Gap[] = [];
  for (const line of new TextDecoder().decode(bytes).split("\n")) {
    if (!line.startsWith(pre) || !line.endsWith(post) || line.length <= pre.length + post.length) {
      continue;
    }
    const named = line.slice(pre.length, line.length - post.length);
    if (named.includes(" ") || !named.endsWith("SKILL.md") || named.includes("://")) continue;
    if ((await reader.read(named.replace(/^\.\//, ""))) !== null) continue;
    gaps.push({
      id: `agents.skill.${tool}`,
      file: "AGENTS.md",
      kind: "skill-pointer",
      message: `AGENTS.md: the ${tool} pointer line names ${named}, which doesn't exist; run ${tool} init --setup to point it at what exists (${servedSkillUri(tool)} when no file is written)`,
    });
  }
  return gaps;
}

/** The `ARK_ON_BEHALF_OF` report for each harness that has an MCP piece. */
function environmentReports(
  pieces: readonly SetupPiece[],
  env: NodeJS.ProcessEnv,
): readonly EnvReport[] {
  const harnesses = (["claude", "kiro"] as const).filter((h) =>
    pieces.some((p) => p.id.startsWith(`${h}.mcp.`)),
  );
  const value = (env.ARK_ON_BEHALF_OF ?? "").trim();
  const state = isUnexpandedPlaceholder(value) ? "placeholder" : value === "" ? "unset" : "ok";
  const how: Record<Harness, string> = {
    claude: "export it in the shell that starts claude",
    kiro: 'export it in the shell that starts Kiro, and approve it under "Mcp Approved Env Vars" in its settings',
  };
  return harnesses.map((harness) => {
    if (state === "ok") {
      return harness === "kiro"
        ? {
            harness,
            state: "approve",
            message:
              'kiro: ARK_ON_BEHALF_OF is set here; Kiro passes it to the MCP servers only after you approve it under "Mcp Approved Env Vars" in its settings (doctor cannot read that setting)',
          }
        : { harness, state: "ok", message: "claude: ARK_ON_BEHALF_OF is set" };
    }
    const what =
      state === "placeholder"
        ? "is the unexpanded placeholder"
        : "is not set, so agent writes are attributed to the git identity, with a note";
    return { harness, state, message: `${harness}: ARK_ON_BEHALF_OF ${what}; ${how[harness]}` };
  });
}

export interface RunDoctorOptions {
  /** Install the per-clone git hooks; never wrong to install, so doctor always offers it. */
  readonly fixClone?: boolean;
}

/**
 * `doctor`: checks every setup piece against what the installed tool would write and reports each
 * gap with the command that fixes it (design "doctor", R5). It never writes a committed file. It
 * exits 1 when any piece is missing, else 0; an outdated, changed or wrong-version piece is a gap
 * but does not change the exit code. With `--fix-clone` it also installs the per-clone git hooks
 * (what can never be wrong to install), reusing the shared hook-install steps, and reports which
 * shims it wrote; it says why it could not when another tool owns the hooks path.
 */
export async function runDoctor(
  log: ToolLog,
  spec: DoctorSpec,
  o: RunDoctorOptions = {},
): Promise<DoctorResult> {
  const states = await pieceStates(log.git, spec.pieces);
  const pin = await toolPin(log, spec.tool, spec.installedVersion);
  const gaps: Gap[] = [];
  const pieces = states.map((s) => {
    const gap = gapFor(spec.tool, s);
    if (gap !== null) gaps.push(gap);
    return { id: s.id, file: s.file, ok: gap === null, kind: gap?.kind ?? null };
  });
  const missing = gaps.some((g) => g.kind === "missing");
  if (spec.skill !== undefined) {
    for (const skill of await skillCopies(log, spec.tool, spec.installedVersion, spec.skill)) {
      pieces.push(skill.piece);
      if (skill.gap !== null) gaps.push(skill.gap);
    }
    if (spec.skill.pointer !== undefined) {
      for (const gap of await pointerGaps(log, spec.tool, spec.skill.pointer)) {
        gaps.push(gap);
        pieces.push({ id: gap.id, file: gap.file, ok: false, kind: gap.kind });
      }
    }
  }

  const notes: string[] = [];
  const fixedClone: string[] = [];
  // A kind of ark registers the one `ark` tool (`ark hooks install`), so that is what the clone
  // should have, at the version the repository pins for ark; another tool registers itself.
  const viaArk = ARK_TOOLS.some((t) => t.tool === spec.tool);
  const ark = viaArk ? await arkPin([{ name: spec.tool, log }], spec.installedVersion) : null;
  if (o.fixClone === true) {
    await fixClone(log, spec, { pin, ark, viaArk }, fixedClone, notes);
  }
  const cloneGaps =
    spec.gitHooks === true
      ? [
          await missingGitHooks(log, spec.tool, { pin, ark, viaArk }),
          await missingMergeDriver(log, spec.tool, { pin, ark, viaArk }),
        ]
      : [];
  for (const cloneGap of cloneGaps) {
    if (cloneGap === null) continue;
    gaps.push(cloneGap);
    pieces.push({ id: cloneGap.id, file: cloneGap.file, ok: false, kind: cloneGap.kind });
  }

  return {
    format: spec.format,
    pieces,
    gaps,
    environment: spec.env === undefined ? [] : environmentReports(spec.pieces, spec.env),
    exit: missing ? 1 : 0,
    fixedClone,
    notes,
  };
}

/**
 * Installs this clone's git hooks (R6) and, for a log that commits its index, the merge driver for
 * `index.md`, or notes why it cannot. Never touches committed files.
 */
async function fixClone(
  log: ToolLog,
  spec: DoctorSpec,
  pins: ClonePins,
  fixedClone: string[],
  notes: string[],
): Promise<void> {
  const tool = spec.tool;
  const { pin } = pins;
  const version = pin === null ? {} : { version: pin };
  let hooks: Awaited<ReturnType<typeof installHooks>>;
  if (pins.viaArk) {
    const done = await applyArkHooks(log.git, [{ name: tool, log }], {
      running: spec.installedVersion,
      replace: ARK_TOOLS.map((t) => t.tool),
    });
    for (const d of done.mergeDrivers) {
      if (d.action === "installed" || d.action === "updated")
        fixedClone.push(`merge driver ${d.name}`);
    }
    notes.push(...done.notes);
    hooks = done.hooks;
  } else {
    if (commitsIndex(log)) {
      const d = await installMergeDriver(log.git, {
        tool,
        argv: toolRootArgs(log, tool),
        ...version,
      });
      if (d.action === "installed" || d.action === "updated")
        fixedClone.push(`merge driver ${d.name}`);
      if (d.action === "foreign") notes.push(foreignDriverNote(tool, d.name));
    }
    hooks = await installHooks(log.git, {
      tool,
      commands: toolHookCommands(log, tool),
      ...version,
    });
  }
  const r = hooks;
  for (const path of r.written) fixedClone.push(path);
  for (const c of r.conflicts) {
    if (c.reason === "hooks-path") {
      notes.push(
        `could not install git hooks: core.hooksPath is set, so another tool manages them; run ${tool} hooks print to add them`,
      );
    } else {
      notes.push(
        `could not install the ${c.hook} git hook: ${c.path} exists and is not an ark hook; move it away and run ${tool} hooks install`,
      );
    }
  }
}

/** The versions that `doctor` compares the clone's hooks and driver with. */
interface ClonePins {
  /** The tool's own pin (`toolPin`), for a tool that registers itself. */
  readonly pin: string | null;
  /** The pin of `ark` (`arkPin`), for a kind of ark. */
  readonly ark: string | null;
  /** Whether the tool is a kind of ark, which registers `ark`. */
  readonly viaArk: boolean;
}

/**
 * The gap for git hooks this clone lacks, or `null` when the tool's hooks are all registered, or
 * `core.hooksPath` is set (another tool manages them, which `--fix-clone` explains).
 */
async function missingGitHooks(log: ToolLog, tool: string, pins: ClonePins): Promise<Gap | null> {
  const hooksPath = await log.git.run(["config", "--get", "core.hooksPath"], { okCodes: [0, 1] });
  if (hooksPath.code === 0) return null;
  const wanted = Object.keys(toolHookCommands(log, tool));
  // A kind's hooks are the one `ark` registration, at the version the repository pins for ark.
  const registered = pins.viaArk ? ARK_TOOL : tool;
  const pin = pins.viaArk ? pins.ark : pins.pin;
  const mine = (await readHookRegistry(log.git)).filter(
    (r) => r.tool === tool || r.tool === registered,
  );
  const have = new Set(mine.map((r) => r.hook));
  const lacking = wanted.filter((h) => !have.has(h as never));
  if (lacking.length === 0) {
    // Registered, but for another version than the repository pins (or for none, as an older
    // release wrote them): the shim would run that version through npx, or none.
    const off = mine.filter((r) => pin !== null && r.version !== pin);
    if (off.length === 0) return null;
    const recorded = [...new Set(off.map((r) => r.version ?? "no version"))].join(", ");
    return {
      id: "git-hooks",
      file: ".git/hooks",
      kind: "clone-hooks",
      message: `.git/hooks: ${tool}'s git hooks (${off.map((r) => r.hook).join(", ")}) record ${recorded}, not the pinned ${pin}, so where ${tool} isn't installed they run another version or none; run ${tool} doctor --fix-clone to update them`,
    };
  }
  return {
    id: "git-hooks",
    file: ".git/hooks",
    kind: "clone-hooks",
    message: `.git/hooks: this clone lacks ${tool}'s git hooks (${lacking.join(", ")}); run ${tool} doctor --fix-clone to install them`,
  };
}

/**
 * The gap for a merge driver this clone lacks or has out of date, for a log that commits its
 * index; `null` when it is current, or another driver of that name is set (`--fix-clone` says so).
 */
async function missingMergeDriver(
  log: ToolLog,
  tool: string,
  pins: ClonePins,
): Promise<Gap | null> {
  if (!commitsIndex(log)) return null;
  const pin = pins.viaArk ? pins.ark : pins.pin;
  // A kind's driver runs `ark <kind> index --merge`; another tool's runs the tool itself.
  const options: MergeDriverOptions = pins.viaArk
    ? arkDriverOptions({ name: tool, log }, pin)
    : {
        tool,
        argv: toolRootArgs(log, tool),
        ...(pin === null ? {} : { version: pin }),
      };
  const { name, state, version } = await mergeDriverState(log.git, options);
  if (state === "current" || state === "foreign") return null;
  const index = `${log.layout.root}/index.md`;
  if (state === "outdated" && pin !== null && version !== pin) {
    return {
      id: "git-merge-driver",
      file: ".git/config",
      kind: "clone-merge-driver",
      message: `.git/config: this clone's merge driver ${name} for ${index} records ${version ?? "no version"}, not the pinned ${pin}, so where ${tool} isn't installed it runs another version or none; run ${tool} doctor --fix-clone to update it`,
    };
  }
  return {
    id: "git-merge-driver",
    file: ".git/config",
    kind: "clone-merge-driver",
    message: `.git/config: this clone ${state === "absent" ? "lacks" : "has an out-of-date copy of"} ${tool}'s merge driver ${name} for ${index}, so branches that each wrote the log conflict on it; run ${tool} doctor --fix-clone to install it`,
  };
}
