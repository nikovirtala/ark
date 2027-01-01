import type { JsonValue } from "@nikovirtala/ledger";
import type { CommandSpec } from "@nikovirtala/ledger/cli";
import type { LinkVerbName } from "./linking.js";
import type { SharedVerb } from "./types.js";

// `ark link`, `ark unlink`, `ark_link` and `ark_unlink` (ARK-7): the entry of each verb, made by
// `linkingVerb`, which `link.ts` and `unlink.ts` call. The relation and the target are checked by
// `checkLink` (`linking.ts`); the write is the starting kind's own (`KindEntry.writeLinkCli` and
// `writeLinkMcp`), so the document, the attribution and `[policy] auto_commit` are the kind's.
// Like the other verb files it imports types from other packages and nothing else.

const SUMMARY: Readonly<Record<LinkVerbName, string>> = {
  link: "link a record to a record of any kind",
  unlink: "remove a link from a record",
};

const USAGE = (verb: LinkVerbName) =>
  `${verb} <from> <to> [--rel <rel>] [--commit | --no-commit] [-m <message>]`;

/** What `ark <verb> --help` and `ark help <verb>` print. */
function help(verb: LinkVerbName): string {
  const link = verb === "link";
  return [
    `Usage: ark ${USAGE(verb)}`,
    "",
    link
      ? "Link a record to a record of any kind, as a relation its kind declares. <from> and <to> are an id, ADR-12, '?12', or a bare number when only one kind has it; with --rel, the relation narrows <to> first, so with implements a bare 12 is ADR-0012. The link is written through <from>'s kind, as that kind's own link command writes it. A plan is refused, and so is a target with a part."
      : "Remove a link from a record. <to> is the target as the link stores it, or any form that names it. The link is removed through <from>'s kind, as that kind's own unlink command removes it. A kind with no event that removes a link, such as adr, is refused.",
    "",
    "Options:",
    link
      ? "  --rel <rel>     the relation the kind declares (default: relates-to)"
      : "  --rel <rel>     the relation to remove; needed when the record has several to <to>",
    "  --commit        commit what the command stages (default: [policy] auto_commit)",
    "  --no-commit     only stage, even with [policy] auto_commit",
    "  -m <message>    the commit message; needs a commit",
    "",
    "Global options:",
    "  --json          print the write document of <from>'s kind",
    "  --root <dir>    not accepted: it names one log, so it needs a kind (ark <kind> <command> --root <dir>)",
    "  -h, --help      show help",
    "  -V, --version   print the version",
    "",
  ].join("\n");
}

/**
 * Opens the repository's kinds and checks the request, inside one git operation. The write is not
 * part of it: the starting kind opens its own log and runs its own git operation.
 */
async function check(
  o: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
  verb: LinkVerbName,
  req: { readonly id: string; readonly to: string; readonly rel: string | null },
) {
  const { withGitOperation } = await import("@nikovirtala/ledger");
  const { openRecordSet } = await import("./record.js");
  const { checkLink } = await import("./linking.js");
  return withGitOperation(async () =>
    checkLink(await openRecordSet({ cwd: o.cwd, env: o.env, ref: null }), verb, req),
  );
}

/** The command as a spec, so it parses, prints and fails as the kinds' commands do. */
async function commandOf(verb: LinkVerbName): Promise<CommandSpec> {
  const { COMMIT_OPTIONS, UsageError } = await import("@nikovirtala/ledger/cli");
  return {
    name: verb,
    summary: SUMMARY[verb],
    usage: USAGE(verb),
    options: {
      rel: {
        type: "string",
        value: "<rel>",
        help:
          verb === "link"
            ? "the relation the kind declares (default: relates-to)"
            : "the relation to remove; needed when the record has several to <to>",
      },
      ...COMMIT_OPTIONS,
    },
    positionals: { min: 2, max: 2, names: ["from", "to"] },
    ref: "reject",
    root: "reject",
    async run({ io, flags, values, positionals }) {
      if (flags.root !== null) {
        throw new UsageError(
          `ark ${verb} does not take --root: it names one log, and the record may be in any; use \`ark adr ${verb} --root …\` or \`ark issues ${verb} --root …\``,
        );
      }
      const rel = typeof values.rel === "string" ? values.rel : null;
      const w = await check({ cwd: io.cwd, env: io.env }, verb, {
        id: positionals[0] ?? "",
        to: positionals[1] ?? "",
        rel,
      });
      // `values` goes on as it is: the kind's command reads `--rel`, `--commit` and `-m` from it.
      return w.entry.writeLinkCli(verb, { io, flags, values, id: w.id, to: w.to });
    },
  };
}

const ID = { type: "string", minLength: 1, maxLength: 64 } as const;

/** The entry of `link` or `unlink`: on the CLI, and built for `ark_<verb>`, which ?148 lists. */
export function linkingVerb(verb: LinkVerbName): SharedVerb {
  const tool = `ark_${verb}` as const;
  return {
    name: verb,
    cli: {
      name: verb,
      summary: SUMMARY[verb],
      visible: true,
      help: () => help(verb),
      async run(io, version, args) {
        const before = args.indexOf("--");
        if ((before < 0 ? args : args.slice(0, before)).some((a) => a === "-h" || a === "--help")) {
          io.stdout.write(help(verb));
          return 0;
        }
        const { runCli } = await import("@nikovirtala/ledger/cli");
        const spec = {
          name: "ark",
          version,
          summary: SUMMARY[verb],
          commands: [await commandOf(verb)],
        };
        return runCli(spec, { ...io, argv: [verb, ...args] });
      },
    },
    mcp: {
      name: tool,
      visible: false,
      // Only a kind with an event that removes a link can unlink (ARK-33).
      ...(verb === "unlink"
        ? { available: (kinds) => kinds.some((k) => k.def.relations?.unlinkEvent !== undefined) }
        : {}),
      build(o) {
        return {
          name: tool,
          title: verb === "link" ? "Link records" : "Unlink records",
          description:
            verb === "link"
              ? "Record a relation from one record to another, of any kind: id is the record it starts at, to the target, rel the relation (default relates-to). A kind declares the relations its records may start: issues depends-on, part-of, relates-to and implements (a decision: ADR-0012, or adr:<id>), adr relates-to, refines and depends-on. The relation narrows the target before a bare number is ambiguous: with implements, 12 is ADR-0012. The write is the starting kind's: its document, in its log, as your agent. A plan, and a target with a part, are refused."
              : "Remove a relation from a record; the stored target always works. id is the record, to the target, rel the relation (needed when the record has several to the target). A decision can't be unlinked: adr has no event that removes a link.",
          inputSchema: {
            type: "object",
            properties: {
              id: ID,
              to: { type: "string", minLength: 1, maxLength: 100 },
              rel: { type: "string", minLength: 1, maxLength: 64 },
            },
            required: ["id", "to"],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          async run(input, ctx) {
            const str = (v: JsonValue | undefined) => (typeof v === "string" ? v : null);
            const rel = str(input.rel);
            const w = await check({ cwd: o.cwd, env: o.env }, verb, {
              id: str(input.id) ?? "",
              to: str(input.to) ?? "",
              rel,
            });
            return w.entry.writeLinkMcp(verb, {
              cwd: o.cwd,
              env: o.env,
              id: w.id,
              to: w.to,
              given: str(input.to) ?? "",
              rel: w.rel,
              ctx,
              tool,
            });
          },
        };
      },
    },
  };
}
