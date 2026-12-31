/** Test-only: a registry on this machine, for the check of `ark mcp` against npm's `latest`. */
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

/** What the registry received, as the request came. */
export interface ReceivedRequest {
  readonly method: string | undefined;
  /** The request target: the path and the query. */
  readonly url: string | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** What the registry answers with: a status and a body, or `hang`: accept and never answer. */
export type Answer = { readonly status: number; readonly body: string } | "hang";

export interface MockRegistry {
  /** The base address to give the server, `http://127.0.0.1:<port>`. */
  readonly url: string;
  readonly requests: readonly ReceivedRequest[];
  /** Settles once the first request has arrived. */
  readonly requested: Promise<void>;
  /** Settles once a request the registry held has been closed by its sender. */
  readonly hungUp: Promise<void>;
  close(): Promise<void>;
}

/** The dist-tags body of the registry's answer. */
export const tags = (latest: unknown, rest: Record<string, unknown> = {}): Answer => ({
  status: 200,
  body: JSON.stringify({ ...rest, latest }),
});

/** Starts a registry that gives every request `answer`. Stop it with `close`. */
export async function startRegistry(answer: Answer): Promise<MockRegistry> {
  const requests: ReceivedRequest[] = [];
  const sockets = new Set<Socket>();
  const requested = Promise.withResolvers<void>();
  const hungUp = Promise.withResolvers<void>();
  const held: ServerResponse[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      requested.resolve();
      if (answer === "hang") {
        held.push(res);
        res.on("close", () => hungUp.resolve());
        return;
      }
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(answer.body);
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    requested: requested.promise,
    hungUp: hungUp.promise,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** An address on this machine where nothing listens, so a connection is refused at once. */
export async function closedPort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}
