# 3.8 Read the frame from main in every check

## Goal
Every check reads factory.toml, the rubric, the recipes and the prompts files from origin/main, never from the pull request's head.

## Notes
docs/05-factory-v1.md, The frame is read from main.

## Done when
- A pull request that raises its own limit in factory.toml still fails at the old one.
