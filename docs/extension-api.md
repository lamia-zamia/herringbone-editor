# Extension API

The contract is `src/extension-api/editor-extension.ts`. The worked example is `examples/review-marks/`. Run `npm run dev` and open http://localhost:5173/herringbone-editor/examples/review-marks/. The example page is dev-only and is not in the production build.

## Mounting

A downstream application has one entry module:

```ts
import { mountEditor } from '../herringbone-editor/src/app/mount-editor';
import { myExtension } from './my-extension';

mountEditor([myExtension]);
```

The page needs a `<div id="root">`. Registration is static, at build time. The generic application uses `mountEditor([])`. Extension IDs must be unique within the mounted list.

Pass an optional second argument to add menus between View and Help. Each menu needs a unique `id`, a `label`, and an `actions` array of `{ label, run }` entries. Menu IDs use letters, digits, hyphens or underscores. Action labels must be unique within a menu. Invalid IDs, duplicate IDs and duplicate action labels make `mountEditor` throw before rendering.

The editor closes the menu and restores focus to its trigger before calling `run`. Callbacks return `void` or `Promise<void>`. If the most recently started custom menu action throws or rejects, the editor shows the menu name, action label and error in the footer. Starting another custom menu action clears the previous message and suppresses later errors from earlier actions. These commands can open application dialogs. Document edits use the undoable extension tool contract below.

`mountEditor` returns `{ refreshExtensionContext }`. After publishing a new snapshot of external data, call `refreshExtensionContext()` to refresh the artwork panels, inspection, overlays and diagnostics for the open document. The refresh preserves the current project, undo history and editor view.

## Project-owned artwork

A React host can use `EmbeddedEditor` from the same module. Create a document with `createArtworkDocument(project, { id, extensions, dirty })` from `src/app/artwork-document`. Use `importDocument(fileOrProjectText, signal)` to read a standalone PNG or project into the same representation. Stateful extensions need their registrations in both the artwork document and the component. Stateless extensions may be registered only in the component.

```tsx
<EmbeddedEditor document={artwork} extensions={extensions} extensionRevision={contextRevision}
  active={inArtworkArea} host={{
    workspace,
    onWorkspace: selectWorkspace,
    renderToolbar: ({ editMenu, actions }) => (
      <HostToolbar workspaceActions={actions} artworkEditMenu={editMenu} />
    ),
  }} />
```

Keep the document handle for as long as its edits and undo history are needed. Give each artwork asset a stable ID unique within the host. The editor restores tab-local camera, tile selection and map settings by that ID. Keep the artwork workspace mounted when switching away. An inactive workspace keeps its editor state, suppresses artwork actions and yields its edit shortcuts. The host controls workspace selection and project-level save, open and recovery. Internal artwork commands such as Inspect seams call the same workspace selection callback. Use the edit menu renderer and workspace actions in the host toolbar; use a React portal if the toolbar lives outside the artwork layout.

Reuse `EditorToolbar` and `AppearanceMenuItems` from `src/app/mount-editor` to match the standalone shell. The host can call `useEditorAppearance` once per page to set appearance at the document root, persist the existing preference and pick up same-origin window changes. Import `src/app/app.css` to make the shared tokens available to dialogs and popovers. The embedded workspace inherits its appearance. A host whose toolbar exists before artwork is loaded can use `onToolbarControls` to update the edit commands and docks without remounting the toolbar.

- `read()` returns the current immutable draft, artwork and revision without composing an image. `subscribe(listener)` reports changes to that snapshot, including save points and whether a paint gesture is active. Undo can revisit an earlier revision.
- `readTiles()` reads current samples in canonical slot order for a representable draft, and returns `null` when the layout needs repair. `readImage()` composes canonical RGBA only on demand and throws on an invalid layout. Treat all returned buffers as read-only.
- `capture()` returns `{ snapshot, revision }` with the raw draft and artwork buffers for same-origin structured clone or browser storage. An active gesture can continue after capture. Treat the captured buffers as read-only, and pass the snapshot to `createArtworkDocument(snapshot)` to hydrate a fresh document.
- `serialize(signal?)` captures the current revision in the existing editable project format, including incomplete layouts. It returns `{ text, revision }`. Call `markSaved(revision)` after the containing project has been saved successfully. `exportPng()` validates the layout and writes lossless PNG bytes. Pass the component's registrations to `exportPng(extensions)` if export needs to apply validators from its stateless extensions.

`ReadOnlyViewport` in `src/app/read-only-viewport` accepts positioned preview layers, source dimensions, optional inspection and camera callbacks. It shares the editor's viewport and layer renderer without requiring a document or edit state. Provide a sizing container with a flex or grid layout and available height. Set `zoomScale` when the zoom readout and Fit rounding use different pixel units from the camera and source coordinates.

`useArtworkMapPreview` in `src/app/artwork-map-preview` accepts an artwork snapshot and seeded map settings. It runs the generic placement worker and returns its result together with an artwork preview source. Changes to tile pixels reuse the placement layout and are available through the source's incremental artwork interface.

## Downstream setup

```bash
git submodule add https://github.com/<owner>/herringbone-editor.git herringbone-editor
```

| file | needs |
|---|---|
| `package.json` | The runtime dependencies from the editor's [package.json](../package.json), plus Vite, the Vite React plugin, TypeScript and the React type packages. Match the editor's version ranges. |
| `vite.config.ts` | `base` set to the downstream Pages path and the React plugin. Nothing else is needed: the worker and CSS resolve through the submodule source. |
| `tsconfig.json` | `"jsx": "react-jsx"`, `"types": ["vite/client"]`, DOM libs and `"moduleResolution": "bundler"`. Include only the downstream `src`, because `tsc` follows imports into the submodule. |
| `index.html` | `<div id="root">` and a module script for the entry that calls `mountEditor`. |
| CI | `actions/checkout` with `submodules: recursive` before `npm ci`. |

- `tsc` checks the imported upstream source with the downstream compiler options. Match the editor's strict settings, including `noUncheckedIndexedAccess`.
- Do not run `npm install` inside the submodule of a downstream checkout. Upstream imports would then resolve from the submodule's own `node_modules`, outside the downstream lockfile. Run upstream's own checks in a separate clone.
- To update, move the submodule pointer to a new upstream commit. Then copy any changed dependency ranges from upstream `package.json`, and run the downstream typecheck, tests and build before committing the pointer.

## Public imports

- `src/app/mount-editor`
- `src/app/artwork-document`
- `src/app/read-only-viewport`
- `src/app/artwork-map-preview`
- `src/app/working-session` for opening tab-local working and extension sessions and reading and writing camera settings
- `src/extension-api/*`
- the pure layers `src/core`, `src/png`, `src/format-stb` and `src/generator`

Everything else under `src/app` is internal and may change without notice. `eslint.config.js` enforces this for `examples/`.

## Contract

Pass the extension's definition to `defineExtension<State>(definition)` and pass the returned registration to `mountEditor`. A stateless definition can omit the type argument and codec.

```ts
import { defineExtension } from '../herringbone-editor/src/extension-api/editor-extension';

export const example = defineExtension<readonly string[]>({
  id: 'review-example',
  projectState: {
    version: 1,
    initial: [],
    read(data) {
      if (!Array.isArray(data) || !data.every((id) => typeof id === 'string')) {
        throw new Error('Expected a list of tile IDs.');
      }
      return data;
    },
    write: (ids) => ids,
    estimateBytes: (ids) => ids.reduce((bytes, id) => bytes + 8 + 2 * id.length, 24),
  },
  tools: [{
    id: 'mark',
    label: 'Mark tile',
    click: ({ tile }, ids) => ids.includes(tile.id) ? undefined : [...ids, tile.id],
  }],
});
```

| field | behaviour |
|---|---|
| `id` | Namespaces project data and tool and overlay keys. IDs use letters, digits, hyphens or underscores. Use unique tool IDs and unique overlay IDs within each extension. Prefix diagnostic codes with the extension ID. |
| `projectState` | `version`, `initial`, `read(data, version)`, `write(state)`, `estimateBytes(state)`. State starts as `initial` for a new tileset or PNG, and is `undefined` for an extension without `projectState`. |
| `tools` | One entry each in **Tools and overlays**. A primary click on an artwork canvas tile in Atlas, Map or Seams calls `click({ tile, x, y }, state)` with tile pixel coordinates. A returned state becomes one undo step in the shared paint and authoring history. `undefined` changes nothing. |
| `pixelTools` | One artwork toolbar button each with an `icon` and `tooltip`. An optional `settings` component receives `PixelToolSettingsProps` with extension UI settings, the current marquee, `readSelectedTile` and the undoable `transformSelection` command. `begin(settings, button)` returns a pixel transformation for the current gesture. |
| `artworkPanel` | A React component mounted beside the artwork toolbar when the workspace supports painting. Its props include the open `fileName`, `contextRevision`, packed `foreground`, `secondary` and `recentColours` values and the `setPaintColour(target, rgba)` action. |
| `paintColourPicker` | The first registered picker component contributes options to the color picker. It receives the opening `target`, both packed colors, recent colors and selectors for the current tile and atlas artwork. Call `setColour(target, rgba)` to assign either color. |
| `artworkPreview` | A React component for alternate artwork displays. |
| `workspaceControls` | A React component that wraps the editor and can render shared controls into the supplied header target. Use `active` to suspend extension shortcuts while a containing application has hidden the editor. |
| `workspaceLabel` | Adds one extension workspace using the same viewport and artwork tools. Requires `artworkPreview`. |
| `inspectPixel(target, state)` | Returns fields with a text `label` and `value`. The first field's value appears beside the numeric RGBA in the canvas footer on hover. Inspect or sample a pixel to read all its fields in **Pixel details**. |
| `overlays` | `marks(tile, state, limit)` returns rectangles in tile pixels. The Atlas, Map and Seams artwork canvases draw them beneath the tile outlines as 2-pixel outlines or solid rectangles with `fill: true`. Translucent CSS colours work for either. An overlay's checkbox under **Tools and overlays** starts on unless `initiallyVisible` is `false`. |
| `validate(tileset, state)` | Diagnostics appear in the footer. An optional `location: { tileId, x, y }` adds a button that selects the tile and centers the atlas on the tile-local pixel. Any `error` disables Export PNG. Saving a project still works. |

Every tile an extension receives carries its current edited pixels in `tile.pixels`. Treat the tiles, pixel buffers and state as read-only. Return a new state from `click` to record an undoable change. Returning the existing state object leaves the document unchanged.

The inspection `target` provides `tile`, tile-local `x` and `y`, and the exact packed `rgba`. All packed colours are unsigned `0xRRGGBBAA` integers. Call `setPaintColour('foreground', rgba)` or `setPaintColour('secondary', rgba)` from the panel to change the corresponding artwork swatch. The normal tools apply paint through the shared undo history and populate the recent colours when the colour is used. Display overlays stay outside the pixel buffers and PNG export.

A pixel tool's `begin` receives `'primary'` or `'secondary'` and can capture its settings for the gesture. Drag traversal calls its pure `apply(rgba)` once per authored sample, including across repeated placements in Map or Seams. Return the original value to preserve a sample. An optional `connectedRegion(rgba, seed)` replaces drag traversal with a four-connected region captured on press in the seed's tile and marquee. The predicate also tests the seed against itself. An optional positive `repeatInterval` in milliseconds reapplies the transform to the current source pixel or the captured region while the pointer is held. Repeats use the latest sample values and retain the original region membership. One gesture produces one undo step and leaves paint colors and recents untouched.

Return a nonnegative safe integer from `estimateBytes`. Include backing buffers and collection entries. Count the full backing buffer of any view that keeps the buffer alive. The editor measures each state once and charges both states when an edit replaces one, so shared data may be counted more than once. Use a cheap estimate independent of the saved representation. The editor rejects an extension edit that exceeds the history budget so each accepted tool action has an undo step.

Overlays, validators and pixel inspection run synchronously on the main thread. Keep inspection callbacks inexpensive because they run on pointer movement. The host reuses overlay results while the tile, extension state and context revision are unchanged. Whole-tileset validators rerun on `refreshExtensionContext()` and when the configuration, visible artwork or extension state changes. Invalidate any extension-owned cache when publishing a new external snapshot.

The editor retains up to 16,384 rectangles per overlay on a source tile and up to 65,536 across the tileset. Each canvas draws up to 16,384 extension rectangles, counting repeat placements. A canvas notice reports omitted marks. The callback receives a generation cap of 16,385 marks. Stop allocating at that cap. The extra mark lets the host detect truncation without requiring a full scan. Merge adjacent rectangles where possible.

## Artwork previews and extension workspaces

The first registered extension with `artworkPreview` can display derived artwork in Atlas, Map and Seams. A registered extension workspace uses its own preview component. Render `children(display?)` once in a stable position to retain the camera and picked location. Use `workspaceControls` for workspace-wide settings and controls. Render its children once and use a portal to `controlsTarget` when the target is present in the viewport. Use `canvasControls` for display-specific options in the same group and `status` for temporary feedback.

Use `annotations` for visual spatial marks. Its container follows the artwork origin, is sized in CSS pixels and leaves pointer events to the artwork. Multiply artwork coordinates by the supplied `zoom` and use the extension pixel inspector for accessible source information.

Omit `layers` to display raw artwork. Each derived layer has an RGBA image and bounds in source-pixel units. Optional `opacity` controls compositing without changing the raster. Those bounds position and scale the raster. Its inspector receives integer coordinates local to the raster. Retained frames keep their bounds and omit inspection for stale data. In Atlas, `keepSource` preserves guides and clips the layer to placed artwork. Set `blendWithSource` to retain the authored pixels beneath translucent layers. The source exposes `isolatedAreas` so filters can sample within each tile footprint.

The camera and tools use the source grid. The editor resolves the original placement and tile-local pixel for edits, selection and exact RGBA sampling. An explicit navigation action can pass a new `centerOn` point in source units.

The generator keeps its label grid private. Callers of `generateMap` still supply nonnegative safe integers through the injected RNG and receive tile IDs and lattice origins in choice order. Extensions that supply their own layouts keep the same source coordinates and artwork selectors. The standalone export worker receives an owned atlas snapshot. Artwork and preview buffers retained by extensions stay readable.

An extension workspace can provide its own `generationControls` and `sourceLayout` with display dimensions and placements in short-side units. An optional vertical offset aligns cropped placements. Use `placements: 'atlas'` to map a literal image back to the current atlas slots, or supply an empty placement list for an external image. Set `readOnly` for external sources. No layout is needed while awaiting the first result. On a valid exportable layout, `readAtlasTiles` reads the edited tiles in canonical atlas slot order.

The nullable `source` describes the workspace artwork. In an extension workspace, `atlasSource` reads the current document with its edits applied. Check dimensions before calling `readPixels()`, which lazily composes the artwork. Where available, `readRegion(bounds)` reads an integer rectangle inside the source without composing the entire document, and `payloadAreas` identifies placement rectangles without atlas guides or margins. Treat the returned buffers as read-only. `foreground` supplies the exact current paint color. `layoutVersion` stays stable during artwork edits. `changesSince(previous)` reports tile-local bounds and affected placement rectangles, or returns `undefined` when a full read is needed. `visibleRegion` reports fractional bounds in source units, including space outside the source. `zoom` is CSS pixels per source pixel. `strokeActive` tracks the artwork gesture, and `readBrushPoint()` reads the last pointer position without subscribing to moves. Layers that share an origin can use distinct `id` values to retain their canvases separately.

## Display preferences and working settings

Artwork panels receive document-scoped settings. Workspace controls receive tab-wide settings through `ExtensionSessionSettings`. `readPreferences` and `writePreferences` use browser-local appearance storage. `readSession` and `writeSession` use the current document's tab-local recovery settings. Writes merge the supplied JSON fields with the existing record. Use the opaque `documentId` to detect document replacement.

The optional `onWorkingSession` callback also receives this object when a document opens, regardless of the active workspace. Use it for settings tied to the open document.

The optional `onSession` callback runs before the initial render and receives tab-wide settings through `ExtensionSessionSettings`. Its `readSession` and `writeSession` retain context across document switches and reloads. Its preference methods use the same appearance storage as artwork panels. Extensions migrating document settings can read the previously preferred document's settings through `readPreviousDocument()`.

Validate values on read, including referenced assets after their configuration becomes available. Store small settings such as display toggles, paths and numeric controls. Apply changes directly to the UI. The host keeps these settings outside the artwork undo history and portable extension data.

## Project data

Project files and local recovery store state under `extensions.<id>` as `{ version, data }`. `read` receives a `JsonValue`, and `write` returns one. Values must be plain objects with enumerable string keys, dense arrays, strings, finite numbers, booleans or null. An extension value may contain up to one million nodes, with a maximum nesting depth of 256. The host copies the value for saving and reports a diagnostic when serialization fails.

`read` receives data from its own version or any earlier one, so migrations live there. Data from a newer version, or a `read` that throws, stops the project from opening with a message naming the extension.

Data for an extension the running editor does not include is kept as saved and written back unchanged, with a `project.unknown-extension` info diagnostic. A project from a downstream editor survives a round trip through the generic one.

Tile IDs are project-local. An imported PNG starts with IDs in atlas slot order. A rebuild preserves each existing tile's ID as the tile moves, and a blank tile receives a fresh ID. Project files and recovery preserve the IDs. A standalone PNG stores the canonical layout and samples, so reopening it assigns IDs from its slots.

## Failures

| extension code | result |
|---|---|
| `validate` throws | `extension.failed` error, which blocks export |
| `marks` throws or returns invalid geometry | `extension.failed` warning. That overlay draws no marks on the affected tile. |
| `inspectPixel` throws | The pixel details show a warning for that extension. |
| `click` throws | `extension.failed` warning and no changes |
| `estimateBytes` throws or returns an invalid size | The editor rejects that tool result or stops opening that project. |
| `read` throws | the project does not open |
| `write` throws or returns invalid JSON data | `extension.failed` error blocks project downloads and recovery snapshots. Undo the tool action that caused the error to restore the previous state. |

## Limitations

- Tools are single clicks that change extension state. They cannot paint, drag or select.
- The inspector and tile browser thumbnails show raw source samples as consistent tile references. Extension interactions and overlays use the artwork canvases listed above.
