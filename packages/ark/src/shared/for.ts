import type { JsonValue, StateHeader } from "@nikovirtala/ledger";
import type { CommandSpec } from "@nikovirtala/ledger/cli";
import type { KindFor } from "../kinds.js";
import { openRecordSet, type RecordEntry, type RecordLogEntry, recordDocument } from "./record.js";
import type { SharedVerb } from "./types.js";

// `ark for` and `ark_for` (ARK-7, ARK-8): the records of every kind that govern paths, as
// `ark-record/v1`. What governs a path stays each kind's own rule: the kind's `KindRead.forPaths`
// runs what `adr for` and `issues for` run, and this file only gathers the answers. Both surfaces
// call `recordsFor`, so the document over MCP is the one the CLI prints under `--json`. Like the
// other verb files it imports types from other packages and nothing else; what a call needs is
// imported when it runs, so `ark --version` loads none of it.

/** What `for` is asked, on either surface. */
interface ForInput {
  readonly paths: readonly string[];
  /** `--kind`: narrows the lookup to one kind. */
  readonly kind: string | null;
  /** `--all`, `include_inactive`: what isn't active too, where a kind has such a state. */
  readonly all: boolean;
  /** `--ref`: the repository as of a git ref, else the work tree. */
  readonly gitRef: string | null;
}

/** `for`'s result: the document, and the text each surface prints. */
interface ForResult {
  readonly document: JsonValue;
  readonly text: string;
  /** The headers of the records that carry a warning, each once, which the MCP text leads with. */
  readonly headers: readonly StateHeader[];
  readonly notes: readonly string[];
}

type Unresolved = NonNullable<RecordLogEntry["unresolved"]>[number];

/** What a path found, across the kinds chosen: for the text. */
interface PathGroup {
  readonly path: string;
  readonly tracked: boolean;
  readonly records: RecordEntry[];
  /** With the word the kind's anchors start with. */
  readonly unresolved: { readonly keyword: string; readonly anchor: Unresolved }[];
}

/** `ADR-0001 (a7c2m9xd) · accepted`: the header line the kind's own show prints, with its state. */
const headerLine = (r: RecordEntry): string =>
  `${r.display === r.id ? r.id : `${r.display} (${r.id})`} · ${r.state}`;

type Via = { readonly type: string; readonly glob?: string; readonly line?: number };
const viaText = (via: Via) =>
  via.type === "glob" ? `glob ${via.glob}` : `anchor line ${via.line}`;

/**
 * The text of a lookup: per path, each record with how it matched and its warning, and the anchors
 * that name none, or `no records`. What the CLI prints and the MCP text carries after its headers.
 */
function forText(groups: readonly PathGroup[]): string {
  const lines: string[] = [];
  for (const g of groups) {
    lines.push(g.tracked ? g.path : `${g.path} (untracked)`);
    if (g.records.length === 0 && g.unresolved.length === 0) lines.push("  no records");
    for (const r of g.records) {
      lines.push(`  ${headerLine(r)} · ${r.title}`);
      lines.push(`    via ${((r.match?.via ?? []) as unknown as Via[]).map(viaText).join(", ")}`);
      if (r.warning !== null) lines.push(`    ${r.warning}`);
    }
    for (const { keyword, anchor: u } of g.unresolved) {
      const why = u.reason === "other-log" ? "in another log" : "not in this log";
      lines.push(`  unresolved: ${keyword}:${u.ref} (line ${u.line}, ${why})`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Looks up the records that govern `input.paths` in every kind the repository has at `o.cwd`, or in
 * the one `input.kind` names. Throws `UsageError` (exit 2) for an unknown kind, a repository with no
 * kind, and a path that is a directory or outside the repository.
 */
async function recordsFor(
  o: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
  input: ForInput,
): Promise<ForResult> {
  const { withGitOperation } = await import("@nikovirtala/ledger");
  return withGitOperation(async () => {
    const set = await openRecordSet({ cwd: o.cwd, env: o.env, ref: input.gitRef });
    const chosen = set.choose(input.kind);
    const found = new Map<string, KindFor>();
    for (const k of chosen) {
      found.set(
        k.entry.name,
        await k.read.forPaths({ paths: input.paths, cwd: o.cwd, all: input.all }),
      );
    }

    const groups: PathGroup[] = [];
    const shown = new Map<string, Set<string>>();
    const unresolved = new Map<string, Unresolved[]>();
    const warned = new Map<string, StateHeader>();
    // Each kind answers for every distinct path asked, in the order first asked (a path given twice
    // is looked up once, as in `adr for`): the records of a path come in the order of the kinds,
    // then of each kind's own `for`.
    const distinct = Math.max(0, ...[...found.values()].map((k) => k.paths.length));
    for (let i = 0; i < distinct; i++) {
      const group: PathGroup = {
        path: "",
        tracked: true,
        records: [],
        unresolved: [],
      };
      let named = false;
      for (const k of chosen) {
        const name = k.entry.name;
        const kindFor = found.get(name);
        const p = kindFor?.paths[i];
        if (kindFor === undefined || p === undefined) continue;
        if (!named) {
          Object.assign(group, { path: p.path, tracked: p.tracked });
          named = true;
        }
        for (const u of p.unresolved) {
          const anchor: Unresolved = { path: p.path, ref: u.ref, line: u.line, reason: u.reason };
          unresolved.set(name, [...(unresolved.get(name) ?? []), anchor]);
          group.unresolved.push({ keyword: kindFor.keyword, anchor });
        }
        for (const r of p.records) {
          group.records.push({
            kind: name,
            id: r.id,
            display: r.display,
            title: r.title,
            state: r.state,
            scope: r.scope,
            links: await set.links({
              kind: name,
              id: r.id,
              display: r.display,
              number: null,
              part: null,
              form: "id",
            }),
            warning: r.header.warning,
            data: r.data,
            match: { path: p.path, tracked: p.tracked, via: r.via as unknown as JsonValue },
          });
          const ids = shown.get(name) ?? new Set<string>();
          ids.add(r.id);
          shown.set(name, ids);
          if (r.header.warning !== null) warned.set(`${name}\0${r.id}`, r.header);
        }
      }
      groups.push(group);
    }

    const chosenNames = new Set(chosen.map((k) => k.entry.name));
    const logs = set
      .logs(shown)
      .filter((l) => chosenNames.has(l.kind))
      .map((l): RecordLogEntry => ({ ...l, unresolved: unresolved.get(l.kind) ?? [] }));
    return {
      document: recordDocument(
        logs,
        groups.flatMap((g) => g.records),
      ) as unknown as JsonValue,
      text: forText(groups),
      headers: [...warned.values()],
      notes: logs.flatMap((l) => l.notes),
    };
  });
}

const USAGE = "for <path>… [--kind <kind>] [--all]";

const SUMMARY = "find the records of every kind that govern paths";

/** What `ark for --help` and `ark help for` print. */
function help(): string {
  return [
    `Usage: ark ${USAGE}`,
    "",
    "Find the records of every kind that govern each path: the decisions and issues whose scope globs",
    "match it, and those that a code comment names with an anchor such as adr:<id> or issue:<id>.",
    "What governs a path is each kind's own rule, as in `ark adr for` and `ark issues for`. Each",
    "record shows how it matched and, when it isn't in force, a warning (SUPERSEDED, DEPRECATED,",
    "BLOCKED, CLOSED or DUPLICATE). --json prints ark-record/v1, with the kind's own entry of its",
    "`for` document under data and the path and what matched it under match. A path outside the",
    "repository or a directory is refused. --root names one log, so it needs a kind:",
    "use `ark adr for --root …` or `ark issues for --root …`.",
    "",
    "Options:",
    "  --kind <kind>  look in one kind",
    "  --all          include closed issues that a code anchor names",
    "",
    "Global options:",
    "  --json         print one JSON document on stdout",
    "  --ref <ref>    read the logs and the paths as of a git ref",
    "  -h, --help     show help",
    "  -V, --version  print the version",
    "",
  ].join("\n");
}

/** `ark for <path>…` as a command spec, so it parses, prints and fails as the kinds' commands do. */
const forCommand: CommandSpec = {
  name: "for",
  summary: SUMMARY,
  usage: USAGE,
  options: {
    kind: { type: "string", value: "<kind>", help: "look in one kind" },
    all: { type: "boolean", help: "include closed issues that a code anchor names" },
  },
  positionals: { min: 1, max: 100, names: ["path"] },
  ref: "read",
  async run({ io, flags, values, positionals }) {
    if (flags.root !== null) {
      const { UsageError } = await import("@nikovirtala/ledger/cli");
      throw new UsageError(
        "ark for does not take --root: it reads every log the repository has, and --root names one log; use `ark adr for --root …` or `ark issues for --root …`",
      );
    }
    const kind = values.kind;
    const r = await recordsFor(
      { cwd: io.cwd, env: io.env },
      {
        paths: positionals,
        kind: typeof kind === "string" ? kind : null,
        all: values.all === true,
        gitRef: flags.ref,
      },
    );
    return { exit: 0, json: r.document, text: r.text, notes: r.notes };
  },
};

/** `ark for` is on the CLI. `ark_for` is built, and listed once ?148 lists the shared tools. */
export const forVerb: SharedVerb = {
  name: "for",
  cli: {
    name: "for",
    summary: SUMMARY,
    visible: true,
    help,
    async run(io, version, args) {
      const before = args.indexOf("--");
      if ((before < 0 ? args : args.slice(0, before)).some((a) => a === "-h" || a === "--help")) {
        io.stdout.write(help());
        return 0;
      }
      const { runCli } = await import("@nikovirtala/ledger/cli");
      const tool = { name: "ark", version, summary: SUMMARY, commands: [forCommand] };
      return runCli(tool, { ...io, argv: ["for", ...args] });
    },
  },
  mcp: {
    name: "ark_for",
    visible: false,
    build(o) {
      return {
        name: "ark_for",
        title: "Records for paths",
        description:
          "The records of every kind that govern each file: decisions and issues whose scope globs match it, and those a code comment names with an anchor (adr:<id>, issue:<id>). Each record carries how it matched (path, whether it is tracked, and the globs or anchor lines) and the kind's own entry under data. A SUPERSEDED, DEPRECATED, DUPLICATE, BLOCKED or CLOSED header means: don't work from this record, follow the warning. kind narrows the lookup to one kind. include_inactive (default false) adds closed issues that a code anchor names. ref is a git ref to read as of; leave it out for the work tree.",
        inputSchema: {
          type: "object",
          properties: {
            paths: {
              type: "array",
              items: { type: "string", minLength: 1, maxLength: 4096 },
              minItems: 1,
              maxItems: 100,
            },
            kind: { type: "string", minLength: 1, maxLength: 64 },
            include_inactive: { type: "boolean" },
          },
          required: ["paths"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        async run(input) {
          const paths = Array.isArray(input.paths) ? input.paths : [];
          if (!paths.every((p): p is string => typeof p === "string")) {
            const { UsageError } = await import("@nikovirtala/ledger");
            throw new UsageError("ark_for: paths must all be strings");
          }
          const r = await recordsFor(
            { cwd: o.cwd, env: o.env },
            {
              paths,
              kind: typeof input.kind === "string" ? input.kind : null,
              all: input.include_inactive === true,
              gitRef: null,
            },
          );
          return { document: r.document, headers: r.headers, text: r.text };
        },
      };
    },
  },
};
