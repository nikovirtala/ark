import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { hermeticEnv } from "./env.mjs";
import { freshOf, hexWords, missingObjects, resolveObjects } from "./observe.mjs";

const execFileP = promisify(execFile);

/** Two blob contents whose ids begin with the same seven characters (a birthday search, ~2^14 tries). */
function collidingBlobs() {
  const seen = new Map();
  for (let n = 0; ; n++) {
    const content = `${n}\n`;
    const sha = createHash("sha1")
      .update(`blob ${Buffer.byteLength(content)}\0${content}`)
      .digest("hex");
    const prefix = sha.slice(0, 7);
    const other = seen.get(prefix);
    if (other !== undefined) return { prefix, old: other, fresh: { content, sha } };
    seen.set(prefix, { content, sha });
  }
}

describe("observe: a commit's short hash that another object begins with too", () => {
  let dir;
  let repo;
  let env;
  let pair;
  const write = async (content, cwd = repo) => {
    const child = execFile("git", ["hash-object", "-w", "--stdin"], { cwd, env });
    child.stdin.end(content);
    return new Promise((resolve, reject) => {
      let out = "";
      child.stdout.on("data", (d) => {
        out += d;
      });
      child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(out))));
    });
  };

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "parity-observe-"));
    repo = join(dir, "repo");
    env = hermeticEnv(join(dir, "home"));
    await execFileP("git", ["init", "-q", repo], { env });
    pair = collidingBlobs();
    assert.equal(await write(pair.old.content), pair.old.sha);
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("names the one object while no other begins with the word", async () => {
    const named = await resolveObjects(repo, env, [pair.prefix]);
    assert.deepEqual(named.get(pair.prefix), [{ sha: pair.old.sha, type: "blob" }]);
  });

  it("finds the new object when an old one begins with the same seven characters", async () => {
    // The base repository, as the run started: it has the old object only.
    const base = join(dir, "base");
    await execFileP("git", ["init", "-q", base], { env });
    assert.equal(await write(pair.old.content, base), pair.old.sha);
    // The run makes the new one, which shares the old one's prefix.
    assert.equal(await write(pair.fresh.content), pair.fresh.sha);
    const words = hexWords([`committed ${pair.prefix}`]);
    assert.deepEqual([...words], [pair.prefix]);

    const named = await resolveObjects(repo, env, words);
    const candidates = named
      .get(pair.prefix)
      ?.map((o) => o.sha)
      .sort();
    assert.deepEqual(candidates, [pair.old.sha, pair.fresh.sha].sort(), "both objects");

    const gone = await missingObjects(
      base,
      env,
      [...named.values()].flat().map((o) => o.sha),
    );
    assert.deepEqual([...gone], [pair.fresh.sha]);
    // Before, the ambiguous word named nothing, so the short hash stayed as it was on one side.
    assert.deepEqual(freshOf(named, gone).get(pair.prefix), { sha: pair.fresh.sha, type: "blob" });
  });

  it("takes no object for a word that two new objects begin with", () => {
    const named = new Map([
      [
        "abcdef1",
        [
          { sha: "a".repeat(40), type: "commit" },
          { sha: "b".repeat(40), type: "blob" },
        ],
      ],
    ]);
    assert.equal(freshOf(named, new Set(["a".repeat(40), "b".repeat(40)])).has("abcdef1"), false);
    assert.deepEqual(freshOf(named, new Set(["b".repeat(40)])).get("abcdef1"), {
      sha: "b".repeat(40),
      type: "blob",
    });
  });
});
