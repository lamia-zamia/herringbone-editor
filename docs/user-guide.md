# User guide

Everything runs in the browser. Files are read from your disk and saved as downloads. Nothing is uploaded.

## Open or create a tileset

- Choose **File → Open…** or drop an STB herringbone Wang tile PNG or a `.wang.json` project onto the editor.
- If the current document has unsaved changes, the editor asks before opening a valid replacement or creating a new tileset.
- Choose **File → New tileset…** to set corner or edge matching, the short side `n` (1–255 px), labels per connector family (1–32), X and Y variations (1–64), and gutter guides. The editor creates a blank atlas with one transparent tile per canonical slot.
- **Restore last session** appears when nothing is open and the browser holds a snapshot. The editor queues recovery shortly after each completed change and tries to flush it when the tab is hidden.

## Views

Select a workspace in the button group alongside the File, Edit, and View menus.

| Workspace | Shows |
|---|---|
| Atlas | the source atlas with artwork tools, connector editing, target slot overlays and layout repairs. The header is marked in magenta at the top right. |
| Map | a generated herringbone map. Click a placement to select its source and outline every instance. |
| Seams | the selected tile and all six neighbour positions in one fitted view. Click a neighbour or choose its position in the inspector to see matching tiles. **Map-eligible matches** have a centre and neighbour that can both be used for generation. **Symbolic matches only** share the required connector labels and are available for inspecting draft assignments. Select any match to swap it in for this preview. |

The buttons at either end of the workspace bar fold and reopen the tile browser and inspector independently. The editor remembers those choices for each workspace. Set **View → Appearance** to **System**, **Light**, or **Dark**. System follows the device setting.

The tile browser filters horizontal and vertical tiles. Use the range selector for long lists in the browser or in Seams. Selecting a tile from the atlas or map opens its range in the browser. In Atlas, select a connector in the inspector to highlight tiles with a compatible connector. Open **Tileset details** for the decoded header, dimensions and layout.

In Atlas, Map and Seams, hovering shows the pixel position, its exact RGBA value and the tile ID. Wheel zoom follows the pointer. Drag with the middle button, or hold Space and drag with the left button, to pan. **Fit** or **0** restores the whole view.

## Tools

| Tool | Key | Action |
|---|---|---|
| Inspect | V | Select the source tile under the cursor. |
| Pencil | B | Paint single pixels along the pointer path. |
| Eraser | E | Clear pixels to transparent. |
| Fill | G | Fill pixels with matching RGBA connected along their edges. |
| Eyedropper | I | Sample a pixel's exact RGBA, including RGB under zero alpha. |
| Select area | M | Drag a rectangle to limit painting on that source tile. |

Left click paints with the foreground colour and right click uses the secondary colour. Hold Alt and click either button to sample into its swatch. **X** swaps the swatches. Click a swatch for the colour picker, recent colours, alpha and exact `#RRGGBBAA` entry. Alpha `00` paints a transparent sample. Painting an instance updates its source tile and every visible copy, including on the current map.

Pencil and Eraser can cross tile boundaries in Atlas, Map and Seams. They skip atlas guides and empty margins. Undo or redo the entire stroke in one step.

The extra tools and overlay controls appear on the tool shelf when available.

## Keyboard shortcuts

| keys | action |
|---|---|
| Ctrl+Z (⌘Z) | undo |
| Ctrl+Y or Ctrl+Shift+Z (⌘Y, ⌘⇧Z) | redo |
| Ctrl+O (⌘O) | open a file |
| Ctrl+S (⌘S) | save the project |
| Escape | clear the area selection |

Canvas and edit shortcuts are ignored while a form field has focus. Undo covers painting, label and variant changes, artwork swaps, tile removal, atlas rebuilds and extension tool actions. History lasts for the open session and retains up to 256 commands within an estimated memory budget of 96 MiB. Older steps expire when either limit is reached. If the rebuild's undo entry would exceed the entire budget, the editor asks for confirmation before applying the rebuild and clearing undo and redo history.

## Map preview

The map is generated in the background when you first open the Map workspace. It regenerates when the seed, size or tile assignments change. Settings:

- **Seed**: 0–4,294,967,295. **New seed** picks a random one.
- **Width and height** in pixels, up to 200 short sides or 4,096 px, whichever is smaller.

The same seed, tileset, size and editor version always give the same map. The generator follows STB v0.7's placement order. It does not reproduce any game's seeds.

The preview uses every tile whose connector labels are in range, and needs at least one horizontal and one vertical tile. An incomplete draft can stop at the first spot no tile fits, with a `generation.no-matching-tile` error.

## Save and export

**File → Save project…** downloads `<name>.wang.json`, including drafts with layout issues. The file holds the artwork atlas as a lossless PNG, stable tile IDs and assignments, the target layout, the guide setting, and authored extension data. **Unsaved** clears when the downloaded revision is the current one or when undo or redo returns to it. Saving during a stroke includes the paint at the moment you request the download. Further paint in that stroke is a separate undo step.

Workspace selection, Atlas and Map cameras, Atlas target slot visibility, and the Map preview seed and size are remembered in the current tab. After a reload, **Restore last session** recovers them with the atlas. A project can supply initial map defaults when opened in a new tab.

The start screen offers unsaved recovery snapshots and recent clean ones. When the browser supports recovery locks, automatic cleanup keeps up to five recent clean snapshots and preserves any additional snapshots in use by an open document or a pending write. **Restore last session** opens this tab's last available snapshot, or the newest one in this browser. A restored document is marked unsaved if it still needs a project download.

Restoring a snapshot opens a separate working copy and keeps the source snapshot. Use **Discard** beside an obsolete snapshot on the start screen to remove it from browser storage. If the snapshot is in use, switch away from its document or close its tab and wait for pending writes to finish before retrying.

When you confirm replacement of an unsaved document, the editor waits for its latest recovery snapshot. If the write fails, the document stays open so you can save it or undo the changes. If browser storage fills up, the editor tries to free space from clean snapshots and reports any write it still cannot complete. If an extension error prevents the editor from creating a snapshot, a second confirmation lets you discard the unsaved changes and open the replacement. Cancel to keep editing the current document or export its artwork as PNG if the layout is exportable.

**Export PNG…** downloads `<name>-edited.png`. It is enabled only when the draft is exportable:

- If the target layout is unchanged and every tile still sits in its original slot, the export keeps the imported layout, including padding, guides and header pixels, and replaces only edited tiles.
- Otherwise it writes a new atlas at minimum size, with guides if **Include guides when rebuilding** is checked.

Either way, every RGBA sample is exact, including RGB under zero alpha. The file is plain RGBA8: palette encoding and extra PNG data such as colour profiles, gamma and text are dropped.

### What blocks export

In Atlas, open the layout issue count to jump to a problem. Turn on **Target slots** and use **Inspect** to select a target slot or find its claimants. The source artwork stays in place until you rebuild. Paint tools continue to edit the source artwork. **Layout settings** holds tileset-wide configuration. Select a tile and a connector in the inspector to edit its label. **Tile actions** holds variant, swap and removal commands.

| report | cause | fix |
|---|---|---|
| `config.label-count`, `config.variant-count`, `config.short-side` | a target layout setting outside 1–32 labels, 1–64 variations or 1–255 px | change the setting |
| `draft.layout-budget` | the target layout would exceed 8,192 px per side, 16,777,216 px or 8,192 slots | reduce label or variation counts |
| tiles out of range | a connector label or variant outside the configured range | pick a valid value in the inspector or Atlas assignment |
| conflicting slots | two tiles have the same labels and variants, so both claim one canonical slot | change one tile's labels or variant, or remove it |
| empty slots | no tile has a slot's label combination | move a tile to the slot, or use **Add blank tile** or **Fill empty slots and rebuild** when the layout can be rebuilt |
| extension errors | an extension's validator reported an `error` | follow its message |

**Rebuild atlas** is available once nothing is out of range or conflicting. It copies every tile's exact samples into its canonical slot, keeps existing tile IDs, fills empty slots with transparent tiles, and makes the result the new artwork atlas. It can be undone.

Import, generation and contact diagnostics are listed in [format.md](format.md#import-diagnostics).

## Format assumptions

Full detail is in [format.md](format.md).

- The format is STB `stb_herringbone_wang_tile.h` v0.7: 2:1 tiles, six connectors per tile, corner or edge matching, and a 9-byte header in the RGB of the last three pixels of the first row.
- Connectors are symbolic labels. They come from the header and each tile's slot in the atlas, never from guide or artwork colours.
- PNG samples are kept exactly. Colour profiles and gamma do not change samples. The codec rejects 16-bit samples, greyscale below 8 bits, and Adam7 images with packed palette indexes.
- The editor is stricter than STB's loader: every label count must be at least 1.
- Images larger than their layout are accepted. The extra area is ignored and reported as `layout.padding`.
- Imports allow PNGs up to 80 MiB and projects up to 128 MiB. An atlas can be up to 8,192 px per side, 16,777,216 pixels and 8,192 slots.

## Limitations

- Reloading, closing the tab, or shutting down the browser can interrupt recovery writes. Use **Save project…** for a copy outside browser storage.
- The map preview is generic STB generation, capped at 4,096 px per side.
- No layers, brush sizes, copy and paste, or free-form selection. Pencil paints single pixels, and a selection is one rectangle in one tile.
- Checked in Chromium-based browsers (Chrome and Edge). Firefox and Safari are untested.
