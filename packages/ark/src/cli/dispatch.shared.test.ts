import { describe, expect, it, vi } from "vitest";
import type { CliCommand } from "../shared/types.js";

// The CLI reads the table of shared verbs and names none: a verb that its task makes visible is
// listed, run and named in errors without a change to dispatch.ts.
const probe: CliCommand = {
  name: "probe",
  summary: "a shared verb that is visible",
  help: () => "Usage: ark probe\n",
  run: async (io, _version, args) => {
    io.stdout.write(`probe ${args.join(" ")}\n`);
    return 0;
  },
};

vi.mock("../shared/index.js", () => ({ sharedCliCommands: () => [probe] }));

const { arkHelp, runArk } = await import("./dispatch.js");

async function run(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  const code = await runArk(
    {
      argv,
      cwd: process.cwd(),
      env: {},
      stdout: {
        write: (s) => {
          stdout += s;
        },
      },
      stderr: {
        write: (s) => {
          stderr += s;
        },
      },
      interactive: false,
      stdoutIsTTY: false,
    },
    "9.9.9",
  );
  return { code, stdout, stderr };
}

describe("a visible shared verb", () => {
  it("is listed in `ark --help`", () => {
    expect(arkHelp()).toMatch(/^ {2}probe +a shared verb that is visible$/m);
  });

  it("runs with the rest of the command line, flags before it included", async () => {
    expect(await run("probe", "a", "b")).toEqual({ code: 0, stdout: "probe a b\n", stderr: "" });
    expect((await run("--json", "probe", "a")).stdout).toBe("probe --json a\n");
  });

  it("has its own help, and is named in the error for an unknown command", async () => {
    expect(await run("help", "probe")).toEqual({
      code: 0,
      stdout: "Usage: ark probe\n",
      stderr: "",
    });
    expect((await run("bogus")).stderr).toBe(
      'ark: error: unknown command "bogus"; the commands are adr, issues, mcp, verify, index, sources, hooks, probe and help\n',
    );
  });
});
