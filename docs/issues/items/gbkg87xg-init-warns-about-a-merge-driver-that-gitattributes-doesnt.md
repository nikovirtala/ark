# init warns about a merge driver that .gitattributes doesn't name

## Summary
When `.gitattributes` holds its own lines for a log (so init keeps them), init still warns that `.gitattributes` names the merge driver `adr-index`, which the file does not.

## Steps to reproduce
1. Write `.gitattributes` by hand with only `docs/adr/events/** linguist-generated=true`, and set `index = "committed"` in adr.toml (the blog on 2026-11-29).
2. Run `adr init --setup` 0.10.0.

## Expected
One warning: the file holds its own `gitattributes.adr`, the merge driver line is missing, and `--force gitattributes.adr` adds it.

## Actual
Two warnings: the kept-piece one, and `.gitattributes names the merge driver adr-index for docs/adr/index.md, which this clone doesn't have`, though the file names no driver.

## Done when
- The case above prints no warning about a driver the file doesn't name, and says how to add the line.
