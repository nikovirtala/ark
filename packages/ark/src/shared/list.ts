import type { Actor, Git as GitHandle, JsonValue } from "@nikovirtala/ledger";
import type { CommandSpec } from "@nikovirtala/ledger/cli";
import type { McpContext } from "@nikovirtala/ledger/mcp";
import type { KindListed } from "../kinds.js";
import {
  declaredFilters,
  declaresAll,
  type FilterValues,
  filterHelpRows,
  filterOptions,
  filterSchema,
  filterValues,
  listingKinds,
  ME,
  resolveMe,
  stateProblem,
  statesFor,
  wantsMe,
} from "./filters.js";
import { type RecordEntry, type RecordLogEntry, recordDocument } from "./record.js";
import type { SharedVerb } from "./types.js";

// `ark list` and `ark_list` (ARK-7, ARK-8, ARK-34, ARK-35, ARK-36, ARK-47): the records of every
// kind the repository has, as `ark-record/v1`, in the states each kind calls active unless asked
// for others. Both surfaces call `listRecords`, so the document over MCP is the one the CLI prints
// under `--json`. What a kind lists and how it orders (and what `--since` means for it) stays in the
// kind (`KindRead.list`); what the kinds declare (states, filters) is read from `kinds.ts` through
// `filters.ts`, so a new kind changes neither this file nor that one.
// Like the other verb files it imports types from other packages and nothing else; what a call
// needs is imported when it runs, so `ark --version` loads none of it.

/** What `list` is asked, on either surface. */
interface ListInput {
  /** `--kind`: list one kind only. */
  readonly kind: string | null;
  /** `--state`, `state`: these states, OR-ed. */
  readonly states: readonly string[];
  /** `--all`, `include_inactive`. */
  readonly all: boolean;
  /** The kinds' declared filters, as the call gave them. */
  readonly filters: FilterValues;
  readonly limit: number | null;
  readonly source: string | null;
  /** `--since` (CLI only): a revision. */
  readonly since: string | null;
  /** `--ref`: the repository as of a git ref, else the work tree. */
  readonly gitRef: string | null;
}

/** What each surface says about itself: the words of its messages, and who `me` is. */
interface ListSurface {
  readonly cwd: string;
  /** Goes to git only (and, on the CLI, to attribution). */
  readonly env: NodeJS.ProcessEnv;
  /** What the surface calls the inputs `state` and `include_inactive`, for its messages. */
  readonly words: { readonly state: string; readonly all: string };
  /** The person acted for: the CLI's attribution from its environment, MCP's from the connection. */
  actor(git: GitHandle): Promise<Actor>;
  /** How a message names the filter `name` given `me`: `--assignee me` or `assignee "me"`. */
  meWords(name: string): string;
}

/** `ark list`'s result: the document, and the text and notes each surface prints. */
interface ListResult {
  readonly document: JsonValue;
  readonly text: string;
  readonly notes: readonly string[];
}

/** The address a person is acted for by: an agent's `on_behalf_of`, else the human's email. */
const addressOf = (actor: Actor): string | null => {
  const a = actor.kind === "agent" ? actor.on_behalf_of : actor.email;
  return a === undefined || a === null || a === "" ? null : a;
};

/**
 * Lists the records of every kind the repository has at `o.cwd` (or of one kind, or of one cached
 * `[[sources]]` log). Throws `UsageError` (exit 2) for `state` with `include_inactive`, a state
 * that no chosen kind has, an unknown kind, a source nobody has, `source` with `since`, `me`
 * without an address, and a repository with no kind; the kinds' own errors for an unreadable log.
 */
async function listRecords(o: ListSurface, input: ListInput): Promise<ListResult> {
  const { UsageError, Git, withGitOperation } = await import("@nikovirtala/ledger");
  const { openRecordSet } = await import("./record.js");
  const { noKindMessage } = await import("../kinds-present.js");
  const kinds = listingKinds();
  const stateInput = { states: input.states, all: input.all, since: input.since !== null };
  if (input.source !== null && input.since !== null) {
    throw new UsageError("--source can't be combined with --since");
  }
  if (input.states.length > 0 && input.all) {
    throw new UsageError(`${o.words.state} can't be combined with ${o.words.all}`);
  }
  return withGitOperation(async () => {
    const set = await openRecordSet({ cwd: o.cwd, env: o.env, ref: input.gitRef });
    if (set.kinds.length === 0) throw new UsageError(noKindMessage());
    const chosen =
      input.kind === null ? set.kinds : set.kinds.filter((k) => k.entry.name === input.kind);
    if (chosen.length === 0) {
      const has = set.kinds.map((k) => k.entry.name).join(", ");
      const known = kinds.some((k) => k.name === input.kind);
      throw new UsageError(
        known
          ? `the repository has no ${input.kind} log; it has ${has}`
          : `unknown kind ${JSON.stringify(input.kind)}; the repository has ${has}`,
      );
    }
    const problem = stateProblem(
      chosen.map((k) => k.entry),
      stateInput,
      o.words,
    );
    if (problem !== null) throw new UsageError(problem);

    // The logs that `source` is read from: every chosen kind that has a `[[sources]]` entry of that name.
    const logs =
      input.source === null
        ? chosen
        : chosen.filter((k) => k.read.listable.includes(input.source as string));
    if (input.source !== null && logs.length === 0) {
      const known = [...new Set(chosen.flatMap((k) => k.read.listable))];
      throw new UsageError(
        known.length === 0
          ? `unknown source ${input.source}; there are no sources`
          : `unknown source ${input.source}; the sources are ${known.join(", ")}`,
      );
    }

    // `me`: the person acted for, asked only when a filter or `--since` needs it.
    const filters = declaredFilters(chosen.map((k) => k.entry));
    let values = input.filters;
    let me: string | null = null;
    const needsMe = wantsMe(filters, values);
    if (needsMe || input.since !== null) {
      try {
        me = addressOf(await o.actor(await Git.open(o.cwd, { env: o.env })));
      } catch (e) {
        // `--since` runs in the post-merge hook: with no identity it lists what needs none.
        if (needsMe || input.since === null) throw e;
      }
    }
    if (needsMe) {
      if (me === null) {
        const name = filters.find((f) => f.acceptsMe && (values[f.name] ?? []).includes(ME));
        throw new UsageError(
          `${o.meWords(name?.name ?? ME)} needs your email; set git config user.email`,
        );
      }
      values = resolveMe(filters, values, me);
    }

    const byActive = input.states.length === 0 && !input.all && input.since === null;
    const found: {
      readonly kind: (typeof logs)[number];
      readonly records: readonly KindListed[];
      readonly omitted: number;
      readonly entry: (shown: ReadonlySet<string>) => RecordLogEntry;
    }[] = [];
    let since: { readonly rev: string; readonly commit: string } | null = null;
    for (const k of logs) {
      const declares = declaresAll(k.entry, values);
      const r = await k.read.list({
        source: input.source,
        since: input.since,
        // A kind that doesn't declare a given filter has no record that matches it (ARK-36).
        filters: declares ? values : {},
        me,
      });
      since = since ?? r.since;
      const states = statesFor(k.entry, stateInput);
      const all = declares ? r.records : [];
      const active = new Set(k.entry.activeStates);
      found.push({
        kind: k,
        records: all.filter((v) => states === null || states.has(v.state)),
        // What matched every other filter and is left out only because its state isn't active.
        omitted: byActive ? all.filter((v) => !active.has(v.state)).length : 0,
        entry: r.entry,
      });
    }

    // Every kind's records in `KINDS` order, each kind's in its own order; `limit` cuts the whole.
    const combined = found.flatMap((f) => f.records.map((v) => ({ kind: f.kind, v })));
    const cut = input.limit === null ? combined : combined.slice(0, input.limit);
    const records: RecordEntry[] = [];
    for (const { kind, v } of cut) {
      records.push({
        kind: kind.entry.name,
        id: v.id,
        display: v.display,
        title: v.title,
        state: v.state,
        scope: v.scope,
        // The links run over the repository's own logs; a record of a cached source has none here.
        links:
          input.source === null
            ? await set.links({
                kind: kind.entry.name,
                id: v.id,
                display: v.display,
                number: null,
                part: null,
                form: "id",
              })
            : [],
        warning: v.warning,
        data: v.data,
        ...(input.since === null ? {} : { match: { new_events: [...v.events] } }),
      });
    }
    const shown = (name: string) =>
      new Set(cut.filter((c) => c.kind.entry.name === name).map((c) => c.v.id));
    const entries = found.map((f) => ({
      ...f.entry(shown(f.kind.entry.name)),
      ...(byActive ? { inactive_omitted: f.omitted } : {}),
    }));
    const notes = input.since === null ? [...new Set(entries.flatMap((e) => e.notes))] : [];
    return {
      document: recordDocument(entries, records) as unknown as JsonValue,
      text: listText(
        cut.map((c) => c.v),
        entries,
        since,
        o.words.all,
      ),
      notes,
    };
  });
}

/**
 * The text of a list: each record's row in its kind's own list text, and what the default left out
 * (`1 inactive adr omitted, 1 inactive issues omitted (use --all to include)`). With `since`, a
 * heading and each record's new event types, and nothing at all when nothing changed, so the
 * post-merge hook stays quiet.
 */
function listText(
  rows: readonly KindListed[],
  logs: readonly RecordLogEntry[],
  since: { readonly rev: string; readonly commit: string } | null,
  allWords: string,
): string {
  if (since !== null) {
    if (rows.length === 0) return "";
    return `${[
      `Changed since ${since.rev} (${since.commit.slice(0, 7)}):`,
      ...rows.map((v) => `${v.row}  [new: ${v.events.join(", ")}]`),
    ].join("\n")}\n`;
  }
  const lines = rows.length === 0 ? ["No records."] : rows.map((v) => v.row);
  const left = logs.filter((l) => (l.inactive_omitted ?? 0) > 0);
  if (left.length > 0) {
    const parts = left.map((l) => `${l.inactive_omitted} inactive ${l.kind} omitted`);
    lines.push("", `${parts.join(", ")} (use ${allWords} to include)`);
  }
  return `${lines.join("\n")}\n`;
}

const USAGE =
  "list [--kind <kind>] [--state <state>]… [--all] [--label <label>]… [--assignee <who|me>]… [--limit <n>] [--source <name>] [--since <rev>]";

const SUMMARY = "list the records of every kind, in their active states unless told otherwise";

/** What `ark list --help` and `ark help list` print. */
function help(): string {
  const options: (readonly [string, string])[] = [
    ["--kind <kind>", "list one kind only"],
    ["--state <state>", "only records in this state (repeat for several)"],
    ["--all", "list records in every state"],
    ...filterHelpRows(declaredFilters(listingKinds())),
    ["--limit <n>", "list at most <n> records (1 to 1000)"],
    ["--source <name>", "list a cached [[sources]] log instead of the repository's own"],
    ["--since <rev>", "the records changed since <rev>, in any state (the post-merge hook's use)"],
  ];
  const width = Math.max(...options.map(([flag]) => flag.length));
  return [
    `Usage: ark ${USAGE}`,
    "",
    "List the records of every kind the repository has: the decisions in proposed and accepted, and the",
    "issues open and in progress, unless --state or --all says otherwise. The text says how many",
    "inactive matches each log left out. --json prints ark-record/v1, with the kind's own list",
    "entry under data. Filters are AND-ed and --state values are OR-ed; a kind that doesn't have a",
    "filter has no record that matches it. --root names one log, so it needs a kind:",
    "use `ark adr list --root …` or `ark issues list --root …`.",
    "",
    "Options:",
    ...options.map(([flag, text]) => `  ${flag.padEnd(width)}  ${text}`),
    "",
    "Global options:",
    "  --json         print one JSON document on stdout",
    "  --ref <ref>    read the logs as of a git ref",
    "  -h, --help     show help",
    "  -V, --version  print the version",
    "",
  ].join("\n");
}

/** `ark list` as a command spec, so it parses, prints and fails as the kinds' commands do. */
function listCommand(): CommandSpec {
  const filters = declaredFilters(listingKinds());
  return {
    name: "list",
    summary: SUMMARY,
    usage: USAGE,
    options: {
      kind: { type: "string", value: "<kind>", help: "list one kind only" },
      state: {
        type: "string",
        multiple: true,
        value: "<state>",
        help: "only records in this state (repeat for several)",
      },
      all: { type: "boolean", help: "list records in every state" },
      ...filterOptions(filters),
      limit: { type: "string", value: "<n>", help: "list at most <n> records (1 to 1000)" },
      source: {
        type: "string",
        value: "<name>",
        help: "list a cached [[sources]] log instead of the repository's own",
      },
      since: {
        type: "string",
        value: "<rev>",
        help: "the records changed since <rev>, in any state",
      },
    },
    positionals: { min: 0, max: 0, names: [] },
    ref: "read",
    root: "reject",
    async run({ io, flags, values }) {
      const { UsageError, resolveAttribution } = await import("@nikovirtala/ledger");
      if (flags.root !== null) {
        throw new UsageError(
          "ark list does not take --root: it reads every log the repository has, and --root names one log; use `ark adr list --root …` or `ark issues list --root …`",
        );
      }
      const str = (v: unknown) => (typeof v === "string" ? v : null);
      const since = str(values.since);
      if (since !== null && (since.trim() === "" || since.startsWith("-"))) {
        throw new UsageError("--since must be a revision");
      }
      let limit: number | null = null;
      if (values.limit !== undefined) {
        const t = typeof values.limit === "string" ? values.limit.trim() : "";
        const n = /^[0-9]+$/.test(t) ? Number(t) : Number.NaN;
        if (!Number.isInteger(n) || n < 1 || n > 1000) {
          throw new UsageError("--limit must be an integer from 1 to 1000");
        }
        limit = n;
      }
      const r = await listRecords(
        {
          cwd: io.cwd,
          env: io.env,
          words: { state: "--state", all: "--all" },
          actor: async (git) => (await resolveAttribution(git, { env: io.env })).actor,
          meWords: (name) => `--${name} me`,
        },
        {
          kind: str(values.kind),
          states: Array.isArray(values.state) ? (values.state as string[]) : [],
          all: values.all === true,
          filters: filterValues(filters, values),
          limit,
          source: str(values.source),
          since,
          gitRef: flags.ref,
        },
      );
      return { exit: 0, json: r.document, text: r.text, notes: r.notes };
    },
  };
}

/** `ark list` is on the CLI. `ark_list` is built, and listed once ?148 lists the shared tools. */
export const listVerb: SharedVerb = {
  name: "list",
  cli: {
    name: "list",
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
      const tool = { name: "ark", version, summary: SUMMARY, commands: [listCommand()] };
      return runCli(tool, { ...io, argv: ["list", ...args] });
    },
  },
  mcp: {
    name: "ark_list",
    visible: false,
    build(o) {
      const filters = declaredFilters(listingKinds());
      return {
        name: "ark_list",
        title: "List records",
        description:
          "Records of every kind the repository has, each with its header, links and the kind's own entry under data, for orientation. By default only the active ones: proposed and accepted decisions, open and in-progress issues; the text and each log's inactive_omitted say how many inactive matches were left out. state (OR-ed) or include_inactive chooses others, and the two together are refused. kind narrows to one kind. Filters are AND-ed; label and assignee are issues' own, so with them only issues match; assignee \"me\" is the person you act for. source lists a cached [[sources]] log of the kinds that have it. limit cuts the list after ordering.",
        inputSchema: {
          type: "object",
          properties: {
            kind: { type: "string", minLength: 1, maxLength: 64 },
            state: {
              type: "array",
              items: { type: "string", minLength: 1, maxLength: 64 },
              uniqueItems: true,
              minItems: 1,
              maxItems: 20,
            },
            include_inactive: { type: "boolean" },
            ...filterSchema(filters),
            limit: { type: "integer", minimum: 1, maximum: 1000 },
            source: { type: "string", minLength: 1, maxLength: 100 },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        async run(input, ctx: McpContext) {
          const str = (v: JsonValue | undefined) => (typeof v === "string" ? v : null);
          const { mcpAttribution } = await import("@nikovirtala/ledger/mcp");
          const r = await listRecords(
            {
              cwd: o.cwd,
              env: o.env,
              words: { state: "state", all: "include_inactive" },
              // The person is the connection's, never the process environment's (ARK-31).
              actor: async (git) => (await mcpAttribution(git, ctx)).actor,
              meWords: (name) => `${name} "me"`,
            },
            {
              kind: str(input.kind),
              states: Array.isArray(input.state)
                ? input.state.filter((s): s is string => typeof s === "string")
                : [],
              all: input.include_inactive === true,
              filters: filterValues(filters, input),
              limit: typeof input.limit === "number" ? input.limit : null,
              source: str(input.source),
              since: null,
              gitRef: null,
            },
          );
          return { document: r.document, headers: [], text: r.text };
        },
      };
    },
  },
};
