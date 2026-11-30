# 5.19 Gate friction fixes on evals in promotion

## Goal
For a friction fix, each eval task built from the transcripts behind the issue runs five times against next and five against the old version; fixed means errors and retries per task fall by half and success doesn't fall.

## Notes
docs/05-factory-v1.md, Promotion step 3. Deferred: switched on when a friction issue is opened.

## Done when
- A fixture friction fix that halves the errors passes; one that doesn't fails.
