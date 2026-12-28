import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** One published version of a package, as a registry serves it. */
export interface RegistryPackage {
  readonly name: string;
  readonly version: string;
  /** The package's `package.json`, which a registry repeats in its packument. */
  readonly manifest: Readonly<Record<string, unknown>>;
  /** The `.tgz` `npm install` unpacks; its files are under `package/`. */
  readonly tarball: Uint8Array;
}

/**
 * Packs `files` (path → content, relative to the package root) with a `package.json` for `name`
 * at `version` into a tarball, with `tar`, so a test needs neither a network nor `npm publish`.
 */
export async function packPackage(o: {
  readonly dir: string;
  readonly name: string;
  readonly version: string;
  readonly bin?: Readonly<Record<string, string>>;
  readonly files: Readonly<Record<string, string>>;
}): Promise<RegistryPackage> {
  const manifest = {
    name: o.name,
    version: o.version,
    type: "module",
    ...(o.bin === undefined ? {} : { bin: o.bin }),
  };
  const root = join(o.dir, "package");
  for (const [path, text] of Object.entries({
    ...o.files,
    "package.json": `${JSON.stringify(manifest, null, 2)}\n`,
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text, { mode: 0o755 });
  }
  const out = join(o.dir, "package.tgz");
  await run("tar", ["-czf", out, "-C", o.dir, "package"]);
  return { name: o.name, version: o.version, manifest, tarball: await readFile(out) };
}

export interface LocalRegistry {
  /** `http://127.0.0.1:<port>`, for `npm_config_registry`. */
  readonly url: string;
  /** Every request's decoded path, in order. */
  readonly requests: readonly string[];
  /** The method and decoded path of every request that changed something, in order. */
  readonly writes: readonly string[];
  /** The package's dist-tags now, or `undefined` for a name the registry doesn't hold. */
  distTags(name: string): Readonly<Record<string, string>> | undefined;
  /** The package's versions now, in the order they were added; empty for an unknown name. */
  versions(name: string): readonly string[];
  close(): Promise<void>;
}

interface Stored {
  readonly versions: Map<string, RegistryPackage>;
  readonly tags: Map<string, string>;
}

const DIST_TAGS_PATH = /^\/-\/package\/(.+)\/dist-tags(?:\/([^/]+))?$/;

async function readBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * A registry on the loopback interface that serves `packages` (packuments and tarballs) and
 * answers 404 for anything else, so `npx` resolves only what a test published and never reaches
 * the network. The last version of a package is on `latest`.
 *
 * It also takes what `npm publish` sends (`PUT /<name>`, which keeps the dist-tag the publish
 * names and refuses a version that exists) and what `npm dist-tag` sends (`GET`, `PUT` and
 * `DELETE` under `/-/package/<name>/dist-tags`), and accepts any credentials. A package whose
 * first publish names a tag gets only that tag; the real registry may differ, so keep a
 * placeholder on `latest` where that matters.
 */
export async function localRegistry(packages: readonly RegistryPackage[]): Promise<LocalRegistry> {
  const requests: string[] = [];
  const writes: string[] = [];
  const store = new Map<string, Stored>();
  const add = (p: RegistryPackage, tag: string | undefined) => {
    const entry = store.get(p.name) ?? { versions: new Map(), tags: new Map() };
    entry.versions.set(p.version, p);
    if (tag !== undefined) entry.tags.set(tag, p.version);
    store.set(p.name, entry);
  };
  for (const p of packages) add(p, "latest");
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    const method = req.method ?? "GET";
    requests.push(path);
    const send = (status: number, body: string | Uint8Array, type = "application/json") => {
      res.writeHead(status, { "content-type": type });
      res.end(body);
    };
    const json = (status: number, body: unknown) => send(status, JSON.stringify(body));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    const packument = (name: string, entry: Stored) =>
      JSON.stringify({
        name,
        "dist-tags": Object.fromEntries(entry.tags),
        versions: Object.fromEntries(
          [...entry.versions.values()].map((p) => {
            const file = `${p.name.split("/").pop()}-${p.version}.tgz`;
            return [
              p.version,
              {
                ...p.manifest,
                dist: {
                  tarball: `${base}/${p.name}/-/${file}`,
                  integrity: `sha512-${createHash("sha512").update(p.tarball).digest("base64")}`,
                  shasum: createHash("sha1").update(p.tarball).digest("hex"),
                },
              },
            ];
          }),
        ),
      });

    const tagPath = DIST_TAGS_PATH.exec(path);
    if (tagPath !== null) {
      const entry = store.get(tagPath[1] as string);
      const tag = tagPath[2];
      if (entry === undefined) return json(404, { error: "not found" });
      if (method === "GET" && tag === undefined) return json(200, Object.fromEntries(entry.tags));
      if (method === "PUT" && tag !== undefined) {
        const version = JSON.parse(await readBody(req)) as string;
        if (!entry.versions.has(version)) return json(404, { error: "version not found" });
        writes.push(`${method} ${path}`);
        entry.tags.set(tag, version);
        return json(200, Object.fromEntries(entry.tags));
      }
      if (method === "DELETE" && tag !== undefined) {
        writes.push(`${method} ${path}`);
        entry.tags.delete(tag);
        return json(200, Object.fromEntries(entry.tags));
      }
      return json(405, { error: "method not allowed" });
    }

    const name = path.slice(1);
    if (method === "PUT" && !path.includes("/-/")) {
      const body = JSON.parse(await readBody(req)) as {
        versions: Record<string, Record<string, unknown>>;
        "dist-tags"?: Record<string, string>;
        _attachments: Record<string, { data: string }>;
      };
      const [version, manifest] = Object.entries(body.versions)[0] ?? [];
      const attachment = Object.values(body._attachments)[0];
      if (version === undefined || manifest === undefined || attachment === undefined) {
        return json(400, { error: "no version to publish" });
      }
      if (store.get(name)?.versions.has(version)) {
        return json(403, {
          error: `You cannot publish over the previously published versions: ${version}.`,
        });
      }
      writes.push(`${method} ${path}`);
      const { dist: _dist, ...rest } = manifest;
      const tag = Object.entries(body["dist-tags"] ?? {}).find(([, v]) => v === version)?.[0];
      add(
        {
          name,
          version,
          manifest: rest,
          tarball: Buffer.from(attachment.data, "base64"),
        },
        tag,
      );
      return json(200, { success: true });
    }
    const entry = store.get(name);
    if (method === "GET" && entry !== undefined) return send(200, packument(name, entry));
    const tarball = [...store.values()]
      .flatMap((e) => [...e.versions.values()])
      .find((p) => path === `/${p.name}/-/${p.name.split("/").pop()}-${p.version}.tgz`);
    if (method === "GET" && tarball !== undefined) {
      send(200, tarball.tarball, "application/octet-stream");
    } else json(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    writes,
    distTags: (name) => {
      const entry = store.get(name);
      return entry === undefined ? undefined : Object.fromEntries(entry.tags);
    },
    versions: (name) => [...(store.get(name)?.versions.keys() ?? [])],
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e === undefined ? resolve() : reject(e)));
        server.closeAllConnections();
      }),
  };
}
