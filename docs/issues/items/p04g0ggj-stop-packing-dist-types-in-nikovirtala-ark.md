# Stop packing dist/types in @nikovirtala/ark

## Goal
@nikovirtala/ark exports only ./package.json (ADR-0036, ark-package/3.4), so nothing resolves its declaration files, but `pnpm pack` in packages/ark still packs all 111 files of `dist/types` (`files` lists `dist`). The package ships declarations that no export points to.

## Notes
Found by ark-package/3.4 (?136), which was told to leave `files` as it is. `tsc -b` writes `dist/types` because the workspace's own references (ledger) and the type check need them; only the published tarball has no use for them. `files` could name `dist/*.js` and `dist/*.js.map`, or the tsconfig could write the declarations outside `dist`. ?139 (3.7) changes the package's contents again when it bundles ledger, so the choice may belong there.

## Done when
- `pnpm pack` in packages/ark lists no file under `dist/types`
- `pnpm build` and the type check still pass
