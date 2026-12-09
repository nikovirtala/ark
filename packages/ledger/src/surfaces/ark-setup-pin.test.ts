import { afterEach, describe, expect, it } from "vitest";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { toolPin } from "./ark-setup.js";
import { openToolLog } from "./tool-log.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function pin(files: Record<string, string>, tool: string, running: string) {
  const r = await createTempRepo({ files: { "README.md": "x\n", ...files } });
  repos.push(r);
  const log = await openToolLog({
    cwd: r.root,
    tool,
    kind,
    root: null,
    gitOptions: { env: r.env },
  });
  return toolPin(log, tool, running);
}

const mcp = (version: string) =>
  JSON.stringify({
    mcpServers: { adr: { command: "npx", args: ["-y", `@nikovirtala/adr@${version}`, "mcp"] } },
  });

describe("toolPin: the version the hooks and the merge driver run through npx", () => {
  it("is [setup.pins] first, then the version the MCP config pins, then the running tool's", async () => {
    const pins = '[setup.pins]\nadr = "0.8.0"\n';
    expect(await pin({ "adr.toml": pins, ".mcp.json": mcp("0.9.0") }, "adr", "0.10.0")).toBe(
      "0.8.0",
    );
    expect(await pin({ ".mcp.json": mcp("0.9.0") }, "adr", "0.10.0")).toBe("0.9.0");
    expect(await pin({ ".kiro/settings/mcp.json": mcp("0.9.1") }, "adr", "0.10.0")).toBe("0.9.1");
    expect(await pin({}, "adr", "0.10.0")).toBe("0.10.0");
  });

  it("ignores a sibling's pin and an MCP pin that isn't an exact version", async () => {
    expect(await pin({ "adr.toml": '[setup.pins]\nissues = "0.8.0"\n' }, "adr", "0.10.0")).toBe(
      "0.10.0",
    );
    expect(await pin({ ".mcp.json": mcp("latest") }, "adr", "0.10.0")).toBe("0.10.0");
  });

  it("pins nothing when the running version isn't exact", async () => {
    expect(await pin({}, "adr", "workspace:*")).toBeNull();
  });
});
