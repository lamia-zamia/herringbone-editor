# Browser performance

Run the browser benchmark from the upstream checkout after installing Chromium with Playwright.

```sh
npm run build
npx playwright test -c benchmarks/browser.config.ts
```

The runner serves the production build at `/herringbone-editor/` on port 4193 and emits JSON with individual samples. It uses one Chromium page with a 1440 × 900 viewport and device scale factor 1. `HERRINGBONE_BROWSER_RUNS` changes the default five repetitions. Set `HERRINGBONE_BROWSER_BUILD_ROOT` to an absolute path for another upstream checkout with dependencies installed and a production build. Compare revisions sequentially with the same browser and no other intensive processes.

The atlas fixture has a 128-pixel short side, 16 tiles, one solid tile for the fill workload, and seeded color variation elsewhere. It produces a 1036 × 1302 atlas and a 798,586-byte PNG on the baseline. The small map is 3072 × 2048 with roughly 206 placements. The medium and large maps use a separate two-tile fixture with a 16-pixel short side. Their dimensions are 1024² and 3072², with about 2,096 and 18,576 placements. Each measured regeneration changes the seed through the settings field. The first import and first map run in a fresh page. Repeated jobs run in that page and the application creates a fresh worker for each job.

Timing starts in the browser's capture phase of the triggering input event. The first and last frame timestamps come from the second animation-frame callback after a Canvas upload or a viewport or overlay mutation. This bounds browser presentation without reading back a Canvas or taking screenshots during the sample. Continuous gestures send 12 or 18 real pointer moves. Use their first-frame and largest frame-gap measurements for responsiveness. Driver pacing contributes to total gesture duration. Export ends at the download link activation. File-picker time and download disk writes are outside that measurement.

Construction and synchronous `postMessage` times measure the page side of worker submission. The worker round trip includes script initialization, computation and result delivery. The tiny-worker control runs a 1 × 1 map in a fresh and a reused worker to estimate startup without a meaningful map workload. A dedicated echo worker isolates structured clones of 18,576 placement objects and compares cloning and transferring a 36 MiB buffer. For the buffer case, the return leg transfers in both variants. These controls describe transport costs rather than replacing application measurements.

The page samples its JavaScript heap on animation frames and Canvas uploads, counts `ImageData` byte sizes and measures the time spent submitting `putImageData` calls. Chromium DevTools reports backing storage at the start and end of each sample. Those values can overlap the sampled heap and should not be added. Native Canvas backing surfaces, GPU allocations and independent worker heaps are outside these counters. Paint, rasterization, compositor scheduling and application work after a worker reply contribute to the remaining latency. The browser's long-task and largest frame-gap measurements describe main-thread responsiveness from different points of observation.

## Measurements

Windows 11 build 26300, Ryzen 7 7745HX with 16 logical CPUs, 31.2 GiB RAM, Node 24.18.0, Chromium 159.0.8154.6 in headless mode. The comparison uses the production build of upstream `053db94` and the G9 build with indexed generation and worker PNG export. Repeated rows report the median of five runs per build. Rows marked first use one sample per build. Times are milliseconds. Heap growth is the largest sampled page heap minus the starting heap, in MiB.

| Workflow | First frame or download before → after | Largest frame gap before → after | Page heap growth before → after |
| --- | ---: | ---: | ---: |
| Atlas import, first | 137.0 → 143.9 | 33.4 → 50.0 | 9.25 → 9.26 |
| Atlas import, repeat | 145.9 → 154.6 | 49.9 → 50.0 | 7.68 → 7.68 |
| Atlas PNG export | 130.8 → 171.9 | 116.7 → 16.7 | 27.12 → 0.11 |
| Small map, first | 46.8 → 46.0 | 16.7 → 16.7 | 1.18 → 1.18 |
| New seed, small map | 40.8 → 40.5 | 16.8 → 16.7 | 1.00 → 1.00 |
| New seed, medium map | 41.4 → 41.2 | 16.7 → 16.7 | 9.39 → 9.35 |
| New seed, large map | 175.4 → 116.5 | 66.7 → 66.7 | 50.50 → 50.60 |
| Large map zoom | 33.8 → 33.7 | 16.7 → 16.7 | 0.08 → 0.08 |
| Large map pan | 33.4 → 33.0 | 16.7 → 16.7 | 3.75 → 3.66 |
| Repeated map tile pencil edit | 57.4 → 60.6 | 33.3 → 33.3 | 38.13 → 38.32 |
| Repeated map tile undo | 49.1 → 44.2 | 33.3 → 33.3 | 34.57 → 34.61 |
| Repeated map tile redo | 49.1 → 47.0 | 33.3 → 33.3 | 65.00 → 34.70 |
| Four-tile pencil stroke | 29.8 → 30.5 | 16.8 → 16.8 | 4.97 → 4.97 |
| Four-tile stroke undo | 29.6 → 28.5 | 16.7 → 16.7 | 0.11 → 0.11 |
| Four-tile stroke redo | 29.1 → 27.9 | 16.7 → 16.7 | 0.11 → 0.11 |
| Large tile marquee | 29.5 → 30.0 | 16.8 → 16.8 | 1.39 → 1.39 |
| Flood fill inside the marquee | 25.8 → 25.7 | 16.7 → 16.7 | 7.86 → 7.87 |

The large map worker round trip went from 88.7 to 30.1 ms. The revised build submitted its 36 MiB initial Canvas upload in 8.0 ms. About 86 ms of the first-frame budget remained outside the round trip, including request setup, placement indexing, React updates, image composition and frame scheduling. The small-map benchmark uses large source tiles, which upload a cumulative 25.25 MiB across 202 placements, with 2 MiB of staging images reused across placements. The medium map uploads one 4 MiB raster. Each large-map edit and history transition still creates and submits a 36 MiB raster. Heap growth across those transitions varies with the browser's collection schedule.

The export worker received 5,395,488 bytes of transferred RGBA data and returned the PNG in a 169.1 ms median round trip. Export completion took 41.1 ms longer while main-thread frame pacing and the sampled page heap improved. The heap comparison covers the page and excludes encoding allocations in the worker.

In the revised-build transport controls, a tiny map round trip took 7.3 ms with a fresh worker and 0.3 ms with an initialized worker. The placement echo took 12.2 ms across two clone legs, with 3.3 ms spent submitting the first message. The 36 MiB echo took 53.0 ms when the request cloned and 3.2 ms when it transferred ownership. These controls demonstrate the cost of a byte copy and a worker launch. Worker cancellation still terminates the in-flight job, and map results carry ordinary placement records.

## Rendering decision

The canvas keeps its source resolution. Panning changes the artwork container's position and zooming changes its CSS scale with pixelated sampling. The camera, hit testing and overlay paths share the source-pixel grid. The browser measurements show no new Canvas pixel uploads on either camera operation. A GPU pipeline would add texture ownership, uploading, context recovery and presentation work while keeping the same authoritative CPU pixel buffers and coordinate contract.

Dense repeated-tile edits expose a different bottleneck. Draws over the placement threshold allocate a map-sized `ImageData`, blit every placement and submit the result in one call. A 3072² display raster costs 36 MiB even when the edit changes one source sample. Existing tile-level incremental draws cover smaller maps and changes affecting fewer placements. On the 3072² fixture most of the delay falls outside `putImageData`, and visible camera changes complete within the normal frame cadence. The first isolated rendering improvement to evaluate is dirty placement composition in Canvas, measured against this workload. A focused experiment can compare clipped redraws and bounded staging chunks, with nearest-neighbor zoom, repeated-instance feedback, layer alignment and extension previews as acceptance checks.

The headless test browser exposes WebGL 2 with an 8192-pixel texture limit through SwiftShader. It offers no WebGPU adapter under the measured launch profile. This environment cannot establish hardware GPU gains. The atlas and map data could supply WebGL subtexture uploads or WebGPU texture writes. Either approach still needs to bound texture memory and preserve explicit display handling of alpha and sample alignment. Retain Canvas for this milestone. [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)
