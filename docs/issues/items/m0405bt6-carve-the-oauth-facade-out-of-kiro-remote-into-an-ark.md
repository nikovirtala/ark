# Carve the OAuth facade out of kiro-remote into an ark package

## Problem
kiro-remote has an OAuth 2.1 facade in front of Cognito (`packages/auth`, plus the HTTP adapter `packages/api/src/facade.ts`): discovery, Client ID Metadata Documents with an SSRF guard, dynamic client registration, PKCE, one-time codes sealed with KMS, and the token verifier. longplay copied it on 17 November 2026 from kiro-remote at `025ad4f` into `infra/runtime/identity/`, `infra/lib/platform/identity/oauth-facade.ts` and `infra/test/identity/` (30 files, each starting "Copied from nikovirtala/kiro-remote <path> at 025ad4f"). longplay's decision `7jfn8ynp` and its design ("The OAuth facade comes from kiro-remote") chose a copy over a shared package for three reasons: longplay was the only other consumer, a package would need publishing and versioning, and the two could diverge because Apple sign-in and the approval step are longplay's.

What happened since, read on 12 December 2026:

- **Fixes had to be ported by hand from day one.** Three kiro-remote auth fixes landed after `025ad4f` on the same day (`77fdd9e` expired OAuth state is absent and the transaction is consumed, `a7b86d6` dynamically registered clients expire after 180 days unless used, `b325e14` pre-registered clients are a facade allow-list without Cognito app clients), and longplay ported them by hand in `f154d00` and `b530bad`.
- **The logic barely diverged.** Comparing the code with comments stripped, `metadata.ts`, `register.ts`, `pkce.ts` and `cognito.ts` are identical, and `authorize.ts` (17 lines), `callback.ts` (15), `cimd.ts` (12), `kms.ts` (30), `token.ts` (9), `clients.ts` (2), `config.ts` (2) and `types.ts` (1) differ by about 90 lines in all, of roughly 1,700. Apple and the approval step live outside these files.
- **The improvements went one way.** longplay's copy is now the stronger one, and kiro-remote has none of it: KMS calls bound to an encryption context (`OAUTH_CODE_ENCRYPTION_CONTEXT`, `purpose: oauth-code`, added in the copy itself, `a1e9c59`), with the callback's and token functions' key grants allowing only that context and no other key, so the `{ user_id, service }` ciphertexts of LinkedServices and the codes can't open each other (`infra/lib/platform/identity/oauth-facade.ts`), behind a `KmsSender` port that tests fake; errors that keep their cause (`CimdError` takes `ErrorOptions`, and the CIMD `catch` blocks pass `{ cause: error }`, `e4fb2dd`); and the log of the CIMD client id's path and why a callback was refused (`db60810`).
- **Publishing and versioning is solved here.** ark publishes its packages with independent versions, and `@nikovirtala/deployment` is the same move: carved out of longplay's deployment model, now used by kiro-remote.

Security code is the worst code to keep in step by hand: a missed port is a hole, and nothing tells the other copy it is behind.

## Proposal
An ark package (a plain name in ark's style, for example `@nikovirtala/oauth-facade`) with the facade's handlers, its HTTP adapter, the storage and KMS ports, the token verifier and the CDK construct, shipped together as `deployment` ships its construct. Start from longplay's copy, the stronger one, and make what genuinely differs configuration:

- the scopes, as a list (kiro-remote's and longplay's sets differ), keeping the rule of forwarding the full qualified scope set to Cognito
- the upstream sign-in (kiro-remote's passkey routes, longplay's Sign in with Apple) and an approval hook for longplay's member approval
- the logger and redactor, as ports, so longplay keeps its observability module and its `Secret` and `Redactor`, and kiro-remote its own
- the KMS encryption context, defaulting to `purpose: oauth-code`
- the CIMD allowed hosts and the pre-registered clients

kiro-remote and longplay then depend on the package and delete their copies, each with an ADR of its own (longplay's supersedes the copy part of `7jfn8ynp`), and kiro-remote gains the encryption context and the error causes on the way. A mini design in ark comes first, with the file map and the differences above as its evidence.

This is for the two AWS projects that run the facade. A server on Cloudflare Workers (the blog's proposed MCP server) has the Workers OAuth Provider for the same job and is not a consumer.

## Alternatives
- **Keep the copies and port fixes by hand** (today). It costs nothing until a fix is missed; the one-way drift above shows that it is already being missed.
- **Make longplay depend on kiro-remote's package directly.** kiro-remote's `packages/auth` depends on `@nikovirtala/kiro-remote-core` for its repository and redaction, so longplay would take kiro-remote's domain with it.
- **A repository of its own** instead of an ark package. Possible, but it would rebuild the release machinery ark already has for `deployment`.

## Done when
- An ADR in ark records the package: its name, what is configurable, and `@nikovirtala/deployment` and longplay's `7jfn8ynp` as prior art.
- The package is published from ark with the handlers, the HTTP adapter, the ports, the token verifier and the CDK construct, built from longplay's copy, and its tests cover what both copies' tests cover.
- The KMS encryption context and the error causes are in the package, with tests.
- An issue is open in kiro-remote and in longplay for moving onto the package and deleting the copy, each naming the ADR that decision needs.
