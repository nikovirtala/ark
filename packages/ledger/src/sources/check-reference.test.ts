import { describe, expect, it } from "vitest";
import { checkReference, type SourceEntry } from "./check-reference.js";

const ID = "k3f9q8a1";
const OTHER = "m2x7p4d2";

interface Log extends SourceEntry<string> {
  readonly name: string;
}
const cached: Log = { name: "cached", subjects: new Map([[ID, "the subject"]]) };
const uncached: Log = { name: "uncached", subjects: null };
const sources: ReadonlyMap<string, Log> = new Map([
  ["cached", cached],
  ["uncached", uncached],
]);
const local = {
  has: (id: string) => id === ID || id === OTHER,
  folded: (id: string) => id === ID,
};
const check = (ref: string, s: ReadonlyMap<string, Log> | null = sources) =>
  checkReference<string, Log>(ref, { local, sources: s });

describe("checkReference, local references", () => {
  it("is local-missing, local-unfolded or found-local, whatever sources holds", () => {
    for (const s of [sources, null, new Map<string, Log>()]) {
      expect(check("r4tw9xd1", s)).toEqual({ result: "local-missing" });
      expect(check(OTHER, s)).toEqual({ result: "local-unfolded" });
      expect(check(ID, s)).toEqual({ result: "found-local" });
    }
  });

  it("treats the empty string as a local reference", () => {
    expect(check("")).toEqual({ result: "local-missing" });
  });
});

describe("checkReference, qualified references", () => {
  it("is found with the log and the subject", () => {
    expect(check(`cached:${ID}`)).toEqual({
      result: "found",
      log: cached,
      subject: "the subject",
      source: "cached",
      id: ID,
      idValid: true,
    });
  });

  it("is not-in-source with the log for an id the cached source lacks", () => {
    expect(check(`cached:${OTHER}`)).toEqual({
      result: "not-in-source",
      log: cached,
      source: "cached",
      id: OTHER,
      idValid: true,
    });
  });

  it("is unchecked with the log for a source that isn't cached", () => {
    expect(check(`uncached:${ID}`)).toEqual({
      result: "unchecked",
      log: uncached,
      source: "uncached",
      id: ID,
      idValid: true,
    });
  });

  it("is unchecked with a null log when sources aren't loaded", () => {
    expect(check(`cached:${ID}`, null)).toEqual({
      result: "unchecked",
      log: null,
      source: "cached",
      id: ID,
      idValid: true,
    });
  });

  it("is unknown-source for a valid name that sources lacks", () => {
    expect(check(`gone:${ID}`)).toEqual({
      result: "unknown-source",
      source: "gone",
      id: ID,
      idValid: true,
    });
  });

  it("is malformed-source for a name that isn't a source name, with sources loaded", () => {
    const long = "a".repeat(33);
    expect(check(`${long}:${ID}`)).toEqual({
      result: "malformed-source",
      source: long,
      id: ID,
      idValid: true,
    });
    expect(check(`Cached:${ID}`)).toMatchObject({ result: "malformed-source", source: "Cached" });
    expect(check(`:${ID}`)).toMatchObject({ result: "malformed-source", source: "" });
    expect(check(`1a:${ID}`)).toMatchObject({ result: "malformed-source" });
  });

  it("accepts a source name of exactly 32 characters", () => {
    const name = "a".repeat(32);
    expect(check(`${name}:${ID}`)).toMatchObject({ result: "unknown-source", source: name });
  });

  it("is unchecked, not malformed-source, when sources === null", () => {
    for (const ref of [`${"a".repeat(33)}:${ID}`, `Cached:${ID}`, `:${ID}`]) {
      expect(check(ref, null)).toMatchObject({ result: "unchecked", log: null });
    }
  });

  it("splits at the first colon", () => {
    expect(check(`cached:${ID}:x`)).toMatchObject({
      result: "not-in-source",
      source: "cached",
      id: `${ID}:x`,
      idValid: false,
    });
  });

  it("says idValid false on every qualified result", () => {
    const withSubject: Log = { name: "n", subjects: new Map([["12", "number"]]) };
    const map = new Map<string, Log>([
      ["cached", cached],
      ["uncached", uncached],
      ["numbers", withSubject],
    ]);
    const bad = (ref: string, s: ReadonlyMap<string, Log> | null = map) =>
      checkReference<string, Log>(ref, { local, sources: s });
    expect(bad("numbers:12")).toMatchObject({ result: "found", idValid: false, subject: "number" });
    expect(bad("cached:12")).toMatchObject({ result: "not-in-source", idValid: false });
    expect(bad("uncached:12")).toMatchObject({ result: "unchecked", idValid: false });
    expect(bad("cached:12", null)).toMatchObject({ result: "unchecked", idValid: false });
    expect(bad("gone:12")).toMatchObject({ result: "unknown-source", idValid: false });
    expect(bad("Gone:12")).toMatchObject({ result: "malformed-source", idValid: false });
    for (const id of ["", "K3F9Q8A1", "k3f9q8a", "k3f9q8a1x", "k3f9q8ai", "?42"]) {
      expect(bad(`gone:${id}`)).toMatchObject({ result: "unknown-source", idValid: false });
    }
  });
});
