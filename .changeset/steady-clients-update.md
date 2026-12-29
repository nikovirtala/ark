---
"@nikovirtala/deployment": patch
---

Update the AWS SDK clients the package uses (`@aws-sdk/client-dynamodb`, `@aws-sdk/client-ssm` and `@aws-sdk/lib-dynamodb`) from the exact version 3.1173.0 to the range `^3.1182.0`. A new install takes a 3.x release from 3.1182.0 up (3.1198.0 is the newest today) instead of 3.1173.0, and in a fresh npm project `@aws-sdk/client-dynamodb` is installed once instead of twice. The package's code, types and exports are the same as in 0.1.0, and a project with a lockfile stays on the version it has until it updates.
