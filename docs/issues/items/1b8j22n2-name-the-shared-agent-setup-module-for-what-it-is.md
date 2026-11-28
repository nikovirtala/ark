# Name the shared agent-setup module for what it is

## Goal
ledger's `surfaces/ark-setup.ts` and its `arkSetup`, `arkLogs`, `arkShared`, `arkServers` and `arkDefaultLogs` build the setup of any repository since ?74, not ark's.

## Notes
Left named as they were in ?74 to keep that change reviewable; `toolSetup` is the entry the tools call. A rename touches the exports of @nikovirtala/ledger, so it belongs in a change with a changeset.

## Done when
- The module and its exports no longer say ark where they mean the shared setup, and the old names are gone.
- Every caller and the design doc use the new names.
