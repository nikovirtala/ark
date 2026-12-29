// Turns what a run did into a normalised document, the thing two sides are compared by. The
// document is a list of segments, each one part of what happened: for every step its exit, stdout and
// stderr; the commits the steps made (header, message, files); what is left staged; the flags
// set on the index; and every file changed, with mode and content. Rendered, it is one line per
// value, so a diff of two documents is a diff of what the commands did. The parts have names so
// that an allowed difference can say which one it is for.
import { stampMs, ulidMs } from "./normalise.mjs";

/** @returns {string[]} Every text of a raw observation, for finding what the run made up. */
export function textsOf(raw) {
  const texts = [];
  for (const s of raw.steps) texts.push(s.stdout, s.stderr);
  const files = (list) => {
    for (const f of list) {
      texts.push(f.path);
      if (f.text !== undefined) texts.push(f.text);
    }
  };
  for (const c of raw.commits) {
    texts.push(c.message, c.author, c.committer);
    files(c.files);
  }
  files(raw.staged);
  files(raw.files);
  texts.push(...raw.indexFlags);
  return texts;
}

/** The subjects of the event files in the observation: `subject: <id>` lines. */
/**
 * The new ids of `raw` that are also words of `other`'s texts, where `other` is the other side's run
 * of the same case. An id is eight random characters, and some English words of the tools' output
 * can be spelled with them (`accepted`, `rejected`): a side whose new id is such a word can't be
 * normalised, since every word of that spelling would become `<id1>` on that side only. `known` are
 * the ids the repository had before the run.
 */
export function wordLikeIds(raw, other, known) {
  const fresh = [...subjectsOf(raw)].filter((id) => !known.has(id));
  if (fresh.length === 0) return [];
  const words = new Set();
  for (const t of textsOf(other)) for (const m of t.matchAll(/[0-9A-Za-z]+/g)) words.add(m[0]);
  return fresh.filter((id) => words.has(id) && !subjectsOf(other).has(id));
}

export function subjectsOf(raw) {
  const out = new Set();
  const scan = (list) => {
    for (const f of list) {
      for (const m of (f.text ?? "").matchAll(/^subject: "?([0-9a-z]+)"?$/gm)) out.add(m[1]);
    }
  };
  for (const c of raw.commits) scan(c.files);
  scan(raw.staged);
  scan(raw.files);
  return out;
}

/**
 * Whether an added event file's own times agree: the stamp in its name is its `at` (to the second),
 * the end of its name is the end of its ULID, and the ULID was made in the 10 seconds from `at` on
 * (a write takes its `at` once, when it starts, and makes each event's id as it writes it, so the
 * id can fall in the next second). Returns null for a file that isn't an event, else "agree" or
 * what differs.
 */
export function eventTimes(path, text) {
  const name = /\/(\d{8}T\d{6}Z)-([0-9a-z]{4})-[\w-]+\.yaml$/.exec(path);
  if (name === null || text === undefined) return null;
  const at = /^at: (\S+)$/m.exec(text)?.[1];
  const id = /^id: ([0-9A-Z]{26})$/m.exec(text)?.[1];
  if (at === undefined || id === undefined) return null;
  const atMs = Date.parse(at);
  const problems = [];
  if (Math.floor(stampMs(name[1]) / 1000) !== Math.floor(atMs / 1000))
    problems.push("the file name's time and `at`");
  const made = ulidMs(id) - Math.floor(atMs / 1000) * 1000;
  if (!(made >= 0 && made < 10_000)) problems.push("the event id's time and `at`");
  if (id.slice(-4).toLowerCase() !== name[2]) problems.push("the file name's end and the event id");
  return problems.length === 0 ? "agree" : `disagree: ${problems.join("; ")}`;
}

/**
 * The segments of a raw observation, normalised.
 * @param {ReturnType<import("./normalise.mjs").createNormaliser>} n
 * @returns {{ part: string, name: string, step: number, text: string }[]}
 */
export function segments(raw, n) {
  const out = [];
  const add = (part, name, text, step = 0) => out.push({ part, name, step, text });
  const block = (title, text) => {
    const lines = [`--- ${title}`];
    if (text === "") {
      lines.push("(empty)");
      return lines.join("\n");
    }
    const parts = text.split("\n");
    // A text that ends in a newline splits into a last empty part; show that it ended.
    const ended = parts.at(-1) === "";
    if (ended) parts.pop();
    for (const p of parts) lines.push(`| ${visible(p)}`);
    if (!ended) lines.push("\\ no newline at end");
    return lines.join("\n");
  };
  // Files are listed by path with the fresh values unnumbered, then by content likewise, so that
  // the order doesn't depend on the random ids; only identical files are left to their raw order.
  const byKey = (a, b) => {
    const [x, y] = [n.sortKey(a.path), n.sortKey(b.path)];
    if (x !== y) return x < y ? -1 : 1;
    const [p, q] = [n.sortKey(a.text ?? a.base64 ?? ""), n.sortKey(b.text ?? b.base64 ?? "")];
    if (p !== q) return p < q ? -1 : 1;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  };
  const files = (list, scope) => {
    // The first order is by what doesn't depend on ids. Listing the files then numbers the ids
    // that first appear in them; the second order, by the numbered text, settles files that the
    // first one couldn't tell apart (two new directories) by what the output already numbered.
    const first = [...list].sort(byKey);
    for (const f of first) {
      n.text(f.path);
      if (f.text !== undefined) n.content(f.path, f.text);
    }
    const numbered = (a, b) => {
      const [x, y] = [n.text(a.path), n.text(b.path)];
      return x < y ? -1 : x > y ? 1 : 0;
    };
    for (const f of first.sort(numbered)) {
      const path = n.text(f.path);
      const lines = [`${f.status} ${f.mode ?? f.type} ${path}`];
      if (f.type === "link") lines.push(`  -> ${n.text(f.target)}`);
      if (f.text !== undefined) lines.push(block(`content of ${path}`, n.content(f.path, f.text)));
      if (f.base64 !== undefined) lines.push(`  base64: ${f.base64}`);
      if (f.status === "A") {
        const times = eventTimes(f.path, f.text);
        if (times !== null) lines.push(`  event times ${times}`);
      }
      add("file", `${scope}:${path}`, lines.join("\n"));
    }
  };

  const many = raw.steps.length > 1;
  raw.steps.forEach((s, i) => {
    const label = many ? ` (step ${i + 1}: ${n.text(s.label)})` : "";
    add(
      "exit",
      "",
      s.signal === null ? `exit ${s.code}${label}` : `killed by ${s.signal}${label}`,
      i,
    );
    add("stdout", "", block(`stdout${label}`, n.text(s.stdout, s.tool)), i);
    add("stderr", "", block(`stderr${label}`, n.text(s.stderr, s.tool)), i);
  });
  raw.commits.forEach((c, i) => {
    add(
      "commit",
      `${i + 1}`,
      [
        `--- commit ${i + 1}`,
        `author: ${n.text(c.author)}`,
        `committer: ${n.text(c.committer)}`,
        `parents: ${c.parents.length}`,
      ].join("\n"),
    );
    add("message", `${i + 1}`, block("message", n.text(c.message)));
    files(c.files, `commit ${i + 1}`);
  });
  add("staged", "", "--- staged");
  files(raw.staged, "staged");
  add(
    "flags",
    "",
    `--- index flags\n${raw.indexFlags.length === 0 ? "(none)" : raw.indexFlags.map((f) => n.text(f)).join("\n")}`,
  );
  add("changes", "", "--- changed files");
  files(raw.files, "worktree");
  return out;
}

/** The segments as one document. */
export function render(list) {
  return `${list.map((s) => s.text).join("\n")}\n`;
}

/** Control characters shown as escapes, so a difference in them can be seen. */
function visible(line) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  return line.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (c) =>
    c === "\r" ? "\\r" : `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}
