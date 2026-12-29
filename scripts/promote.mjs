// The checks and the tag move of .github/workflows/promote.yml (ADR-0029, ADR-0031). A person starts
// that workflow to move `latest` of one package to a version that is on `next` (promote), or back
// to an older version (move-back). Nothing here can release a package by itself: the only commands
// it runs are `npm dist-tag add ... latest` and `npm --version`. (npm lets every trusted publisher
// stage a package, which a maintainer then has to approve with two-factor authentication; nothing
// here stages one.) The workflow's test (packages/ledger, promote.test.ts) fails when the workflow
// or this file could do more.
//
//   node scripts/promote.mjs check   job "check": runs every check and refuses with every reason.
//                                    Reads the registry, and the ring repository's files from GitHub.
//   node scripts/promote.mjs move    job "move": reads the registry again, moves the tag, and
//                                    reads the registry until `latest` shows the version.
//
// Inputs come from the environment, never from the command line:
//   PACKAGE       adr, issues, deployment or ark (the name without the scope)
//   VERSION       an exact version, such as 0.13.0
//   DIRECTION     promote or move-back
//   RING_NOTE     one line on how the ring used the version (promote, for a package with a ring)
//   EXPECTED_LATEST  (move) what `latest` named when `check` ran; empty when it named nothing
//   npm_config_registry  the registry (default https://registry.npmjs.org); only tests change it
//   PROMOTE_HTTP_TIMEOUT_MS, PROMOTE_VERIFY_LIMIT_MS, PROMOTE_VERIFY_INTERVAL_MS  only tests change them
//   GITHUB_API_URL, GITHUB_TOKEN  where the ring's files are read (check)
//   GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, GITHUB_REF, GITHUB_EVENT_NAME, GITHUB_RUN_ATTEMPT  set by Actions
//
// The checks are a list of { id, applies, run } entries (REGISTRY_CHECKS and RING_CHECKS); one
// more check is one more entry. `run` answers { ok: true } or { ok: false, reason }, and a check
// that throws, because its answer can't be had, refuses too.
//
// This file imports nothing but Node's own modules: the job that moves the tag has the right to
// ask npm for a token (id-token: write), so it runs no code from an install.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export const SCOPE = "@nikovirtala";
/**
 * The packages of this repository that are promoted, and whether each has a ring (ADR-0031).
 * `ark` is the one package (ark-package plan) that doesn't exist on npm yet.
 */
export const PACKAGES = {
  adr: { ring: true },
  issues: { ring: true },
  deployment: { ring: false },
  ark: { ring: true },
};
export const DIRECTIONS = ["promote", "move-back"];
/** The oldest npm that moves a dist-tag with a trusted publisher (lib/commands/dist-tag.js). */
export const MIN_NPM = "11.21.0";
/** The files of the ring repository that decide which release its agents run. */
export const RING_FILES = [".mcp.json", ".kiro/settings/mcp.json"];

const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const RING = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

/** `text` on one line, without control characters, and cut, for a log or a summary. */
export function clean(text, max = 300) {
  const one = String(text)
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replaceAll("`", "'")
    .trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

/** Splits an exact version into numbers and prerelease identifiers; undefined for anything else. */
export function parseVersion(text) {
  const m = typeof text === "string" ? VERSION.exec(text) : null;
  if (m === null) return undefined;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4]?.split(".") ?? [] };
}

/** Semver precedence: negative when `a` is older than `b`, positive when newer, 0 when equal. */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (x === undefined || y === undefined) throw new Error(`not an exact version: ${a} or ${b}`);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
  if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) < Number(q) ? -1 : 1;
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * The inputs from the environment, checked for form: a package of this repository, an exact
 * version, a direction, and a ring note that is one line. `problems` is empty when they are fine.
 */
export function parseInputs(env) {
  const problems = [];
  const pkg = env.PACKAGE ?? "";
  const version = env.VERSION ?? "";
  const direction = env.DIRECTION ?? "";
  const ringNote = (env.RING_NOTE ?? "").trim();
  if (!Object.hasOwn(PACKAGES, pkg)) {
    problems.push(
      `package must be one of ${Object.keys(PACKAGES).join(", ")}, not "${clean(pkg, 60)}"`,
    );
  }
  if (parseVersion(version) === undefined) {
    problems.push(`version must be an exact version such as 1.2.3, not "${clean(version, 60)}"`);
  }
  if (!DIRECTIONS.includes(direction)) {
    problems.push(`direction must be ${DIRECTIONS.join(" or ")}, not "${clean(direction, 60)}"`);
  }
  if (/[\p{Cc}\u2028\u2029]/u.test(ringNote)) {
    problems.push("the ring note must be one line");
  }
  if (ringNote.length > 500) problems.push("the ring note is longer than 500 characters");
  const expected = env.EXPECTED_LATEST ?? "";
  if (expected !== "" && parseVersion(expected) === undefined) {
    problems.push(
      `EXPECTED_LATEST must be empty or an exact version, not "${clean(expected, 60)}"`,
    );
  }
  return {
    problems,
    inputs: {
      pkg,
      name: `${SCOPE}/${pkg}`,
      version,
      direction,
      ringNote,
      expectedLatest: expected,
    },
  };
}

/**
 * Reads factory.toml: `key = "text"` and `key = 123` lines and comments, nothing else. Throws on
 * any other line, so a file that grows a table or an array is noticed here and not misread.
 */
export function parseFactory(text) {
  const values = {};
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([a-z_]+)\s*=\s*(?:"([^"\\]*)"|(\d+))\s*(?:#.*)?$/.exec(line);
    if (m === null)
      throw new Error(`factory.toml line ${i + 1} isn't \`key = "text"\` or \`key = 123\``);
    const key = m[1];
    if (Object.hasOwn(values, key)) throw new Error(`factory.toml line ${i + 1} repeats ${key}`);
    values[key] = m[2] ?? Number(m[3]);
  }
  return values;
}

/** `name` as npm writes it into a registry path: `@scope%2fname`. */
const escapedName = (name) => name.replace("/", "%2f");

/** The timeout of one request, in milliseconds. */
const timeoutOf = (env) => Number(env?.PROMOTE_HTTP_TIMEOUT_MS ?? 30_000);

async function request(url, fetchImpl, timeoutMs, headers) {
  try {
    return await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === "TimeoutError")
      throw new Error(`no answer within ${timeoutMs} ms from ${new URL(url).host}`);
    throw new Error(
      `can't reach ${new URL(url).host}: ${clean(err?.cause?.code ?? err?.message ?? err, 100)}`,
    );
  }
}

/**
 * Whether the packument says the package exists: true on 200, false on 404, and an error for any
 * other answer. The registry's dist-tags endpoint answers 401 for a package it doesn't have, so
 * `readTags` asks this when it can't tell from the status.
 */
async function packumentExists(registry, name, fetchImpl, timeoutMs) {
  const res = await request(packumentUrl(registry, name), fetchImpl, timeoutMs, PACKUMENT_HEADERS);
  if (res.status === 404) return false;
  if (res.ok) return true;
  throw new Error(`the registry answered ${res.status} for ${name}`);
}

const packumentUrl = (registry, name) => `${registry.replace(/\/+$/, "")}/${escapedName(name)}`;

/**
 * What is asked of the packument (`GET /<name>`), which carries the versions and their
 * deprecations. `cache-control: no-cache` asks every cache between here and npm for a fresh copy.
 * What was and wasn't confirmed, on 28 December 2026 against https://registry.npmjs.org:
 *   - The answer to a packument carries `cache-control: public, max-age=300` and
 *     `cf-cache-status: HIT` with an `age`, so it is served by a Cloudflare edge and may be up to
 *     five minutes old.
 *   - Requests with `cache-control: no-cache`, `pragma: no-cache` and `cache-control: max-age=0`
 *     all came back as a HIT with the same `age` as a request without the header. So the edge
 *     doesn't honour the header, as far as these requests show, and this one is no guarantee. It is
 *     sent because it costs nothing and a cache that honours it (a mirror, a proxy) then gives a
 *     fresh answer.
 *   - A request with a query string the edge hadn't seen came back as a MISS, which is a fresh
 *     answer from the origin. Nothing documents that, so nothing here relies on it.
 *   - The dist-tags endpoint answered `cf-cache-status: DYNAMIC` (not cached), which is why `latest`
 *     and `next` are read from there and not from the packument's `dist-tags`.
 * What this means: a version deprecated or published in the last five minutes may not show here
 * yet. The checks that read it (`version-exists`, `not-deprecated`) can miss a very recent change,
 * and the `move` job's read right before the move has the same limit. The window is not closed.
 */
const PACKUMENT_HEADERS = { accept: "application/json", "cache-control": "no-cache" };

/**
 * The dist-tags of a package, from `/-/package/<name>/dist-tags` as `npm dist-tag` reads them,
 * and not from the packument, which a registry may cache for minutes. `latest` and `next` must be
 * exact versions when they are there.
 *
 * For a package that npm doesn't have, this endpoint answers 401 (and the packument 404), so on 401
 * or 403 the packument says whether the package is there: when it isn't, the answer is
 * `exists: false`, and when it is, the refusal is the dist-tags' own status.
 */
export async function readTags(registry, name, fetchImpl = fetch, timeoutMs = 30_000) {
  const url = `${registry.replace(/\/+$/, "")}/-/package/${escapedName(name)}/dist-tags`;
  const res = await request(url, fetchImpl, timeoutMs, {
    accept: "application/json",
    "cache-control": "no-cache",
  });
  if (res.status === 404) return { exists: false, tags: {} };
  if (res.status === 401 || res.status === 403) {
    if (!(await packumentExists(registry, name, fetchImpl, timeoutMs))) {
      return { exists: false, tags: {} };
    }
    throw new Error(
      `the registry answered ${res.status} for the dist-tags of ${name}, which it has: it won't tell this run`,
    );
  }
  if (!res.ok) throw new Error(`the registry answered ${res.status} for the dist-tags of ${name}`);
  const tags = await res.json();
  if (typeof tags !== "object" || tags === null || Array.isArray(tags)) {
    throw new Error(`the registry's dist-tags of ${name} aren't an object`);
  }
  for (const tag of ["latest", "next"]) {
    if (tags[tag] !== undefined && parseVersion(tags[tag]) === undefined) {
      throw new Error(
        `${tag} of ${name} names "${clean(tags[tag], 40)}", which isn't an exact version`,
      );
    }
  }
  return { exists: true, tags };
}

/** The registry's view of one package: its dist-tags, and each version's deprecation. */
export async function readRegistry(registry, name, fetchImpl = fetch, timeoutMs = 30_000) {
  const { exists, tags } = await readTags(registry, name, fetchImpl, timeoutMs);
  if (!exists) return { exists: false, tags: {}, versions: {} };
  const res = await request(packumentUrl(registry, name), fetchImpl, timeoutMs, PACKUMENT_HEADERS);
  if (!res.ok) throw new Error(`the registry answered ${res.status} for ${name}`);
  const doc = await res.json();
  if (typeof doc !== "object" || doc === null || typeof doc.versions !== "object") {
    throw new Error(`the registry's answer for ${name} isn't a package document`);
  }
  const versions = {};
  for (const [v, manifest] of Object.entries(doc.versions ?? {})) {
    const d = manifest?.deprecated;
    versions[v] = { deprecated: typeof d === "string" && d !== "" ? d : undefined };
  }
  return { exists: true, tags, versions };
}

const fail = (reason) => ({ ok: false, reason });
const pass = { ok: true };
const isPromote = (c) => c.inputs.direction === "promote";
const isMoveBack = (c) => c.inputs.direction === "move-back";

/**
 * What the registry can tell, asked by `check` and again by `move` right before the tag moves.
 * `ctx.registry()` gives the registry's view.
 */
export const REGISTRY_CHECKS = [
  {
    id: "version-exists",
    applies: () => true,
    async run(ctx) {
      const r = await ctx.registry();
      if (!r.exists)
        return fail(`${ctx.inputs.name} isn't on the registry. Check the package name.`);
      if (r.versions[ctx.inputs.version] !== undefined) return pass;
      return fail(
        isPromote(ctx)
          ? `${ctx.inputs.name}@${ctx.inputs.version} isn't on the registry. Pick a version that \`npm dist-tag ls ${ctx.inputs.name}\` shows on next.`
          : `${ctx.inputs.name}@${ctx.inputs.version} was never published, or was unpublished. Pick one of: ${clean(Object.keys(r.versions).slice(-10).join(", "), 200)}.`,
      );
    },
  },
  {
    id: "is-on-next",
    applies: isPromote,
    async run(ctx) {
      const next = (await ctx.registry()).tags.next;
      if (next === ctx.inputs.version) return pass;
      return fail(
        `\`next\` names ${next ?? "nothing"}, not ${ctx.inputs.version}. Only the version on next is promoted: run this with ${next ?? "the version a release put on next"}, or wait for the release of ${ctx.inputs.version}.`,
      );
    },
  },
  {
    id: "not-deprecated",
    applies: () => true,
    async run(ctx) {
      const deprecated = (await ctx.registry()).versions[ctx.inputs.version]?.deprecated;
      if (deprecated === undefined) return pass;
      return fail(
        `${ctx.inputs.version} is deprecated ("${clean(deprecated, 120)}"). Pick another version, or remove the deprecation first if it was a mistake.`,
      );
    },
  },
  {
    id: "not-a-prerelease",
    applies: isPromote,
    run: async (ctx) =>
      parseVersion(ctx.inputs.version)?.pre.length === 0
        ? pass
        : fail(`${ctx.inputs.version} is a prerelease. Only a release goes to latest.`),
  },
  {
    id: "newer-than-latest",
    applies: isPromote,
    async run(ctx) {
      const latest = (await ctx.registry()).tags.latest;
      if (latest === undefined || compareVersions(ctx.inputs.version, latest) > 0) return pass;
      return fail(
        `${ctx.inputs.version} isn't newer than latest (${latest}). To go back to an older version, run this with direction move-back.`,
      );
    },
  },
  {
    id: "not-a-placeholder-or-prerelease",
    applies: isMoveBack,
    run: async (ctx) =>
      ctx.inputs.version !== "0.0.0" && parseVersion(ctx.inputs.version)?.pre.length === 0
        ? pass
        : fail(
            `${ctx.inputs.version} is the placeholder or a prerelease, and latest never goes there. Pick the last good release.`,
          ),
  },
  {
    id: "older-than-latest",
    applies: isMoveBack,
    async run(ctx) {
      const latest = (await ctx.registry()).tags.latest;
      if (latest === undefined) {
        return fail(
          `latest names nothing, so there is nothing to move back from. Set it by hand (RELEASING.md, "If the workflow can't run").`,
        );
      }
      if (compareVersions(ctx.inputs.version, latest) < 0) return pass;
      return fail(
        `${ctx.inputs.version} isn't older than latest (${latest}). To move latest forward, run this with direction promote.`,
      );
    },
  },
];

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Every string in `value`, which may be a string or lists of them. */
function strings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  return out;
}

/**
 * What an MCP config of the ring says about `pkg`. `entries` are the servers that run it, in any
 * form that names it: an argument, `--package=<spec>`, `-p <spec>`, or a command line in
 * `command` or in one argument. `problems` are the ones that don't run exactly `@next` (another
 * version, a tag that only starts with next, a disabled entry) and the ones that can't be read.
 * Throws for text that isn't a config.
 */
export function ringConfigEntries(pkg, text) {
  const doc = JSON.parse(text);
  const servers = doc?.mcpServers;
  if (servers !== undefined && (typeof servers !== "object" || servers === null)) {
    throw new Error("mcpServers isn't an object");
  }
  const name = `${SCOPE}/${pkg}`;
  const mention = () => new RegExp(`${escapeRe(name)}(?![\\w-])(@[^\\s'"=,;]*)?`, "g");
  const entries = [];
  const problems = [];
  for (const [rawKey, server] of Object.entries(servers ?? {})) {
    const key = clean(rawKey, 60);
    if (typeof server !== "object" || server === null || Array.isArray(server)) {
      if (mention().test(JSON.stringify(server))) {
        entries.push(key);
        problems.push(`entry "${key}" can't be read: it isn't an object`);
      }
      continue;
    }
    const { command, args } = server;
    const unreadable = args !== undefined && typeof args !== "string" && !Array.isArray(args);
    if (unreadable && mention().test(JSON.stringify(args))) {
      entries.push(key);
      problems.push(`entry "${key}" can't be read: its args aren't a list`);
      continue;
    }
    const specs = new Set();
    for (const text of [...strings(command), ...strings(args)]) {
      for (const m of text.matchAll(mention())) specs.add(`${name}${m[1] ?? ""}`);
    }
    if (specs.size === 0) continue;
    entries.push(key);
    if (server.disabled === true) problems.push(`entry "${key}" is disabled`);
    for (const spec of specs) {
      if (spec !== `${name}@next`) problems.push(`entry "${key}" runs ${clean(spec, 60)}`);
    }
  }
  return { entries, problems };
}

/** The checks that need the ring repository: promote, for a package that has a ring. */
export const RING_CHECKS = [
  {
    id: "ring-runs-next",
    applies: (c) => isPromote(c) && PACKAGES[c.inputs.pkg].ring,
    async run(ctx) {
      const name = `${SCOPE}/${ctx.inputs.pkg}`;
      const ring = ctx.factory.ring;
      const reasons = [];
      let found = 0;
      for (const file of RING_FILES) {
        const text = await ctx.ringFile(file);
        if (text === null) continue;
        let seen;
        try {
          seen = ringConfigEntries(ctx.inputs.pkg, text);
        } catch (err) {
          throw new Error(`${ring}'s ${file} can't be read: ${clean(err.message, 120)}`);
        }
        found += seen.entries.length;
        for (const p of seen.problems) reasons.push(`${file}: ${p}, not ${name}@next`);
      }
      if (found === 0) {
        return fail(
          `${ring} has no entry for ${name} in ${RING_FILES.join(" or ")} on its default branch, and at least one of the two files must have one. Add an entry that runs ${name}@next (arguments -y, --prefer-online, ${name}@next, mcp) to one or both, merge it there, and run this again.`,
        );
      }
      if (reasons.length === 0) return pass;
      return fail(
        `${ring} doesn't run ${name}@next on its default branch (${reasons.join("; ")}). Every entry for ${name} in either file must run ${name}@next, and at least one file must have one. Change each one to ${name}@next, merge that in ${ring}, and run this again.`,
      );
    },
  },
  {
    id: "ring-note",
    applies: (c) => isPromote(c) && PACKAGES[c.inputs.pkg].ring,
    run: async (ctx) =>
      ctx.inputs.ringNote !== ""
        ? pass
        : fail(
            `the ring_note input is empty. Write one line on how ${ctx.factory.ring} used ${ctx.inputs.version}, including "no calls" or "nothing seen" if that is all there is, and run this again.`,
          ),
  },
];

/** Runs every check that applies, never stopping at the first refusal. */
export async function runChecks(checks, ctx) {
  const results = [];
  for (const check of checks) {
    if (!check.applies(ctx)) continue;
    let answer;
    try {
      answer = await check.run(ctx);
    } catch (err) {
      answer = fail(`couldn't get the answer, so this refuses: ${clean(err.message, 200)}`);
    }
    results.push({ id: check.id, ...answer });
  }
  return results;
}

function lazy(fn) {
  let promise;
  return () => {
    promise ??= fn();
    return promise;
  };
}

/** The GitHub API reader for the ring's files: the default branch's text, or null when absent. */
export function githubRingReader(ring, env, fetchImpl = fetch) {
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  const headers = {
    accept: "application/vnd.github.raw+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "ark-promote",
    ...(env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
  };
  const get = (path) => request(`${api}/repos/${ring}${path}`, fetchImpl, timeoutOf(env), headers);
  const branch = lazy(async () => {
    const res = await get("");
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${ring}`);
    const name = JSON.parse(await res.text()).default_branch;
    if (typeof name !== "string" || name === "") throw new Error(`${ring} has no default branch`);
    return name;
  });
  return async (file) => {
    const ref = await branch();
    const res = await get(`/contents/${file}?ref=${encodeURIComponent(ref)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${ring}:${file}`);
    return res.text();
  };
}

/**
 * Open issues of ark's log that name `needle`, from the `issues` that the install of `cwd` links
 * into node_modules/.bin (what `pnpm exec issues` runs, without needing pnpm on the PATH). By name,
 * so that moving the tool's files changes nothing here; it is built by the workflow's `pnpm build`.
 */
export function openIssues(needle, cwd) {
  const run = spawnSync(`${cwd}/node_modules/.bin/issues`, ["search", needle, "--json"], {
    cwd,
    encoding: "utf8",
  });
  if (run.error) throw new Error(`issues search didn't run: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`issues search exited with ${run.status}`);
  return JSON.parse(run.stdout).results.map((r) => ({
    display: String(r.issue.display),
    title: String(r.issue.title),
  }));
}

function output(key, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}
const summaryLines = [];
/**
 * What one line becomes in the log and in the summary. Text from outside (the registry, the ring's
 * files, npm) can't start a workflow command or add HTML: control characters, including newlines,
 * become spaces, and the summary has `&`, `<` and `>` escaped.
 */
export function logLine(line) {
  const log = String(line).replace(/[\p{Cc}\u2028\u2029]/gu, " ");
  return {
    log,
    summary: log.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
  };
}

function say(line = "") {
  const { log, summary } = logLine(line);
  console.log(log);
  summaryLines.push(summary);
}
function flushSummary() {
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summaryLines.join("\n")}\n`);
  }
}

function usageProblems(env) {
  const problems = [];
  if (env.GITHUB_EVENT_NAME !== undefined && env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    problems.push(
      `this runs for a person's workflow_dispatch only, not ${clean(env.GITHUB_EVENT_NAME, 40)}`,
    );
  }
  if (env.GITHUB_REF !== undefined && env.GITHUB_REF !== "refs/heads/main") {
    problems.push(`this runs on main only, not ${clean(env.GITHUB_REF, 80)}`);
  }
  return problems;
}

/** The inputs line for `gh workflow run`, with `ring_note` when asked. */
function ghCommand(pkg, version, direction, ringNote) {
  return [
    "gh workflow run promote.yml",
    `-f package=${pkg}`,
    `-f version=${version}`,
    `-f direction=${direction}`,
    ...(ringNote ? [`-f ring_note="${ringNote}"`] : []),
  ].join(" ");
}

function printResults(results) {
  for (const r of results) say(r.ok ? `ok       ${r.id}` : `REFUSED  ${r.id}: ${r.reason}`);
  return results.filter((r) => !r.ok).length;
}

/** `check`: every check, then the ring's note and the issues for a person to judge. */
export async function check(env, cwd, deps = {}) {
  const { problems, inputs } = parseInputs(env);
  problems.push(...usageProblems(env));
  if (problems.length > 0) {
    for (const p of problems) say(`REFUSED  inputs: ${p}`);
    return 1;
  }
  const registry = env.npm_config_registry || "https://registry.npmjs.org";
  const snapshot = lazy(() => readRegistry(registry, inputs.name, deps.fetch, timeoutOf(env)));
  say(`Promotion check: ${inputs.name}@${inputs.version}, ${inputs.direction}`);

  // A move to what latest already names changes nothing, so nothing else matters.
  let latest;
  try {
    latest = (await snapshot()).tags.latest;
  } catch (err) {
    say(`REFUSED  registry: couldn't read ${inputs.name}: ${clean(err.message, 200)}`);
    return 1;
  }
  if (latest === inputs.version) {
    say(`latest already names ${inputs.version}: nothing to change.`);
    output("noop", "true");
    return 0;
  }

  let factory;
  let ringFile;
  const results = [];
  if (PACKAGES[inputs.pkg].ring && inputs.direction === "promote") {
    try {
      factory = parseFactory(readFileSync(`${cwd}/factory.toml`, "utf8"));
      if (typeof factory.ring !== "string" || !RING.test(factory.ring)) {
        throw new Error('factory.toml has no `ring = "owner/repository"`');
      }
      ringFile = deps.ringFile ?? githubRingReader(factory.ring, env, deps.fetch);
    } catch (err) {
      // The ring checks can't answer. Each says so below, through ctx.ringFile.
      factory = { ring: typeof factory?.ring === "string" ? factory.ring : "the ring repository" };
      const reason = clean(err.message, 200);
      ringFile = async () => {
        throw new Error(reason);
      };
    }
  }
  const ctx = { inputs, registry: snapshot, factory, ringFile };
  results.push(...(await runChecks(REGISTRY_CHECKS, ctx)));
  results.push(...(await runChecks(RING_CHECKS, ctx)));
  const refused = printResults(results);

  if (factory !== undefined && inputs.direction === "promote") {
    say();
    say(
      `Ring note (${factory.ring}): ${inputs.ringNote === "" ? "(none)" : `"${clean(inputs.ringNote, 500)}"`}`,
    );
    const found = new Map();
    let unknown = false;
    for (const needle of [inputs.name, inputs.version]) {
      try {
        for (const i of (deps.openIssues ?? openIssues)(needle, cwd)) found.set(i.display, i);
      } catch (err) {
        unknown = true;
        say(`(couldn't list the open issues that name ${needle}: ${clean(err.message, 120)})`);
      }
    }
    say(
      `Open issues in ark that name ${inputs.name} or ${inputs.version}: ${found.size > 0 ? "" : unknown ? "unknown, the list failed" : "none"}`,
    );
    for (const i of [...found.values()].slice(0, 20)) say(`- ${i.display} ${clean(i.title, 150)}`);
    say("Silence from the ring is shown here and not judged (ADR-0031).");
  }
  if (refused > 0) {
    say();
    say(`${refused} check(s) refused. Nothing was moved.`);
    return 1;
  }
  output("noop", "false");
  output("package", inputs.pkg);
  output("version", inputs.version);
  output("from", latest ?? "");
  say();
  say("Every check passed.");
  return 0;
}

function npm(args, env) {
  const run = spawnSync("npm", args, { encoding: "utf8", env });
  return {
    status: run.status ?? 1,
    text: `${run.stdout ?? ""}${run.stderr ?? ""}${run.error ? String(run.error) : ""}`,
  };
}

/** The outputs and the summary of a tag that moved: what moved, and how to move it back. */
function movedReport(inputs, from) {
  output("moved", "true");
  output("package", inputs.pkg);
  output("from", from ?? "");
  output("to", inputs.version);
  say();
  say(`Moved latest of ${inputs.name} from ${from ?? "nothing"} to ${inputs.version}.`);
  say();
  if (from === undefined) {
    say("There was no earlier latest, so there is nothing to move back to.");
  } else if (inputs.direction === "promote") {
    say("To move it back, run:");
    say(`    ${ghCommand(inputs.pkg, from, "move-back")}`);
    say("and then deprecate the bad version, so that no promotion takes it again:");
    say(`    npm deprecate ${inputs.name}@${inputs.version} "REASON"`);
  } else {
    say(
      `${inputs.version} is older than ${from}, so \`next\` may still name ${from}. Deprecate it, so that no promotion takes it again:`,
    );
    say(`    npm deprecate ${inputs.name}@${from} "REASON"`);
    say(`To move forward again instead, ${from} must still be on next:`);
    say(`    ${ghCommand(inputs.pkg, from, "promote", "ONE-LINE-NOTE")}`);
  }
}

/** The lines of npm's output that say why a sign-in or a move failed. */
function npmReasons(text) {
  const lines = text
    .split("\n")
    .map((l) => clean(l, 300))
    .filter((l) => l !== "");
  const oidc = lines.filter((l) => /oidc/i.test(l));
  const errors = lines.filter((l) => /^npm (error|ERR!)/i.test(l));
  return [...oidc.slice(0, 8), ...errors.slice(0, 8)];
}

/** Which attempt of the run this is: 1 for the first, and for a value that isn't a positive integer. */
function runAttempt(env) {
  const n = Number(env.GITHUB_RUN_ATTEMPT);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** `move`: the registry's checks again, the move, and the wait for latest to show it. */
export async function move(env, deps = {}) {
  const { problems, inputs } = parseInputs(env);
  problems.push(...usageProblems(env));
  if (problems.length > 0) {
    for (const p of problems) say(`REFUSED  inputs: ${p}`);
    return 1;
  }
  const registry = env.npm_config_registry || "https://registry.npmjs.org";
  const read = () => readRegistry(registry, inputs.name, deps.fetch, timeoutOf(env));
  say(`Move latest: ${inputs.name}@${inputs.version}, ${inputs.direction}`);

  const version = npm(["--version"], env);
  if (version.status !== 0 || parseVersion(version.text.trim()) === undefined) {
    say(`REFUSED  npm: can't tell which npm this is: ${clean(version.text, 120)}`);
    return 1;
  }
  if (compareVersions(version.text.trim(), MIN_NPM) < 0) {
    say(
      `REFUSED  npm: ${clean(version.text, 40)} can't move a tag with a trusted publisher; ${MIN_NPM} or later can.`,
    );
    return 1;
  }

  let before;
  try {
    before = await read();
  } catch (err) {
    say(`REFUSED  registry: couldn't read ${inputs.name}: ${clean(err.message, 200)}`);
    return 1;
  }
  const from = before.tags.latest;
  if (from === inputs.version) {
    if (inputs.expectedLatest === inputs.version) {
      say(`latest already names ${inputs.version}: nothing to change.`);
      output("moved", "false");
      return 0;
    }
    const was = inputs.expectedLatest || "nothing";
    if (runAttempt(env) > 1) {
      // The checks (which don't run again in a re-run of this job) saw another version. Either an
      // earlier attempt of this run moved it (the registry was slow to show it, or the job failed
      // after the move), or someone else did since the first attempt: nothing here tells which.
      // The tag names the version, so the outputs are those of a move (moved=true).
      say(
        `latest names ${inputs.version} now, and named ${was} when the checks ran: this run moved it, or someone else did since its first attempt (this is attempt ${runAttempt(env)}). The registry can't tell which, so the move is reported as made.`,
      );
      movedReport(inputs, inputs.expectedLatest || undefined);
      return 0;
    }
    // A first attempt has no earlier attempt that could have moved it, so someone else did, between
    // the checks and this job (the approval can take a while).
    say(
      `latest already names ${inputs.version}, and named ${was} when the checks ran. This run didn't move it: someone else did, so there is nothing to change (moved=false).`,
    );
    output("moved", "false");
    return 0;
  }
  if ((from ?? "") !== inputs.expectedLatest) {
    say(
      `REFUSED  registry-unchanged: latest named ${inputs.expectedLatest || "nothing"} when the checks ran and names ${from ?? "nothing"} now. Someone moved it. Run this again.`,
    );
    return 1;
  }
  const results = await runChecks(REGISTRY_CHECKS, { inputs, registry: async () => before });
  if (printResults(results) > 0) {
    say("The registry changed since the checks ran. Nothing was moved.");
    return 1;
  }

  // npm says why a sign-in failed only at the verbose level, so it runs at that level.
  const added = npm(["dist-tag", "add", `${inputs.name}@${inputs.version}`, "latest"], {
    ...env,
    npm_config_loglevel: "verbose",
  });
  if (added.status !== 0) {
    say(`REFUSED  move: npm exited with ${added.status}. Nothing is known to have moved.`);
    for (const line of npmReasons(added.text)) say(`npm: ${line}`);
    say(
      `Check the trusted publisher of ${inputs.name} on npmjs.com: GitHub Actions, nikovirtala/ark, workflow promote.yml, environment promote, "Allow npm dist-tag" on, not expired (RELEASING.md, One-time setup, step 8). The job needs id-token: write and the environment promote.`,
    );
    return 1;
  }
  for (const line of added.text.split("\n").filter((l) => l.startsWith("+"))) say(clean(line, 200));

  const limit = Number(env.PROMOTE_VERIFY_LIMIT_MS ?? 120_000);
  const every = Number(env.PROMOTE_VERIFY_INTERVAL_MS ?? 2_000);
  const deadline = Date.now() + limit;
  let seen = from;
  for (;;) {
    try {
      seen = (await readTags(registry, inputs.name, deps.fetch, timeoutOf(env))).tags.latest;
    } catch {
      // A read that fails is a read that doesn't show it yet; the deadline ends the loop.
    }
    if (seen === inputs.version) break;
    if (Date.now() >= deadline) {
      say(
        `FAILED   latest still names ${clean(seen ?? "nothing", 40)} ${Math.round(limit / 1000)} s after the move. npm accepted it, so the registry may show it soon. Run \`npm dist-tag ls ${inputs.name}\`; if it names ${inputs.version}, re-run the failed job of this run, which reports the move.`,
      );
      return 1;
    }
    await delay(every);
  }

  movedReport(inputs, from);
  return 0;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (rest.length > 0 || (command !== "check" && command !== "move")) {
    console.error("usage: promote.mjs check|move (inputs in the environment)");
    return 1;
  }
  try {
    const code =
      command === "check" ? await check(process.env, process.cwd()) : await move(process.env);
    flushSummary();
    return code;
  } catch (err) {
    say(`FAILED   ${clean(err?.stack ?? err, 500)}`);
    flushSummary();
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
