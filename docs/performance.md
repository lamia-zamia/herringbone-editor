# Computational performance

G9 keeps the production generator and PNG codec in TypeScript/JavaScript. Generation uses the original ordered candidate lookup and bounded byte grids. The standalone export moves PNG encoding off the main thread. The existing Canvas display uses the same source coordinate system and CPU pixel buffers.

- [Source audit and extension call sites](performance-audit.md)
- [Open-source and WebAssembly candidates](performance-candidates.md)
- [Browser workflows and renderer evaluation](performance-rendering.md)

## Computational benchmark

Run `node benchmarks/core.mjs` with Node 24. To reproduce the baseline at `053db94a74791b0fc809c66cd6b708e91a818b29`, copy `benchmarks/core.mjs` and `benchmarks/artwork.mjs` to that revision and install its locked dependencies with `npm ci`. Set `HERRINGBONE_REFERENCE_MANIFEST` in the shell for both runs to include local input. The public benchmark only requires synthetic inputs. The reference corpus stays outside the repository.

Each workload starts a fresh process. Fixture generation, file reads and module loading precede the timed region. The first call is cold with respect to the operation, and the next ten produce warm median and p90. Repeated generation times five distinct seeds per call and retains all five outputs until the call completes. Node 24.18.0, V8 13.6, Windows 11 build 26300, Ryzen 7 7745HX (16 logical CPUs), 31.2 GiB RAM. Times are elapsed milliseconds. RSS is each isolated process's high-water mark, including fixture setup. The runner reports setup high-water and post-call heap and ArrayBuffer deltas separately. These snapshots capture live and not-yet-collected allocations, rather than total bytes allocated. Use the browser harness for worker startup, delivery, interaction and first-frame timings.

| Workload | Cold ms, before → after | Warm median ms, before → after | Warm p90 ms, before → after | Peak RSS MiB, before → after |
| --- | ---: | ---: | ---: | ---: |
| Synthetic atlas import, 128 tiles | 99.3 → 81.9 | 62.6 → 53.6 | 70.3 → 61.3 | 166 → 184 |
| Synthetic atlas export, one edited tile | 125.9 → 115.7 | 120.0 → 114.9 | 133.8 → 121.3 | 147 → 149 |
| Reference import, 31 atlases | 259.2 → 272.0 | 164.6 → 169.3 | 173.5 → 197.0 | 183 → 176 |
| Reference atlas parse from decoded samples | 11.9 → 14.0 | 8.4 → 9.2 | 9.5 → 11.6 | 128 → 131 |
| Corner map 128 × 128 | 6.4 → 3.4 | 2.1 → 0.8 | 2.5 → 1.0 | 80 → 79 |
| Corner map 1024 × 768 | 64.2 → 20.5 | 48.1 → 9.0 | 59.6 → 13.4 | 182 → 104 |
| Corner map 3072 × 2048 | 661.8 → 76.4 | 530.1 → 59.5 | 611.0 → 73.4 | 437 → 216 |
| Edge map 3072 × 2048 | 550.9 → 57.9 | 634.8 → 35.1 | 820.9 → 40.6 | 564 → 212 |
| Five corner map seeds, 1024 × 768 | 268.7 → 68.6 | 195.6 → 35.0 | 211.0 → 38.9 | 341 → 183 |
| Public validator, large generated layout | 281.3 → 317.3 | 285.1 → 284.2 | 304.0 → 294.7 | 427 → 468 |
| Compose 3072 × 2048 RGBA from placements | 103.3 → 102.2 | 97.6 → 79.2 | 125.2 → 85.4 | 358 → 293 |

The codec, atlas parsing, public validation and standalone raster composition used identical production implementations on both runs. Their rows indicate observation and setup/GC variation. Successful generation previously paid the separate contact scan before posting the result. The public validator still supports sparse external layouts with very large coordinates. The largest corner workload's post-call heap delta dropped from 238 to 99 MiB. The edge workload dropped from 321 to 104 MiB. Ordered placements still allocate JS objects, and repeated responses still cross the worker boundary by structured clone.

| Artwork workload on a 4096 × 2048 generated map | Cold ms | Warm median ms | Peak RSS MiB | Max sampled ArrayBuffer delta |
| --- | ---: | ---: | ---: | ---: |
| 128 stroke dispatches over 4096 source points | 5.49 | 4.20 | 102 | 25.1 MiB |
| Update one sample and enumerate repeated preview instances | 2.12 | 0.66 | 79 | 1.72 MiB |
| Transform a 32,768-pixel marquee | 3.23 | 1.34 | 78 | 0.75 MiB |
| Undo and redo the transform | 0.10 | 0.006 | 79 | 0 |

These artwork paths retained the same code. The strokes still copy changed tiles to preserve revision snapshots. React dispatch, pointer scheduling, Canvas backing storage and raster uploads belong to the separate browser profile.

## Decisions and verification

Dense planes retain the STB padding, initialization, repetition pass, candidate order and injected RNG validation. No public API or portable format changed. Existing C-generated STB fixtures check map samples in both modes. The lattice boundary tests exercise maximum-width and maximum-height strips, exact coverage, valid contacts and safe-integer RNG consumption. The independent extractor manifest covers 31 templates and 1,780 tiles. Pillow compared 3,246,786 RGBA pixels across the original and exported atlases. The browser export tests exercise exact samples and cancellation without detaching the source.

The Rust PNG experiment reduced end-to-end atlas opening time but accepted malformed or oversized streams rejected by the editor. The pinned candidate remains an opt-in benchmark and adds no production dependency or toolchain requirement. A single-pass decoder must meet the existing chunk and exact-inflate diagnostics before replacing the current bounded preflight and decoder. Keep the current encoder's compression setting for reference atlas size. Row copying, artwork callbacks and undo remain in TypeScript. The browser profile identifies further work in repeated-placement redraws and region reads, while zoom and pan reuse the Canvas raster. No WebGL/WebGPU rollout is warranted for the measured path.
