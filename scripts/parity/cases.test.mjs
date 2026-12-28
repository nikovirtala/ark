// The list of cases follows the tools: every command that `--help` lists, and every option of
// every command, has a case, so a new command or option can't be forgotten.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { CASES, EXPECTED_COMMANDS, REPOSITORY_GROUPS } from "./cases.mjs";
import { configKeys, listedCommands, listedOptions } from "./help-parse.mjs";
import { runProcess } from "./observe.mjs";
import { REPOSITORIES } from "./repos.mjs";
import { resolveSides } from "./sides.mjs";

/** Options that need no case of their own, with the reason. */
const EXEMPT = {
  "--help": "every command has a help case",
  "--version": "has its own case",
};

async function help(side, tool, args) {
  const [command, ...lead] = side.commands[tool];
  const r = await runProcess(command, [...lead, ...args, "--help"], {
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "", HOME: process.cwd() },
  });
  assert.equal(r.code, 0, `${tool} ${args.join(" ")} --help: ${r.stderr}`);
  return r.stdout;
}

describe("cases follow the tools' --help", () => {
  const sides = {};
  before(async () => {
    Object.assign(sides, await resolveSides());
  });

  for (const tool of Object.keys(EXPECTED_COMMANDS)) {
    for (const key of ["baseline", "candidate"]) {
      it(`${tool}: every command that ${key}'s --help lists has a case, in text and --json`, async () => {
        const listed = listedCommands(await help(sides[key], tool, []));
        assert.deepEqual(
          [...listed].sort(),
          [...EXPECTED_COMMANDS[tool]].sort(),
          "the command list of cases.mjs is out of date",
        );
        for (const command of listed) {
          const cases = CASES.filter((c) => c.tool === tool && c.command === command);
          assert.ok(cases.length > 0, `${tool} ${command} has no case`);
          // A stdio server has no document to print, so `mcp` is run without --json.
          assert.ok(
            cases.some(
              (c) =>
                c.args[0] === command &&
                (command === "mcp" || (c.json !== false && c.json !== "only")),
            ),
            `${tool} ${command} has no case that runs the command itself in text and with --json`,
          );
        }
      });

      it(`${tool}: every option that ${key}'s --help lists has a case`, async () => {
        const missing = [];
        for (const command of EXPECTED_COMMANDS[tool]) {
          const options = listedOptions(await help(sides[key], tool, [command]));
          const args = CASES.filter((c) => c.tool === tool && c.command === command).flatMap(
            (c) => c.args,
          );
          for (const { long, short } of options) {
            if (
              long in EXEMPT ||
              args.includes(long) ||
              (short !== undefined && args.includes(short))
            )
              continue;
            missing.push(`${tool} ${command} ${long}`);
          }
        }
        assert.deepEqual(missing, [], "options without a case");
      });
    }
  }

  it("covers every subcommand of hooks and sources", () => {
    for (const tool of ["adr", "issues"]) {
      for (const [command, subs] of [
        ["hooks", ["install", "uninstall", "print", "run", "trailers"]],
        ["sources", ["fetch"]],
      ]) {
        for (const sub of subs) {
          assert.ok(
            CASES.some(
              (c) =>
                c.tool === tool &&
                c.command === command &&
                c.args[0] === command &&
                c.args[1] === sub,
            ),
            `${tool} ${command} ${sub} has no case`,
          );
        }
      }
    }
  });

  it("names only commands and repositories that exist", () => {
    for (const c of CASES) {
      assert.ok(
        EXPECTED_COMMANDS[c.tool]?.includes(c.command) || c.command === "help",
        `${c.tool} ${c.command}`,
      );
      for (const r of c.repos ?? ["fixture"])
        assert.ok(REPOSITORIES.includes(r), `${r} in ${c.tool} ${c.args.join(" ")}`);
    }
    assert.ok(Object.keys(REPOSITORY_GROUPS).length > 0);
  });
});

describe("cases follow the configs", () => {
  it("finds the keys that the tools read", () => {
    const keys = configKeys();
    for (const k of [
      "issues:labels.priority",
      "adr:verify.governed_by_inactive",
      "issues:setup.pins",
      "adr:sources.root",
      "issues:log.root",
    ]) {
      assert.ok(keys.includes(k), k);
    }
    assert.ok(keys.length > 40, `only ${keys.length} keys`);
  });

  it("has a case for every key, with a value other than the default, that sets it", () => {
    const missing = [];
    for (const key of configKeys()) {
      const [tool, path] = key.split(":");
      const name = path.split(".").at(-1);
      const cases = CASES.filter((c) => (c.config ?? []).includes(key));
      const sets = cases.some(
        (c) =>
          JSON.stringify(c.steps ?? []).includes(
            path.startsWith("sources.") ? `${name} = ` : name,
          ) && c.tool === tool,
      );
      if (!sets) missing.push(key);
    }
    assert.deepEqual(missing, [], "config keys without a case");
  });
});
