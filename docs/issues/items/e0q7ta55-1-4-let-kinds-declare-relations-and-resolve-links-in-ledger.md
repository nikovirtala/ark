# ark-package/1.4 Let kinds declare relations, and resolve links in ledger

## Goal
A kind declares the relations its records may start, and ledger follows links in both directions from those declarations.

## Notes
docs/design/ark-package.md, "Links". ARK-51, ARK-13 (the declaration that the refusal reads; `ark link` itself is 4.6). Touches `packages/ledger/src/kind/`, a new layer `packages/ledger/src/relations/` with its rank in `layers.test.ts`, `packages/ledger/src/index.ts` and README, `packages/adr/src/kind.ts`, `packages/issues/src/kind.ts`.

- A relation declares the kinds it may point at, how many a record may have, and what a link keeps. A kind also says which of its events carry a link (an issue's `opened` names a parent, a decision's `proposed` what it supersedes) and which record now stands for another (superseded, duplicate).
- ledger returns data: the link with what it keeps, and the id, title, state, resolution and stand-in of the record at the other end; and what is wrong with a link (missing target, wrong kind, used too often). It writes no message, because rule names and wording stay in the kinds.
- issues and adr declare the relations they have today, and nothing reads the result yet.
- `"plan"` isn't declared here. 4.8 adds it.

## Done when
- Property tests over generated logs of two example kinds: every link found forwards is found backwards, and none is found that isn't there
- Tests for a missing target, a wrong kind, one too many, a stand-in chain and a stand-in cycle
- adr's and issues' declarations are checked against their event schemas by a test, so a relation in one and not the other fails
- No test of adr or issues is changed
