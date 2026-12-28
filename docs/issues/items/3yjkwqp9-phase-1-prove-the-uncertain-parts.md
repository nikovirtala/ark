# ark-package/1 Prove the uncertain parts

## Goal
The relation layer moves into ledger, and ledger's server is built per connection from the specs of several kinds, both inside today's packages. A comparison with the published 0.12.0 shows that nobody can tell.

## Done when
- The comparison of 1.1 and 1.2 finds no difference between the workspace build and the published 0.12.0, on ark's own logs and on the fixture with broken links
- Only one module of issues' library imports adr's kind, the one that names the kinds; `log.ts`, `sources.ts` and `verify.ts` don't
- One server built from two specs lists the same over stdio and over HTTP
- No assertion of an existing test was changed
