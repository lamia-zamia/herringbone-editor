# Architecture

The editor is a React application built with Vite. Its format and generation code also runs without a browser.

Versions of compiled dependencies must come from pinned open-source revisions, with compatible licenses and reproducible local builds. Vite bundles all executable dependencies for the static site. Computational kernels and their buffer interfaces stay independent of React, the DOM, Canvas and browser storage. The [performance report](performance.md) records the current backend decision.

- `src/core` defines tilesets, RGBA images, connector geometry and contact validation.
- `src/png` checks and decodes PNGs into straight RGBA8 samples.
- `src/format-stb` handles atlas headers, slot order, imports and exports. See the [atlas format](format.md).
- `src/generator` follows the STB v0.7 traversal and accepts an injected random source. The editor uses mulberry32 for repeatable previews.
- `src/extension-api` defines the [extension contract](extension-api.md). The optional artwork panel references React component types at compile time.
- `src/app` contains the editor UI, document state, extension host and browser workers.

ESLint checks import boundaries. `tsconfig.pure.json` checks the browser-independent code without DOM types. Add new pure layers to both. Tests can import across layers.

## Artwork and layout

A tileset keeps its source atlas and each tile's original rectangle. Draft assignments describe target slots separately, and artwork edits are keyed by stable tile IDs. Rebuilding moves artwork into canonical slots and preserves existing IDs. IDs for blank tiles are never reused, including after undo. Atlas uses a single viewport for source artwork tools and target slot overlays. Target slots can extend beyond the artwork without allocating a larger source pixel buffer.

The artwork buffers hold straight RGBA8 samples. The editor reads and exports those buffers directly. Canvas displays them, including repeated instances of a source tile. The map worker computes placements from the connector assignments, seed and size without transferring edited artwork. The Map viewport uses source pixels for its camera and artwork tools. It caps zoom at 128 screen pixels per source pixel independently of the map dimensions. Zoom scales the displayed canvas through CSS while the canvas buffer keeps its source dimensions. Extensions can draw positioned raster layers at other resolutions in the same viewport and request data for the visible rectangle. Preview sources expose artwork differences between snapshots of the same layout so derived previews can update every instance of an edited tile without composing the whole map.

The map generator holds its labels in one byte per padded lattice cell in corner mode and two bytes per cell in edge mode. Its one-million-cell limit bounds this storage at 1 or 2 MB. Candidate buckets and the lattice belong to a single call. The browser clones ordered placement records into the caller and terminates the worker after delivery or supersession. Successful generator output needs no second contact scan. The public validator still checks externally supplied layouts.

The standalone PNG exporter composes the click-time document revision and transfers one owned atlas buffer to the encoder worker. Composition already owns its output when it rebuilds or applies edits. Unchanged export copies the borrowed source atlas before transfer. The worker returns a PNG blob. Replacement exports, document replacement and unmount terminate pending encoders, releasing transferred storage without detaching authored pixels.

## Project state and recovery

Each document revision groups the draft, artwork and authored extension state. Saving captures one revision, which becomes the save point once its download starts. Project files store source artwork, IDs and assignments, so they can preserve drafts that cannot be exported as PNG. The existing project map settings field supplies defaults on import.

Recovery stores project snapshots in IndexedDB. Snapshot and recent-list changes share a transaction. Each open document owns its recovery ID, and restoring a snapshot opens a copy with a new ID. Web Locks prevent discarding a snapshot while its document is open or a write is pending.

The recovery index's tab-local record also stores recent working settings keyed by recovery ID. A restored copy inherits the opening tab's settings for its source snapshot and takes ownership of its own record once its new snapshot is written. Workspace, selected tile, Atlas, Map and Seams cameras, Atlas target slots, seam choices, and Map seed and dimensions are working settings. Extension session settings such as the active asset context can span documents in the same tab. An independently opened atlas starts with fresh working settings, including when its filename matches another atlas. Appearance preferences and extension display preferences use the existing local appearance record. Neither preferences nor working settings create document revisions.

A containing project can own an artwork document handle and embed the same Atlas, Map and Seams editor on its store. The host owns recovery and the portable save point. The embedded workspace uses the host's document identity for tab-local settings and dispatches the same artwork commands as the standalone editor. It supplies dock toggles and editing menu items to the host toolbar. Display modes, layout settings and map inputs stay in the viewport. Map and Seams can open the inspected source tile in Atlas, and brushes edit the same tile in all three views. The document root owns the appearance preference, including dialog inheritance and synchronization across same-origin windows. Document revisions expose read-only samples to the host without an encoding round trip. A separate read-only viewport has its own camera and shares the positioned layer renderer without creating an artwork store.

## Removed — don't reintroduce

- A separate artwork control row and workspace tool controls interleaved with application dock toggles.
- Starting-tile-only Pencil and Eraser strokes. Brushes and pixel transforms share displayed-path traversal and source-tile history.

## Deployment

The CI workflow runs the [project checks](testing.md) and deploys `dist/` to GitHub Pages from `main`. In the repository's Pages settings, select **GitHub Actions** as the publishing source. **Deploy from a branch** also starts GitHub's automatic Jekyll deployment, which can publish alongside the Vite workflow. If the repository name changes, update the Vite base path, Playwright's preview path and the editor's source link.

The production build includes `LICENSE.txt` and `third-party-licenses.txt`. The editor's **Help** menu links to both files and the source repository.
