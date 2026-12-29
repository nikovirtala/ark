# @nikovirtala/deployment

## 0.1.1

### Patch Changes

- 4172442: Update the AWS SDK clients the package uses (`@aws-sdk/client-dynamodb`, `@aws-sdk/client-ssm` and `@aws-sdk/lib-dynamodb`) from the exact version 3.1173.0 to the range `^3.1182.0`. A new install takes a 3.x release from 3.1182.0 up (3.1198.0 is the newest today) instead of 3.1173.0, and in a fresh npm project `@aws-sdk/client-dynamodb` is installed once instead of twice. The package's code, types and exports are the same as in 0.1.0, and a project with a lockfile stays on the version it has until it updates.

## 0.1.0

### Minor Changes

- 2a48c3e: Add the deployment member: a project's pipeline run as a state machine (check, deploy with rollback triggers, smoke checks, deployment tasks run once, a freeze on failure), its freeze flag, ledger, settings schema, task protocol, smoke verdict and runner, provenance as GitHub deployments, the CDK target at `@nikovirtala/deployment/cdk`, and the `deploy` CLI. A prerelease at 0.x: the API can change until 1.0.
