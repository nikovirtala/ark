// Checks of who an agent is and of what it sends, taken out of a copy of the build one at a time:
// the agent name that ARK_AGENT must be, the lookup of a reason by a name that only an object's
// prototype has, and a reason of only blanks. The comparison fails and names the refusal.
import { after, before, describe, it } from "node:test";
import { openSuite } from "./mcp-mutation-support.mjs";

let suite;
before(async () => {
  suite = await openSuite();
});
after(async () => {
  await suite.close();
});

const AGENT = "const AGENT = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/;";

describe("a check of who an agent is taken out", () => {
  it("the characters of an agent name", async () => {
    await suite.found(
      (b) => b.change("ledger", AGENT, "const AGENT = /^.{1,64}$/;"),
      [/^(adr|issues) (cli|mcp): ARK_AGENT is a name with a slash/],
      [/must match/],
    );
  });

  it("the length of an agent name, made longer", async () => {
    await suite.found(
      (b) => b.change("ledger", AGENT, "const AGENT = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,64}$/;"),
      [/^(adr|issues) (cli|mcp): ARK_AGENT is a name of 65 characters/],
      [/must match/],
    );
  });

  it("the length of an agent name, made shorter, so that 64 characters no longer pass", async () => {
    await suite.different(
      (b) => b.change("ledger", AGENT, "const AGENT = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,62}$/;"),
      [/^(adr|issues) cli: ARK_AGENT is a name of 64 characters/],
      [/^\+.*must match/m],
    );
  });
});

describe("a check of what a client sends taken out", () => {
  it("Object.hasOwn, behind the reason of a tool that isn't listed", async () => {
    await suite.found(
      (b) =>
        b.change(
          "ledger",
          "const reason = Object.hasOwn(unavailable, name) ? unavailable[name] : void 0;",
          "const reason = unavailable[name];",
        ),
      [/tools named constructor and __proto__$/],
      [/unknown tool constructor/],
    );
  });

  it("a reason of only blanks", async () => {
    await suite.found(
      (b) =>
        b.change("ledger", 'if (r === "") throw new UsageError("--reason must not be empty");', ""),
      [/^issues cli: a close by an agent with a reason of only blanks$/],
      [/--reason must not be empty/],
    );
  });
});
