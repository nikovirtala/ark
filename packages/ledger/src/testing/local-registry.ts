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
  close(): Promise<void>;
}

/**
 * A registry on the loopback interface that serves exactly `packages` (packuments and tarballs)
 * and answers 404 for anything else, so `npx` resolves only what a test published and never
 * reaches the network.
 */
export async function localRegistry(packages: readonly RegistryPackage[]): Promise<LocalRegistry> {
  const requests: string[] = [];
  const byName = new Map<string, RegistryPackage[]>();
  for (const p of packages) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    requests.push(path);
    const send = (status: number, body: string | Uint8Array, type = "application/json") => {
      res.writeHead(status, { "content-type": type });
      res.end(body);
    };
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    const name = path.slice(1);
    const versions = byName.get(name);
    if (versions !== undefined) {
      const entries = versions.map((p) => {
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
        ] as const;
      });
      const latest = entries.at(-1)?.[0];
      send(
        200,
        JSON.stringify({ name, "dist-tags": { latest }, versions: Object.fromEntries(entries) }),
      );
      return;
    }
    const tarball = packages.find(
      (p) => path === `/${p.name}/-/${p.name.split("/").pop()}-${p.version}.tgz`,
    );
    if (tarball !== undefined) send(200, tarball.tarball, "application/octet-stream");
    else send(404, JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e === undefined ? resolve() : reject(e)));
        server.closeAllConnections();
      }),
  };
}
