// Runs one command in a repository copy and records everything that can differ: exit, output, the
// files it wrote (with modes and contents), what it staged and the commits it made.
import { execFile, spawn } from "node:child_process";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Paths that hold git's objects and bookkeeping (of the repository and of a source's bare cache
 * under .git/ark/sources), which are compared through the commits and the index instead.
 */
const SKIPPED = /(^|\/)(\.git|[^/]+\.git)\/(objects|logs)$/;
/** The index is binary and holds hashes: it is compared through `git diff --cached`, and a change in it is only a signal to look. */
const INDEX = /(^|\/)\.git\/index$/;

/** Runs `command args` in `cwd` and collects its exit and output. */
export function runProcess(command, args, { cwd, env, stdin = "", timeoutMs = 120_000 }) {
  timeoutMs ??= 120_000;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const out = [];
    const err = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", reject);
    // A hung command is a failure to report, so the deadline is a condition of the run itself.
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({
        code,
        signal,
        timedOut,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
  });
}

/** `git args` in `cwd`; stdout as a Buffer. */
export async function git(cwd, env, args) {
  const { stdout } = await execFileP("git", args, {
    cwd,
    env,
    encoding: "buffer",
    maxBuffer: 1 << 30,
  });
  return stdout;
}

/** What a change to `path` would alter: the entry `statTree` keeps for it. */
export async function statEntry(path) {
  const st = await lstat(path, { bigint: true });
  const mode = (Number(st.mode) & 0o7777).toString(8).padStart(4, "0");
  if (st.isDirectory()) return { type: "dir", mode };
  if (st.isSymbolicLink()) return { type: "link", mode, target: await readlink(path) };
  return { type: "file", mode, size: st.size, mtime: st.mtimeNs };
}

/** Every file, directory and symlink under `dir` with what a change would alter. */
export async function statTree(dir) {
  const entries = new Map();
  async function walk(abs) {
    for (const d of await readdir(abs, { withFileTypes: true })) {
      const path = join(abs, d.name);
      const rel = relative(dir, path).split(sep).join("/");
      if (SKIPPED.test(rel)) continue;
      entries.set(rel, await statEntry(path));
      if (d.isDirectory()) await walk(path);
    }
  }
  await walk(dir);
  return entries;
}

/** A file's content as text, or as base64 when it is not text. */
export function contentOf(buffer) {
  const text = buffer.toString("utf8");
  return buffer.includes(0) || Buffer.from(text, "utf8").compare(buffer) !== 0
    ? { base64: buffer.toString("base64") }
    : { text };
}

async function readOrNull(path) {
  return readFile(path).catch(() => null);
}

/**
 * The files that differ between the copy now and the stat tree `before` taken before the run:
 * added, deleted and changed ones (a rewrite with the same content and mode isn't a change), with
 * mode and content. `pristine` is the untouched base the copy was made from.
 */
export async function changedFiles({ dir, before, pristine }) {
  const after = await statTree(dir);
  const out = [];
  let indexChanged = false;
  for (const [path, now] of after) {
    const was = before.get(path);
    if (INDEX.test(path)) {
      indexChanged ||= was === undefined || was.size !== now.size || was.mtime !== now.mtime;
      continue;
    }
    if (now.type === "dir") {
      if (was === undefined) out.push({ path, status: "A", type: "dir", mode: now.mode });
      else if (was.mode !== now.mode) out.push({ path, status: "M", type: "dir", mode: now.mode });
      continue;
    }
    if (now.type === "link") {
      if (was === undefined || was.type !== "link" || was.target !== now.target) {
        out.push({ path, status: was === undefined ? "A" : "M", type: "link", target: now.target });
      }
      continue;
    }
    const same =
      was !== undefined &&
      was.type === "file" &&
      was.mode === now.mode &&
      was.size === now.size &&
      was.mtime === now.mtime;
    if (same) continue;
    const content = await readFile(join(dir, path));
    if (was?.type === "file") {
      const old = await readOrNull(join(pristine, path));
      if (was.mode === now.mode && old !== null && old.equals(content)) continue;
    }
    out.push({
      path,
      status: was === undefined ? "A" : "M",
      type: "file",
      mode: now.mode,
      ...contentOf(content),
    });
  }
  for (const [path, was] of before) {
    if (!after.has(path)) {
      if (INDEX.test(path)) indexChanged = true;
      else out.push({ path, status: "D", type: was.type });
    }
  }
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files: out, indexChanged };
}

/** Parses `git diff-tree`/`git diff --raw -z` output into { mode, oldMode, sha, status, path }. */
export function parseRaw(buffer) {
  const parts = buffer.toString("utf8").split("\0");
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) (\w)/.exec(parts[i]);
    if (m === null) continue;
    out.push({ oldMode: m[1], mode: m[2], sha: m[4], status: m[5], path: parts[i + 1] });
  }
  return out;
}

async function withContents(cwd, env, entries) {
  const out = [];
  for (const e of entries) {
    const entry = { status: e.status, path: e.path, mode: e.status === "D" ? e.oldMode : e.mode };
    if (e.status !== "D" && e.mode !== "160000" && !/^0+$/.test(e.sha)) {
      Object.assign(entry, contentOf(await git(cwd, env, ["cat-file", "blob", e.sha])));
    }
    out.push(entry);
  }
  return out;
}

/** The commit ids reachable from any ref (empty in a repository with no commits). */
export async function allCommits(cwd, env) {
  const out = await git(cwd, env, ["rev-list", "--all", "--topo-order"]).catch(() =>
    Buffer.alloc(0),
  );
  return out
    .toString("utf8")
    .split("\n")
    .filter((l) => l !== "");
}

/**
 * Every commit that a ref (or HEAD) reaches, oldest first, in an order that doesn't depend on
 * commit times: ref by ref in the order of their names, each in topological order. Two branches
 * made in the same second would otherwise come out in either order.
 */
async function commitsInOrder(cwd, env) {
  const refs = (
    await git(cwd, env, ["for-each-ref", "--format=%(refname)", "--sort=refname"]).catch(() =>
      Buffer.alloc(0),
    )
  )
    .toString("utf8")
    .split("\n")
    .filter((r) => r !== "");
  const out = [];
  const seen = new Set();
  for (const ref of [...refs, "HEAD"]) {
    const list = await git(cwd, env, ["rev-list", "--reverse", "--topo-order", ref, "--"]).catch(
      () => Buffer.alloc(0),
    );
    for (const c of list.toString("utf8").split("\n")) {
      if (c !== "" && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
  }
  return out;
}

/** The commits that exist now and did not exist in `known`, oldest first, with their changes. */
export async function newCommits(cwd, env, known) {
  const seen = new Set(known);
  const fresh = (await commitsInOrder(cwd, env)).filter((c) => !seen.has(c));
  const out = [];
  for (const id of fresh) {
    const meta = (
      await git(cwd, env, ["show", "-s", "--format=%an <%ae> %aI%n%cn <%ce> %cI%n%P", id])
    )
      .toString("utf8")
      .split("\n");
    const message = (await git(cwd, env, ["show", "-s", "--format=%B", id])).toString("utf8");
    const raw = parseRaw(
      await git(cwd, env, [
        "diff-tree",
        "-r",
        "--root",
        "--no-commit-id",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        "-z",
        id,
      ]),
    );
    out.push({
      id,
      author: meta[0],
      committer: meta[1],
      parents: meta[2] === "" ? [] : meta[2].split(" "),
      message,
      files: await withContents(cwd, env, raw),
    });
  }
  return out;
}

/** What is staged: the index against HEAD, with contents. */
export async function stagedChanges(cwd, env) {
  const raw = parseRaw(
    await git(cwd, env, ["diff", "--cached", "--raw", "--no-abbrev", "--no-renames", "-z"]),
  );
  return withContents(cwd, env, raw);
}

/** The flags on tracked files other than "normal" (assume-unchanged, skip-worktree, ...), one per line. */
export async function indexFlags(cwd, env) {
  const out = (await git(cwd, env, ["ls-files", "-v", "-z"])).toString("utf8");
  return out
    .split("\0")
    .filter((l) => l !== "" && !l.startsWith("H "))
    .sort();
}

/** The hexadecimal words of 7 to 40 characters in some texts: what could name a git object. */
export function hexWords(texts) {
  const out = new Set();
  for (const t of texts)
    for (const m of t.matchAll(/(?<![0-9A-Za-z])[0-9a-f]{7,40}(?![0-9A-Za-z])/g)) out.add(m[0]);
  return out;
}

/**
 * The objects each word may name in the repository: Map word → [{ sha, type }, …]. Usually one. A
 * short word that several objects begin with, which `git cat-file` answers with "ambiguous", gets
 * every one of them: a run's new commit can share its first seven characters with an object the
 * repository had (about 1 in 2^28 per object there), and `freshOf` then picks the new one.
 */
export async function resolveObjects(cwd, env, words) {
  const list = [...words];
  const out = new Map();
  if (list.length === 0) return out;
  const batch = async (names) =>
    (
      await runProcess("git", ["cat-file", "--batch-check"], {
        cwd,
        env,
        stdin: `${names.join("\n")}\n`,
      })
    ).stdout.split("\n");
  const ambiguous = [];
  (await batch(list)).forEach((line, i) => {
    if (i >= list.length) return;
    const m = /^([0-9a-f]{40,64}) (\w+) \d+$/.exec(line);
    if (m !== null) out.set(list[i], [{ sha: m[1], type: m[2] }]);
    else if (line === `${list[i]} ambiguous`) ambiguous.push(list[i]);
  });
  for (const word of ambiguous) {
    const shas = (
      await runProcess("git", ["rev-parse", `--disambiguate=${word}`], { cwd, env })
    ).stdout
      .split("\n")
      .filter((l) => /^[0-9a-f]{40,64}$/.test(l));
    const found = [];
    (await batch(shas)).forEach((line, i) => {
      const m = /^([0-9a-f]{40,64}) (\w+) \d+$/.exec(line);
      if (i < shas.length && m !== null) found.push({ sha: m[1], type: m[2] });
    });
    if (found.length > 0) out.set(word, found);
  }
  return out;
}

/**
 * The words that name an object the run made: Map word → { sha, type }. `named` is what
 * `resolveObjects` found and `gone` the full ids that the repository the case started from lacks.
 * A word stands for a new object when exactly one of the objects it may name is new.
 */
export function freshOf(named, gone) {
  const out = new Map();
  for (const [word, objects] of named) {
    const fresh = objects.filter((o) => gone.has(o.sha));
    if (fresh.length === 1) out.set(word, fresh[0]);
  }
  return out;
}

/** Which of the full ids are not objects of the repository. */
export async function missingObjects(cwd, env, shas) {
  const list = [...new Set(shas)];
  const missing = new Set();
  if (list.length === 0) return missing;
  const r = await runProcess("git", ["cat-file", "--batch-check"], {
    cwd,
    env,
    stdin: `${list.join("\n")}\n`,
  });
  r.stdout.split("\n").forEach((line, i) => {
    if (i < list.length && line.endsWith(" missing")) missing.add(list[i]);
  });
  return missing;
}
