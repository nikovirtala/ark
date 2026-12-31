/**
 * The server's check against npm's `latest` (ARK-43, ADR-0029): at start it asks the registry for
 * the package's dist-tags in the background, and a tool's answer says so when the server is behind.
 * It reads no environment variable (ARK-31): the registry address is the caller's.
 */

/** The package the server asks the registry about. */
export const PACKAGE_NAME = "@nikovirtala/ark";

/** Where the registry is asked when the caller names none. */
export const DEFAULT_REGISTRY_URL = "https://registry.npmjs.org";

/** How long the registry has to answer. */
export const DEFAULT_TIMEOUT_MS = 5000;

const IDENTIFIER = "(?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*)";
// SemVer 2.0.0, section 2 and its reference expression.
const SEMVER = new RegExp(
  `^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$`,
);

interface Parsed {
  readonly core: readonly [string, string, string];
  readonly pre: readonly string[];
}

/** `version` as SemVer 2.0.0 reads it (build metadata dropped), or `null` when it isn't one. */
function parse(version: unknown): Parsed | null {
  if (typeof version !== "string") return null;
  const m = SEMVER.exec(version);
  if (m === null) return null;
  return {
    core: [m[1] as string, m[2] as string, m[3] as string],
    pre: m[4] === undefined ? [] : m[4].split("."),
  };
}

/** Whether `version` is a valid SemVer 2.0.0 version. */
export function isVersion(version: unknown): version is string {
  return parse(version) !== null;
}

const NUMERIC = /^\d+$/;

/** Compares two numbers written without leading zeros, of any length. */
function compareNumeric(a: string, b: string): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

function compareIdentifier(a: string, b: string): number {
  const an = NUMERIC.test(a);
  const bn = NUMERIC.test(b);
  if (an && bn) return compareNumeric(a, b);
  if (an !== bn) return an ? -1 : 1; // numeric identifiers sort before alphanumeric ones
  return a === b ? 0 : a < b ? -1 : 1;
}

/**
 * Orders two versions by SemVer 2.0.0: `-1` when `a` is older than `b`, `0` when they are equal
 * (build metadata doesn't count) and `1` when `a` is newer; `null` when either isn't a version.
 * `0.1.0-next.1 < 0.1.0 < 0.1.1 < 0.2.0 < 0.12.0`. It never throws.
 */
export function compareVersions(a: unknown, b: unknown): -1 | 0 | 1 | null {
  const x = parse(a);
  const y = parse(b);
  if (x === null || y === null) return null;
  for (let i = 0; i < 3; i++) {
    const c = compareNumeric(x.core[i] as string, y.core[i] as string);
    if (c !== 0) return c < 0 ? -1 : 1;
  }
  if (x.pre.length === 0 || y.pre.length === 0) {
    if (x.pre.length === y.pre.length) return 0;
    return x.pre.length === 0 ? 1 : -1; // a release is newer than its pre-releases
  }
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const c = compareIdentifier(x.pre[i] as string, y.pre[i] as string);
    if (c !== 0) return c < 0 ? -1 : 1;
  }
  if (x.pre.length === y.pre.length) return 0;
  return x.pre.length < y.pre.length ? -1 : 1;
}

/** The line a tool's answer ends with when `running` is behind `latest`. One line, no newline. */
export function behindNotice(o: {
  readonly running: string;
  readonly latest: string;
  readonly pinned: boolean;
}): string {
  return o.pinned
    ? `Note: ${PACKAGE_NAME} ${o.latest} is available on latest (running pinned ${o.running}).`
    : `Note: ${PACKAGE_NAME} ${o.running} is behind latest (${o.latest}); restart the MCP server to update.`;
}

/** What {@link startVersionCheck} is given. */
export interface VersionCheckOptions {
  /** The registry's base address. Default `https://registry.npmjs.org`. */
  readonly registryUrl?: string;
  /**
   * Whether the repository pins an exact version, so that the line says which version is newer
   * and not that anything is wrong. Default: `false`.
   */
  readonly pinned?: boolean;
  /** Replaces `fetch`, for a test. */
  readonly fetch?: typeof globalThis.fetch;
  /** Default 5000. */
  readonly timeoutMs?: number;
}

/** A check that runs in the background. */
export interface VersionChecker {
  /**
   * The line to add to a tool's answer, or `null`. Never waits: `null` until the registry has
   * answered, and after any answer that isn't a version newer than the running one.
   */
  notice(): string | null;
  /** Settles once the check is over, by an answer, an error, the timeout or `abort`. Never rejects. */
  readonly settled: Promise<void>;
  /** Ends a request that is still running. Safe to call any number of times. */
  abort(): void;
}

/** The registry's address for the package's dist-tags: `{ "latest": "1.2.3", "next": … }`. */
export function distTagsUrl(registryUrl: string): string {
  return `${registryUrl.replace(/\/+$/, "")}/-/package/${PACKAGE_NAME}/dist-tags`;
}

/**
 * Starts asking the registry for `latest`, once, and returns at once. The only request is
 * `GET <registry>/-/package/@nikovirtala/ark/dist-tags`: no query, no body, and no header but
 * `accept` and what `fetch` adds itself. A redirect is an error, so the request can't go anywhere
 * else. Whatever goes wrong (offline, the timeout, a status that isn't 2xx, a body that isn't
 * the expected JSON) leaves the check silent: nothing is thrown or written.
 */
export function startVersionCheck(running: string, o: VersionCheckOptions = {}): VersionChecker {
  const controller = new AbortController();
  let line: string | null = null;
  const run = async (): Promise<void> => {
    try {
      const doFetch = o.fetch ?? globalThis.fetch;
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(o.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      ]);
      const res = await doFetch(distTagsUrl(o.registryUrl ?? DEFAULT_REGISTRY_URL), {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal,
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return;
      }
      const tags: unknown = JSON.parse(await res.text());
      if (typeof tags !== "object" || tags === null) return;
      const latest = (tags as { latest?: unknown }).latest;
      if (!isVersion(latest)) return;
      if (compareVersions(running, latest) === -1) {
        line = behindNotice({ running, latest, pinned: o.pinned === true });
      }
    } catch {
      line = null;
    }
  };
  const settled = run();
  return { notice: () => line, settled, abort: () => controller.abort() };
}
