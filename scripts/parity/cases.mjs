// The commands that are compared. Plain data: a case names the tool, the command (as `--help` lists
// it), the arguments after the tool, and the repositories to run on. Each case runs in text and
// with --json unless it says `json: false` (or `"only"`). `{key}` is filled from the repository's
// metadata (repos.mjs), and a case whose key a repository lacks is skipped there.
//
//   tool      "adr" | "issues"
//   command   the top-level command, as the tool's --help lists it (cases.test.mjs checks it)
//   args      everything after the tool's name
//   repos     repository names; default ["fixture"]
//   json      "both" (default) | false | "only"; --json goes on the last command of `steps`
//   env       variables to set (undefined removes one) on top of the hermetic environment
//   stdin     text for standard input
//   before    steps that each side runs first, with its own build, to reach the state the case
//             starts from (a setup pinned to that side's version): [{ tool, args }]
//   steps     the commands and file changes to run instead of `tool args`, each compared:
//             { tool, args } (adr, issues or git), { write, text }, { replace, from, to },
//             { remove }, { chmod, mode } (cases-core.mjs)
//   config    the config keys the case sets, as "tool:section.key" (cases.test.mjs checks that
//             every key of the configs has one)

import { MCP_CASES } from "./cases-mcp-all.mjs";

const ALL = [
  "ark",
  "fixture",
  "fixture-no-config",
  "fixture-index-committed",
  "fixture-shallow",
  "fixture-index-shallow",
  "fixture-source-unfetched",
  "fixture-source-fetched",
];
const FIXTURES = ALL.slice(1);
const MAIN = ["ark", "fixture"];
const SOURCES = ["fixture-source-unfetched", "fixture-source-fetched"];
const WRITES = ["fixture", "fixture-index-committed"];
const EMPTY = ["empty", "empty-unborn"];

const AGENT = { ARK_AGENT: "claude-code", ARK_ON_BEHALF_OF: "owner@example.com" };

/** @type {Array<Record<string, any>>} */
export const CASES = [];
const add = (tool, command, args, o = {}) => CASES.push({ tool, command, args, ...o });
/** The same case for both tools. */
const both = (command, args, o = {}) => {
  add("adr", command, args, o);
  add("issues", command, args, o);
};

// ---- the tool, its help and its version ----------------------------------------------------
for (const tool of ["adr", "issues"]) {
  add(tool, "help", [], { repos: ["fixture"], json: false });
  add(tool, "help", ["--help"], { json: false });
  add(tool, "help", ["-h"], { json: false });
  add(tool, "help", ["help"], { json: false });
  add(tool, "help", ["--version"], { json: false });
  add(tool, "help", ["-V"], { json: false });
  add(tool, "help", ["nosuchcommand"], { json: false });
  add(tool, "help", ["--nosuchoption"], { json: false });
  add(tool, "help", ["help", "nosuchcommand"], { json: false });
}
const COMMANDS = {
  adr: [
    "init",
    "new",
    "accept",
    "reject",
    "withdraw",
    "deprecate",
    "supersede",
    "note",
    "link",
    "scope",
    "index",
    "hooks",
    "doctor",
    "for",
    "list",
    "show",
    "search",
    "verify",
    "sources",
    "mcp",
  ],
  issues: [
    "init",
    "new",
    "edit",
    "start",
    "stop",
    "close",
    "reopen",
    "assign",
    "label",
    "comment",
    "link",
    "unlink",
    "scope",
    "index",
    "for",
    "ready",
    "work",
    "list",
    "show",
    "search",
    "verify",
    "sources",
    "hooks",
    "doctor",
    "mcp",
  ],
};
for (const [tool, commands] of Object.entries(COMMANDS)) {
  for (const command of commands) {
    add(tool, command, [command, "--help"], { json: false });
    add(tool, command, ["help", command], { json: false });
  }
}
add("adr", "hooks", ["hooks", "install", "--help"], { json: false });
add("issues", "hooks", ["hooks", "print", "--help"], { json: false });
add("adr", "sources", ["sources", "fetch", "--help"], { json: false });
add("issues", "sources", ["sources", "fetch", "--help"], { json: false });

// ---- reads: adr -----------------------------------------------------------------------------
add("adr", "list", ["list"], { repos: ALL });
add("adr", "list", ["list", "--status", "accepted"], { repos: MAIN });
add("adr", "list", ["list", "--status", "proposed", "--status", "superseded"], { repos: MAIN });
add(
  "adr",
  "list",
  ["list", "--status", "rejected", "--status", "withdrawn", "--status", "deprecated"],
  { repos: ["fixture"] },
);
add("adr", "list", ["list", "--status", "nosuch"], { repos: MAIN });
add("adr", "list", ["list", "--since", "{commit.mid}"], { repos: ALL });
add("adr", "list", ["list", "--since", "nosuchrev"], { repos: MAIN });
add("adr", "list", ["list", "--source", "{source.name}"], { repos: SOURCES });
add("adr", "list", ["list", "--source", "nosuch"], { repos: MAIN });
add("adr", "list", ["--ref", "{commit.mid}", "list"], { repos: ALL });
add("adr", "list", ["--ref", "{commit.initial}", "list"], { repos: FIXTURES });
add("adr", "list", ["--ref", "nosuchref", "list"], { repos: MAIN });
add("adr", "list", ["--root", "docs/adr", "list"], { repos: MAIN });
add("adr", "list", ["--root", "nosuchdir", "list"], { repos: MAIN });
add("adr", "show", ["show", "{decision.accepted}"], { repos: ALL });
add("adr", "show", ["show", "{decision.accepted.n}"], { repos: ALL });
add("adr", "show", ["show", "ADR-{decision.accepted.n}"], { repos: ["fixture"] });
add("adr", "show", ["show", "{decision.accepted}", "--history"], { repos: ALL });
add("adr", "show", ["show", "{decision.superseded}"], { repos: MAIN });
add("adr", "show", ["show", "{decision.superseded}", "--history"], { repos: MAIN });
add("adr", "show", ["show", "{decision.proposed}", "--history"], { repos: MAIN });
add("adr", "show", ["show", "{decision.rejected}", "--history"], { repos: ["fixture"] });
add("adr", "show", ["show", "{decision.withdrawn}", "--history"], { repos: ["fixture"] });
add("adr", "show", ["show", "{decision.deprecated}", "--history"], { repos: ["fixture"] });
for (const name of ["loopA", "unknownType", "badlinks", "cross", "v3"]) {
  add("adr", "show", ["show", `{fx.decision.${name}}`, "--history"], {
    repos: FIXTURES,
  });
}
add("adr", "show", ["show", "{fx.decision.cross}", "--history"], { repos: SOURCES });
add("adr", "show", ["--ref", "{commit.mid}", "show", "{decision.accepted}"], { repos: MAIN });
add("adr", "show", ["show", "zzzzzzzz"], { repos: MAIN });
add("adr", "show", ["show", "9999"], { repos: MAIN });
add("adr", "show", ["show"], { repos: ["fixture"] });
add("adr", "search", ["search", "postgresql"], { repos: ALL });
add("adr", "search", ["search", "use", "rest"], { repos: ALL });
add("adr", "search", ["search", "postgresql", "--all"], { repos: MAIN });
add("adr", "search", ["search", "REST", "--all"], { repos: FIXTURES });
add("adr", "search", ["search", "revisit", "traffic"], { repos: ["fixture"] });
add("adr", "search", ["search", "platform", "--source", "{source.name}"], { repos: SOURCES });
add("adr", "search", ["search", "platform", "--source", "{source.name}", "--all"], {
  repos: SOURCES,
});
add("adr", "search", ["search", "nosuchwordanywhere"], { repos: MAIN });
add("adr", "search", ["search"], { repos: ["fixture"] });
add("adr", "for", ["for", "{path.governed}"], { repos: ALL });
add("adr", "for", ["for", "{path.governed}", "{path.other}"], { repos: ALL });
add("adr", "for", ["for", "nosuch/file.ts"], { repos: MAIN });
add("adr", "for", ["for"], { repos: ["fixture"] });
add("adr", "for", ["--ref", "{commit.mid}", "for", "{path.governed}"], { repos: MAIN });

// ---- reads: issues --------------------------------------------------------------------------
add("issues", "list", ["list"], { repos: ALL });
add("issues", "list", ["list", "--all"], { repos: ALL });
add("issues", "list", ["list", "--state", "closed"], { repos: MAIN });
add("issues", "list", ["list", "--state", "open", "--state", "in-progress"], { repos: MAIN });
add("issues", "list", ["list", "--state", "nosuch"], { repos: MAIN });
add("issues", "list", ["list", "--assignee", "alice"], { repos: ["fixture"] });
add("issues", "list", ["list", "--assignee", "alice", "--assignee", "bob"], { repos: ["fixture"] });
add("issues", "list", ["list", "--assignee", "me"], { repos: ["fixture"] });
add("issues", "list", ["list", "--label", "priority:high"], { repos: ["fixture"] });
add("issues", "list", ["list", "--label", "area:api", "--label", "area:ui", "--all"], {
  repos: ["fixture"],
});
add("issues", "list", ["list", "--limit", "3"], { repos: MAIN });
add("issues", "list", ["list", "--limit", "0"], { repos: ["fixture"] });
add("issues", "list", ["list", "--limit", "1001"], { repos: ["fixture"] });
add("issues", "list", ["list", "--since", "{commit.mid}"], { repos: ALL });
add("issues", "list", ["list", "--since", "nosuchrev"], { repos: MAIN });
add("issues", "list", ["list", "--source", "{source.name}"], { repos: SOURCES });
add("issues", "list", ["list", "--source", "{source.name}", "--all"], { repos: SOURCES });
add("issues", "list", ["list", "--source", "nosuch"], { repos: MAIN });
add("issues", "list", ["--ref", "{commit.mid}", "list", "--all"], { repos: ALL });
add("issues", "list", ["--ref", "{commit.initial}", "list"], { repos: FIXTURES });
add("issues", "list", ["--ref", "nosuchref", "list"], { repos: MAIN });
add("issues", "list", ["--root", "docs/issues", "list"], { repos: MAIN });
add("issues", "list", ["--root", "nosuchdir", "list"], { repos: MAIN });
add("issues", "show", ["show", "{issue.open}"], { repos: ALL });
add("issues", "show", ["show", "{issue.open.n}"], { repos: ALL });
add("issues", "show", ["show", "?{issue.open.n}"], { repos: ["fixture"] });
add("issues", "show", ["show", "{issue.parent}"], { repos: ALL });
add("issues", "show", ["show", "{issue.child}", "--history"], { repos: ALL });
add("issues", "show", ["show", "{issue.closed}", "--history", "--commits"], { repos: MAIN });
add("issues", "show", ["show", "{issue.closed}", "--no-comments"], { repos: MAIN });
add("issues", "show", ["show", "{issue.assigned}", "--comments"], { repos: MAIN });
add("issues", "show", ["show", "{issue.blocked}", "--commits"], { repos: MAIN });
add("issues", "show", ["show", "{issue.progress}", "--history"], { repos: MAIN });
add("issues", "show", ["show", "{issue.duplicate}", "--history"], { repos: MAIN });
add("issues", "show", ["show", "{issue.implements}", "--history"], { repos: MAIN });
for (const name of [
  "cycleA",
  "partP",
  "twoParents",
  "broken",
  "dupOfDup",
  "lateImpl",
  "unknownType",
  "leaf",
  "reopened",
  "many",
]) {
  add("issues", "show", ["show", `{fx.issue.${name}}`, "--history"], {
    repos: FIXTURES,
  });
}
add("issues", "show", ["show", "{fx.issue.cross}", "--history"], { repos: SOURCES });
add("issues", "show", ["--ref", "{commit.mid}", "show", "{issue.open}"], { repos: MAIN });
add("issues", "show", ["show", "zzzzzzzz"], { repos: MAIN });
add("issues", "show", ["show", "99999"], { repos: MAIN });
add("issues", "show", ["show"], { repos: ["fixture"] });
add("issues", "search", ["search", "login"], { repos: ALL });
add("issues", "search", ["search", "fix", "login", "--all"], { repos: ALL });
add("issues", "search", ["search", "reproduced", "staging"], { repos: ["fixture"] });
add("issues", "search", ["search", "platform", "--source", "{source.name}"], { repos: SOURCES });
add("issues", "search", ["search", "platform", "--source", "{source.name}", "--all"], {
  repos: SOURCES,
});
add("issues", "search", ["search", "nosuchwordanywhere"], { repos: MAIN });
add("issues", "search", ["search"], { repos: ["fixture"] });
add("issues", "for", ["for", "{path.governed}"], { repos: ALL });
add("issues", "for", ["for", "{path.governed}", "{path.other}", "--all"], { repos: ALL });
add("issues", "for", ["for", "nosuch/file.ts"], { repos: MAIN });
add("issues", "for", ["for"], { repos: ["fixture"] });
add("issues", "for", ["--ref", "{commit.mid}", "for", "{path.governed}"], { repos: MAIN });
add("issues", "ready", ["ready"], { repos: ALL });
add("issues", "ready", ["ready", "--mine"], { repos: MAIN });
add("issues", "ready", ["ready", "--label", "priority:high"], { repos: ["fixture"] });
add("issues", "ready", ["ready", "--label", "type:bug", "--label", "area:api", "--limit", "2"], {
  repos: ["fixture"],
});
add("issues", "ready", ["ready", "--limit", "0"], { repos: ["fixture"] });
add("issues", "ready", ["--ref", "{commit.mid}", "ready"], { repos: MAIN });
add("issues", "work", ["work"], { repos: MAIN });
add("issues", "work", ["work", "{issue.open}"], { repos: MAIN });
add("issues", "work", ["work", "{issue.open.n}"], { repos: ["fixture"] });
add("issues", "work", ["work", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "work", ["work", "--clear"], { repos: ["fixture"] });
add("issues", "work", ["work"], {
  repos: ["fixture"],
  before: [{ tool: "issues", args: ["work", "{issue.open}"] }],
});
add("issues", "work", ["work", "--clear"], {
  repos: ["fixture"],
  before: [{ tool: "issues", args: ["work", "{issue.open}"] }],
});
add("issues", "work", ["work", "{issue.child}"], {
  repos: ["fixture"],
  before: [{ tool: "issues", args: ["work", "{issue.open}"] }],
});

// ---- verify: three modes, three formats ------------------------------------------------------
const FORMATS = [
  [],
  ["--format", "text"],
  ["--format", "json"],
  ["--format", "github"],
  ["--format", "nosuch"],
];
for (const format of FORMATS) {
  both("verify", ["verify", ...format], { repos: ALL });
  both("verify", ["verify", "--base", "{commit.mid}", ...format], { repos: MAIN });
  both("verify", ["verify", "--staged", ...format], { repos: MAIN });
}
both("verify", ["verify", "--base", "{commit.first}"], { repos: ALL });
both("verify", ["verify", "--base", "nosuchref"], { repos: MAIN });
both("verify", ["verify", "--base", "{commit.mid}", "--staged"], { repos: MAIN });
both("verify", ["--ref", "{commit.mid}", "verify"], { repos: ALL });
both("verify", ["--ref", "{commit.initial}", "verify", "--format", "json"], { repos: FIXTURES });
both("verify", ["--ref", "nosuchref", "verify"], { repos: MAIN });
both("verify", ["verify", "--fetch-sources"], { repos: SOURCES });
both("verify", ["verify", "--fetch-sources", "--format", "json"], { repos: SOURCES });
both("verify", ["verify", "--fetch-sources", "--base", "{commit.mid}"], { repos: SOURCES });
both("verify", ["verify", "--fetch-sources"], { repos: ["fixture"] });
both("verify", ["verify"], { repos: EMPTY });
both("verify", ["verify", "--staged"], { repos: EMPTY });
// What is staged when verify --staged runs: a new, complete issue or decision.
add("issues", "verify", ["verify", "--staged"], {
  repos: WRITES,
  before: [
    {
      tool: "issues",
      args: ["new", "Staged one", "--section", "goal=G.", "--section", "done=D.", "--no-commit"],
    },
  ],
});
add("issues", "verify", ["verify", "--staged", "--format", "json"], {
  repos: WRITES,
  before: [{ tool: "issues", args: ["close", "{fx.issue.leaf}", "--no-commit"] }],
});
add("adr", "verify", ["verify", "--staged"], {
  repos: WRITES,
  before: [{ tool: "adr", args: ["accept", "{fx.decision.proposed}", "--no-commit"] }],
});
add("adr", "verify", ["verify", "--staged", "--format", "github"], {
  repos: WRITES,
  before: [{ tool: "adr", args: ["note", "{fx.decision.base}", "A staged note.", "--no-commit"] }],
});

// ---- index, sources, hooks, doctor, mcp -----------------------------------------------------
both("index", ["index"], { repos: [...FIXTURES, "ark"] });
both("index", ["index", "--check"], { repos: [...FIXTURES, "ark"] });
both("index", ["index", "--no-commit"], { repos: [...WRITES, "fixture-shallow"] });
both("index", ["index", "--commit", "-m", "chore: index"], { repos: WRITES });
both("index", ["index", "--check"], {
  repos: WRITES,
  before: [
    { tool: "issues", args: ["comment", "{fx.issue.leaf}", "A new comment.", "--no-commit"] },
  ],
});
both("index", ["index", "-m", "no commit"], { repos: ["fixture"] });
both("index", ["index", "--merge", "--", "a", "b", "c", "7", "index.md", "x", "y", "z"], {
  repos: ["fixture"],
  json: false,
});
both("index", ["index"], { repos: EMPTY });
both("sources", ["sources", "fetch"], { repos: ["fixture", ...SOURCES] });
both("sources", ["sources", "fetch", "{source.name}"], { repos: SOURCES });
both("sources", ["sources", "fetch", "nosuch"], { repos: SOURCES });
both("sources", ["sources"], { repos: ["fixture"] });
both("sources", ["sources", "nosuch"], { repos: ["fixture"] });
for (const manager of ["lefthook", "husky", "pre-commit", "nosuch"]) {
  both("hooks", ["hooks", "print", "--manager", manager], { repos: ["fixture"] });
}
both("hooks", ["hooks", "print"], { repos: ["fixture"] });
both("hooks", ["hooks", "install"], { repos: ["fixture", "fixture-no-config", "empty"] });
both("hooks", ["hooks", "uninstall"], { repos: ["fixture"] });
// Through either name, uninstall removes the one ark registration and 0.12.0's of both tools
// (ARK-41), where 0.12.0's removed its own and left the other's. So the hooks it removes are the
// tool's own, which both sides remove alike.
for (const tool of ["adr", "issues"]) {
  add(tool, "hooks", ["hooks", "uninstall"], {
    repos: ["fixture"],
    before: [{ tool, args: ["hooks", "install"] }],
  });
}
both("hooks", ["hooks", "install"], {
  repos: ["fixture"],
  before: [
    { tool: "adr", args: ["hooks", "install"] },
    { tool: "issues", args: ["hooks", "install"] },
  ],
});
both("hooks", ["hooks", "run", "pre-commit"], {
  repos: ["fixture", "fixture-index-committed", "empty"],
});
both("hooks", ["hooks", "run", "pre-commit"], {
  repos: WRITES,
  before: [
    {
      tool: "issues",
      args: ["new", "Staged one", "--section", "goal=G.", "--section", "done=D.", "--no-commit"],
    },
  ],
});
both("hooks", ["hooks", "run", "pre-push"], { repos: ["fixture"] });
both("hooks", ["hooks", "run", "nosuch"], { repos: ["fixture"] });
both("hooks", ["hooks", "run"], { repos: ["fixture"] });
both("hooks", ["hooks", "trailers", "README.md"], { repos: ["fixture"] });
both("hooks", ["hooks", "trailers", "nosuchfile"], { repos: ["fixture"] });
both("hooks", ["hooks"], { repos: ["fixture"] });
both("hooks", ["hooks", "nosuch"], { repos: ["fixture"] });
both("doctor", ["doctor"], { repos: [...MAIN, "empty", "fixture-no-config"] });
both("doctor", ["doctor", "--fix-clone"], { repos: ["fixture", "empty"] });
both("doctor", ["doctor"], {
  repos: ["fixture"],
  before: [
    { tool: "adr", args: ["init", "--setup", "--no-commit"] },
    { tool: "issues", args: ["init", "--setup", "--no-commit"] },
  ],
});
both("doctor", ["doctor", "--fix-clone"], {
  repos: ["fixture"],
  before: [
    { tool: "adr", args: ["init", "--setup"] },
    { tool: "issues", args: ["init", "--setup"] },
  ],
});
both("mcp", ["mcp"], { repos: ["fixture", "empty"], json: false });

// ---- init -----------------------------------------------------------------------------------
for (const tool of ["adr", "issues"]) {
  const t = tool === "adr" ? "nygard" : "task";
  add(tool, "init", ["init"], { repos: [...EMPTY, "fixture"] });
  add(tool, "init", ["init", "--commit"], { repos: EMPTY });
  add(tool, "init", ["init", "--no-commit"], { repos: EMPTY });
  add(tool, "init", ["init", "--commit", "-m", "chore: set up"], { repos: ["empty"] });
  add(tool, "init", ["init", "--template", t], { repos: ["empty"] });
  add(tool, "init", ["init", "--template", "nosuch"], { repos: ["empty"] });
  add(tool, "init", ["init", "--skill"], { repos: ["empty"] });
  add(tool, "init", ["init", "--skill", "--skill-dir", "custom/skills"], { repos: ["empty"] });
  add(tool, "init", ["init", "--skill-dir", "custom/skills"], { repos: ["empty"] });
  add(tool, "init", ["init", "--root", "tracking/log"], { repos: ["empty"] });
  add(tool, "init", ["--root", "tracking/log", "init"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup"], { repos: [...EMPTY, "fixture"] });
  add(tool, "init", ["init", "--setup", "--commit"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--prepare"], { repos: ["empty"] });
  add(tool, "init", ["init", "--prepare"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--no-mcp"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--mcp", "--no-hooks"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--hooks", "--no-gitattributes"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--gitattributes"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--harness", "claude"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--harness", "kiro", "--harness", "claude"], {
    repos: ["empty"],
  });
  add(tool, "init", ["init", "--setup", "--harness", "nosuch"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--force", "nosuchpiece"], { repos: ["empty"] });
  add(tool, "init", ["init", "--setup", "--force", "mcp"], {
    repos: ["fixture"],
    before: [{ tool, args: ["init", "--setup", "--no-commit"] }],
  });
  add(tool, "init", ["init", "--setup"], {
    repos: ["fixture"],
    before: [{ tool, args: ["init", "--setup", "--no-commit"] }],
  });
  add(tool, "init", ["init", "--setup", "--skill", "--prepare", "--commit"], { repos: ["empty"] });
}
add(
  "issues",
  "init",
  ["init", "--template", "bug", "--template", "feature", "--template", "task"],
  { repos: ["empty"] },
);
add("issues", "init", ["init", "--template", "bug"], { repos: ["empty"] });

// ---- writes: adr ----------------------------------------------------------------------------
const ADR_NEW = [
  "--section",
  "context=Because.",
  "--section",
  "decision=We do it.",
  "--section",
  "scope=Everything.",
  "--section",
  "consequences=Some.",
];
add("adr", "new", ["new", "Use Rust", ...ADR_NEW], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--no-commit"], { repos: WRITES });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--commit", "-m", "docs: propose rust"], {
  repos: ["fixture"],
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "-m", "docs: propose rust"], {
  repos: ["fixture"],
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--template", "nygard"], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--template", "nosuch"], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--supersedes", "{fx.decision.base}"], {
  repos: WRITES,
});
add(
  "adr",
  "new",
  [
    "new",
    "Use Rust",
    ...ADR_NEW,
    "--supersedes",
    "{fx.decision.base}",
    "--supersedes",
    "{fx.decision.v3}",
  ],
  { repos: ["fixture"] },
);
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--supersedes", "zzzzzzzz"], {
  repos: ["fixture"],
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--supersedes", "{fx.decision.proposed}"], {
  repos: ["fixture"],
});
add("adr", "new", ["new", "Use Rust"], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", "--section", "context=Because."], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", "--section", "nosuch=Because."], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", "--section", "novalue"], { repos: ["fixture"] });
add("adr", "new", ["new"], { repos: ["fixture"] });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: "true" },
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--no-edit"], {
  repos: ["fixture"],
  env: { EDITOR: "true" },
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW], { repos: ["fixture"], env: AGENT });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW], { repos: ["empty"] });
add("adr", "accept", ["accept", "{fx.decision.proposed}"], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--no-commit"], { repos: WRITES });
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--commit", "-m", "docs: accept redis"], {
  repos: ["fixture"],
});
add("adr", "accept", ["accept", "{fx.decision.proposed}"], { repos: ["fixture"], env: AGENT });
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--copy-scope"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--no-copy-scope"], {
  repos: ["fixture"],
});
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--copy-scope", "--no-copy-scope"], {
  repos: ["fixture"],
});
add("adr", "accept", ["accept", "zzzzzzzz"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.rejected}"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.withdrawn}"], { repos: ["fixture"] });
add("adr", "accept", ["accept"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.proposed}", "-m", "docs: accept"], {
  repos: ["fixture"],
});
add("adr", "reject", ["reject", "{fx.decision.proposed}", "--reason", "Too costly."], {
  repos: [...WRITES, "fixture-no-config"],
});
add(
  "adr",
  "reject",
  ["reject", "{fx.decision.proposed}", "--reason", "Too costly.", "--no-commit"],
  { repos: WRITES },
);
add(
  "adr",
  "reject",
  ["reject", "{fx.decision.proposed}", "--reason", "Too costly.", "-m", "docs: reject"],
  { repos: ["fixture"] },
);
add("adr", "reject", ["reject", "{fx.decision.proposed}"], { repos: ["fixture"] });
add("adr", "reject", ["reject", "{fx.decision.proposed}", "--reason", ""], { repos: ["fixture"] });
add("adr", "reject", ["reject", "{fx.decision.proposed}", "--reason", "   "], {
  repos: ["fixture"],
});
add("adr", "reject", ["reject", "{fx.decision.base}", "--reason", "Too late."], {
  repos: ["fixture"],
});
add("adr", "reject", ["reject", "zzzzzzzz", "--reason", "No."], { repos: ["fixture"] });
add("adr", "withdraw", ["withdraw", "{fx.decision.proposed}"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("adr", "withdraw", ["withdraw", "{fx.decision.proposed}", "--reason", "Not now."], {
  repos: WRITES,
});
add(
  "adr",
  "withdraw",
  ["withdraw", "{fx.decision.proposed}", "--reason", "Not now.", "--no-commit"],
  { repos: ["fixture"] },
);
add("adr", "withdraw", ["withdraw", "{fx.decision.proposed}", "-m", "docs: withdraw"], {
  repos: ["fixture"],
});
add("adr", "withdraw", ["withdraw", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "withdraw", ["withdraw", "zzzzzzzz"], { repos: ["fixture"] });
add(
  "adr",
  "deprecate",
  ["deprecate", "{fx.decision.base}", "--reason", "Superseded in practice."],
  { repos: [...WRITES, "fixture-no-config"] },
);
add(
  "adr",
  "deprecate",
  ["deprecate", "{fx.decision.base}", "--reason", "Superseded in practice.", "--no-commit"],
  { repos: WRITES },
);
add(
  "adr",
  "deprecate",
  ["deprecate", "{fx.decision.base}", "--reason", "Old.", "-m", "docs: deprecate"],
  { repos: ["fixture"] },
);
add("adr", "deprecate", ["deprecate", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "deprecate", ["deprecate", "{fx.decision.proposed}", "--reason", "Old."], {
  repos: ["fixture"],
});
add("adr", "deprecate", ["deprecate", "{fx.decision.rejected}", "--reason", "Old."], {
  repos: ["fixture"],
});
add("adr", "deprecate", ["deprecate", "{fx.decision.deprecated}", "--reason", "Old."], {
  repos: ["fixture"],
});
add("adr", "deprecate", ["deprecate", "zzzzzzzz", "--reason", "Old."], { repos: ["fixture"] });
add("adr", "supersede", ["supersede", "{fx.decision.base}", "--by", "{fx.decision.cross}"], {
  repos: [...WRITES, "fixture-no-config"],
});
add(
  "adr",
  "supersede",
  ["supersede", "{fx.decision.base}", "--by", "{fx.decision.cross}", "--reason", "Replaced."],
  { repos: WRITES },
);
add(
  "adr",
  "supersede",
  ["supersede", "{fx.decision.base}", "--by", "{fx.decision.cross}", "--no-commit"],
  { repos: WRITES },
);
add(
  "adr",
  "supersede",
  ["supersede", "{fx.decision.base}", "--by", "{fx.decision.cross}", "-m", "docs: supersede"],
  { repos: ["fixture"] },
);
add("adr", "supersede", ["supersede", "{fx.decision.deprecated}", "--by", "{fx.decision.cross}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.base}", "--by", "{fx.decision.proposed}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.base}", "--by", "{fx.decision.base}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.base}", "--by", "{fx.decision.v1}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.v1}", "--by", "{fx.decision.cross}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.proposed}", "--by", "{fx.decision.cross}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "supersede", ["supersede", "{fx.decision.base}", "--by", "zzzzzzzz"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "zzzzzzzz", "--by", "{fx.decision.cross}"], {
  repos: ["fixture"],
});
add("adr", "note", ["note", "{fx.decision.base}", "A clarification."], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("adr", "note", ["note", "{fx.decision.proposed}", "A clarification."], { repos: WRITES });
add("adr", "note", ["note", "{fx.decision.rejected}", "Still true."], { repos: ["fixture"] });
add("adr", "note", ["note", "{fx.decision.base}", "A clarification.", "--no-commit"], {
  repos: WRITES,
});
add("adr", "note", ["note", "{fx.decision.base}", "A clarification.", "-m", "docs: note"], {
  repos: ["fixture"],
});
add("adr", "note", ["note", "{fx.decision.base}", "A clarification."], {
  repos: ["fixture"],
  env: AGENT,
});
add("adr", "note", ["note", "{fx.decision.base}", ""], { repos: ["fixture"] });
add("adr", "note", ["note", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "note", ["note", "zzzzzzzz", "A clarification."], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.base}", "{fx.decision.cross}"], {
  repos: [...WRITES, "fixture-no-config"],
});
for (const rel of ["relates-to", "refines", "depends-on", "supersedes", "nosuch"]) {
  add("adr", "link", ["link", "{fx.decision.base}", "{fx.decision.cross}", "--rel", rel], {
    repos: ["fixture"],
  });
}
add(
  "adr",
  "link",
  ["link", "{fx.decision.base}", "{fx.decision.cross}", "--rel", "refines", "--no-commit"],
  { repos: WRITES },
);
add("adr", "link", ["link", "{fx.decision.base}", "{fx.decision.cross}", "-m", "docs: link"], {
  repos: ["fixture"],
});
add("adr", "link", ["link", "{fx.decision.base}", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.base}", "zzzzzzzz"], { repos: ["fixture"] });
add("adr", "link", ["link", "zzzzzzzz", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.base}", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.base}", "nosuch:abcd1234"], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.base}", "{source.name}:{source.decision}"], {
  repos: SOURCES,
});
add("adr", "link", ["link", "{fx.decision.base}", "{source.name}:zzzzzzzz"], { repos: SOURCES });
add("adr", "link", ["link", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "link", ["link", "{fx.decision.rejected}", "{fx.decision.base}"], {
  repos: ["fixture"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**", "--set", "scripts/*.sh"], {
  repos: ["fixture"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--add", "lib/**"], { repos: WRITES });
add("adr", "scope", ["scope", "{fx.decision.base}", "--remove", "src/**"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.base}", "--add", "lib/**", "--remove", "src/**"], {
  repos: ["fixture"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--clear"], { repos: WRITES });
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**", "--no-commit"], {
  repos: WRITES,
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**", "-m", "docs: scope"], {
  repos: ["fixture"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "nomatch/**"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "["], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.proposed}", "--set", "lib/**"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.rejected}", "--set", "lib/**"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**", "--clear"], {
  repos: ["fixture"],
});
add("adr", "scope", ["scope", "{fx.decision.base}"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "zzzzzzzz", "--clear"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**"], {
  repos: ["fixture"],
  env: AGENT,
});
add("adr", "scope", ["scope", "--follow-renames"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "{fx.decision.base}", "--follow-renames"], { repos: ["fixture"] });
add("adr", "scope", ["scope", "--follow-renames"], {
  repos: ["fixture"],
  before: [
    { tool: "adr", args: ["scope", "{fx.decision.base}", "--set", "lib/index.ts", "--no-commit"] },
  ],
});

// ---- writes: issues -------------------------------------------------------------------------
const TASK = ["--section", "goal=Do it.", "--section", "done=It is done."];
add("issues", "new", ["new", "Ship it", ...TASK], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("issues", "new", ["new", "Ship it", ...TASK, "--no-commit"], { repos: WRITES });
add("issues", "new", ["new", "Ship it", ...TASK, "--commit", "-m", "docs: open ship it"], {
  repos: ["fixture"],
});
add("issues", "new", ["new", "Ship it", ...TASK, "-m", "docs: open ship it"], {
  repos: ["fixture"],
});
add("issues", "new", ["new", "Ship it", ...TASK], { repos: ["fixture"], env: AGENT });
add("issues", "new", ["new", "Ship it", ...TASK, "--parent", "{fx.issue.root}"], { repos: WRITES });
add("issues", "new", ["new", "Ship it", ...TASK, "--parent", "{fx.issue.root.n}"], {
  repos: ["fixture"],
});
add(
  "issues",
  "new",
  [
    "new",
    "Ship it",
    ...TASK,
    "--parent",
    "{fx.issue.c1}",
    "--depends-on",
    "{fx.issue.leaf}",
    "--depends-on",
    "{fx.issue.c2}",
  ],
  { repos: ["fixture"] },
);
add("issues", "new", ["new", "Ship it", ...TASK, "--parent", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", ...TASK, "--depends-on", "zzzzzzzz"], {
  repos: ["fixture"],
});
add("issues", "new", ["new", "Ship it", ...TASK, "--depends-on", "{fx.issue.done}"], {
  repos: ["fixture"],
});
add("issues", "new", ["new", "Ship it", ...TASK, "--parent", "{fx.issue.done}"], {
  repos: ["fixture"],
});
add(
  "issues",
  "new",
  ["new", "Ship it", ...TASK, "--label", "priority:low", "--label", "area:docs"],
  { repos: WRITES },
);
add(
  "issues",
  "new",
  ["new", "Ship it", ...TASK, "--label", "priority:low", "--label", "priority:high"],
  { repos: ["fixture"] },
);
add("issues", "new", ["new", "Ship it", ...TASK, "--template", "task"], { repos: ["fixture"] });
add(
  "issues",
  "new",
  [
    "new",
    "Crash",
    "--template",
    "bug",
    "--section",
    "summary=S.",
    "--section",
    "reproduce=R.",
    "--section",
    "expected=E.",
    "--section",
    "actual=A.",
    "--section",
    "done=D.",
  ],
  { repos: ["fixture"] },
);
add(
  "issues",
  "new",
  [
    "new",
    "Idea",
    "--template",
    "feature",
    "--section",
    "problem=P.",
    "--section",
    "proposal=Q.",
    "--section",
    "done=D.",
  ],
  { repos: ["fixture"] },
);
add(
  "issues",
  "new",
  [
    "new",
    "Idea",
    "--template",
    "feature",
    "--section",
    "problem=P.",
    "--section",
    "proposal=Q.",
    "--section",
    "alternatives=A.",
    "--section",
    "done=D.",
  ],
  { repos: ["fixture"] },
);
add("issues", "new", ["new", "Ship it", ...TASK, "--template", "nosuch"], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", ...TASK, "--section", "notes=Some notes."], {
  repos: ["fixture"],
});
add("issues", "new", ["new", "Ship it", ...TASK, "--section", "notes="], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it"], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", "--section", "goal=Do it."], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", "--section", "nosuch=x", ...TASK], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", "--section", "novalue"], { repos: ["fixture"] });
add("issues", "new", ["new", ""], { repos: ["fixture"] });
add("issues", "new", ["new"], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", ...TASK, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: "true" },
});
add("issues", "new", ["new", "Ship it", ...TASK, "--no-edit"], {
  repos: ["fixture"],
  env: { EDITOR: "true" },
});
add("issues", "new", ["new", "Ship it", ...TASK], { repos: ["empty"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--title", "Fix the signup"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--section", "goal=A different goal."], {
  repos: WRITES,
});
add(
  "issues",
  "edit",
  [
    "edit",
    "{fx.issue.leaf}",
    "--title",
    "Fix the signup",
    "--section",
    "done=Different.",
    "--no-commit",
  ],
  { repos: WRITES },
);
add(
  "issues",
  "edit",
  ["edit", "{fx.issue.leaf}", "--title", "Fix the signup", "-m", "docs: edit"],
  { repos: ["fixture"] },
);
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--section", "notes=Added notes."], {
  repos: ["fixture"],
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--section", "goal="], { repos: ["fixture"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--section", "notes="], { repos: ["fixture"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--title", ""], { repos: ["fixture"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--title", "Fix the login"], {
  repos: ["fixture"],
});
add("issues", "edit", ["edit", "{fx.issue.done}", "--title", "Update the brand"], {
  repos: ["fixture"],
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--section", "nosuch=x"], { repos: ["fixture"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--title", "Fix the signup"], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: "true" },
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--no-edit"], { repos: ["fixture"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "edit", ["edit", "zzzzzzzz", "--title", "x"], { repos: ["fixture"] });
add("issues", "edit", ["edit"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.c1}"], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("issues", "start", ["start", "{fx.issue.c1.n}"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.c1}", "--no-commit"], { repos: WRITES });
add("issues", "start", ["start", "{fx.issue.c1}", "-m", "docs: start"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.c2}"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.c1}"], { repos: ["fixture"], env: AGENT });
add("issues", "start", ["start", "{fx.issue.progress}"], { repos: ["fixture"] });
add("issues", "start", ["start", "{fx.issue.done}"], { repos: ["fixture"] });
add("issues", "start", ["start", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "start", ["start"], { repos: ["fixture"] });
add("issues", "stop", ["stop", "{fx.issue.progress}"], { repos: [...WRITES, "fixture-no-config"] });
add("issues", "stop", ["stop", "{fx.issue.progress}", "--reason", "Waiting for review."], {
  repos: WRITES,
});
add("issues", "stop", ["stop", "{fx.issue.progress}", "--no-commit"], { repos: WRITES });
add("issues", "stop", ["stop", "{fx.issue.progress}", "-m", "docs: stop"], { repos: ["fixture"] });
add("issues", "stop", ["stop", "{fx.issue.progress}"], { repos: ["fixture"], env: AGENT });
add("issues", "stop", ["stop", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "stop", ["stop", "{fx.issue.done}"], { repos: ["fixture"] });
add("issues", "stop", ["stop", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "close", ["close", "{fx.issue.c1}"], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("issues", "close", ["close", "{fx.issue.c1.n}", "--reason", "Done in a pull request."], {
  repos: ["fixture"],
});
add("issues", "close", ["close", "{fx.issue.c1}", "--no-commit"], { repos: WRITES });
add("issues", "close", ["close", "{fx.issue.c1}", "-m", "docs: close"], { repos: ["fixture"] });
add("issues", "close", ["close", "{fx.issue.c1}", "--resolution", "done"], { repos: ["fixture"] });
add(
  "issues",
  "close",
  ["close", "{fx.issue.c1}", "--resolution", "wontfix", "--reason", "Out of scope."],
  { repos: WRITES },
);
add(
  "issues",
  "close",
  ["close", "{fx.issue.c1}", "--resolution", "obsolete", "--reason", "Gone."],
  { repos: ["fixture"] },
);
add(
  "issues",
  "close",
  [
    "close",
    "{fx.issue.c1}",
    "--resolution",
    "duplicate",
    "--duplicate-of",
    "{fx.issue.leaf}",
    "--reason",
    "Same.",
  ],
  { repos: WRITES },
);
add("issues", "close", ["close", "{fx.issue.c1}", "--resolution", "wontfix"], {
  repos: ["fixture"],
});
add("issues", "close", ["close", "{fx.issue.c1}", "--resolution", "obsolete"], {
  repos: ["fixture"],
});
add(
  "issues",
  "close",
  ["close", "{fx.issue.c1}", "--resolution", "duplicate", "--reason", "Same."],
  { repos: ["fixture"] },
);
add(
  "issues",
  "close",
  ["close", "{fx.issue.c1}", "--resolution", "duplicate", "--duplicate-of", "{fx.issue.leaf}"],
  { repos: ["fixture"] },
);
add(
  "issues",
  "close",
  [
    "close",
    "{fx.issue.c1}",
    "--resolution",
    "duplicate",
    "--duplicate-of",
    "{fx.issue.dup}",
    "--reason",
    "Same.",
  ],
  { repos: ["fixture"] },
);
add(
  "issues",
  "close",
  [
    "close",
    "{fx.issue.c1}",
    "--resolution",
    "duplicate",
    "--duplicate-of",
    "{fx.issue.c1}",
    "--reason",
    "Same.",
  ],
  { repos: ["fixture"] },
);
add(
  "issues",
  "close",
  [
    "close",
    "{fx.issue.c1}",
    "--resolution",
    "duplicate",
    "--duplicate-of",
    "zzzzzzzz",
    "--reason",
    "Same.",
  ],
  { repos: ["fixture"] },
);
add("issues", "close", ["close", "{fx.issue.c1}", "--duplicate-of", "{fx.issue.leaf}"], {
  repos: ["fixture"],
});
add("issues", "close", ["close", "{fx.issue.c1}", "--resolution", "nosuch"], {
  repos: ["fixture"],
});
add("issues", "close", ["close", "{fx.issue.root}"], { repos: ["fixture"] });
add("issues", "close", ["close", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "close", ["close", "{fx.issue.c1}"], { repos: ["fixture"], env: AGENT });
add("issues", "close", ["close", "{fx.issue.c1}", "--reason", "Finished."], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "close", ["close", "{fx.issue.done}"], { repos: ["fixture"] });
add("issues", "close", ["close", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "close", ["close"], { repos: ["fixture"] });
add("issues", "reopen", ["reopen", "{fx.issue.done}", "--reason", "It broke again."], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add(
  "issues",
  "reopen",
  ["reopen", "{fx.issue.done}", "--reason", "It broke again.", "--no-commit"],
  { repos: WRITES },
);
add(
  "issues",
  "reopen",
  ["reopen", "{fx.issue.done}", "--reason", "It broke again.", "-m", "docs: reopen"],
  { repos: ["fixture"] },
);
add("issues", "reopen", ["reopen", "{fx.issue.done}"], { repos: ["fixture"] });
add("issues", "reopen", ["reopen", "{fx.issue.done}", "--reason", ""], { repos: ["fixture"] });
add("issues", "reopen", ["reopen", "{fx.issue.dup}", "--reason", "Not a duplicate."], {
  repos: ["fixture"],
});
add("issues", "reopen", ["reopen", "{fx.issue.leaf}", "--reason", "Already open."], {
  repos: ["fixture"],
});
add("issues", "reopen", ["reopen", "{fx.issue.done}", "--reason", "It broke again."], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "reopen", ["reopen", "zzzzzzzz", "--reason", "x"], { repos: ["fixture"] });
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "carol"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("issues", "assign", ["assign", "{fx.issue.leaf}", "--add", "carol"], { repos: WRITES });
add("issues", "assign", ["assign", "{fx.issue.leaf}", "--remove", "alice"], { repos: WRITES });
add(
  "issues",
  "assign",
  ["assign", "{fx.issue.leaf}", "--add", "carol", "--remove", "alice", "--no-commit"],
  { repos: ["fixture"] },
);
add("issues", "assign", ["assign", "{fx.issue.leaf}", "--clear"], { repos: WRITES });
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "me"], { repos: ["fixture"] });
add("issues", "assign", ["assign", "{fx.issue.c1}", "--add", "me"], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "carol", "--set", "dave"], {
  repos: ["fixture"],
});
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "carol", "-m", "docs: assign"], {
  repos: ["fixture"],
});
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "carol", "--clear"], {
  repos: ["fixture"],
});
add("issues", "assign", ["assign", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "assign", ["assign", "{fx.issue.done}", "--set", "carol"], { repos: ["fixture"] });
add("issues", "assign", ["assign", "zzzzzzzz", "--set", "carol"], { repos: ["fixture"] });
add("issues", "label", ["label", "{fx.issue.c1}", "--set", "area:api"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("issues", "label", ["label", "{fx.issue.leaf}", "--add", "area:api"], { repos: WRITES });
add("issues", "label", ["label", "{fx.issue.leaf}", "--remove", "priority:high"], {
  repos: WRITES,
});
add(
  "issues",
  "label",
  ["label", "{fx.issue.leaf}", "--add", "area:api", "--remove", "priority:high", "--no-commit"],
  { repos: ["fixture"] },
);
add("issues", "label", ["label", "{fx.issue.leaf}", "--clear"], { repos: WRITES });
add("issues", "label", ["label", "{fx.issue.leaf}", "--add", "priority:low"], {
  repos: ["fixture"],
});
add(
  "issues",
  "label",
  ["label", "{fx.issue.leaf}", "--set", "priority:low", "--set", "priority:high"],
  { repos: ["fixture"] },
);
add("issues", "label", ["label", "{fx.issue.leaf}", "--set", "Bad Label"], { repos: ["fixture"] });
add("issues", "label", ["label", "{fx.issue.c1}", "--set", "area:api", "-m", "docs: label"], {
  repos: ["fixture"],
});
add("issues", "label", ["label", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "label", ["label", "zzzzzzzz", "--set", "area:api"], { repos: ["fixture"] });
add("issues", "comment", ["comment", "{fx.issue.leaf}", "Looking into it."], {
  repos: [...WRITES, "fixture-no-config", "fixture-shallow"],
});
add("issues", "comment", ["comment", "{fx.issue.done}", "Closed but still talking."], {
  repos: WRITES,
});
add("issues", "comment", ["comment", "{fx.issue.leaf}", "Looking into it.", "--no-commit"], {
  repos: WRITES,
});
add(
  "issues",
  "comment",
  ["comment", "{fx.issue.leaf}", "Looking into it.", "-m", "docs: comment"],
  { repos: ["fixture"] },
);
add("issues", "comment", ["comment", "{fx.issue.leaf.n}", "Looking into it."], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "comment", ["comment", "{fx.issue.leaf}", ""], { repos: ["fixture"] });
add("issues", "comment", ["comment", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "comment", ["comment", "zzzzzzzz", "Hello."], { repos: ["fixture"] });
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}"], {
  repos: [...WRITES, "fixture-no-config"],
});
for (const rel of ["depends-on", "part-of", "relates-to"]) {
  add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--rel", rel], {
    repos: WRITES,
  });
}
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.decision.base}", "--rel", "implements"], {
  repos: WRITES,
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.decision.proposed}", "--rel", "implements"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--rel", "implements"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.decision.base}", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--rel", "nosuch"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--no-commit"], {
  repos: WRITES,
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "-m", "docs: link"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.c2}", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.root}", "{fx.issue.c1}", "--rel", "part-of"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--rel", "part-of"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "zzzzzzzz", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "zzzzzzzz", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "link", ["link", "{fx.issue.c1}", "nosuch:abcd1234"], { repos: ["fixture"] });
add("issues", "link", ["link", "{fx.issue.c1}", "{source.name}:{source.issue}"], {
  repos: SOURCES,
});
add("issues", "link", ["link", "{fx.issue.c1}", "{source.name}:zzzzzzzz"], { repos: SOURCES });
add(
  "issues",
  "link",
  ["link", "{fx.issue.c1}", "{source.name}:{source.decision}", "--rel", "implements"],
  { repos: SOURCES },
);
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}"], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "link", ["link", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.c2}", "{fx.issue.c1}"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("issues", "unlink", ["unlink", "{fx.issue.c2}", "{fx.issue.c1}", "--rel", "depends-on"], {
  repos: WRITES,
});
add("issues", "unlink", ["unlink", "{fx.issue.c2}", "{fx.issue.root}", "--rel", "part-of"], {
  repos: WRITES,
});
add(
  "issues",
  "unlink",
  ["unlink", "{fx.issue.leaf}", "{fx.decision.base}", "--rel", "implements"],
  { repos: ["fixture"] },
);
add("issues", "unlink", ["unlink", "{fx.issue.leaf}", "{fx.issue.c1}", "--no-commit"], {
  repos: WRITES,
});
add("issues", "unlink", ["unlink", "{fx.issue.leaf}", "{fx.issue.c1}", "-m", "docs: unlink"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.broken}", "zzzzzzzz"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.broken}", "zzzzzzzz", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.broken}", "nosuch:abcd1234"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.cycleB}", "{fx.issue.cycleA}"], {
  repos: ["fixture"],
});
add(
  "issues",
  "unlink",
  ["unlink", "{fx.issue.twoParents}", "{fx.issue.leaf}", "--rel", "part-of"],
  { repos: ["fixture"] },
);
add("issues", "unlink", ["unlink", "{fx.issue.c1}", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.c1}", "{fx.issue.leaf}", "--rel", "nosuch"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.c1}", "{fx.issue.root}"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.c1}", "{fx.issue.root}", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "zzzzzzzz", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**", "--set", "scripts/*.sh"], {
  repos: ["fixture"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--add", "lib/**"], { repos: WRITES });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--remove", "src/**"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--add", "lib/**", "--remove", "src/**"], {
  repos: ["fixture"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--clear"], { repos: WRITES });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**", "--no-commit"], {
  repos: WRITES,
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**", "-m", "docs: scope"], {
  repos: ["fixture"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "nomatch/**"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.c1}", "--set", "nomatch/**"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "["], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.done}", "--set", "lib/**"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**", "--clear"], {
  repos: ["fixture"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "zzzzzzzz", "--clear"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**"], {
  repos: ["fixture"],
  env: AGENT,
});
add("issues", "scope", ["scope", "--follow-renames"], { repos: ["fixture"] });
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--follow-renames"], { repos: ["fixture"] });

// ---- an explicit --commit, where the log's own policy would commit anyway --------------------
add("adr", "reject", ["reject", "{fx.decision.proposed}", "--reason", "Too costly.", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("adr", "withdraw", ["withdraw", "{fx.decision.proposed}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("adr", "deprecate", ["deprecate", "{fx.decision.base}", "--reason", "Old.", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add(
  "adr",
  "supersede",
  ["supersede", "{fx.decision.base}", "--by", "{fx.decision.cross}", "--commit"],
  { repos: ["fixture", "fixture-no-config"] },
);
add("adr", "note", ["note", "{fx.decision.base}", "A clarification.", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("adr", "link", ["link", "{fx.decision.base}", "{fx.decision.cross}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("adr", "scope", ["scope", "{fx.decision.base}", "--set", "lib/**", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("adr", "accept", ["accept", "{fx.decision.proposed}", "--commit"], {
  repos: ["fixture-no-config"],
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--commit"], { repos: ["fixture-no-config"] });
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--title", "Fix the signup", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "start", ["start", "{fx.issue.c1}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "stop", ["stop", "{fx.issue.progress}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "close", ["close", "{fx.issue.c1}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "reopen", ["reopen", "{fx.issue.done}", "--reason", "It broke again.", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "assign", ["assign", "{fx.issue.c1}", "--set", "carol", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "label", ["label", "{fx.issue.c1}", "--set", "area:api", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "comment", ["comment", "{fx.issue.leaf}", "Looking into it.", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.issue.leaf}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "unlink", ["unlink", "{fx.issue.c2}", "{fx.issue.c1}", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", "lib/**", "--commit"], {
  repos: ["fixture", "fixture-no-config"],
});

// ---- steps: what happens across several commands -------------------------------------------
/** A case of several steps, each run by the build under test; `args` are the main step's, for lists. */
const scenario = (tool, command, args, steps, o = {}) =>
  add(tool, command, args, { steps, json: false, ...o });
const T = (tool, ...args) => ({ tool, args });
const GIT = (...args) => ({ tool: "git", args });
// The hooks that `hooks install` writes run ark's checks over every log the repository has (ARK-38,
// ARK-41); adr's and issues' own ran one log's. The fixture's issues log has findings of every kind
// on purpose, which would stop a decision's commit in the candidate only. So a scenario that commits
// through the hooks keeps the tool's own log alone, and the two sides check what they checked.
const ALONE = (tool) => [
  GIT("rm", "-rq", tool === "adr" ? "docs/issues" : "docs/adr"),
  GIT("commit", "-q", "-m", "chore: keep one log"),
];
// The branches write one log, so that `hooks install`, which is ark's for every log, writes the
// one merge driver that 0.12.0's wrote (see ALONE). The post-merge hook runs `ark list`, which
// prints records in a form of its own (ark-package/4.3), so it is taken out: the merge driver is
// what these scenarios compare.
const BRANCHES = (tool, make) => [
  ...ALONE(tool),
  T(tool, "init", "--setup", "--commit"),
  T(tool, "hooks", "install"),
  { remove: ".git/hooks/post-merge" },
  GIT("checkout", "-q", "-b", "a"),
  make("Branch A"),
  GIT("checkout", "-q", "main"),
  GIT("checkout", "-q", "-b", "b"),
  make("Branch B"),
];
const issueOf = (title) => T("issues", "new", title, ...TASK);
const decisionOf = (title) => T("adr", "new", title, ...ADR_NEW);
// The merge driver of the index: two branches that each write index.md, merged and rebased.
for (const [tool, make] of [
  ["issues", issueOf],
  ["adr", decisionOf],
]) {
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [...BRANCHES(tool, make), GIT("merge", "a", "-m", "merge a")],
    { repos: ["fixture-index-committed"] },
  );
  scenario(tool, "hooks", ["hooks", "install"], [...BRANCHES(tool, make), GIT("rebase", "a")], {
    repos: ["fixture-index-committed"],
  });
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [
      GIT("checkout", "-q", "-b", "a"),
      make("Branch A"),
      GIT("checkout", "-q", "main"),
      GIT("checkout", "-q", "-b", "b"),
      make("Branch B"),
      GIT("merge", "a", "-m", "merge a"),
    ],
    { repos: ["fixture-index-committed"] },
  );
}
// An index that is out of date: --check says so, and --commit writes and commits a fresh one.
for (const [tool, path] of [
  ["issues", "docs/issues/index.md"],
  ["adr", "docs/adr/index.md"],
]) {
  scenario(
    tool,
    "index",
    ["index", "--commit"],
    [
      { write: path, text: "# a stale index\n" },
      T(tool, "index", "--check"),
      T(tool, "index", "--commit"),
    ],
    { repos: ["fixture-index-committed"] },
  );
  scenario(
    tool,
    "index",
    ["index", "--no-commit"],
    [{ write: path, text: "# a stale index\n" }, T(tool, "index", "--no-commit")],
    { repos: ["fixture-index-committed"] },
  );
  scenario(
    tool,
    "index",
    ["index", "--check"],
    [{ write: path, text: "# a stale index\n" }, T(tool, "index", "--check")],
    { repos: ["fixture-index-committed"] },
  );
}
// A commit that a hook rejects, and what the message says about going on.
const BAD_ISSUE_EVENT = [
  "envelope: ledger/v1",
  "kind: issue",
  "schema: issue/v1",
  "id: 01M5HHPQ50Q2M8K4X9ZTH6C9FA",
  "subject: {fx.issue.leaf}",
  "type: closed",
  "at: 2026-03-02T00:00:00Z",
  "actor:",
  "  kind: human",
  "  name: Hand Writer",
  "  email: hand@example.com",
  "  agent: null",
  "  on_behalf_of: null",
  "data:",
  "  resolution: wontfix",
  "",
].join("\n");
const BAD_DECISION_EVENT = BAD_ISSUE_EVENT.replace("kind: issue", "kind: decision")
  .replace("schema: issue/v1", "schema: decision/v1")
  .replace("{fx.issue.leaf}", "{fx.decision.rejected}")
  .replace("type: closed", "type: accepted")
  .replace(
    "resolution: wontfix",
    "body_sha256: 0000000000000000000000000000000000000000000000000000000000000000",
  );
for (const [tool, root, subject, event] of [
  ["issues", "docs/issues", "{fx.issue.leaf}", BAD_ISSUE_EVENT],
  ["adr", "docs/adr", "{fx.decision.rejected}", BAD_DECISION_EVENT],
]) {
  const path = `${root}/events/${subject}/20260302T000000Z-fa9a-${tool === "adr" ? "accepted" : "closed"}.yaml`;
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [
      ...ALONE(tool),
      T(tool, "hooks", "install"),
      { write: path, text: event },
      GIT("add", "-A"),
      GIT("commit", "-q", "-m", "chore: a commit that the hook rejects"),
    ],
    { repos: ["fixture"] },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "run", "pre-commit"],
    [{ write: path, text: event }, GIT("add", "-A"), T(tool, "hooks", "run", "pre-commit")],
    { repos: ["fixture"] },
  );
}
// No git identity: the write can't be committed, and says so.
const NO_IDENTITY = {
  GIT_AUTHOR_NAME: undefined,
  GIT_AUTHOR_EMAIL: undefined,
  GIT_COMMITTER_NAME: undefined,
  GIT_COMMITTER_EMAIL: undefined,
};
add("issues", "comment", ["comment", "{fx.issue.leaf}", "No name."], {
  repos: ["fixture"],
  env: NO_IDENTITY,
});
add("issues", "new", ["new", "Ship it", ...TASK], { repos: ["fixture"], env: NO_IDENTITY });
add("issues", "start", ["start", "{fx.issue.c1}", "--no-commit"], {
  repos: ["fixture"],
  env: NO_IDENTITY,
});
add("adr", "note", ["note", "{fx.decision.base}", "No name."], {
  repos: ["fixture"],
  env: NO_IDENTITY,
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW], { repos: ["fixture"], env: NO_IDENTITY });
// Closing words in a commit message, and a current issue that is closed.
const MESSAGE =
  "feat: a change\n\nFixes ?{fx.issue.leaf.n}, closes {fx.issue.c1} and resolved: zzzzzzzz.\nWe fix nothing else.\n";
for (const tool of ["issues", "adr"]) {
  scenario(
    tool,
    "hooks",
    ["hooks", "trailers", "MSG"],
    [{ write: "MSG", text: MESSAGE }, T(tool, "hooks", "trailers", "MSG")],
    { repos: ["fixture"], json: "both" },
  );
}
scenario(
  "issues",
  "hooks",
  ["hooks", "trailers", "MSG"],
  [
    T("issues", "work", "{fx.issue.done}"),
    { write: "MSG", text: MESSAGE },
    T("issues", "hooks", "trailers", "MSG"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "hooks",
  ["hooks", "trailers", "MSG"],
  [
    T("issues", "work", "{fx.issue.leaf}"),
    { write: "MSG", text: "feat: x\n\nIssue: {fx.issue.leaf}\n" },
    T("issues", "hooks", "trailers", "MSG"),
  ],
  { repos: ["fixture"], json: "both" },
);
add("issues", "work", ["work", "{issue.closed}"], { repos: MAIN });
// Code that points at records.
add("issues", "for", ["for", "src/anchors.ts"], { repos: FIXTURES });
add("adr", "for", ["for", "src/anchors.ts"], { repos: FIXTURES });
add("issues", "for", ["for", "src/anchors.ts", "--all"], { repos: ["fixture"] });
// Refusals of options that don't go together.
add("issues", "list", ["list", "--since", "{commit.mid}", "--source", "{source.name}"], {
  repos: SOURCES,
});
add("adr", "list", ["list", "--since", "{commit.mid}", "--source", "{source.name}"], {
  repos: SOURCES,
});
add("issues", "list", ["list", "--state", "open", "--all"], { repos: MAIN });
add("issues", "list", ["list", "--state", "closed", "--all"], { repos: ["fixture"] });
add(
  "issues",
  "new",
  [
    "new",
    "Ship it",
    "--section",
    "goal=Do it.",
    "--section",
    "goal=Do it twice.",
    "--section",
    "done=Done.",
  ],
  { repos: ["fixture"] },
);
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--section", "context=Twice."], {
  repos: ["fixture"],
});
add(
  "issues",
  "edit",
  ["edit", "{fx.issue.leaf}", "--section", "goal=One.", "--section", "goal=Two."],
  { repos: ["fixture"] },
);
add(
  "issues",
  "comment",
  ["comment", "{fx.issue.leaf}", "Hi.", "-m", "docs: comment", "--no-commit"],
  { repos: ["fixture"] },
);
add("adr", "note", ["note", "{fx.decision.base}", "Hi.", "-m", "docs: note", "--no-commit"], {
  repos: ["fixture"],
});
add("issues", "close", ["--ref", "{commit.mid}", "close", "{fx.issue.c1}"], { repos: ["fixture"] });
add("adr", "accept", ["--ref", "{commit.mid}", "accept", "{fx.decision.proposed}"], {
  repos: ["fixture"],
});
add("issues", "new", ["--ref", "{commit.mid}", "new", "Ship it", ...TASK], { repos: ["fixture"] });
add("issues", "new", ["new", "Ship it", ...TASK, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: undefined, VISUAL: undefined },
});
add("issues", "edit", ["edit", "{fx.issue.leaf}", "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: undefined, VISUAL: undefined },
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: undefined, VISUAL: undefined },
});
add("issues", "new", ["new", "Ship it", ...TASK, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: "false" },
});
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--edit"], {
  repos: ["fixture"],
  env: { EDITOR: "false" },
});

// ---- more paths that a person can reach -------------------------------------------------------
const WRITE = (path, text) => ({ write: path, text });
const REPLACE = (path, from, to) => ({ replace: path, from, to });
const REMOVE = (path) => ({ remove: path });
const CONFIG = { issues: "docs/issues/issues.toml", adr: "docs/adr/adr.toml" };
const TEMPLATE = { issues: "docs/issues/templates/task.md", adr: "docs/adr/templates/nygard.md" };
const NEW = {
  issues: ["new", "Ship it", ...TASK],
  adr: ["new", "Use Rust", ...ADR_NEW],
};
// Copying the scope of what a decision replaces.
add("adr", "accept", ["accept", "{fx.decision.replacer}", "--copy-scope"], { repos: WRITES });
add("adr", "accept", ["accept", "{fx.decision.replacer}", "--no-copy-scope"], {
  repos: ["fixture"],
});
add("adr", "accept", ["accept", "{fx.decision.replacer}"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.replacer}", "--copy-scope"], {
  repos: ["fixture"],
  env: AGENT,
});
add("adr", "show", ["show", "{fx.decision.replacer}", "--history"], { repos: FIXTURES });
// A staged rename and the scope that follows it.
for (const [tool, subject] of [
  ["issues", "{fx.issue.leaf}"],
  ["adr", "{fx.decision.base}"],
]) {
  const set = T(tool, "scope", subject, "--set", "lib/index.ts");
  const move = GIT("mv", "lib/index.ts", "lib/main.ts");
  scenario(
    tool,
    "scope",
    ["scope", "--follow-renames"],
    [set, move, T(tool, "scope", "--follow-renames")],
    { repos: WRITES, json: "both" },
  );
  scenario(
    tool,
    "scope",
    ["scope", "--follow-renames"],
    [set, move, T(tool, "scope", subject, "--follow-renames")],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "scope",
    ["scope", "--follow-renames"],
    [
      set,
      move,
      T(tool, "scope", "--follow-renames"),
      GIT("commit", "-q", "-m", "chore: move the file"),
    ],
    { repos: ["fixture"] },
  );
  scenario(
    tool,
    "scope",
    ["scope", "--follow-renames"],
    [GIT("mv", "README.md", "NOTES.md"), T(tool, "scope", "--follow-renames")],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "run", "pre-commit"],
    [set, move, T(tool, "hooks", "run", "pre-commit")],
    { repos: ["fixture"] },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [
      ...ALONE(tool),
      T(tool, "hooks", "install"),
      set,
      move,
      GIT("commit", "-q", "-m", "chore: move the file"),
    ],
    { repos: ["fixture"] },
  );
}
// Globs of every shape.
for (const glob of [
  "src/[ab]*.ts",
  "src/[!a]*.ts",
  "{src,lib}/**",
  "{a,{b,c}}/x",
  "src/?til.ts",
  "**/*.ts",
  "src/**/",
  "!src/**",
  "src/a\\*.ts",
  "a/**/b",
  "[a-",
  "src/[]",
  "{src",
  "*",
]) {
  add("issues", "scope", ["scope", "{fx.issue.leaf}", "--set", glob], { repos: ["fixture"] });
  add("adr", "scope", ["scope", "{fx.decision.base}", "--set", glob], { repos: ["fixture"] });
}
// Event files that are not events, and an event of a newer schema.
for (const name of ["malformed", "newer"]) {
  add("issues", "show", ["show", `{fx.issue.${name}}`, "--history"], { repos: ["fixture"] });
  add("adr", "show", ["show", `{fx.decision.${name}}`, "--history"], { repos: ["fixture"] });
}
add("issues", "show", ["show", "has a space"], { repos: ["fixture"] });
add("issues", "show", ["show", ""], { repos: ["fixture"] });
add("adr", "show", ["show", ""], { repos: ["fixture"] });
add("issues", "comment", ["comment", "x".repeat(65), "Hi."], { repos: ["fixture"] });
add("adr", "note", ["note", "tab\there", "Hi."], { repos: ["fixture"] });
add("issues", "close", ["close", "{source.name}:{source.issue}"], { repos: SOURCES });
add("adr", "deprecate", ["deprecate", "{source.name}:{source.decision}", "--reason", "Old."], {
  repos: SOURCES,
});
add("issues", "show", ["show", "!!!"], { repos: ["fixture"] });
add("issues", "comment", ["comment", "{fx.issue.newer}", "Can't."], { repos: ["fixture"] });
add("adr", "note", ["note", "{fx.decision.newer}", "Can't."], { repos: ["fixture"] });
// Decisions named by number, where the number can't be had.
add("issues", "link", ["link", "{fx.issue.c1}", "1", "--rel", "implements"], { repos: FIXTURES });
add("issues", "link", ["link", "{fx.issue.c1}", "ADR-0001", "--rel", "implements"], {
  repos: FIXTURES,
});
add("issues", "link", ["link", "{fx.issue.c1}", "999", "--rel", "implements"], {
  repos: ["fixture"],
});
add("issues", "link", ["link", "{fx.issue.c1}", "{source.name}:5", "--rel", "relates-to"], {
  repos: SOURCES,
});
add("issues", "show", ["show", "{fx.issue.leaf}"], {
  repos: ["fixture"],
  steps: [
    WRITE("docs/issues/events/zzzzzzzz/20260301T000000Z-aaaa-opened.yaml", "not an event\n"),
    T("issues", "show", "{fx.issue.leaf}"),
  ],
});
// Verify against a branch that has no upstream.
both("verify", ["verify", "--base", "@{upstream}"], {
  repos: ["fixture", "fixture-shallow", "fixture-index-committed"],
});
both("verify", ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"], {
  repos: ["fixture", "fixture-source-fetched"],
});
// Templates that are broken, found by verify and by the next write.
const BROKEN = {
  issues: {
    "no frontmatter": "# Just a heading\n",
    "frontmatter that is not a mapping": "---\n- a\n---\n# {{title}}\n",
    "no sections": "---\ntemplate: task\nversion: 1\nsections: []\n---\n# {{title}}\n",
    "a section without its placeholder":
      "---\ntemplate: task\nversion: 1\nsections:\n  - id: goal\n    heading: Goal\n    required: true\n  - id: done\n    heading: Done when\n    required: true\n---\n# {{title}}\n\n## Goal\n{{goal}}\n\n## Done when\n",
    "a heading that doesn't match":
      "---\ntemplate: task\nversion: 1\nsections:\n  - id: goal\n    heading: Goal\n    required: true\n  - id: done\n    heading: Done when\n    required: true\n---\n# {{title}}\n\n## Aim\n{{goal}}\n\n## Done when\n{{done}}\n",
    "text beside a placeholder":
      "---\ntemplate: task\nversion: 1\nsections:\n  - id: goal\n    heading: Goal\n    required: true\n  - id: done\n    heading: Done when\n    required: true\n---\n# {{title}}\n\n## Goal\nsome text {{goal}}\n\n## Done when\n{{done}}\n",
  },
  adr: {
    "no frontmatter": "# Just a heading\n",
    "frontmatter that is not a mapping": "---\n- a\n---\n# {{title}}\n",
    "no sections": "---\ntemplate: nygard\nversion: 1\nsections: []\n---\n# {{title}}\n",
    "a section without its placeholder":
      "---\ntemplate: nygard\nversion: 1\nsections:\n  - id: context\n    heading: Context\n    required: true\n---\n# {{title}}\n\n## Context\n",
    "a heading that doesn't match":
      "---\ntemplate: nygard\nversion: 1\nsections:\n  - id: context\n    heading: Context\n    required: true\n---\n# {{title}}\n\n## Background\n{{context}}\n",
    "text beside a placeholder":
      "---\ntemplate: nygard\nversion: 1\nsections:\n  - id: context\n    heading: Context\n    required: true\n---\n# {{title}}\n\n## Context\nsome text {{context}}\n",
  },
};
for (const tool of ["issues", "adr"]) {
  for (const text of Object.values(BROKEN[tool])) {
    scenario(
      tool,
      "verify",
      ["verify"],
      [WRITE(TEMPLATE[tool], text), T(tool, "verify"), T(tool, ...NEW[tool])],
      { repos: ["fixture"] },
    );
  }
  scenario(
    tool,
    "new",
    NEW[tool],
    [REMOVE(TEMPLATE[tool]), T(tool, "verify"), T(tool, ...NEW[tool])],
    { repos: ["fixture"] },
  );
}
scenario(
  "issues",
  "edit",
  ["edit", "{fx.issue.leaf}", "--title", "New title"],
  [
    REMOVE(TEMPLATE.issues),
    T("issues", "edit", "{fx.issue.leaf}", "--title", "New title"),
    T("issues", "show", "{fx.issue.leaf}"),
  ],
  { repos: ["fixture"] },
);
// Bodies that were edited, removed or copied.
scenario(
  "adr",
  "verify",
  ["verify"],
  [
    WRITE("{fx.decision.base.body}", "# Rewritten\n"),
    T("adr", "verify"),
    T("adr", "show", "{fx.decision.base}"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "adr",
  "verify",
  ["verify"],
  [REMOVE("{fx.decision.base.body}"), T("adr", "verify"), T("adr", "show", "{fx.decision.base}")],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "adr",
  "verify",
  ["verify"],
  [WRITE("docs/adr/decisions/{fx.decision.base}-copy.md", "# A copy\n"), T("adr", "verify")],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "verify",
  ["verify"],
  [REMOVE("{fx.issue.leaf.body}"), T("issues", "verify"), T("issues", "show", "{fx.issue.leaf}")],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "verify",
  ["verify"],
  [WRITE("{fx.issue.leaf.body}", "# Rewritten\n"), T("issues", "verify")],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "verify",
  ["verify"],
  [WRITE("docs/issues/items/{fx.issue.leaf}-copy.md", "# A copy\n"), T("issues", "verify")],
  { repos: ["fixture"], json: "both" },
);
for (const [tool, root] of [
  ["issues", "docs/issues"],
  ["adr", "docs/adr"],
]) {
  scenario(
    tool,
    "verify",
    ["verify"],
    [
      WRITE(`${root}/events/notasubject/x.yaml`, "a: b\n"),
      WRITE(`${root}/events/README.txt`, "hello\n"),
      T(tool, "verify"),
    ],
    { repos: ["fixture"], json: "both" },
  );
}
// Log files that are in the work tree and not staged, with an index to keep fresh.
const LOOSE =
  "envelope: ledger/v1\nkind: issue\nschema: issue/v1\nid: 01M5HHPQ50Q2M8K4X9ZTH6C9FB\nsubject: {fx.issue.leaf}\ntype: commented\nat: 2026-03-02T00:00:00Z\nactor:\n  kind: human\n  name: Hand Writer\n  email: hand@example.com\n  agent: null\n  on_behalf_of: null\ndata:\n  text: loose\n";
for (const repo of ["fixture", "fixture-index-committed"]) {
  scenario(
    "issues",
    "comment",
    ["comment", "{fx.issue.leaf}", "Hi."],
    [
      WRITE("docs/issues/events/{fx.issue.leaf}/20260302T000000Z-fa9b-commented.yaml", LOOSE),
      T("issues", "comment", "{fx.issue.leaf}", "Hi."),
    ],
    { repos: [repo] },
  );
  scenario(
    "issues",
    "comment",
    ["comment", "{fx.issue.leaf}", "Hi."],
    [
      WRITE("docs/issues/events/{fx.issue.leaf}/20260302T000000Z-fa9b-commented.yaml", LOOSE),
      T("issues", "comment", "{fx.issue.leaf}", "Hi.", "--no-commit"),
    ],
    { repos: [repo] },
  );
}
// A commit that a hook rejects when the tool itself makes it.
scenario(
  "adr",
  "accept",
  ["accept", "{fx.decision.proposed}"],
  [
    ...ALONE("adr"),
    T("adr", "hooks", "install"),
    T("adr", "scope", "{fx.decision.proposed}", "--set", "nomatch/**"),
    T("adr", "accept", "{fx.decision.proposed}"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "start",
  ["start", "{fx.issue.c1}"],
  [
    ...ALONE("issues"),
    T("issues", "hooks", "install"),
    T("issues", "scope", "{fx.issue.c1}", "--set", "nomatch/**"),
    T("issues", "start", "{fx.issue.c1}"),
  ],
  { repos: ["fixture"], json: "both" },
);
// Hooks that are somebody else's, and a merge driver to take out.
for (const tool of ["issues", "adr"]) {
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [GIT("config", "core.hooksPath", ".githooks"), T(tool, "hooks", "install")],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "install"],
    [WRITE(".git/hooks/pre-commit", "#!/bin/sh\necho mine\n"), T(tool, "hooks", "install")],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "uninstall"],
    [WRITE(".git/hooks/pre-commit", "#!/bin/sh\necho mine\n"), T(tool, "hooks", "uninstall")],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "hooks",
    ["hooks", "uninstall"],
    [T(tool, "hooks", "install"), T(tool, "hooks", "uninstall"), T(tool, "hooks", "uninstall")],
    { repos: ["fixture-index-committed"], json: "both" },
  );
  scenario(
    tool,
    "doctor",
    ["doctor", "--fix-clone"],
    [T(tool, "init", "--setup", "--commit"), T(tool, "doctor", "--fix-clone"), T(tool, "doctor")],
    { repos: ["fixture-index-committed"], json: "both" },
  );
}
// A repository that isn't one, no git at all, and no email.
for (const tool of ["issues", "adr"]) {
  for (const args of [
    ["list"],
    ["verify"],
    ["init"],
    ["hooks", "install"],
    ["doctor"],
    ["index"],
    NEW[tool],
  ]) {
    add(tool, args[0], args, { repos: ["no-repository"] });
  }
  add(tool, "list", ["list"], { repos: ["fixture"], env: { PATH: "/nonexistent" } });
  add(tool, "new", NEW[tool], { repos: ["fixture"], env: { PATH: "/nonexistent" } });
}
add("issues", "start", ["start", "{fx.issue.c1}"], {
  repos: ["fixture"],
  env: { GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_EMAIL: undefined },
});
add("adr", "note", ["note", "{fx.decision.base}", "No email."], {
  repos: ["fixture"],
  env: { GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_EMAIL: undefined },
});
// A title that doesn't fit a commit's subject.
const LONG =
  "A title that goes on and on and on, long enough that the subject of the commit that records it has to be shortened to fit";
add("issues", "new", ["new", LONG, ...TASK], { repos: WRITES });
add("adr", "new", ["new", LONG, ...ADR_NEW], { repos: WRITES });
add("issues", "new", ["new", `${LONG}${LONG}`, ...TASK], { repos: ["fixture"] });
add("issues", "new", ["new", "A title\nof two lines", ...TASK], { repos: ["fixture"] });
add("issues", "comment", ["comment", "{fx.issue.versioned}", "A comment."], { repos: ["fixture"] });
// Configuration that is wrong, or changes what a write does.
for (const tool of ["issues", "adr"]) {
  const file = CONFIG[tool];
  const subject =
    tool === "issues" ? "docs(issues): {action} {title}" : "docs(adr): {action} {title}";
  const probe =
    tool === "issues"
      ? ["comment", "{fx.issue.leaf}", "Hi."]
      : ["note", "{fx.decision.base}", "Hi."];
  for (const edit of Object.values({
    "invalid TOML": REPLACE(file, "[log]", "[log"),
    "a root that is not a string": REPLACE(file, "[log]\n", "[log]\nroot = 5\n"),
    "auto_commit that is not a boolean": REPLACE(file, "auto_commit = true", 'auto_commit = "yes"'),
    "a commit subject that is not a string": REPLACE(
      file,
      `# subject = "${subject}"`,
      "subject = 5",
    ),
    "a commit subject of its own": REPLACE(
      file,
      `# subject = "${subject}"`,
      'subject = "chore({action}): {title} [ci skip]"',
    ),
    "a commit subject with an unknown placeholder": REPLACE(
      file,
      `# subject = "${subject}"`,
      'subject = "chore({nosuch}): {title}"',
    ),
    "an unknown key": REPLACE(file, "[log]\n", "[log]\nnosuchkey = 1\n"),
    "auto_commit off": REPLACE(file, "auto_commit = true", "auto_commit = false"),
  })) {
    scenario(tool, "list", ["list"], [edit, T(tool, "list"), T(tool, ...probe)], {
      repos: ["fixture"],
      json: "both",
    });
  }
}
scenario(
  "issues",
  "close",
  ["close", "{fx.issue.c1}"],
  [
    REPLACE(CONFIG.issues, "close_requires_human = false", "close_requires_human = true"),
    T("issues", "close", "{fx.issue.c1}"),
    T("issues", "verify"),
  ],
  { repos: ["fixture"], env: AGENT, json: "both" },
);
scenario(
  "issues",
  "close",
  ["close", "{fx.issue.c1}"],
  [
    REPLACE(CONFIG.issues, "close_requires_human = false", "close_requires_human = true"),
    T("issues", "close", "{fx.issue.c1}", "--reason", "Done by me."),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "adr",
  "accept",
  ["accept", "{fx.decision.proposed}"],
  [
    REPLACE(CONFIG.adr, "auto_commit = true", "auto_commit = true\naccept_requires_human = true"),
    T("adr", "accept", "{fx.decision.proposed}"),
    T("adr", "verify"),
  ],
  { repos: ["fixture"], env: AGENT, json: "both" },
);
scenario(
  "adr",
  "accept",
  ["accept", "{fx.decision.proposed}"],
  [
    REPLACE(CONFIG.adr, "auto_commit = true", "auto_commit = true\naccept_requires_human = true"),
    T("adr", "accept", "{fx.decision.proposed}"),
  ],
  { repos: ["fixture"], json: "both" },
);
// Sources that can't be fetched: a ref that isn't there, a kind that isn't one, a cache gone stale.
for (const tool of ["issues", "adr"]) {
  const file = CONFIG[tool];
  const bad = REPLACE(file, 'ref = "main"', 'ref = "nosuchbranch"');
  scenario(tool, "sources", ["sources", "fetch"], [bad, T(tool, "sources", "fetch")], {
    repos: SOURCES,
    json: "both",
  });
  scenario(
    tool,
    "sources",
    ["sources", "fetch"],
    [
      bad,
      T(tool, "sources", "fetch"),
      T(tool, "verify", "--fetch-sources"),
      T(tool, "list", "--source", "{source.name}"),
    ],
    { repos: ["fixture-source-fetched"], json: "both" },
  );
  scenario(
    tool,
    "verify",
    ["verify", "--fetch-sources"],
    [bad, T(tool, "verify", "--fetch-sources")],
    { repos: SOURCES, json: "both" },
  );
  scenario(
    tool,
    "sources",
    ["sources", "fetch"],
    [REPLACE(file, `kind = "${tool}"`, 'kind = "other"'), T(tool, "sources", "fetch")],
    { repos: SOURCES, json: "both", config: [`${tool}:sources.kind`] },
  );
  scenario(
    tool,
    "sources",
    ["sources", "fetch"],
    [REPLACE(file, `url = "file://`, 'url = "/nonexistent/'), T(tool, "sources", "fetch")],
    { repos: SOURCES, json: "both", config: [`${tool}:sources.url`] },
  );
  // adr 0.12.0 takes a source named `adr` or `plan`, and issues 0.12.0 takes `plan`; ark refuses
  // both (ARK-55, ARK-3). An allowed difference can't describe that: the baseline writes a cache
  // that the candidate doesn't. The config tests of both kinds cover the refusals.
  if (tool === "issues") {
    scenario(
      tool,
      "sources",
      ["sources", "fetch"],
      [
        REPLACE(file, 'name = "platform"', 'name = "adr"'),
        T(tool, "sources", "fetch"),
        T(tool, "list"),
      ],
      { repos: SOURCES, json: "both", config: [`${tool}:sources.name`] },
    );
  }
  scenario(
    tool,
    "sources",
    ["sources", "fetch"],
    [REPLACE(file, 'name = "platform"', 'name = "Bad Name"'), T(tool, "sources", "fetch")],
    { repos: SOURCES, json: "both", config: [`${tool}:sources.name`] },
  );
}

// ---- every key of the configs, with a value that changes what is printed or written ---------
// `config` names the keys a case sets (cases.test.mjs checks that every key of the configs has one).
const keyed = (tool, command, args, steps, keys, o = {}) =>
  scenario(tool, command, args, steps, {
    json: "both",
    ...o,
    config: keys.map((k) => `${tool}:${k}`),
  });
/** Adds a table to a tool's config, before its [commit] table. */
const TABLE = (tool, text) => REPLACE(CONFIG[tool], "[commit]", `${text}\n\n[commit]`);
/** Adds lines to a tool's [log] table. */
const LOG = (tool, text) => REPLACE(CONFIG[tool], "[log]\n", `[log]\n${text}\n`);
const PROBE = {
  issues: [T("issues", "comment", "{fx.issue.leaf}", "Hi.")],
  adr: [T("adr", "note", "{fx.decision.base}", "Hi.")],
};
const MCP_LIST = [
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"parity","version":"1"}}}',
  '{"jsonrpc":"2.0","method":"notifications/initialized"}',
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
  "",
].join("\n");
for (const tool of ["issues", "adr"]) {
  const other = tool === "issues" ? "adr" : "issues";
  // [log] root: the log somewhere else, named by the config at the repository's root.
  keyed(
    tool,
    "list",
    ["list"],
    [
      WRITE("tracking/README.md", "Logs live here.\n"),
      GIT("mv", `docs/${tool}`, `tracking/${tool}`),
      GIT("mv", `tracking/${tool}/${tool}.toml`, `${tool}.toml`),
      REPLACE(`${tool}.toml`, "[log]\n", `[log]\nroot = "tracking/${tool}"\n`),
      T(tool, "list"),
      T(tool, "verify"),
      ...PROBE[tool],
    ],
    ["log.root"],
  );
  keyed(
    tool,
    "list",
    ["list"],
    [WRITE(`${tool}.toml`, `[log]\nroot = "nosuch/${tool}"\n`), T(tool, "list")],
    ["log.root"],
  );
  // [log] main_branch: numbers from another branch.
  keyed(
    tool,
    "list",
    ["list"],
    [
      GIT("branch", "release", "{commit.mid}"),
      LOG(tool, 'main_branch = "release"'),
      T(tool, "list", ...(tool === "issues" ? ["--all"] : [])),
      T(tool, "show", tool === "issues" ? "{fx.issue.leaf}" : "{fx.decision.base}"),
    ],
    ["log.main_branch"],
  );
  keyed(
    tool,
    "list",
    ["list"],
    [LOG(tool, 'main_branch = "nosuchbranch"'), T(tool, "list")],
    ["log.main_branch"],
  );
  // [log] index: committed, in a log that had none.
  keyed(
    tool,
    "index",
    ["index"],
    [
      REPLACE(
        CONFIG[tool],
        tool === "issues" ? 'index = "none"' : "[log]\n",
        tool === "issues" ? 'index = "committed"' : '[log]\nindex = "committed"\n',
      ),
      T(tool, "verify"),
      T(tool, "index", "--check"),
      ...PROBE[tool],
    ],
    ["log.index"],
  );
  // [policy] auto_commit: off, so a write only stages.
  keyed(
    tool,
    "list",
    ["list"],
    [
      REPLACE(CONFIG[tool], "auto_commit = true", "auto_commit = false"),
      ...PROBE[tool],
      T(tool, ...NEW[tool], "--commit"),
    ],
    ["policy.auto_commit"],
  );
  // [verify] fail_on: a log with a warning and no error, in a repository of its own.
  // [commit] subject: one of the repository's own.
  keyed(
    tool,
    "list",
    ["list"],
    [
      REPLACE(
        CONFIG[tool],
        `# subject = "docs(${tool}): {action} {title}"`,
        'subject = "chore({action}): {title}"',
      ),
      ...PROBE[tool],
      T(tool, ...NEW[tool]),
    ],
    ["commit.subject"],
  );
  // [scope] anchor_keyword and anchor_exclude.
  keyed(
    tool,
    "verify",
    ["verify"],
    [
      TABLE(tool, `[scope]\nanchor_keyword = "todo"`),
      WRITE("src/todo.ts", "// todo:zzzzzzzz\nexport const t = 1;\n"),
      T(tool, "verify"),
      T(tool, "for", "src/todo.ts", "src/anchors.ts"),
    ],
    ["scope.anchor_keyword"],
  );
  keyed(
    tool,
    "verify",
    ["verify"],
    [
      TABLE(tool, `[scope]\nanchor_exclude = ["src/anchors.ts"]`),
      T(tool, "verify"),
      T(tool, "for", "src/anchors.ts"),
    ],
    ["scope.anchor_exclude"],
  );
  // [hooks] index: stage, so pre-commit regenerates a stale index.
  for (const value of ["stage", "check"]) {
    keyed(
      tool,
      "hooks",
      ["hooks", "run", "pre-commit"],
      [
        TABLE(tool, `[hooks]\nindex = "${value}"`),
        WRITE(`docs/${tool}/index.md`, "# a stale index\n"),
        GIT("add", "-A"),
        T(tool, "hooks", "run", "pre-commit"),
      ],
      ["hooks.index"],
      { repos: ["fixture-index-committed"] },
    );
  }
  // [hooks] scope_follow_renames: warn and off.
  for (const value of ["warn", "off"]) {
    const subject = tool === "issues" ? "{fx.issue.leaf}" : "{fx.decision.base}";
    keyed(
      tool,
      "hooks",
      ["hooks", "run", "pre-commit"],
      [
        TABLE(tool, `[hooks]\nscope_follow_renames = "${value}"`),
        T(tool, "scope", subject, "--set", "lib/index.ts"),
        GIT("mv", "lib/index.ts", "lib/main.ts"),
        T(tool, "hooks", "run", "pre-commit"),
      ],
      ["hooks.scope_follow_renames"],
    );
  }
  // [setup] prepare and note, and [setup.pins].
  keyed(
    tool,
    "init",
    ["init", "--setup"],
    [
      WRITE("package.json", '{\n  "name": "fixture",\n  "private": true\n}\n'),
      TABLE(
        tool,
        `[setup]\nprepare = "node scripts/hooks.mjs"\nnote = "The fixture's own note."\n\n[setup.pins]\n${tool} = "0.11.0"\n${other} = "0.10.0"`,
      ),
      T(tool, "init", "--setup"),
      T(tool, "doctor"),
    ],
    ["setup.prepare", "setup.note", "setup.pins"],
  );
  keyed(
    tool,
    "init",
    ["init", "--setup"],
    [TABLE(tool, `[setup.pins]\n${tool} = "latest"`), T(tool, "init", "--setup")],
    ["setup.pins"],
  );
  keyed(
    tool,
    "init",
    ["init", "--setup"],
    [TABLE(tool, `[setup]\nnote = "two\\nlines"`), T(tool, "init", "--setup")],
    ["setup.note"],
  );
  // [[sources]] root: a log at a root of its own in the source, and one that isn't there.
  keyed(
    tool,
    "sources",
    ["sources", "fetch"],
    [
      REPLACE(CONFIG[tool], 'ref = "main"', `ref = "main"\nroot = "docs/${tool}"`),
      T(tool, "sources", "fetch"),
      T(tool, "list", "--source", "platform"),
    ],
    ["sources.root", "sources.name", "sources.kind", "sources.url", "sources.ref"],
    { repos: ["fixture-source-unfetched"] },
  );
  keyed(
    tool,
    "sources",
    ["sources", "fetch"],
    [
      REPLACE(CONFIG[tool], 'ref = "main"', 'ref = "main"\nroot = "nosuch"'),
      T(tool, "sources", "fetch"),
      T(tool, "verify"),
    ],
    ["sources.root"],
    { repos: ["fixture-source-unfetched"] },
  );
}
// [log] default_template.
keyed(
  "issues",
  "new",
  ["new"],
  [
    REPLACE(CONFIG.issues, 'default_template = "task"', 'default_template = "bug"'),
    T(
      "issues",
      "new",
      "Crash",
      "--section",
      "summary=S.",
      "--section",
      "reproduce=R.",
      "--section",
      "expected=E.",
      "--section",
      "actual=A.",
      "--section",
      "done=D.",
    ),
    T("issues", ...NEW.issues),
  ],
  ["log.default_template"],
);
keyed(
  "adr",
  "new",
  ["new"],
  [
    REPLACE(CONFIG.adr, 'default_template = "nygard"', 'default_template = "madr"'),
    WRITE(
      "docs/adr/templates/madr.md",
      "---\ntemplate: madr\nversion: 1\nsections:\n  - id: context\n    heading: Context and problem\n    required: true\n  - id: scope\n    heading: Scope\n    required: true\n---\n# {{title}}\n\n## Context and problem\n{{context}}\n\n## Scope\n{{scope}}\n",
    ),
    GIT("add", "-A"),
    T("adr", "new", "Use MADR", "--section", "context=C.", "--section", "scope=S."),
    T("adr", ...NEW.adr),
  ],
  ["log.default_template"],
);
// [labels] exclusive and priority.
keyed(
  "issues",
  "label",
  ["label"],
  [
    REPLACE(CONFIG.issues, 'exclusive = ["priority", "type"]', 'exclusive = ["area"]'),
    T("issues", "label", "{fx.issue.c1}", "--set", "area:api", "--set", "area:ui"),
    T("issues", "label", "{fx.issue.c1}", "--set", "priority:low", "--set", "priority:high"),
    T("issues", "verify"),
  ],
  ["labels.exclusive"],
);
keyed(
  "issues",
  "ready",
  ["ready"],
  [
    REPLACE(
      CONFIG.issues,
      'exclusive = ["priority", "type"]',
      'exclusive = ["priority", "type"]\npriority = ["type:bug", "area:ui", "priority:high"]',
    ),
    T("issues", "ready"),
    T("issues", "ready", "--limit", "3"),
  ],
  ["labels.priority"],
);
// [policy] close_requires_human, accept_requires_human, mcp_can_close and mcp_can_decide.
keyed(
  "issues",
  "close",
  ["close"],
  [
    REPLACE(CONFIG.issues, "close_requires_human = false", "close_requires_human = true"),
    T("issues", "close", "{fx.issue.c1}", "--reason", "Done."),
    T("issues", "verify"),
  ],
  ["policy.close_requires_human"],
  { env: AGENT },
);
keyed(
  "adr",
  "accept",
  ["accept"],
  [
    REPLACE(CONFIG.adr, "auto_commit = true", "auto_commit = true\naccept_requires_human = false"),
    T("adr", "accept", "{fx.decision.proposed}"),
    T("adr", "verify"),
  ],
  ["policy.accept_requires_human"],
  { env: AGENT },
);
keyed(
  "issues",
  "mcp",
  ["mcp"],
  [REPLACE(CONFIG.issues, "mcp_can_close = true", "mcp_can_close = false"), T("issues", "mcp")],
  ["policy.mcp_can_close"],
  { stdin: MCP_LIST, json: false },
);
keyed(
  "adr",
  "mcp",
  ["mcp"],
  [
    REPLACE(CONFIG.adr, "auto_commit = true", "auto_commit = true\nmcp_can_decide = true"),
    T("adr", "mcp"),
  ],
  ["policy.mcp_can_decide"],
  { stdin: MCP_LIST, json: false },
);
for (const tool of ["issues", "adr"])
  add(tool, "mcp", ["mcp"], { repos: ["fixture", "empty"], json: false, stdin: MCP_LIST });
// [verify] fail_on and governed_by_inactive, in a log whose only finding is a warning: closing an
// issue as done while it has an open dependency, and changing a file under a deprecated decision.
const WARNED = {
  issues: [
    T("issues", "init", "--commit"),
    T("issues", "new", "First", ...TASK),
    T("issues", "new", "Second", ...TASK, "--depends-on", "1"),
    T("issues", "close", "2"),
    T("issues", "verify"),
  ],
  adr: [
    T("adr", "init", "--commit"),
    T("adr", "new", "Use A", ...ADR_NEW),
    T("adr", "accept", "1"),
    WRITE("README.md", "# Empty, in scope\n"),
    GIT("add", "-A"),
    GIT("commit", "-q", "-m", "docs: readme"),
    T("adr", "scope", "1", "--set", "README.md"),
    T("adr", "deprecate", "1", "--reason", "Old."),
    WRITE("README.md", "# Changed\n"),
    GIT("add", "README.md"),
    T("adr", "verify", "--staged"),
  ],
};
for (const tool of ["issues", "adr"]) {
  const verify = WARNED[tool].at(-1);
  keyed(
    tool,
    "verify",
    ["verify"],
    [...WARNED[tool], TABLE(tool, '[verify]\nfail_on = "warning"'), verify],
    ["verify.fail_on"],
    { repos: ["empty"] },
  );
}
keyed(
  "adr",
  "verify",
  ["verify"],
  [...WARNED.adr, TABLE("adr", '[verify]\ngoverned_by_inactive = "error"'), WARNED.adr.at(-1)],
  ["verify.governed_by_inactive"],
  { repos: ["empty"] },
);

// ---- more of what a person sees ------------------------------------------------------------------
// doctor on a setup that someone changed, and on a hook script that lost its execute bit.
for (const tool of ["issues", "adr"]) {
  const setup = [T(tool, "init", "--setup", "--commit")];
  scenario(
    tool,
    "doctor",
    ["doctor"],
    [
      ...setup,
      REPLACE(".claude/hooks/session-start.sh", "set -eu", "set -eu\necho changed"),
      T(tool, "doctor"),
      T(tool, "init", "--setup"),
    ],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "doctor",
    ["doctor"],
    [
      ...setup,
      { chmod: ".claude/hooks/session-start.sh", mode: 0o644 },
      { chmod: ".kiro/hooks/before-edit.sh", mode: 0o600 },
      T(tool, "doctor"),
      T(tool, "doctor", "--fix-clone"),
      T(tool, "init", "--setup"),
    ],
    { repos: ["fixture"], json: "both" },
  );
  scenario(
    tool,
    "init",
    ["init", "--setup", "--force"],
    [
      ...setup,
      REPLACE(".mcp.json", `"${tool}"`, `"${tool}-renamed"`),
      T(tool, "init", "--setup"),
      T(tool, "init", "--setup", "--force", `claude.mcp.${tool}`),
    ],
    { repos: ["fixture"], json: "both" },
  );
}
// Hits and rows that tie: issues opened in one go, then searched and listed.
scenario(
  "issues",
  "search",
  ["search", "ship"],
  [
    T("issues", "new", "Ship one", ...TASK),
    T("issues", "new", "Ship two", ...TASK),
    T("issues", "new", "Ship three", ...TASK),
    T("issues", "search", "ship"),
    T("issues", "list"),
    T("issues", "ready"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "adr",
  "search",
  ["search", "rust"],
  [
    T("adr", "new", "Use Rust one", ...ADR_NEW),
    T("adr", "new", "Use Rust two", ...ADR_NEW),
    T("adr", "search", "rust"),
    T("adr", "list"),
  ],
  { repos: ["fixture"], json: "both" },
);
add("issues", "search", ["search", "the"], { repos: ["fixture"] });
add("adr", "search", ["search", "use"], { repos: ["fixture"] });
// A read after a command that wrote two events in one second.
scenario(
  "issues",
  "show",
  ["show", "--history"],
  [
    T("issues", "start", "{fx.issue.c1}"),
    T("issues", "show", "{fx.issue.c1}", "--history"),
    T("issues", "list"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "issues",
  "show",
  ["show", "--history"],
  [
    T(
      "issues",
      "new",
      "Ship it",
      ...TASK,
      "--parent",
      "{fx.issue.c1}",
      "--depends-on",
      "{fx.issue.leaf}",
    ),
    T("issues", "list"),
    T("issues", "show", "{fx.issue.c1}"),
  ],
  { repos: ["fixture"], json: "both" },
);
scenario(
  "adr",
  "show",
  ["show", "--history"],
  [
    T("adr", "accept", "{fx.decision.replacer}", "--copy-scope"),
    T("adr", "show", "{fx.decision.replacer}", "--history"),
    T("adr", "show", "{fx.decision.base}", "--history"),
  ],
  { repos: ["fixture"], json: "both" },
);

// ---- commands on several targets, globs, labels or relations -------------------------------
// A command that works on several of something must be seen working on several: each of these
// was broken in a build, on all but the first, and went unnoticed with cases of one.
// adr accept of a decision that supersedes two, each with two globs.
add("adr", "accept", ["accept", "{fx.decision.merger}"], {
  repos: [...WRITES, "fixture-no-config"],
});
add("adr", "accept", ["accept", "{fx.decision.merger}", "--copy-scope"], { repos: WRITES });
add("adr", "accept", ["accept", "{fx.decision.merger}", "--no-copy-scope"], { repos: ["fixture"] });
add("adr", "accept", ["accept", "{fx.decision.merger}", "--no-commit"], { repos: ["fixture"] });
add("adr", "show", ["show", "{fx.decision.merger}", "--history"], { repos: FIXTURES });
add("adr", "show", ["show", "{fx.decision.pairA}", "--history"], { repos: ["fixture"] });
scenario(
  "adr",
  "accept",
  ["accept", "--copy-scope"],
  [
    T("adr", "accept", "{fx.decision.merger}", "--copy-scope"),
    T("adr", "show", "{fx.decision.pairA}"),
    T("adr", "show", "{fx.decision.pairB}"),
    T("adr", "for", "src/app.ts", "lib/index.ts", "scripts/run.sh"),
  ],
  { repos: ["fixture"], json: "both" },
);
// unlink with several relations to one target, and of an implements link, without --rel.
add("issues", "unlink", ["unlink", "{fx.issue.related}", "{fx.issue.c1}"], { repos: ["fixture"] });
add("issues", "unlink", ["unlink", "{fx.issue.related}", "{fx.issue.c1}", "--rel", "relates-to"], {
  repos: WRITES,
});
add("issues", "unlink", ["unlink", "{fx.issue.related}", "{fx.issue.c1}", "--rel", "depends-on"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.related}", "{fx.decision.base}"], { repos: WRITES });
add("issues", "unlink", ["unlink", "{fx.issue.related}", "adr:{fx.decision.base}"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.related}", "{fx.decision.base.n}"], {
  repos: ["fixture"],
});
add("issues", "unlink", ["unlink", "{fx.issue.leaf}", "{fx.decision.base.n}"], {
  repos: ["fixture"],
});
add("issues", "show", ["show", "{fx.issue.related}", "--history"], { repos: FIXTURES });
// ready with issues that hold more than one of the priority labels.
for (const priority of [
  '["area:ui", "priority:high", "type:bug"]',
  '["type:feature", "type:bug", "area:ui"]',
]) {
  scenario(
    "issues",
    "ready",
    ["ready"],
    [
      REPLACE(
        CONFIG.issues,
        'exclusive = ["priority", "type"]',
        `exclusive = ["priority", "type"]\npriority = ${priority}`,
      ),
      T("issues", "ready"),
      T("issues", "ready", "--label", "type:bug"),
      T("issues", "ready", "--limit", "2"),
    ],
    { repos: ["fixture"], json: "both", config: ["issues:labels.priority"] },
  );
}
// link to a decision named adr:<number>, and implements of a decision that isn't in force.
add(
  "issues",
  "link",
  ["link", "{fx.issue.c1}", "adr:{fx.decision.base.n}", "--rel", "implements"],
  { repos: [...WRITES, "fixture-shallow", "fixture-index-shallow"] },
);
add(
  "issues",
  "link",
  ["link", "{fx.issue.c1}", "adr:ADR-{fx.decision.base.n}", "--rel", "implements"],
  { repos: ["fixture"] },
);
add("issues", "link", ["link", "{fx.issue.c1}", "adr:999", "--rel", "implements"], {
  repos: ["fixture"],
});
add(
  "issues",
  "link",
  ["link", "{fx.issue.c1}", "adr:{fx.decision.base.n}", "--rel", "depends-on"],
  { repos: ["fixture"] },
);
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.decision.v1}", "--rel", "implements"], {
  repos: WRITES,
});
add(
  "issues",
  "link",
  ["link", "{fx.issue.c1}", "{fx.decision.deprecated}", "--rel", "implements"],
  { repos: WRITES },
);
add("issues", "link", ["link", "{fx.issue.c1}", "{fx.decision.rejected}", "--rel", "implements"], {
  repos: ["fixture"],
});
add("issues", "show", ["show", "{fx.issue.lateImpl}"], { repos: FIXTURES });
add("issues", "verify", ["verify", "--format", "json"], { repos: ["fixture"], json: false });
// adr supersede that would close a cycle through a chain.
add("adr", "supersede", ["supersede", "{fx.decision.v3}", "--by", "{fx.decision.v1}"], {
  repos: WRITES,
});
add("adr", "supersede", ["supersede", "{fx.decision.v3}", "--by", "{fx.decision.v2}"], {
  repos: ["fixture"],
});
add("adr", "supersede", ["supersede", "{fx.decision.pairA}", "--by", "{fx.decision.pairB}"], {
  repos: WRITES,
});
scenario(
  "adr",
  "supersede",
  ["supersede"],
  [
    T("adr", "supersede", "{fx.decision.pairA}", "--by", "{fx.decision.pairB}"),
    T("adr", "supersede", "{fx.decision.pairB}", "--by", "{fx.decision.pairA}"),
  ],
  { repos: ["fixture"], json: "both" },
);
// The other writes of this kind, found by going through them: several of the same option.
add("issues", "assign", ["assign", "{fx.issue.many}", "--add", "carol", "--add", "dave"], {
  repos: WRITES,
});
add("issues", "assign", ["assign", "{fx.issue.many}", "--remove", "alice", "--remove", "bob"], {
  repos: WRITES,
});
add(
  "issues",
  "assign",
  ["assign", "{fx.issue.many}", "--add", "carol", "--add", "dave", "--remove", "bob"],
  { repos: ["fixture"] },
);
add("issues", "label", ["label", "{fx.issue.many}", "--add", "area:docs", "--add", "type:bug"], {
  repos: WRITES,
});
add(
  "issues",
  "label",
  ["label", "{fx.issue.many}", "--remove", "area:api", "--remove", "area:ui"],
  { repos: WRITES },
);
add(
  "issues",
  "label",
  ["label", "{fx.issue.many}", "--add", "priority:low", "--add", "priority:high"],
  { repos: ["fixture"] },
);
add("issues", "scope", ["scope", "{fx.issue.leaf}", "--add", "lib/**", "--add", "scripts/*.sh"], {
  repos: WRITES,
});
add(
  "issues",
  "scope",
  ["scope", "{fx.issue.leaf}", "--set", "a/**", "--set", "b/**", "--remove", "a/**"],
  { repos: ["fixture"] },
);
scenario(
  "issues",
  "scope",
  ["scope", "--remove"],
  [
    T(
      "issues",
      "scope",
      "{fx.issue.leaf}",
      "--set",
      "lib/**",
      "--set",
      "scripts/*.sh",
      "--set",
      "src/**",
    ),
    T("issues", "scope", "{fx.issue.leaf}", "--remove", "lib/**", "--remove", "scripts/*.sh"),
  ],
  { repos: ["fixture"], json: "both" },
);
add(
  "adr",
  "scope",
  ["scope", "{fx.decision.pairA}", "--remove", "src/app.ts", "--remove", "src/util.ts"],
  { repos: WRITES },
);
add("adr", "scope", ["scope", "{fx.decision.pairA}", "--add", "lib/**", "--add", "scripts/*.sh"], {
  repos: WRITES,
});
add(
  "adr",
  "scope",
  [
    "scope",
    "{fx.decision.pairB}",
    "--add",
    "src/**",
    "--remove",
    "lib/**",
    "--remove",
    "scripts/*.sh",
  ],
  { repos: ["fixture"] },
);
add("adr", "for", ["for", "src/app.ts", "src/util.ts", "lib/index.ts", "scripts/run.sh"], {
  repos: FIXTURES,
});
add("issues", "for", ["for", "src/app.ts", "src/util.ts", "lib/index.ts", "scripts/run.sh"], {
  repos: FIXTURES,
});
add(
  "issues",
  "new",
  [
    "new",
    "Ship it",
    ...TASK,
    "--depends-on",
    "{fx.issue.c1}",
    "--depends-on",
    "{fx.issue.c2}",
    "--depends-on",
    "{fx.issue.leaf}",
  ],
  { repos: WRITES },
);
add(
  "issues",
  "new",
  ["new", "Ship it", ...TASK, "--label", "area:a", "--label", "area:b", "--label", "type:bug"],
  { repos: ["fixture"] },
);
add(
  "issues",
  "new",
  ["new", "Ship it", ...TASK, "--depends-on", "{fx.issue.c1}", "--depends-on", "{fx.issue.c1}"],
  { repos: ["fixture"] },
);
add(
  "adr",
  "new",
  [
    "new",
    "Use Rust",
    ...ADR_NEW,
    "--supersedes",
    "{fx.decision.pairA}",
    "--supersedes",
    "{fx.decision.pairA}",
  ],
  { repos: ["fixture"] },
);
add("issues", "sources", ["sources", "fetch", "{source.name}", "{source.name}"], {
  repos: SOURCES,
});
add("adr", "sources", ["sources", "fetch", "{source.name}", "nosuch"], { repos: SOURCES });
add("issues", "init", ["init", "--template", "bug", "--template", "bug"], { repos: ["empty"] });
add("adr", "init", ["init", "--harness", "claude"], { repos: ["empty"] });
add(
  "issues",
  "init",
  ["init", "--setup", "--force", "claude.mcp.issues", "--force", "kiro.mcp.issues"],
  { repos: ["fixture"], before: [{ tool: "issues", args: ["init", "--setup", "--no-commit"] }] },
);

// A few writes on ark itself: the real logs, in their real shape.
add("issues", "comment", ["comment", "{issue.open}", "A comment."], { repos: ["ark"] });
add("issues", "close", ["close", "{issue.open}", "--no-commit"], { repos: ["ark"] });
add("issues", "new", ["new", "Ship it", ...TASK, "--no-commit"], { repos: ["ark"] });
add("adr", "note", ["note", "{decision.accepted}", "A clarification."], { repos: ["ark"] });
add("adr", "new", ["new", "Use Rust", ...ADR_NEW, "--no-commit"], { repos: ["ark"] });

// The two MCP servers: what a client sees, and what an agent is refused (cases-mcp.mjs and cases-refusals.mjs).
CASES.push(...MCP_CASES);

export const TOOLS = Object.keys(COMMANDS);
export const REPOSITORY_GROUPS = { ALL, FIXTURES, MAIN, SOURCES, WRITES, EMPTY };
export const EXPECTED_COMMANDS = COMMANDS;

/**
 * Pairs of a case and a repository that are skipped because the repository has no value for a
 * placeholder, each with the reason. A skip that isn't listed is an error.
 */
export const EXPECTED_SKIPS = [
  {
    repo: "ark",
    key: "issue.duplicate",
    reason: "ark's issue log has no issue that was closed as a duplicate",
  },
];
