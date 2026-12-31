import { exitCode, type JsonValue, UsageError } from "@nikovirtala/ledger";
import {
  COMMIT_OPTIONS,
  checkOfIndexFlags,
  commitChoice,
  indexText,
} from "@nikovirtala/ledger/cli";
import { KINDS } from "../kinds.js";
import type { CliCommand } from "../shared/types.js";
import { suiteCommand } from "./command.js";
import { presentKinds, rejectRoot, unique, whereOfRef } from "./common.js";

/** The positionals `--merge` would take, only to refuse it with the right message. */
const MERGE_POSITIONALS = 8;

/** `adr.toml or issues.toml`, for a message. */
const orFiles = (files: readonly string[]): string =>
  files.length < 2 ? files.join("") : `${files.slice(0, -1).join(", ")} or ${files.at(-1)}`;

/** `ark adr index --merge and ark issues index --merge`, from the list of kinds. */
const mergeThrough = (): string => {
  const commands = KINDS.map((k) => `ark ${k.name} index --merge`);
  return commands.length < 2
    ? commands.join("")
    : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;
};

/**
 * `ark index [--check] [--commit | --no-commit] [-m <message>]` (ARK-38): regenerates the
 * `index.md` of every log the repository has, in `KINDS` order, or with `--check` reports each
 * one's `index/*` findings and exits 1 if any fails its own `[policy] fail_on`. `--merge` is a
 * usage error: git merges one file at a time, so the merge driver belongs to a kind.
 */
export const indexCommand: CliCommand = suiteCommand({
  name: "index",
  summary: "regenerate every log's index (index.md), or check that each is current",
  usage: "index [--check] [--commit | --no-commit] [-m <message>]",
  options: {
    check: { type: "boolean", help: "check that each index.md is current instead of writing it" },
    ...COMMIT_OPTIONS,
    merge: {
      type: "boolean",
      help: `not here: git merges one file at a time; use ${mergeThrough()}`,
    },
  },
  positionals: { min: 0, max: MERGE_POSITIONALS, names: [] },
  ref: "read",
  root: "reject",
  async run({ io, flags, values, positionals }) {
    rejectRoot(flags, "index");
    if (values.merge === true) {
      throw new UsageError(
        `ark index does not take --merge: git merges one file at a time, so a merge driver is a log's own; use ${mergeThrough()}`,
      );
    }
    if (positionals.length > 0) {
      throw new UsageError(`unexpected argument ${JSON.stringify(positionals[0])}`);
    }
    const check = checkOfIndexFlags("ark", flags, values);
    const kinds = await presentKinds(io, check ? whereOfRef(flags) : { tree: "worktree" });
    // Every log is opened, and what each takes checked, before the first index is written. A
    // committed index is opt-in per log: a log without one is skipped, and with none among the
    // logs there is nothing to do, which is a usage error.
    const opened = [];
    for (const kind of kinds) {
      opened.push({ kind, log: await (await kind.loadIndex())({ io, flags }) });
    }
    const keeping = opened.filter(({ log }) => log.committed !== false);
    const skipped = opened.filter(({ log }) => log.committed === false).map(({ kind }) => kind);
    if (keeping.length === 0) {
      throw new UsageError(
        `no log here keeps a committed index; set [log] index = "committed" in ${orFiles(skipped.map((k) => k.configFile))}`,
      );
    }
    const logs = keeping.map(({ kind, log }) => ({
      kind,
      log,
      choice: check ? {} : commitChoice(values, { autoCommit: log.autoCommit }),
    }));
    const runs = [];
    for (const { kind, log, choice } of logs) {
      runs.push({ kind, log, run: await log.run({ check, ...choice }) });
    }
    const skippedNotes = skipped.map(
      (k) => `skipped ${k.name}: it has no [log] index = "committed" in ${k.configFile}`,
    );
    const exit = runs.some(
      ({ log, run }) => check && exitCode(run.doc.findings, { failOn: log.failOn }) === 1,
    )
      ? 1
      : 0;
    const doc = {
      format: "ark-index/v1",
      ok: exit === 0,
      logs: runs.map(({ kind, run }) => ({ kind: kind.name, ...run.doc })),
      skipped: skipped.map((k) => ({ kind: k.name, reason: "no committed index" })),
    };
    return {
      exit,
      json: doc as unknown as JsonValue,
      text: runs.map(({ run }) => indexText(run)).join("\n"),
      notes: unique([...runs.flatMap(({ run }) => run.doc.notes), ...skippedNotes]),
    };
  },
});
