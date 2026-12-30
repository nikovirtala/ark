/** Test-only: a client on `adr mcp` or `issues mcp`, the servers that `ark mcp` is compared with. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { serveAdrMcp } from "../kinds/adr/mcp/server.js";
import { serveIssuesMcp } from "../kinds/issues/mcp/server.js";
import type { Connection, Repo } from "./ark-mcp.js";

/** `<kind> mcp` served over an in-memory transport; `env` is `ARK_AGENT` and `ARK_ON_BEHALF_OF`. */
export async function connectKind(
  kind: "adr" | "issues",
  repo: Repo,
  o: { readonly env?: NodeJS.ProcessEnv; readonly clientName?: string } = {},
): Promise<Connection> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  let stderr = "";
  const env: NodeJS.ProcessEnv = {
    ...repo.env,
    ...GIT_ENV_ISOLATION,
    ARK_AGENT: undefined,
    ARK_ON_BEHALF_OF: undefined,
    ...o.env,
  };
  const serve = kind === "adr" ? serveAdrMcp : serveIssuesMcp;
  const served = serve({
    cwd: repo.root,
    root: null,
    env,
    version: "0.0.0-test",
    stderr: {
      write: (s) => {
        stderr += s;
      },
    },
    transport: serverSide,
  });
  const client = new Client({ name: o.clientName ?? "mcp-test", version: "1" });
  await Promise.race([client.connect(clientSide), served]);
  return {
    client,
    stderr: () => stderr,
    async close() {
      await client.close();
      await served;
    },
  };
}
