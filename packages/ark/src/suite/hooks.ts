import { resolve } from "node:path";
import {
  type Finding,
  findingsReport,
  formatText,
  type JsonValue,
  UsageError,
} from "@nikovirtala/ledger";
import { KINDS } from "../kinds.js";
import type { CliCommand } from "../shared/types.js";
import { suiteCommand } from "./command.js";
import { presentKinds, rejectRoot, unique } from "./common.js";

const USAGE = "hooks run pre-commit | trailers <message-file>";
/** The actions of `ark <kind> hooks` that `ark hooks` doesn't have yet. */
const LATER = ["install", "uninstall", "print"];

/**
 * `ark hooks run pre-commit` and `ark hooks trailers <message-file>` (ARK-38): the steps of the
 * hooks that `ark <kind> hooks install` registers, over every log the repository has, in `KINDS`
 * order. The logs are those with something in the index, which the hooks read. `install`,
 * `uninstall` and `print` are the one registration of phase 5; until then they are a kind's.
 */
export const hooksCommand: CliCommand = suiteCommand({
  name: "hooks",
  summary: "run the git hooks' steps over every log",
  usage: USAGE,
  options: { manager: { type: "string", value: "<manager>" } },
  positionals: { min: 1, max: 2, names: ["action", "argument"] },
  ref: "reject",
  root: "reject",
  async run({ io, flags, values, positionals }) {
    rejectRoot(flags, "hooks");
    const [action = "", argument] = positionals;
    if (LATER.includes(action)) {
      const through = KINDS.map((k) => `ark ${k.name} hooks ${action}`).join(" and ");
      throw new UsageError(
        `ark hooks ${action} is not built yet (ark-package phase 5): use ${through}, which register that log's hooks`,
      );
    }
    if (values.manager !== undefined) {
      throw new UsageError(`--manager goes with hooks print only; usage: ark ${USAGE}`);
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
          `unknown hooks action ${JSON.stringify(action)}; use run or trailers, and install, uninstall or print through a kind`,
        );
    }
  },
});
