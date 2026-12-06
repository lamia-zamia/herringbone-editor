# Computational candidates

The editor requires straight RGBA8 bytes and deterministic, inspectable placements. Shorter kernel times are useful only when the complete operation still meets these contracts.

| Candidate | Evaluation |
| --- | --- |
| STB v0.7 compiled with Emscripten | The public-domain C header is the generation oracle. Its default procedure uses global, fixed-size label grids, scans candidate tiles at each placement, and emits RGB artwork. A placement API would need to expose each tile choice and its lattice position, retain stable IDs, replace the fixed bounds and keep validation in front of the C code. The RNG macro can call an imported function, but a 32-bit result would truncate the current public RNG range of nonnegative JavaScript safe integers. An equivalent port would need to preserve the value range and draw order across that boundary. The existing candidate index and separate placement and render APIs already fit the editor. [STB source](https://github.com/nothings/stb/blob/6b5799bae8a1fe3792691ef4b72ae26434c3e799/stb_herringbone_wang_tile.h) |
| Rust PNG 0.18.1 | The prototype below substantially reduced decode time, but accepted malformed images the editor rejects. The fast encoder traded output size for time and the balanced encoder took longer. Both require an extra input and output copy, visible linear memory, and a Rust build. [Pinned Rust PNG source and license](https://github.com/image-rs/image-png/tree/2a3f980245e3ae38b82ade96533e7b450e8477bb) |
| zune-png and libpng | Both provide raw decoded samples with appropriate options. zune-png documents a nightly Rust path for portable SIMD; libpng would add a C toolchain and a linked zlib implementation. Each would still require PNG structure checks and exact fixture verification. Source comparison only. [zune-png](https://docs.rs/zune-png/0.5.2/zune_png/) · [libpng](https://github.com/pnggroup/libpng) |
| zlib, libdeflate and fflate | A DEFLATE-only substitution keeps PNG chunk parsing, bounds enforcement and unfiltering in the editor. zlib exposes streaming input and output. libdeflate expects whole buffers, which would add a concatenation step for split IDAT input; its upstream performance discussion covers x86 and ARM. fast-png already uses fflate, while pako checks the stream before the decoder reads it. A useful replacement must eliminate redundant inflate work while retaining exact output bounds, checksum and stream-termination checks. Source comparison only beyond the measured fast-png compression settings. [zlib](https://github.com/madler/zlib) · [libdeflate](https://github.com/ebiggers/libdeflate) · [fflate](https://github.com/101arrowz/fflate) |
| Browser Compression Streams | The standardized deflate stream checks the Adler-32 checksum and rejects bytes after the checksum. Its asynchronous, host-provided interface could be used in a worker. It cannot replace the existing synchronous pure-layer API directly and offers no specified compression-level control. Source comparison only. [Compression Standard](https://compression.spec.whatwg.org/#supported-formats) |
| Rust generation, SIMD pixel copies and composition | Atlas parsing enumerates symbolic slots and creates records. Generation uses a callback-driven RNG and returns placements. Compiling either would require packing records and copying the results. Artwork crops and blits already use typed-array row copies, while direct pixel editing touches small regions and must update the same source pixels and history. No measured justification for adding a compiled artwork buffer or a bulk-copy engine. A future SIMD test should isolate a measured scanning kernel and include gather, copy and scatter costs. |

## PNG prototype

The opt-in [probe](../benchmarks/candidates/png-wasm/) uses png 0.18.1 (MIT or Apache-2.0) at the package checksum in its Cargo lock. Release builds with Rust 1.100.1 and the `wasm32-unknown-unknown` target produced a 190,207-byte module (83,342 bytes gzip). Two clean target directories produced identical bytes on the Windows host. The module uses ordinary WebAssembly linear memory and ran in Node 24.18.0. Browser startup and compatibility were outside this prototype.

From the upstream checkout after installing the Node dependencies:

```sh
rustup toolchain install 1.100.1 --target wasm32-unknown-unknown
cd benchmarks/candidates/png-wasm
cargo +1.100.1 build --locked --release --target wasm32-unknown-unknown
node --expose-gc probe.mjs --check
node --expose-gc probe.mjs
```

Set `HERRINGBONE_REFERENCE_MANIFEST` to run the same operations on the 31 external reference images. With that variable unset, the probe uses four checked-in synthetic atlases. It also generates a deterministic 2,048 × 2,048 mixed-detail RGBA8 image with zero-alpha samples. The encoder comparison includes canonical atlas validation and reports total bytes. The decoder comparison includes atlas parsing for the corpus and exact sample output for the synthetic image. File reads and fixture construction are outside the timed interval. Each method reports its first measured invocation and the median of ten subsequent calls. Run a named operation in a fresh process for separate memory high-water readings.

Reference results from Windows build 26300, Ryzen 7 7745HX and Node 24.18.0. These measure Node execution, including the JavaScript/Wasm copies and current atlas validation and parsing, with no browser worker transfer or paint.

| Workload | Existing JS first / warm | Rust PNG first / warm | Encoded bytes, JS / Rust |
| --- | ---: | ---: | ---: |
| Decode and parse 31 atlases | 236.5 / 181.5 ms | 43.4 / 65.0 ms | |
| Decode 2,048² RGBA8 | 340.5 / 323.7 ms | 51.1 / 47.6 ms | |
| Export 31 atlases, Rust Fast | 410.2 / 317.4 ms | 180.6 / 204.4 ms | 852,803 / 2,046,205 |
| Export 31 atlases, Rust Balanced | 410.2 / 317.4 ms | 379.3 / 396.3 ms | 852,803 / 835,034 |
| Encode 2,048², Rust Fast | 575.6 / 671.4 ms | 273.5 / 263.8 ms | 5,800,777 / 10,801,494 |
| Encode 2,048², Rust Balanced | 575.6 / 671.4 ms | 1,289.8 / 1,268.7 ms | 5,800,777 / 8,544,348 |

Module compilation and instantiation took 1.7 ms with the module bytes resident. The probe copies each input into linear memory, reads the result into a JavaScript-owned buffer, and frees both Wasm allocations in the same call. It refreshes the heap view after the codec can grow memory. The configured linear-memory ceiling is 256 MiB. The mixed run retained 64.25 MiB of linear memory after execution, and the whole Node process reached a 298.73 MiB RSS high-water mark with both backends and the setup in memory. Those measurements cannot attribute peak RSS to an individual codec.

The Rust prototype matched all 15 independent PNG fixture outcomes and produced identical decoded samples to the existing decoder for all 31 reference atlases. Its PNG exports round-tripped to the exact input samples. It accepted seven of the thirteen malformed inputs, including oversized IDAT output and ICC decoded data, a truncated zlib stream, incorrect Adler-32, bytes after the zlib stream or IEND, and invalid text metadata. Although the crate can enable Adler-32 checking, checking a checksum alone does not enforce the required scanline, metadata and terminal chunk rules. Preserving the production preflight unchanged would keep the duplicate decompression. No Rust code or Wasm binary from the experiment is part of the production build.

## Compression level

The existing fast-png 8.0.0 encoder was also timed directly with its default DEFLATE level 3 and with level 1. Run `node --expose-gc probe.mjs --levels` to repeat just this comparison.

| Workload | Level 3 first / warm | Level 1 first / warm | Encoded bytes, level 3 / level 1 |
| --- | ---: | ---: | ---: |
| Export 31 atlases | 325.0 / 300.7 ms | 282.9 / 241.0 ms | 852,803 / 964,005 |
| Encode 2,048² RGBA8 | 576.7 / 551.1 ms | 519.4 / 521.7 ms | 5,800,777 / 5,763,336 |

Level 1 saved 20% of the warm corpus export time and increased total file size by 13%. For the mixed-detail synthetic image it saved 5% of encode time at a similar output size. Moving the existing encoding operation into a worker addresses main-thread contention without changing the existing encoding settings.
