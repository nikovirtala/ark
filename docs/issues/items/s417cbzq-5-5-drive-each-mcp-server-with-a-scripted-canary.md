# 5.5 Drive each MCP server with a scripted canary

## Goal
A contract suite: a scripted canary drives each server (init, list, write, verify, issues ready) against a temporary repository, three times, and a flaky pass is a fail.

## Notes
docs/05-factory-v1.md, Promotion step 2.

## Done when
- Three passes on main.
- An injected failure in one of three runs fails the suite.
