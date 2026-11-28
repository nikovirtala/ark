import { describe, expect, it } from "vitest";
import { InvalidArgumentError } from "../errors.js";
import { arkDefaultLogs, arkServers, arkSetup, arkShared, defaultPrepare } from "./ark-setup.js";
import { mcpStdioServer } from "./setup-claude.js";

const PINS = { adr: "1.2.3", issues: "4.5.6" };

describe("ark-setup content", () => {
  it("pins exact versions, never workspace:* or a range, and passes ARK_ON_BEHALF_OF through", () => {
    const servers = arkServers({ pkg: "@nikovirtala/adr", name: "adr", version: PINS.adr });
    const claude = servers.claude.value as { args: string[]; env: Record<string, string> };
    expect(claude.args).toEqual(["-y", `@nikovirtala/adr@${PINS.adr}`, "mcp"]);
    expect(claude.env.ARK_AGENT).toBe("claude-code");
    // The value is passed through as a shell placeholder, never resolved (R4). Claude Code's has an
    // empty default, so an unset variable arrives empty (?78); Kiro documents no default form.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the expected shell placeholder
    expect(claude.env.ARK_ON_BEHALF_OF).toBe("${ARK_ON_BEHALF_OF:-}");
    const kiro = servers.kiro.value as { env: Record<string, string> };
    expect(kiro.env.ARK_AGENT).toBe("kiro");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the expected shell placeholder
    expect(kiro.env.ARK_ON_BEHALF_OF).toBe("${ARK_ON_BEHALF_OF}");
    expect(JSON.stringify(servers)).not.toContain("workspace:");
  });

  it("refuses a non-exact version (R4, R8)", () => {
    expect(() => mcpStdioServer({ pkg: "p", version: "^1.0.0", agent: "a" })).toThrow(
      InvalidArgumentError,
    );
    expect(() => mcpStdioServer({ pkg: "p", version: "workspace:*", agent: "a" })).toThrow(
      InvalidArgumentError,
    );
    expect(() => mcpStdioServer({ pkg: "p", version: "1.2.3", agent: "a" })).not.toThrow();
  });

  it("writes the install-time hook installer only when asked, and it never fails the install", () => {
    const prepare = defaultPrepare("@nikovirtala/adr", PINS.adr);
    expect(prepare).toBe("npx -y @nikovirtala/adr@1.2.3 hooks install || true");
    const base = {
      harnesses: ["claude"] as const,
      pkg: "@nikovirtala/adr",
      name: "adr",
      version: PINS.adr,
      logs: arkDefaultLogs(PINS),
    };
    expect(arkSetup(base).prepare).toBeNull();
    expect(arkSetup({ ...base, prepare }).prepare).toBe(prepare);
  });

  it("gives Kiro its disabled/autoApprove fields and Claude none", () => {
    const servers = arkServers({
      pkg: "@nikovirtala/issues",
      name: "issues",
      version: PINS.issues,
    });
    expect(servers.kiro.value).toMatchObject({ disabled: false, autoApprove: [] });
    expect(servers.claude.value).not.toHaveProperty("disabled");
  });

  it("shares identical hook scripts across harnesses' pins and builds a full setup", () => {
    const shared = arkShared(arkDefaultLogs(PINS));
    expect(shared.claude.sessionStartScript).toContain(`@nikovirtala/adr@${PINS.adr}`);
    expect(shared.kiro.beforeEditScript).toContain(`@nikovirtala/issues@${PINS.issues}`);
    const setup = arkSetup({
      harnesses: ["claude", "kiro"],
      pkg: "@nikovirtala/adr",
      name: "adr",
      version: PINS.adr,
      logs: arkDefaultLogs(PINS),
    });
    expect(setup.harnesses).toEqual(["claude", "kiro"]);
  });

  it("leaves a tool whose setup pinned nothing out of the commands the hooks run", () => {
    const shared = arkShared(arkDefaultLogs({ adr: PINS.adr }));
    const script = shared.claude.sessionStartScript ?? "";
    expect(script).toContain("adr list");
    expect(script).not.toContain("issues list");
    expect(script).not.toContain("issues ready");
    expect(script).not.toContain("@nikovirtala/issues");
    // Nothing is "ready" to list without the tool that lists it.
    expect(script).not.toContain("ready");
    expect(arkShared(arkDefaultLogs(PINS)).claude.sessionStartScript).toContain("ready to pick up");
  });
});
