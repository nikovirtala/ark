import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import {
  detectHarnesses,
  HARNESSES,
  type Harness,
  type JsonValue,
  setupSkillOption,
  toolSetup,
  UsageError,
} from "@nikovirtala/ledger";
import { COMMIT_OPTIONS, type CommandSpec, commitChoice } from "@nikovirtala/ledger/cli";
import { initIssueLog } from "../init.js";
import { SHIPPED_POINTERS, wroteSkill } from "../skill-history.js";
import { openForCli, strings } from "./open.js";
import { initText } from "./text.js";

const DEFAULT_SKILL_DIR = ".claude/skills/issues";
const MAX_DIR = 1024;

/** Validates `--harness <name>` opt-out values and returns the harnesses to keep. */
function keepHarnesses(detected: readonly Harness[], optedOut: readonly string[]): Harness[] {
  for (const h of optedOut) {
    if (!HARNESSES.includes(h as Harness)) {
      throw new UsageError(`--harness must be one of ${HARNESSES.join(", ")}`);
    }
  }
  return detected.filter((h) => !optedOut.includes(h));
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);

/** `--skill-dir` as a repo-relative directory inside the work tree and outside `.git`. */
async function skillDir(root: string, cwd: string, given: string): Promise<string> {
  const dir = given.trim();
  const bad = () => new UsageError("--skill-dir must be a directory inside the repository");
  if (dir === "" || dir.length > MAX_DIR || dir.includes("\0")) throw bad();
  const base = await realpath(cwd).catch(() => cwd);
  const rel = relative(root, resolve(base, dir));
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw bad();
  const segments = rel.split(sep).filter((s) => s !== "");
  if (segments[0] === ".git") throw bad();
  return segments.join("/");
}

/**
 * `issues init [--template <name>]… [--skill [--skill-dir <path>]] [--commit | --no-commit]
 * [-m <message>]` (design §8.2).
 */
export function initCommand(version: string): CommandSpec {
  return {
    name: "init",
    summary: "set up an issue log: a config file and starter templates",
    usage:
      "init [--template bug|feature|task]… [--skill [--skill-dir <path>]] [--setup [--prepare]] [--commit | --no-commit] [-m <message>]",
    options: {
      template: {
        type: "string",
        multiple: true,
        value: "<name>",
        help: "write the built-in template bug, feature or task (default: task)",
      },
      skill: {
        type: "boolean",
        help: "also write the agent skill (SKILL.md) and its AGENTS.md pointer",
      },
      "skill-dir": {
        type: "string",
        value: "<path>",
        help: "the directory --skill writes to (default: .claude/skills/issues)",
      },
      setup: {
        type: "boolean",
        help: "also write this tool's agent setup for each harness: its MCP server and the hooks and permission rules for its log, pinned to this version (a repository changes the pin with [setup.pins] in issues.toml)",
      },
      prepare: {
        type: "boolean",
        help: "with --setup, add a prepare script to package.json that installs the git hooks (default: none; an existing prepare script is kept)",
      },
      mcp: {
        type: "boolean",
        help: "with --setup, write the MCP config (default: on)",
        negatedHelp: "with --setup, skip the MCP config",
      },
      hooks: {
        type: "boolean",
        help: "with --setup, write the harness hooks (default: on)",
        negatedHelp: "with --setup, skip the harness hooks",
      },
      gitattributes: {
        type: "boolean",
        help: "with --setup, mark the log's events generated in .gitattributes, so GitHub folds them in pull request diffs (default: on)",
        negatedHelp: "with --setup, leave .gitattributes alone",
      },
      harness: {
        type: "string",
        multiple: true,
        value: "<name>",
        help: "with --setup, skip a harness: claude or kiro",
      },
      force: {
        type: "string",
        multiple: true,
        value: "<piece>",
        help: "with --setup, overwrite a piece someone changed, by its id",
      },
      ...COMMIT_OPTIONS,
    },
    positionals: { min: 0, max: 0, names: [] },
    ref: "reject",
    async run({ io, flags, values }) {
      const given = typeof values["skill-dir"] === "string" ? values["skill-dir"] : null;
      if (given !== null && values.skill !== true) {
        throw new UsageError("--skill-dir needs --skill");
      }
      const wantSetup = values.setup === true;
      if (!wantSetup) {
        for (const f of ["mcp", "hooks", "gitattributes", "harness", "force", "prepare"]) {
          const v = values[f];
          if (v === false || v === true || (Array.isArray(v) && v.length > 0)) {
            throw new UsageError(`--${v === false ? `no-${f}` : f} needs --setup`);
          }
        }
      }
      const log = await openForCli(io, flags);
      const root = log.git.root ?? io.cwd;
      const harnesses = wantSetup
        ? keepHarnesses(await detectHarnesses(log.git), strs(values.harness))
        : [];
      // --setup writes a SKILL.md only for harnesses that don't load the served skill, and retires
      // the copies earlier releases wrote for the others; --skill asks for the file wherever
      // (--skill-dir, or every chosen harness), and --skill alone writes the one default copy.
      const dir =
        values.skill === true && given !== null ? await skillDir(root, io.cwd, given) : null;
      const skill = wantSetup
        ? setupSkillOption({
            tool: "issues",
            version,
            harnesses,
            requested: values.skill === true,
            dir,
            shipped: wroteSkill,
            pointers: SHIPPED_POINTERS,
          })
        : values.skill === true
          ? { dir: dir ?? DEFAULT_SKILL_DIR, version }
          : null;
      const skip = new Set<string>();
      if (values.mcp === false) skip.add("mcp");
      if (values.hooks === false) skip.add("hooks");
      if (values.gitattributes === false) skip.add("gitattributes");
      const setup = wantSetup
        ? await toolSetup(log, {
            tool: "issues",
            version,
            harnesses,
            prepare: values.prepare === true,
            skip,
            force: new Set(strs(values.force)),
          })
        : null;
      const doc = await initIssueLog(log, {
        templates: strings(values.template),
        ...(skill === null ? {} : { skill }),
        ...(setup === null ? {} : { setup }),
        ...commitChoice(values, { autoCommit: log.issues.autoCommit }),
      });
      return { exit: 0, json: doc as unknown as JsonValue, text: initText(doc), notes: doc.notes };
    },
  };
}
