# 5.9 Promote releases to latest from promote.yml

## Goal
promote.yml moves latest per package with its own dist-tag-only trusted publisher, and is blocked while a freeze is open. It runs by hand until the bake (5.12) gates it.

## Notes
docs/05-factory-v1.md, Promotion. Niko configures npm's trusted publisher for promote.yml.

## Done when
- A promotion moves one package's latest.
- A test shows the workflow can't publish, and refuses while a freeze is open.
