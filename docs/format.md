# Format contract

The editor reads and writes Sean Barrett's herringbone Wang tile atlas format, defined by `stb_herringbone_wang_tile.h` v0.7 (public domain).

Positions are in units of the short side `n`, measured on rectangle boundaries rather than pixel centres.

## Tiles and connectors

Horizontal tiles are `2n × n`, vertical tiles `n × 2n`. They are never rotated, mirrored or scaled. Each tile has six labels `a…f`. A label is an integer `0…Ck-1` within family `k`. Equal numbers in different families are unrelated. Matching compares family and label at the same lattice position, never colours.

| mode | orientation | a | b | c | d | e | f |
|---|---|---|---|---|---|---|---|
| corner | H | `(0,0)` | `(1,0)` | `(2,0)` | `(0,1)` | `(1,1)` | `(2,1)` |
| corner | V | `(0,0)` | `(0,1)` | `(0,2)` | `(1,0)` | `(1,1)` | `(1,2)` |
| edge | H | `(.5,0)` | `(1.5,0)` | `(0,.5)` | `(2,.5)` | `(.5,1)` | `(1.5,1)` |
| edge | V | `(.5,0)` | `(0,.5)` | `(1,.5)` | `(0,1.5)` | `(1,1.5)` | `(.5,2)` |

| mode | orientation | families of `[a,b,c,d,e,f]` |
|---|---|---|
| corner | H | `[1,2,3,0,1,2]` |
| corner | V | `[0,3,2,1,0,3]` |
| edge | H | `[2,3,1,4,0,2]` |
| edge | V | `[0,5,1,4,5,3]` |

Corner mode has four families, and the long-side midpoints are vertices. Edge mode has six families on the six `n`-length boundary segments.

## Header

Nine bytes are stored in the RGB samples of the last three pixels of row 0, read backwards: `header[i] = rgb[3*W - 1 - i] ^ ((55*i) & 255)`, where `W` is the actual image width. Writing applies the same XOR.

| byte | corner mode | edge mode |
|---|---|---|
| 0…3 | `C0…C3` | `C0…C3` |
| 4 | `Vx` | `C4` |
| 5 | `Vy` | `C5` |
| 6 | `n` | `Vx` |
| 7 | `0xC0` | `Vy` |
| 8 | not read | `n` |

- Byte 7 equal to `0xC0` selects corner mode. Any other value selects edge mode.
- In corner mode, STB's template writer never writes byte 8. It keeps the white canvas value, so the byte decodes as `0xFF`. Preserve it on import and write `0xFF` for new files.
- STB reads 3 bytes per pixel. Alpha is not part of the format. The header's position depends on the image width, so padding added on the right moves it.

## Atlas layout

Two rows come before the first horizontal slot, at origin `(0,2)`. Each payload starts at slot origin + `(1,1)`. After the last horizontal row, add 2 rows, then the vertical slots follow.

| block | slot pitch | payload |
|---|---|---|
| H | `(2n+3, n+3)` | `2n × n` |
| V | `(n+3, 2n+3)` | `n × 2n` |

| mode | `Hcols` | `Hrows` | `Vcols` | `Vrows` |
|---|---|---|---|---|
| corner | `C1·C2·C3·Vx` | `C0·C1·C2·Vy` | `C0·C3·C2·Vy` | `C1·C0·C3·Vx` |
| edge | `C0·C1·C2·Vx` | `C3·C4·C2·Vy` | `C0·C5·C1·Vy` | `C3·C4·C5·Vx` |

The minimum size is `max(Hcols·(2n+3), Vcols·(n+3)) × (4 + Hrows·(n+3) + Vrows·(2n+3))`. Larger images are accepted and do not move slots. Only payload rectangles carry tile data. Guides and gutters are presentation.

## Slot enumeration

Loops run outermost first, and the order is part of the format. Tile indices within an orientation follow it. Within a row, columns run `column_variation, f, e, d, c, b, a`, with `a` fastest. A fixed label is a singleton range.

| block | row loops | `[a,b,c,d,e,f]` ranges | column variations |
|---|---|---|---|
| corner H | `k:C2, j:C1, i:C0, q:Vy` | `[C1,C2,C3,{i},{j},{k}]` | `Vx` |
| corner V | `k:C3, j:C0, i:C1, q:Vx` | `[C0,C3,C2,{i},{j},{k}]` | `Vy` |
| edge H | `k:C3, j:C4, i:C2, q:Vy` | `[C2,{k},C1,{j},C0,{i}]` | `Vx` |
| edge V | `k:C3, j:C4, i:C5, q:Vx` | `[C0,{i},C1,{j},C5,{k}]` | `Vy` |

For H tiles, `variant_x` is the column variation and `variant_y = q`. V tiles swap the two. Every slot is a real tile. The format has no disabled slots, sparse lists, per-tile labels or weights.

## Import diagnostics

`importAtlasPng` never throws. It returns a tileset or `null` plus diagnostics:

| code | severity | meaning |
|---|---|---|
| `png.unreadable` | error | not a PNG, corrupt, or an unsupported PNG variant |
| `png.resource-limit` | error | PNG exceeds the encoded byte or declared dimension budget |
| `image.invalid-size` | error | invalid dimensions or an RGBA buffer whose length does not match them |
| `image.resource-limit` | error | decoded atlas exceeds the dimension budget |
| `header.missing` | error | image narrower than the 3 header pixels |
| `config.label-count` | error | a family's label count outside 1–32 |
| `config.variant-count` | error | `Vx` or `Vy` outside 1–64 |
| `config.short-side` | error | `n` outside 1–255 |
| `layout.image-too-small` | error | the image is smaller than the layout the header describes |
| `layout.slot-limit` | error | the layout would extract more than 8,192 slots |
| `layout.padding` | info | the image is larger than the layout; the extra area is ignored |

## Validation domain

STB's loader rejects only these:

- `W < 3`
- `Vx` or `Vy` above 64
- `n = 0`
- `C0…C3` above 32
- an image smaller than the computed layout

It does not check zero counts, or `C4`/`C5` in edge mode. The following limits describe the editor's supported representation and resource budget:

- every count from 1 to 32
- variations from 1 to 64
- `n` from 1 to 255
- image dimensions up to 8,192 px per side and 16,777,216 pixels total, with up to 8,192 atlas slots.

`atlasLayout` computes the minimum dimensions for valid settings, including layouts beyond the image and slot budgets. `enumerateSlots` checks those budgets before building slot records. Both report invalid settings with a `RangeError`. `inspectDraft` returns diagnostics without enumerating slots when the configuration or layout is unusable. Draft labels and variant indices may exceed their target ranges while the author repairs assignments. Duplicate tile IDs, malformed labels and mismatched artwork dimensions are invalid data.

STB's template painter has guide colours for up to 4 labels per corner family and 8 per edge family. Larger counts are valid but have no standard guide colour.

## Canonical atlas export

The six connector labels, tile orientation and X/Y variant indices determine a tile's canonical destination. Export requires one tile per target slot. Duplicate assignments, missing slots and out-of-range labels or variants keep the draft editable and block PNG export. Rebuild can explicitly fill empty slots with transparent artwork after the other diagnostics are resolved.

New templates and rebuilt atlases use the minimum dimensions for their target configuration. The writer encodes the header at the right edge of row zero and uses `0xFF` for the unused corner-mode byte. Optional guides mark families and labels in the gutters. Unmarked gutters and blank tiles use transparent black. Imported atlases retain their existing layout and padding when their assignments still match the source positions. Before writing artwork into that source layout, the exporter checks the slot rectangles against the source header.

## PNG codec

Decoding uses [fast-png](https://github.com/image-js/fast-png) through `src/png/decode-png.ts`. The output is straight (not premultiplied) RGBA8, with `tRNS` keys and palettes expanded exactly.

- Pass `checkCrc: true`: fast-png skips CRC checks by default.
- The encoded file limit is 80 MiB. Images must fit 8,192 pixels per side and 16,777,216 pixels in total. These limits also apply to PNGs embedded in project files and to atlas creation and export.
- Preflight checks the critical chunk sequence, palette and transparency structure, and zlib checksums. Pako streams filtered data into a counting sink that stops at the exact scanline budget, including Adam7 passes, before fast-png allocates decompressed image data. Text and ICC data read by fast-png have a 4 MiB encoded metadata budget. ICC inflation also stops at 4 MiB.
- The codec reports unsupported samples, including 16-bit images, greyscale below 8 bits and packed indexed Adam7 images. Non-interlaced palettes at 1, 2, 4 or 8 bits are supported.
- Colour profile and gamma information never changes the stored RGBA samples. Browser imports run in a cancellable worker.

Unchanged-layout export starts from the imported atlas's RGBA8 samples and replaces only edited tile rectangles. The resulting PNG preserves decoded samples for the header, guides, gutters, padding, and unedited artwork, including RGB under zero alpha. It uses RGBA8 encoding and omits the original palette encoding and ancillary chunks such as colour profiles, gamma, and text. The standalone document flow encodes in a worker using an owned snapshot. The pure PNG and atlas functions remain synchronous.

Canvas is used only for display. Browser decoding may apply colour profiles, and canvas premultiplies alpha, which changes RGBA samples read back from it.

## Generation reference (STB v0.7)

The map lattice uses `xmax = floor(w/n) + 6` and `ymax = floor(h/n) + 6`. Upstream's static arrays default to `xmax, ymax <= 106`, its compile-time `STB_HBWANG_MAX_X/Y = 100`.

Traversal: `ypos = -n`, then for each `j = -1, 0, …` while `ypos < h`:

1. `i = 0` when `j & 3 == 0`, otherwise `(j & 3) - 4`.
2. For each `i`, stepping by 4 while `x = i·n < w`:
   - Draw H at `(x, ypos)` if `x + 2n >= 0` and `ypos >= 0`.
   - Draw V at `(x + 3n, ypos)` if `x + 3n < w`.
3. `ypos += n`.

Drawing clips at the output edges.

The H tile's top-left corner is lattice point `(i, j)` and the V tile's is `(i+3, j)`, in short-side units. Constraint cells for the tiles at traversal step `(i,j)`, with `c` the corner field and `h`/`v` the edge fields:

| mode | tile | a | b | c | d | e | f |
|---|---|---|---|---|---|---|---|
| corner | H | `c[j+2][i+2]` | `c[j+2][i+3]` | `c[j+2][i+4]` | `c[j+3][i+2]` | `c[j+3][i+3]` | `c[j+3][i+4]` |
| corner | V | `c[j+2][i+5]` | `c[j+3][i+5]` | `c[j+4][i+5]` | `c[j+2][i+6]` | `c[j+3][i+6]` | `c[j+4][i+6]` |
| edge | H | `h[j+2][i+2]` | `h[j+2][i+3]` | `v[j+2][i+2]` | `v[j+2][i+4]` | `h[j+3][i+2]` | `h[j+3][i+3]` |
| edge | V | `h[j+2][i+5]` | `v[j+2][i+5]` | `v[j+2][i+6]` | `v[j+3][i+5]` | `v[j+3][i+6]` | `h[j+4][i+5]` |

All 24 entries fit one mapping onto the lattice: `c[Y][X]` is vertex `(X-2, Y-2)`, `h[Y][X]` is the unit edge from that vertex to the right, centred at `(X-1.5, Y-2)`, and `v[Y][X]` is the unit edge going down, centred at `(X-2, Y-1.5)`. So each cell is the tile corner plus the slot position from [Tiles and connectors](#tiles-and-connectors). The generator addresses cells that way, and `generate-map.test.ts` checks the table against it.

**Chooser** (both modes): unassigned cells are `-1` and match anything.

1. Scan tiles in stored order and count the matches `count`.
2. If there are none, fail with "couldn't find tile matching constraints".
3. Otherwise `m = RAND() % count`. Rescan and take the `(m+1)`-th match.
4. Write its six labels back into the cells.

The editor builds ordered candidate buckets for the encountered patterns of fixed slots. Each lookup returns the same sequence as the upstream scan and consumes one random draw on success. The editor uses equal tile weights.

The padded corner lattice is stored directly in a byte grid. Edge mode has two byte planes, one for horizontal edges and one for vertical edges, indexed by the edge's starting vertex. The generator derives the six offsets for each orientation from the shared slot geometry. Byte value 255 represents an unassigned edge, outside the label domain of 0–31.

**Corner field:** every cell `c[j][i]` for `j < ymax`, `i < xmax` gets `RAND() % C[(i-j+1) & 3]` before any tile is chosen. Repetition reduction then runs unless `STB_HBWANG_NO_REPITITION_REDUCTION` (upstream's spelling) is defined.

- `match(x,y)` is `c[y][x] == c[y+1][x+1]`.
- For `j < ymax-3`, `i < xmax-3`:
  - If `match` holds at `(i,j)`, `(i,j+1)`, `(i,j+2)`, `(i+1,j)`, `(i+1,j+1)` and `(i+1,j+2)`, recolour `c[j+1][i+1]`.
  - Then, if `match` holds at `(i,j)`, `(i+1,j)`, `(i+2,j)`, `(i,j+1)`, `(i+1,j+1)` and `(i+2,j+1)`, recolour `c[j+1][i+2]`.
- Recolouring is skipped when that cell's family count is 1. Otherwise the unweighted value is `(old + 1 + RAND() % (count-1)) % count`.

Edge mode has no field initialisation and no repetition reduction. Upstream's RNG is `rand() >> 4`, which depends on the C library, so exact upstream output is not reproducible across platforms.

## Generation and contact diagnostics

| code | severity | meaning |
|---|---|---|
| `generation.invalid-config` | error | invalid tileset configuration |
| `generation.invalid-size` | error | nonpositive or noninteger map dimensions |
| `generation.invalid-tile` | error | missing or repeated tile ID, unsupported orientation or invalid labels |
| `generation.size-limit` | error | the map exceeds the image budget or its padded lattice exceeds 1,000,000 cells |
| `generation.invalid-random-source` | error | the random callback failed or returned a value outside the nonnegative safe integer range |
| `generation.no-matching-tile` | error | no tile of the needed orientation has the labels already fixed around a spot; generation stops there, as upstream does |
| `contact.label-mismatch` | error | two placed slots at one lattice point have different labels |
| `contact.family-mismatch` | error | two placed slots at one lattice point belong to different families: a tile is off the herringbone lattice |
| `contact.invalid-placement` | error | a placement cannot resolve to a unique tile at valid lattice coordinates |

A complete STB tileset never triggers `generation.no-matching-tile`, because every label combination has a tile. It can only happen with an incomplete tile list, which the PNG format cannot express but a project can.
