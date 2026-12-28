// A small line diff for the report: common head and tail trimmed, then a longest common
// subsequence of what is left. When what is left is too big for that, both sides are listed.

const MAX_CELLS = 4_000_000;
const CONTEXT = 3;

/** The lines of a unified-style diff of two documents, or [] when they are equal. */
export function lineDiff(a, b, { labelA = "baseline", labelB = "candidate" } = {}) {
  if (a === b) return [];
  const x = a.split("\n");
  const y = b.split("\n");
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  let tail = 0;
  while (
    tail < x.length - head &&
    tail < y.length - head &&
    x[x.length - 1 - tail] === y[y.length - 1 - tail]
  ) {
    tail++;
  }
  const mx = x.slice(head, x.length - tail);
  const my = y.slice(head, y.length - tail);
  const ops = [];
  for (const l of x.slice(0, head)) ops.push([" ", l]);
  if (mx.length * my.length > MAX_CELLS) {
    for (const l of mx) ops.push(["-", l]);
    for (const l of my) ops.push(["+", l]);
  } else {
    ops.push(...lcsOps(mx, my));
  }
  for (const l of x.slice(x.length - tail)) ops.push([" ", l]);
  return hunks(ops, labelA, labelB);
}

function lcsOps(a, b) {
  const w = b.length + 1;
  const table = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * w + j] =
        a[i] === b[j]
          ? table[(i + 1) * w + j + 1] + 1
          : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push([" ", a[i]]);
      i++;
      j++;
    } else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) {
      ops.push(["-", a[i++]]);
    } else {
      ops.push(["+", b[j++]]);
    }
  }
  while (i < a.length) ops.push(["-", a[i++]]);
  while (j < b.length) ops.push(["+", b[j++]]);
  return ops;
}

function hunks(ops, labelA, labelB) {
  const out = [`--- ${labelA}`, `+++ ${labelB}`];
  const changed = ops.map(([k]) => k !== " ");
  let i = 0;
  while (i < ops.length) {
    if (!changed[i]) {
      i++;
      continue;
    }
    const start = Math.max(0, i - CONTEXT);
    let end = i;
    // Extend the hunk while the next change is within twice the context.
    let j = i;
    while (j < ops.length) {
      if (changed[j]) end = j;
      else if (j - end > CONTEXT * 2) break;
      j++;
    }
    const stop = Math.min(ops.length, end + CONTEXT + 1);
    out.push("@@");
    for (let k = start; k < stop; k++) out.push(`${ops[k][0]}${ops[k][1]}`);
    i = stop;
  }
  return out;
}
