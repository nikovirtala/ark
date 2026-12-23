---
"@nikovirtala/ledger": patch
---

`serveMcp` runs on `@modelcontextprotocol/server` 2.6.0 (exact pin, from 2.4.0), and hands the served skills to the SDK through its `extensions` option, because the SDK deprecates `attach`. Tools, resources, prompts and skills answer as before. The SDK brings `@opentelemetry/api` as a new dependency; ark doesn't turn telemetry on.
