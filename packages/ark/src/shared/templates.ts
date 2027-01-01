import type { JsonValue } from "@nikovirtala/ledger";
import type { CommandSpec } from "@nikovirtala/ledger/cli";
import type { KindTemplates } from "../kinds.js";
import { openRecordSet } from "./record.js";
import type { SharedVerb } from "./types.js";

// `ark templates` and `ark_templates` (ARK-7, ARK-37): the templates of every kind, as
// `ark-templates/v1`. A template isn't a record, so the document is not `ark-record/v1`: each
// kind's own templates document sits unchanged under the kind's name. Both surfaces call
// `templatesOf`, so the document over MCP is the one the CLI prints under `--json`. Like the other
// verb files it imports types from other packages and nothing else; what a call needs is imported
// when it runs, so `ark --version` loads none of it.

/** `templates`' result: the document, and the text each surface prints. */
interface TemplatesResult {
  readonly document: JsonValue;
  readonly text: string;
  readonly notes: readonly string[];
}

/** One kind's templates as text: the default, each template with its source, and its sections. */
function kindText(name: string, t: KindTemplates): string[] {
  const lines = [name, `  default: ${t.default}`];
  if (t.templates.length === 0) lines.push("  no templates");
  for (const tpl of t.templates) {
    const source = tpl.source === "repo" ? `repo, ${tpl.path ?? ""}` : "builtin";
    lines.push(
      `  ${tpl.name} v${tpl.version} (${source})${tpl.name === t.default ? " default" : ""}`,
    );
    for (const s of tpl.sections) {
      lines.push(
        `    ${s.id}: ${s.heading} (${s.required ? "required" : "optional"})${s.guidance === null ? "" : ` — ${s.guidance}`}`,
      );
    }
  }
  for (const f of t.findings) {
    const where = f.file === null ? "" : `${f.file}${f.line === null ? "" : `:${f.line}`}: `;
    lines.push(`  ${where}${f.severity}: ${f.message} [${f.rule}]`);
  }
  return lines;
}

/**
 * The templates of every kind the repository has at `o.cwd`, or of the one `kind` names, in the
 * order of the kinds. Throws `UsageError` (exit 2) for an unknown kind and a repository with no kind.
 */
async function templatesOf(
  o: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
  input: { readonly kind: string | null; readonly gitRef: string | null },
): Promise<TemplatesResult> {
  const { withGitOperation } = await import("@nikovirtala/ledger");
  return withGitOperation(async () => {
    const set = await openRecordSet({ cwd: o.cwd, env: o.env, ref: input.gitRef });
    const kinds: Record<string, JsonValue> = {};
    const text: string[] = [];
    const notes: string[] = [];
    for (const k of set.choose(input.kind)) {
      const t = await k.read.templates();
      kinds[k.entry.name] = t.data;
      text.push(...kindText(k.entry.name, t));
      notes.push(...t.notes);
    }
    return {
      document: { format: "ark-templates/v1", kinds },
      text: `${text.join("\n")}\n`,
      notes,
    };
  });
}

const USAGE = "templates [--kind <kind>]";

const SUMMARY = "print the templates of every kind";

/** What `ark templates --help` and `ark help templates` print. */
function help(): string {
  return [
    `Usage: ark ${USAGE}`,
    "",
    "Print the templates that a new record of each kind can use: the default, each template with",
    "its source (the repository's own or built in), its sections, which are required, and their",
    "guidance, and why a repository template is left out. --json prints ark-templates/v1, with each",
    "kind's own templates document under its name. `templates` takes no --root: to read one log,",
    "use `ark adr` or `ark issues`, which read that kind's templates as it sets them.",
    "",
    "Options:",
    "  --kind <kind>  print the templates of one kind",
    "",
    "Global options:",
    "  --json         print one JSON document on stdout",
    "  --ref <ref>    read the logs as of a git ref",
    "  -h, --help     show help",
    "  -V, --version  print the version",
    "",
  ].join("\n");
}

/** `ark templates` as a command spec, so it parses, prints and fails as the kinds' commands do. */
const templatesCommand: CommandSpec = {
  name: "templates",
  summary: SUMMARY,
  usage: USAGE,
  options: {
    kind: { type: "string", value: "<kind>", help: "print the templates of one kind" },
  },
  positionals: { min: 0, max: 0, names: [] },
  ref: "read",
  async run({ io, flags, values }) {
    if (flags.root !== null) {
      const { UsageError } = await import("@nikovirtala/ledger/cli");
      throw new UsageError(
        "ark templates does not take --root: it reads every log the repository has, and --root names one log; use `ark adr` or `ark issues`, whose templates are those of their own log",
      );
    }
    const kind = values.kind;
    const r = await templatesOf(
      { cwd: io.cwd, env: io.env },
      { kind: typeof kind === "string" ? kind : null, gitRef: flags.ref },
    );
    return { exit: 0, json: r.document, text: r.text, notes: r.notes };
  },
};

/** `ark templates` is on the CLI. `ark_templates` is built, and listed once ?148 lists the shared tools. */
export const templatesVerb: SharedVerb = {
  name: "templates",
  cli: {
    name: "templates",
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
      const tool = { name: "ark", version, summary: SUMMARY, commands: [templatesCommand] };
      return runCli(tool, { ...io, argv: ["templates", ...args] });
    },
  },
  mcp: {
    name: "ark_templates",
    visible: false,
    build(o) {
      return {
        name: "ark_templates",
        title: "List templates",
        description:
          "The templates that a new record of each kind can use, under the kind's name: the default template, each template's source (repo or builtin), and each section's id, heading, whether it is required, and guidance for filling it in, and why a repository template is left out. kind narrows it to one kind.",
        inputSchema: {
          type: "object",
          properties: { kind: { type: "string", minLength: 1, maxLength: 64 } },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        async run(input) {
          const r = await templatesOf(
            { cwd: o.cwd, env: o.env },
            { kind: typeof input.kind === "string" ? input.kind : null, gitRef: null },
          );
          return { document: r.document, headers: [], text: r.text };
        },
      };
    },
  },
};
