// Turns what a run did into a normalised document, the thing two sides are compared by. The
// document lists, in a fixed order: the exit, stdout, stderr, the commits the command made, what
// it left staged, and every file it changed (with mode and content). One line per value, so a diff
// of two documents is a diff of what the commands did.

/** @returns {string[]} Every text of a raw observation, for finding what the run made up. */
export function textsOf(raw) {
  const texts = [raw.stdout, raw.stderr];
  const files = (list) => {
    for (const f of list) {
      texts.push(f.path);
      if (f.text !== undefined) texts.push(f.text);
    }
  };
  for (const c of raw.commits) {
    texts.push(c.message);
    files(c.files);
  }
  files(raw.staged);
  files(raw.files);
  return texts;
}

/** The subjects of the event files in the observation: `subject: <id>` lines. */
export function subjectsOf(raw) {
  const out = new Set();
  const scan = (list) => {
    for (const f of list) {
      for (const m of (f.text ?? "").matchAll(/^subject: ([0-9a-z]+)$/gm)) out.add(m[1]);
    }
  };
  for (const c of raw.commits) scan(c.files);
  scan(raw.staged);
  scan(raw.files);
  return out;
}

/**
 * The normalised document of a raw observation.
 * @param {ReturnType<import("./normalise.mjs").createNormaliser>} n
 */
export function document(raw, n) {
  const lines = [];
  const block = (title, text) => {
    lines.push(`--- ${title}`);
    if (text === "") {
      lines.push("(empty)");
      return;
    }
    const parts = text.split("\n");
    // A text that ends in a newline splits into a last empty part; show that it ended.
    const ended = parts.at(-1) === "";
    if (ended) parts.pop();
    for (const p of parts) lines.push(`| ${visible(p)}`);
    if (!ended) lines.push("\\ no newline at end");
  };
  const fileList = (title, list, sortKey) => {
    lines.push(`--- ${title}`);
    if (list.length === 0) lines.push("(none)");
    for (const f of [...list].sort(byKey(sortKey))) {
      lines.push(`${f.status} ${f.mode ?? f.type} ${n.text(f.path)}`);
      if (f.type === "link") lines.push(`  -> ${n.text(f.target)}`);
      if (f.text !== undefined) block(`content of ${n.text(f.path)}`, n.text(f.text));
      if (f.base64 !== undefined) lines.push(`  base64: ${f.base64}`);
    }
  };
  // Files are listed by path with the fresh values unnumbered, then by content likewise, so that
  // the order doesn't depend on the random ids; only identical files are left to their raw order.
  const byKey = (sortKey) => (a, b) => {
    const [x, y] = [sortKey(a.path), sortKey(b.path)];
    if (x !== y) return x < y ? -1 : 1;
    const [p, q] = [sortKey(a.text ?? a.base64 ?? ""), sortKey(b.text ?? b.base64 ?? "")];
    if (p !== q) return p < q ? -1 : 1;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  };
  const exit = raw.signal === null ? `exit ${raw.code}` : `killed by ${raw.signal}`;
  lines.push(exit);
  block("stdout", n.text(raw.stdout));
  block("stderr", n.text(raw.stderr));
  raw.commits.forEach((c, i) => {
    lines.push(`--- commit ${i + 1}`);
    lines.push(`author: ${c.author}`);
    lines.push(`committer: ${c.committer}`);
    lines.push(`parents: ${c.parents.length}`);
    block("message", n.text(c.message));
    fileList(`changes of commit ${i + 1}`, c.files, n.sortKey);
  });
  fileList("staged", raw.staged, n.sortKey);
  fileList("changed files", raw.files, n.sortKey);
  return `${lines.join("\n")}\n`;
}

/** Control characters shown as escapes, so a difference in them can be seen. */
function visible(line) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  return line.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (c) =>
    c === "\r" ? "\\r" : `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}
