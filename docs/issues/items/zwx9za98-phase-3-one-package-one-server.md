# ark-package/3 One package, one server

## Goal
adr and issues live in `packages/ark` as kinds, behind the binaries `ark`, `adr` and `issues`, and `ark mcp` serves both. Tool names are still today's. Nothing is published.

## Done when
- The packed package, installed in an empty repository without the workspace, gives `ark`, `adr` and `issues`
- Run from that package, `adr`, `issues`, `ark adr` and `ark issues` show no difference from 0.12.0 in the comparison
- `ark mcp` lists the same 32 tools as the two 0.12.0 servers together with every policy on, 28 with `mcp_can_decide` off, the same over stdio and HTTP, and refuses every call the two servers refuse
