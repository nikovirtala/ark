# ark-package/6 Release 0.1.0 and switch

## Goal
0.1.0 goes to `next`, kiro-remote runs it first, then `latest`, then the other repositories, and ark's own repository last.

## Done when
- `npm view @nikovirtala/ark dist-tags` shows `latest` on a 0.1 release, and adr, issues and ledger are deprecated with a message that names it
- No repository of the owner starts an `adr` or `issues` MCP server any more: each has one `ark` entry, and its log verifies
- No file under any of their logs changed in the move, apart from ark's own scopes
