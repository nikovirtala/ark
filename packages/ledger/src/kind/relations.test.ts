import { describe, expect, it } from "vitest";
import { KindDefinitionError } from "../errors.js";
import { noteKind, tagKind, taskKind } from "../testing/relation-kinds.js";
import { defineKind, eventType } from "./define.js";
import { declareRelations, type RelationDeclaration, writableRelations } from "./relations.js";

const events = {
  made: eventType<{ title: string; of?: string }>()({
    data: { type: "object", properties: { title: { type: "string" }, of: { type: "string" } } },
    allowedIn: [],
    to: "on",
  }),
  tied: eventType<{ to: string }>()({
    data: { type: "object", required: ["to"], properties: { to: { type: "string" } } },
    allowedIn: "any",
    to: null,
  }),
  cleared: eventType()({ data: { type: "object" }, allowedIn: "any", to: null }),
} as const;

const declare = declareRelations<typeof events, { readonly title: string }>();
const describeIt = () => ({ title: "", resolution: null });

/** A valid declaration; each case below breaks one thing. */
const valid = declare({
  relations: { tied: { to: ["things"] }, "made-of": { to: ["things"], max: 1 } },
  events: {
    made: {
      carries: ["made-of"],
      add: (d) => (d.of === undefined ? [] : [{ rel: "made-of", to: d.of }]),
    },
    tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.to }] },
  },
  standIn: "made-of",
  linkEvent: "tied",
  describe: describeIt,
});

const define = (relations: RelationDeclaration | undefined) =>
  defineKind({
    name: "thing",
    schema: "thing/v1",
    states: ["on"],
    events,
    initial: "made",
    reduce: (state: { readonly title: string } | null) => state ?? { title: "" },
    project: (s) => s.id,
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: "docs/things",
    sourceName: "things",
    options: undefined,
    ...(relations === undefined ? {} : { relations }),
  });

const refused = (relations: RelationDeclaration, message: RegExp) => {
  const run = () => define(relations);
  expect(run).toThrow(KindDefinitionError);
  expect(run).toThrow(message);
};

describe("a kind's relations", () => {
  it("are kept on the definition, and a kind without any starts no links", () => {
    expect(define(valid).def.relations).toBe(valid);
    expect(define(undefined).def.relations).toBeUndefined();
    expect(taskKind.def.relations?.standIn).toBe("duplicate-of");
    expect(noteKind.def.relations?.standIn).toBe("replaced-by");
  });

  it("refuse what the types can't: names, kinds, limits and kept fields", () => {
    const rel = (def: object) =>
      ({ ...valid, relations: { ...valid.relations, tied: def } }) as never;
    refused(rel({ to: [] }), /relation "tied": to must name at least one kind/);
    refused(rel({ to: ["Things"] }), /not a kind name/);
    refused(rel({ to: ["things", "things"] }), /to lists a kind twice/);
    refused(rel({ to: ["things"], max: 0 }), /max must be a whole number of at least 1/);
    refused(rel({ to: ["things"], max: 1.5 }), /max must be a whole number/);
    refused(rel({ to: ["things"], keeps: { plan: ["phase"] } }), /keeps names "plan", not in to/);
    refused(
      rel({ to: ["things"], keeps: { things: [] } }),
      /keeps for "things" must list at least one/,
    );
    refused(rel({ to: ["things"], keeps: { things: ["a", "a"] } }), /lists a field twice/);
    refused(
      rel({ to: ["things"], keeps: { things: ["rel"] } }),
      /names "rel", which isn't a field name/,
    );
    refused(rel({ to: ["things"], keeps: { things: ["Phase"] } }), /names "Phase"/);
    refused(
      { ...valid, relations: { Tied: { to: ["things"] } } } as never,
      /relation "Tied": the name must match/,
    );
    refused({ ...valid, relations: {} }, /names undeclared relation/);
  });

  it("refuse an event type the kind doesn't have, and relations an event doesn't declare", () => {
    const events = valid.events as Record<string, unknown>;
    refused(
      { ...valid, events: { ...events, ghost: { carries: [] } } } as never,
      /"ghost" is not an event type/,
    );
    refused(
      { ...valid, events: { ...events, tied: { carries: ["nope"], add: () => [] } } } as never,
      /names undeclared relation "nope"/,
    );
    refused(
      { ...valid, events: { ...events, cleared: { carries: [], clear: ["nope"] } } } as never,
      /names undeclared relation "nope"/,
    );
  });

  it("refuse an event that carries nothing it reads, or reads what it doesn't carry", () => {
    const events = valid.events as Record<string, unknown>;
    refused(
      { ...valid, events: { ...events, cleared: { carries: [], add: () => [] } } } as never,
      /reads links but carries no relation/,
    );
    refused(
      { ...valid, events: { ...events, cleared: { carries: ["tied"] } } } as never,
      /carries "tied" but neither adds nor removes/,
    );
    refused(
      { ...valid, events: { ...events, cleared: { carries: [] } } } as never,
      /carries no relation and clears none/,
    );
    refused(
      {
        ...valid,
        events: { ...events, cleared: { carries: ["tied", "tied"], add: () => [] } },
      } as never,
      /carries lists one twice/,
    );
  });

  it("refuse a relation that no event carries", () => {
    refused(
      { ...valid, events: { made: valid.events.made } } as never,
      /relation "tied" is carried by no event/,
    );
  });

  it("refuse a stand-in that isn't a relation or may have more than one target", () => {
    refused({ ...valid, standIn: "nope" }, /standIn "nope" is not a relation/);
    refused({ ...valid, standIn: "tied" }, /standIn "tied" must have max: 1/);
  });

  it("let a kind that only receives links describe its records and declare nothing else", () => {
    const only = declare({ describe: describeIt });
    expect(only.relations).toEqual({});
    expect(only.events).toEqual({});
    expect(define(only).def.relations).toBe(only);
    expect(tagKind.def.relations?.relations).toEqual({});
  });

  it("refuse a link or unlink event that isn't an event which carries links", () => {
    const events = valid.events as Record<string, unknown>;
    refused(
      { ...valid, linkEvent: "ghost" } as never,
      /linkEvent "ghost" is not an event type that carries links/,
    );
    refused(
      { ...valid, linkEvent: "cleared" } as never,
      /linkEvent "cleared" is not an event type that carries links/,
    );
    refused(
      { ...valid, linkEvent: "constructor" } as never,
      /linkEvent "constructor" is not an event type/,
    );
    refused(
      {
        ...valid,
        events: { ...events, made: { carries: ["made-of"], remove: () => [] } },
        linkEvent: "made",
      } as never,
      /linkEvent "made" is not an event type that carries links and reads them with `add`/,
    );
    refused(
      { ...valid, unlinkEvent: "tied" } as never,
      /unlinkEvent "tied" is not an event type that carries links and reads them with `remove`/,
    );
    const withRemove = {
      ...valid,
      events: { ...events, cleared: { carries: ["tied", "made-of"], remove: () => [] } },
    };
    refused(
      { ...withRemove, linkEvent: undefined, unlinkEvent: "cleared" } as never,
      /unlinkEvent needs a linkEvent/,
    );
    refused(
      {
        ...valid,
        events: {
          ...events,
          tied: { carries: ["tied"], add: () => [] },
          cleared: { carries: ["tied", "made-of"], remove: () => [] },
        },
        linkEvent: "tied",
        unlinkEvent: "cleared",
      } as never,
      /unlinkEvent "cleared" carries "made-of", which linkEvent doesn't/,
    );
  });

  it("refuse a prefix flag that is not true or false", () => {
    refused({ ...valid, prefix: "yes" } as never, /relations.prefix must be true or false/);
  });

  it("refuse a stand-in that is a name an object has", () => {
    refused({ ...valid, standIn: "constructor" }, /standIn "constructor" is not a relation/);
  });

  it("refuse a declaration without `describe`", () => {
    refused({ ...valid, describe: undefined } as never, /relations.describe must be a function/);
  });

  it("are checked by the compiler where they can be", () => {
    declare({
      relations: { tied: { to: ["things"] } },
      events: {
        // @ts-expect-error `loose` isn't an event type of the kind
        loose: { carries: ["tied"], add: () => [] },
      },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things"] } },
      events: {
        // @ts-expect-error `typo` isn't a declared relation
        tied: { carries: ["typo"], add: () => [] },
      },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things"] } },
      events: {
        // @ts-expect-error a read can only name a declared relation
        tied: { carries: ["tied"], add: (d) => [{ rel: "typo", to: d.to }] },
      },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things"] } },
      events: {
        // @ts-expect-error `data` has the shape of the event's data: `tied` has no `parent`
        tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.parent }] },
      },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things"] } },
      events: { cleared: { carries: [], clear: ["tied"] } },
      // @ts-expect-error a stand-in is a declared relation
      standIn: "typo",
      describe: describeIt,
    });
    declare({
      // @ts-expect-error a kept field is a field of some event's data: `nowhere` is none
      relations: { tied: { to: ["things", "plan"], keeps: { plan: ["nowhere"] } } },
      events: { tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.to }] } },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things", "plan"], keeps: { plan: ["of"] } } },
      events: { tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.to }] } },
      describe: describeIt,
    });
    declare({
      relations: { tied: { to: ["things"] } },
      events: { tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.to }] } },
      // @ts-expect-error the link event is an event type of the kind
      linkEvent: "ghost",
      describe: describeIt,
    });
    expect(true).toBe(true);
  });
});

describe("the relations a person can write", () => {
  it("are the ones the link event carries, in declaration order", () => {
    expect(writableRelations(taskKind)).toEqual(["part-of", "depends-on", "implements"]);
    expect(writableRelations(noteKind)).toEqual(["cites"]);
  });

  it("are the ones that may point at a kind of target, registered or not", () => {
    expect(writableRelations(taskKind, { to: "plan" })).toEqual(["implements"]);
    expect(writableRelations(taskKind, { to: "tags" })).toEqual(["depends-on"]);
    expect(writableRelations(taskKind, { to: "tasks" })).toEqual(["part-of", "depends-on"]);
    expect(writableRelations(noteKind, { to: "notes" })).toEqual(["cites"]);
    expect(writableRelations(taskKind, { to: "nowhere" })).toEqual([]);
  });

  it("leave out what other events set: a duplicate, a replacement", () => {
    expect(Object.keys(taskKind.def.relations?.relations ?? {})).toContain("duplicate-of");
    expect(writableRelations(taskKind)).not.toContain("duplicate-of");
    expect(Object.keys(noteKind.def.relations?.relations ?? {})).toContain("replaced-by");
    expect(writableRelations(noteKind)).not.toContain("replaced-by");
  });

  it("are none for a kind with no link event, or with no relations", () => {
    expect(writableRelations(define(valid))).toEqual(["tied"]);
    expect(writableRelations(define({ ...valid, linkEvent: undefined } as never))).toEqual([]);
    expect(writableRelations(define(undefined))).toEqual([]);
    expect(writableRelations(tagKind)).toEqual([]);
  });
});
