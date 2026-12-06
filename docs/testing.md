# Tests and fixtures

Run the CI checks with Node 24.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Playwright runs against the production preview in Chromium. Its test command builds the application first.

```sh
npx playwright install --only-shell chromium
npm run test:e2e
```

CI also builds twice and compares the SHA-256 hashes of the files in `dist/`.

The artwork-host browser fixture exercises edits, raw snapshot round trips and save points through the embedded editor. It switches to a separate read-only viewport, checks that the artwork history is protected while hidden, then returns to the same artwork camera.

## Regenerate fixtures

Each generator requires Python and Pillow.

```sh
python tests/fixtures/png/generate.py
python tests/fixtures/atlas/generate.py /path/to/wangtiles.py
python tests/fixtures/generation/generate.py /path/to/stb_herringbone_wang_tile.h /path/to/c-compiler
```

- `tests/fixtures/png` uses Pillow to write sample PNGs and compute expected RGBA hashes.
- `tests/fixtures/atlas` uses an independent extractor, `wangtiles.py`, for expected slot positions, labels and payload palettes. Supply your own copy. The full atlases use multiple labels per family and unequal variation axes to expose loop-order and axis errors.
- `tests/fixtures/generation` uses upstream STB v0.7 with mulberry32. The C harness gives each tile a distinct colour so tests can compare placements pixel by pixel. The compiler must accept `-I <dir> -o <exe> <source>`.

## Local reference data

To compare the importer against a local atlas collection, set this in `.env.local` and run `npm test`.

```dotenv
HERRINGBONE_REFERENCE_MANIFEST=/path/to/wang-template-manifest.json
```

The manifest uses `schema_version: 1` and a `templates` array of [extractor reports](../tests/reference-report.ts). Each report points to the source PNG and includes the decoded header, layout, connector positions, tile bounds and assignments, and payload colour counts. Keep the manifest and source PNGs outside the repository.

## Performance

Run `node benchmarks/core.mjs` with Node 24. Set `HERRINGBONE_REFERENCE_MANIFEST` in the process environment to add the local corpus. Run `npm run build` and `npx playwright test -c benchmarks/browser.config.ts` for the synthetic Chromium workflows. The [performance report](performance.md) describes the workloads, memory measurements and comparisons.
