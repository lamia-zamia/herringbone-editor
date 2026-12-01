import type { Diagnostic } from '../core/diagnostic';
import {
  cropImage, imageDimensionsFitBudget, isRgbaImage, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE, type RgbaImage,
} from '../core/rgba-image';
import { MAX_TILE_COUNT, validateConfig, type Tileset, type TilesetConfig } from '../core/tileset';
import { decodePng, PngResourceLimitError } from '../png/decode-png';
import { configFromHeader, decodeHeaderBytes, HEADER_PIXEL_COUNT } from './header';
import { atlasLayout, atlasSlotCount, atlasSlotId, enumerateSlots, type AtlasSlot } from './layout';

export interface AtlasReadResult {
  readonly tileset: Tileset | null;
  readonly diagnostics: readonly Diagnostic[];
}

// fast-png puts the decompressor's reason in `cause`, after a message ending in a colon.
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.cause instanceof Error ? `${error.message} ${error.cause.message}` : error.message;
}

const errorDiagnostic = (code: string, message: string): Diagnostic => ({ severity: 'error', code, message });

export function importAtlasPng(bytes: Uint8Array): AtlasReadResult {
  let image: RgbaImage;
  try {
    image = decodePng(bytes);
  } catch (error) {
    return {
      tileset: null,
      diagnostics: [error instanceof PngResourceLimitError
        ? errorDiagnostic('png.resource-limit', error.message)
        : errorDiagnostic('png.unreadable', `The editor could not read this atlas as a PNG. ${describeError(error)}`)],
    };
  }
  return readAtlas(image);
}

type AtlasStructure =
  | { readonly config: TilesetConfig; readonly slots: readonly AtlasSlot[]; readonly diagnostics: readonly Diagnostic[] }
  | { readonly config: null; readonly diagnostics: readonly Diagnostic[] };

export function inspectAtlasImage(image: RgbaImage): AtlasStructure {
  const failure = (code: string, message: string): AtlasStructure => ({ config: null, diagnostics: [errorDiagnostic(code, message)] });
  const { width, height } = image ?? {};
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
    return failure('image.invalid-size', 'Atlas image dimensions must be positive integers.');
  }
  if (!imageDimensionsFitBudget(width, height)) {
    return failure('image.resource-limit', `The atlas image is ${width}×${height} pixels. The limits are ${MAX_IMAGE_SIDE} pixels per side and ${MAX_IMAGE_PIXELS.toLocaleString('en-US')} pixels total.`);
  }
  if (!isRgbaImage(image)) {
    return failure('image.invalid-size', 'The pixel buffer does not match the atlas image dimensions.');
  }
  if (image.width < HEADER_PIXEL_COUNT) {
    return failure('header.missing', `The image is ${image.width} pixels wide; the header needs at least ${HEADER_PIXEL_COUNT}.`);
  }
  const config = configFromHeader(decodeHeaderBytes(image));
  const configErrors = validateConfig(config);
  if (configErrors.length > 0) {
    return { config: null, diagnostics: configErrors };
  }
  const layout = atlasLayout(config);
  const { minimumWidth, minimumHeight } = layout;
  if (image.width < minimumWidth || image.height < minimumHeight) {
    return failure(
      'layout.image-too-small',
      `The header describes a ${minimumWidth}×${minimumHeight} atlas but the image is ${image.width}×${image.height}.`,
    );
  }
  const slotCount = atlasSlotCount(layout);
  if (slotCount > MAX_TILE_COUNT) {
    return failure('layout.slot-limit', `The atlas layout has ${slotCount} slots. The editor limit is ${MAX_TILE_COUNT}.`);
  }
  const diagnostics: Diagnostic[] = [];
  if (image.width > minimumWidth || image.height > minimumHeight) {
    diagnostics.push({
      severity: 'info',
      code: 'layout.padding',
      message: `The image is larger than the ${minimumWidth}×${minimumHeight} layout; the extra area is ignored.`,
    });
  }
  return { config, slots: enumerateSlots(config), diagnostics };
}

export function readAtlas(image: RgbaImage): AtlasReadResult {
  const structure = inspectAtlasImage(image);
  if (!structure.config) return { tileset: null, diagnostics: structure.diagnostics };
  const tiles = structure.slots.map((slot) => ({
    id: atlasSlotId(slot),
    orientation: slot.orientation,
    labels: slot.labels,
    variantX: slot.variantX,
    variantY: slot.variantY,
    atlasBounds: slot.bounds,
    pixels: cropImage(image, slot.bounds),
  }));
  return { tileset: { config: structure.config, tiles, sourceAtlas: image }, diagnostics: structure.diagnostics };
}
