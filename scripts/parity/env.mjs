// The environment every case runs in, the same for both sides: an empty global git config, a fixed
// identity, no editor, no agent variables, one clock zone, and no way to reach a remote over the
// network (git may only use the file protocol).
import { join } from "node:path";

export const IDENTITY = Object.freeze({ name: "Parity Tester", email: "parity@example.com" });

/**
 * @param {string} home  The case's own home directory (holds the empty .gitconfig).
 * @param {Record<string, string | undefined>} [extra]  Variables a case sets (undefined removes one).
 */
export function hermeticEnv(home, extra = {}) {
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: IDENTITY.name,
    GIT_AUTHOR_EMAIL: IDENTITY.email,
    GIT_COMMITTER_NAME: IDENTITY.name,
    GIT_COMMITTER_EMAIL: IDENTITY.email,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
    GIT_PAGER: "cat",
    TZ: "UTC",
    LC_ALL: "C",
    LANG: "C",
    NO_COLOR: "1",
  };
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

/** The content of a home directory's .gitconfig. */
export const GITCONFIG = "[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n";
