/** Test-only: one shared verb's tool mounted in a server of ledger's, as ?148 will mount it in `ark mcp`. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpServer } from "@nikovirtala/ledger/mcp";
import { SHARED_VERBS, type SharedVerbName } from "../shared/index.js";
import { ARK_VERSION, type Repo } from "./ark-mcp.js";

/** A connected client of a server with the one tool of `verb`. */
export interface MountedTool {
  readonly client: Client;
  /** Calls the tool and returns the SDK's result. */
  call(args: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

export async function mountSharedTool(repo: Repo, verb: SharedVerbName): Promise<MountedTool> {
  const v = SHARED_VERBS.find((x) => x.name === verb);
  if (v === undefined) throw new Error(`no verb ${verb}`);
  const tool = v.mcp.build({
    cwd: repo.root,
    env: { ...repo.env, ...GIT_ENV_ISOLATION },
    version: ARK_VERSION,
  });
  const { server } = await createMcpServer({
    name: "ark",
    version: ARK_VERSION,
    specs: [{ name: "ark", tools: [tool] }],
    person: { email: null, why: "unset" },
    fallbackAgent: null,
    warnings: { write: () => {} },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: `${verb}-test`, version: "1" });
  await client.connect(clientSide);
  return {
    client,
    call: (args) => client.callTool({ name: tool.name, arguments: args }),
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
