import { resolve } from "node:path";
import {
  type Finding,
  findingsReport,
  formatText,
  type JsonValue,
  UsageError,
} from "@nikovirtala/ledger";
import type { CliCommand } from "../shared/types.js";
import { suiteCommand } from "./command.js";
import { presentKinds, rejectRoot, unique } from "./common.js";
import { REGISTRATION_ACTIONS, runRegistration } from "./hooks-install.js";

const USAGE =
  "hooks install | uninstall | print --manager lefthook|husky|pre-commit | run pre-commit | trailers <message-file>";

/**
 * `ark hooks install | uninstall | print --manager … | run pre-commit | trailers <message-file>`.
 * `install`, `uninstall` and `print` are the one `ark` registration in the clone's git hooks and
 * the merge drivers (ARK-41, ARK-42, ARK-45; hooks-install.ts). `run pre-commit` and `trailers`
 * (ARK-38) are the steps of the hooks that registration runs, over every log the repository has,
 * in `KINDS` order. The logs are those with something in the index, which the hooks read.
 */
export const hooksCommand: CliCommand = suiteCommand((version) => ({
  name: "hooks",
  summary: "install, remove or print the git hooks, and run their steps, for every log",
  usage: USAGE,
  options: {
    manager: {
      type: "string",
      value: "<manager>",
      help: "lefthook, husky or pre-commit (hooks print only)",
    },
  },
  positionals: { min: 1, max: 2, names: ["action", "argument"] },
  ref: "reject",
  root: "reject",
  async run(ctx) {
    const { io, flags, values, positionals } = ctx;
    rejectRoot(flags, "hooks");
    const [action = "", argument] = positionals;
    if (values.manager !== undefined && action !== "print") {
      throw new UsageError(`--manager goes with hooks print only; usage: ark ${USAGE}`);
    }
    if (REGISTRATION_ACTIONS.includes(action)) {
      return runRegistration(action, ctx, { version, usage: `ark ${USAGE}` });
    }
    switch (action) {
      case "run": {
        if (argument !== "pre-commit") throw new UsageError("ark hooks run supports pre-commit");
        const kinds = await presentKinds(io, { tree: "index" });
        const findings: Finding[] = [];
        const notes: string[] = [];
        let exit: 0 | 1 = 0;
        let ok = true;
        for (const kind of kinds) {
          const r = await (await kind.loadPreCommit())({ io, flags });
          findings.push(...r.findings);
          notes.push(...r.notes);
          if (r.exit === 1) exit = 1;
          if (findingsReport(r.findings, { failOn: r.failOn }).ok === false) ok = false;
        }
        const report = { ...findingsReport(findings, { failOn: "error" }), ok };
        return {
          exit,
          json: report as unknown as JsonValue,
          text: findings.length === 0 ? "" : formatText(findings),
          notes: unique(notes),
        };
      }
      case "trailers": {
        if (argument === undefined) {
          throw new UsageError(`missing argument <message-file>; usage: ark ${USAGE}`);
        }
        const kinds = await presentKinds(io, { tree: "index" });
        const file = resolve(io.cwd, argument);
        const done = [];
        for (const kind of kinds) {
          done.push({ kind, ...(await (await kind.loadTrailers())({ io, flags }, file)) });
        }
        const doc = {
          format: "ark-hooks/v1",
          action: "trailers",
          trailers: done.flatMap((d) => d.doc.trailers),
          logs: done.map((d) => ({
            kind: d.kind.name,
            format: d.doc.format,
            trailers: d.doc.trailers,
          })),
        };
        return {
          exit: 0,
          json: doc as unknown as JsonValue,
          text: "",
          notes: unique(done.flatMap((d) => d.notes)),
        };
      }
      default:
        throw new UsageError(
          `unknown hooks action ${JSON.stringify(action)}; use install, uninstall, print, run or trailers`,
        );
    }
  },
}));
