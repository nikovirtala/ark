# ark-package/7.6 Release the declared verbs

## Goal
The release with the generated commands goes through `next` and the ring to `latest`.

## Notes
The owner's part: merging the version pull request and running `promote.yml`, with every step written on this issue. A run and not a pull request. The last closes of the plan may have a pull request of their own, since no more work follows.

## Done when
- `npm view @nikovirtala/ark dist-tags` shows it on `latest`
- The ring ran it, and no open issue names a problem with it
