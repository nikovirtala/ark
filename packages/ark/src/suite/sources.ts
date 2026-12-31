import {
  type Git,
  type JsonValue,
  readSources,
  type SourceConfig,
  type SourceStatus,
  UsageError,
} from "@nikovirtala/ledger";
import { fetchedLine, MAX_SOURCE_NAMES, parseSourcesArgs } from "@nikovirtala/ledger/cli";
import type { CliCommand } from "../shared/types.js";
import { suiteCommand } from "./command.js";
import { presentKinds, rejectRoot, unique } from "./common.js";

/** What makes two `[[sources]]` entries one fetch: the same name, kind, url, ref and root. */
const keyOf = (s: SourceConfig): string => JSON.stringify([s.name, s.kind, s.url, s.ref, s.root]);

function distinct(configs: readonly SourceConfig[]): SourceConfig[] {
  return [...new Map(configs.map((s) => [keyOf(s), s])).values()];
}

/**
 * `ark sources fetch [<name>…]` (ARK-38): fetches the `[[sources]]` of every log the repository has
 * into the local cache, in `KINDS` order and then config order. A source that two logs configure
 * alike is fetched once. A name must be configured in at least one log, and read by a log that
 * is there.
 */
export const sourcesCommand: CliCommand = suiteCommand({
  name: "sources",
  summary: "fetch other repositories' logs into the local cache",
  usage: "sources fetch [<name>…]",
  options: {},
  positionals: { min: 1, max: 1 + MAX_SOURCE_NAMES, names: ["fetch", "name"] },
  ref: "reject",
  root: "reject",
  async run({ io, flags, positionals }) {
    rejectRoot(flags, "sources");
    const names = parseSourcesArgs(positionals);
    const kinds = await presentKinds(io, { tree: "worktree" });
    const opened = [];
    for (const kind of kinds) {
      opened.push({ kind, log: await (await kind.loadSources())({ io, flags }) });
    }
    const read = distinct(opened.flatMap(({ log }) => log.sources));
    const readKeys = new Set(read.map(keyOf));
    // What a log skips and no log reads is never fetched.
    const skipped = distinct(opened.flatMap(({ log }) => log.skipped)).filter(
      (s) => !readKeys.has(keyOf(s)),
    );
    const all = [...read, ...skipped];
    const wanted = new Set(names);
    for (const n of wanted) {
      const other = skipped.find((s) => s.name === n);
      if (other !== undefined && !read.some((s) => s.name === n)) {
        throw new UsageError(
          `source ${n} has kind ${other.kind}, which ${kinds.map((k) => k.name).join(" and ")} ${kinds.length === 1 ? "doesn't" : "don't"} read`,
        );
      }
      if (!all.some((s) => s.name === n)) {
        const known = unique(all.map((s) => s.name));
        throw new UsageError(
          known.length === 0
            ? `unknown source ${n}; there are no sources`
            : `unknown source ${n}; the sources are ${known.join(", ")}`,
        );
      }
    }
    const chosen = wanted.size === 0 ? read : read.filter((s) => wanted.has(s.name));
    const left = wanted.size === 0 ? skipped : [];
    const git: Git | undefined = opened[0]?.log.git;
    const reads = git === undefined ? [] : await readSources(git, chosen, { fetch: "network" });
    const statuses: SourceStatus[] = reads.map((r) => r.status);
    const notes = unique(opened.flatMap(({ log }) => log.notes ?? []));
    const files = opened.map(({ kind, log }) => log.configPath ?? kind.configFile);
    const lines = [
      ...statuses.map(fetchedLine),
      ...left.map(
        (s) =>
          `skipped ${s.name} (kind ${s.kind} isn't read by ${kinds.map((k) => k.name).join(" or ")})`,
      ),
    ];
    const json = {
      format: "ark-sources/v1",
      sources: statuses.map((s) => ({ ...s })),
      skipped: left.map((s) => ({ name: s.name, kind: s.kind })),
      notes,
    };
    return {
      exit: 0,
      json: json as unknown as JsonValue,
      text: all.length === 0 ? `no [[sources]] in ${files.join(" or ")}` : lines.join("\n"),
      ...(notes.length === 0 ? {} : { notes }),
    };
  },
});
