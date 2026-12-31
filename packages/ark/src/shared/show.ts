import type { JsonValue } from "@nikovirtala/ledger";
import type { CommandSpec } from "@nikovirtala/ledger/cli";
import { openRecordSet, recordDocument, recordText } from "./record.js";
import type { SharedVerb } from "./types.js";

// `ark show` and `ark_show` (ARK-7, ARK-8): one record of any kind, as `ark-record/v1`. Both
// surfaces call `showRecord`, so the document over MCP is the one the CLI prints under `--json`.
// Like the other verb files it imports types from other packages and nothing else; what a call
// needs is imported when it runs, so `ark --version` loads none of it.

/** What `show` is asked, on either surface. */
interface ShowInput {
  /** The record: an id, or a form a kind declares (`ADR-12`, `'?12'`, a bare number). */
  readonly ref: string;
  /** `--kind`: narrows the ref to one kind. */
  readonly kind: string | null;
  /** `--ref`: the repository as of a git ref, else the work tree. */
  readonly gitRef: string | null;
  readonly history: boolean;
  readonly comments: boolean;
  readonly commits: boolean;
}

/** `ark show`'s result: the document, and the text each surface prints. */
interface ShowResult {
  readonly document: JsonValue;
  /** The CLI's text: the kind's own, which leads with the state header, then the links. */
  readonly text: string;
  /** The state header, which the MCP text leads with. */
  readonly header: { readonly line: string; readonly warning: string | null };
  /** The text after the header. */
  readonly body: string;
  readonly notes: readonly string[];
}

/**
 * Shows one record of any kind the repository has at `o.cwd`. Throws `UsageError` (exit 2) for a
 * ref that names nothing or records of several kinds, an unknown kind, and a repository with no
 * kind; the kinds' own errors for an unreadable record.
 */
async function showRecord(
  o: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
  input: ShowInput,
): Promise<ShowResult> {
  const { withGitOperation, renderStateHeader } = await import("@nikovirtala/ledger");
  return withGitOperation(async () => {
    const set = await openRecordSet({ cwd: o.cwd, env: o.env, ref: input.gitRef });
    const target = await set.resolve(input.ref, {
      ...(input.kind === null ? {} : { narrow: [input.kind] }),
      verb: "show",
    });
    const { record, shown } = await set.entry(target, {
      history: input.history,
      comments: input.comments,
      commits: input.commits,
    });
    const logs = set.logs(new Map([[target.kind, new Set([target.id])]]));
    const text = recordText(shown.text, record.links, { kind: target.kind, id: target.id });
    const lead = renderStateHeader(shown.header);
    const body = text.startsWith(lead.trimEnd())
      ? text.slice(lead.trimEnd().length).replace(/^\n+/, "")
      : text;
    return {
      document: recordDocument(logs, [record]) as unknown as JsonValue,
      text,
      header: shown.header,
      body,
      notes: logs.find((l) => l.kind === target.kind)?.notes ?? [],
    };
  });
}

const USAGE = "show <ref> [--kind <kind>] [--history] [--comments | --no-comments] [--commits]";

const SUMMARY = "show one record of any kind, with its links from both sides";

/** What `ark show --help` and `ark help show` print. */
function help(): string {
  return [
    `Usage: ark ${USAGE}`,
    "",
    `Show one record of any kind, with its links from both sides. <ref> is an id, ADR-12, '?12', or a bare number`,
    "when only one kind has it. The text leads with the state header; --json prints ark-record/v1,",
    "with the kind's own show document under data. --root names one log, so it needs a kind:",
    "use `ark adr show --root …` or `ark issues show --root …`.",
    "",
    "Options:",
    "  --kind <kind>  look for the record in one kind",
    "  --history      include the events",
    "  --comments     include the comments of an issue (the default)",
    "  --no-comments  leave out the comments",
    "  --commits      list the commits that touched an issue",
    "",
    "Global options:",
    "  --json         print one JSON document on stdout",
    "  --ref <ref>    read the logs as of a git ref",
    "  -h, --help     show help",
    "  -V, --version  print the version",
    "",
  ].join("\n");
}

/** `ark show <ref>` as a command spec, so it parses, prints and fails as the kinds' commands do. */
const showCommand: CommandSpec = {
  name: "show",
  summary: SUMMARY,
  usage: USAGE,
  options: {
    kind: { type: "string", value: "<kind>", help: "look for the record in one kind" },
    history: { type: "boolean", help: "include the events" },
    comments: {
      type: "boolean",
      help: "include the comments of an issue (the default)",
      negatedHelp: "leave out the comments",
    },
    commits: { type: "boolean", help: "list the commits that touched an issue" },
  },
  positionals: { min: 1, max: 1, names: ["ref"] },
  ref: "read",
  async run({ io, flags, values, positionals }) {
    if (flags.root !== null) {
      const { UsageError } = await import("@nikovirtala/ledger/cli");
      throw new UsageError(
        "ark show does not take --root: it reads every log the repository has, and --root names one log; use `ark adr show --root …` or `ark issues show --root …`",
      );
    }
    const kind = values.kind;
    const r = await showRecord(
      { cwd: io.cwd, env: io.env },
      {
        ref: positionals[0] ?? "",
        kind: typeof kind === "string" ? kind : null,
        gitRef: flags.ref,
        history: values.history === true,
        comments: values.comments !== false,
        commits: values.commits === true,
      },
    );
    return { exit: 0, json: r.document, text: r.text, notes: r.notes };
  },
};

const ID = { type: "string", minLength: 1, maxLength: 64 } as const;

/** `ark show` is on the CLI. `ark_show` is built, and listed once ?148 lists the shared tools. */
export const showVerb: SharedVerb = {
  name: "show",
  cli: {
    name: "show",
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
      const tool = { name: "ark", version, summary: SUMMARY, commands: [showCommand] };
      return runCli(tool, { ...io, argv: ["show", ...args] });
    },
  },
  mcp: {
    name: "ark_show",
    visible: false,
    build(o) {
      return {
        name: "ark_show",
        title: "Show a record",
        description:
          "One record of any kind: its state header, links from both sides (what it links to and what links to it, across every kind), and the kind's own document under data. id is an id, ADR-12, ?12, or a bare number when only one kind has it; a ref that fits records of two kinds is refused and lists both, and kind or a form such as ADR-12 or ?12 chooses. ref is a git ref (branch, tag or commit) to read the logs as of, not a record: leave it out for the work tree. include_history adds the events (default false); include_comments adds an issue's comments (default true). A SUPERSEDED, DEPRECATED, DUPLICATE, BLOCKED or CLOSED header means: don't work from this record, follow the warning.",
        inputSchema: {
          type: "object",
          properties: {
            id: ID,
            kind: { type: "string", minLength: 1, maxLength: 64 },
            ref: { type: "string", minLength: 1, maxLength: 256 },
            include_history: { type: "boolean" },
            include_comments: { type: "boolean" },
          },
          required: ["id"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        async run(input) {
          const str = (v: JsonValue | undefined) => (typeof v === "string" ? v : null);
          const r = await showRecord(
            { cwd: o.cwd, env: o.env },
            {
              ref: str(input.id) ?? "",
              kind: str(input.kind),
              gitRef: str(input.ref),
              history: input.include_history === true,
              comments: input.include_comments !== false,
              commits: false,
            },
          );
          return { document: r.document, headers: [r.header], text: r.body };
        },
      };
    },
  },
};
