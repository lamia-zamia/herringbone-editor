import { isTileIdCursor, isTileLabels, isTilesetConfig, type Tile, type Tileset } from '../core/tileset';
import { openDraft, type AtlasDraft } from '../format-stb/atlas-draft';
import { exportAtlasPng, type AtlasArtworkSource } from '../format-stb/export-atlas';
import { importAtlasPng } from '../format-stb/read-atlas';
import { MAX_PNG_BYTES } from '../png/decode-png';
import type { Artwork } from './artwork';
import { copyJsonValue, type ExtensionData, type SavedExtensionData } from './extension-host';
import { MAX_SEED, mapSizeLimit, type MapSettings } from './map-settings';

const PROJECT_FORMAT = 'herringbone-wang-project';
const PROJECT_VERSION = 3;
const BASE64_BLOCK = 8192;
const PNG_BYTE_BLOCK = BASE64_BLOCK / 4 * 3;
export const MAX_PROJECT_BYTES = 128 * 1024 * 1024;

export interface ProjectDocument {
  readonly fileName: string;
  readonly draft: AtlasDraft;
  readonly mapSettings: MapSettings;
  readonly extensionData: ExtensionData;
}

export interface ProjectSnapshot extends ProjectDocument {
  readonly artwork: Artwork;
}

export interface ProjectSerializationInput extends Omit<ProjectSnapshot, 'draft'> {
  readonly draft: Pick<AtlasDraft, 'config' | 'guides'> & {
    readonly base: AtlasArtworkSource & Pick<AtlasDraft['base'], 'nextTileId'>;
    readonly tiles: readonly Pick<Tile, 'id' | 'labels' | 'variantX' | 'variantY'>[];
  };
}

export function prepareProjectSerialization({ draft, ...snapshot }: ProjectSnapshot): ProjectSerializationInput {
  const { base, config, guides, tiles } = draft;
  return {
    ...snapshot,
    draft: {
      config,
      guides,
      base: {
        sourceAtlas: base.sourceAtlas,
        nextTileId: base.nextTileId,
        tiles: base.tiles.map(({ id, atlasBounds }) => ({ id, atlasBounds })),
      },
      tiles: tiles.map(({ id, labels, variantX, variantY }) => ({ id, labels, variantX, variantY })),
    },
  };
}

function encodeBase64(bytes: Uint8Array): string {
  let encoded = '';
  for (let start = 0; start < bytes.length; start += PNG_BYTE_BLOCK) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(start, start + PNG_BYTE_BLOCK)));
  }
  return encoded;
}

function decodeBase64Png(encoded: string): Uint8Array {
  if (encoded.length % 4 !== 0) throw new Error('The project has invalid base64 atlas data.');
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const size = encoded.length / 4 * 3 - padding;
  if (size > MAX_PNG_BYTES) {
    throw new Error(`The project source atlas exceeds the ${MAX_PNG_BYTES / 1024 ** 2} MiB PNG import limit.`);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (let index = 0; index < encoded.length; index += BASE64_BLOCK) {
    const binary = atob(encoded.slice(index, index + BASE64_BLOCK));
    if (binary.length !== Math.min(PNG_BYTE_BLOCK, size - offset)) {
      throw new Error('The project has invalid base64 atlas data.');
    }
    for (let byte = 0; byte < binary.length; byte++) bytes[offset++] = binary.charCodeAt(byte);
  }
  return bytes;
}

export function serializeProject({ fileName, draft, artwork, mapSettings, extensionData }: ProjectSerializationInput): string {
  const sourceTileIds = draft.base.tiles.map(({ id }) => id);
  const nextTileId = draft.base.nextTileId ?? 0;
  if (!isTileIdCursor(nextTileId, sourceTileIds)) throw new Error('The project has an invalid next tile ID.');
  const png = exportAtlasPng(draft.base, artwork);
  if (png.byteLength > MAX_PNG_BYTES) throw new Error('The project source atlas exceeds the PNG import limit.');
  const text = JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    fileName,
    mapSettings,
    sourcePng: encodeBase64(png),
    sourceTileIds,
    nextTileId,
    config: { labelCounts: draft.config.labelCounts, variantsX: draft.config.variantsX, variantsY: draft.config.variantsY },
    guides: draft.guides,
    tiles: draft.tiles.map(({ id, labels, variantX, variantY }) => ({ id, labels, variantX, variantY })),
    extensions: extensionData,
  });
  checkProjectSize(text);
  return text;
}

function checkProjectSize(text: string): void {
  let size = text.length;
  for (let index = 0; size <= MAX_PROJECT_BYTES && text.length * 3 > MAX_PROJECT_BYTES && index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) continue;
    size += code < 0x800 ? 1 : 2;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index++;
    }
  }
  if (size > MAX_PROJECT_BYTES) {
    throw new Error(`The project exceeds the ${MAX_PROJECT_BYTES / 1024 ** 2} MiB size limit.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);

function readExtensionEntries(extensions: unknown): ExtensionData {
  if (!isRecord(extensions)) throw new Error('The project has unreadable extension data.');
  return Object.fromEntries(Object.entries(extensions).map(([id, entry]): [string, SavedExtensionData] => {
    if (!isRecord(entry) || !isInteger(entry.version) || entry.version < 1 || !('data' in entry)) {
      throw new Error('The project has unreadable data for extension ' + id + '.');
    }
    try {
      return [id, { version: entry.version, data: copyJsonValue(entry.data) }];
    } catch (error) {
      throw new Error('The project has unreadable data for extension ' + id + '.', { cause: error });
    }
  }));
}

function restoreTileIds(base: Tileset, sourceTileIds: unknown, nextTileId: unknown): AtlasDraft['base'] {
  if (!Array.isArray(sourceTileIds) || sourceTileIds.length !== base.tiles.length) {
    throw new Error('The project has unreadable source tile IDs.');
  }
  const seen = new Set<string>();
  const tiles = base.tiles.map((tile, index) => {
    const id: unknown = sourceTileIds[index];
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) {
      throw new Error('The project has an empty, unreadable or repeated source tile ID.');
    }
    seen.add(id);
    return { ...tile, id };
  });
  if (!isTileIdCursor(nextTileId, seen)) throw new Error('The project has an invalid next tile ID.');
  return { ...base, tiles, nextTileId };
}

export function parseProject(text: string): ProjectDocument {
  checkProjectSize(text);
  const file: unknown = JSON.parse(text);
  if (!isRecord(file) || file.format !== PROJECT_FORMAT) throw new Error('This is not a Herringbone Wang project file.');
  if (file.version !== PROJECT_VERSION) throw new Error('Unsupported Wang project version ' + String(file.version) + '.');

  const {
    fileName, sourcePng, sourceTileIds, nextTileId, config: settings, guides, tiles: savedTiles, mapSettings, extensions,
  } = file;
  if (typeof fileName !== 'string' || fileName.trim() === '' || typeof sourcePng !== 'string' || typeof guides !== 'boolean'
    || !isRecord(settings) || !Array.isArray(savedTiles) || !isRecord(mapSettings)) {
    throw new Error('The project is missing a source atlas or draft settings.');
  }
  const { labelCounts, variantsX, variantsY } = settings;
  const source = importAtlasPng(decodeBase64Png(sourcePng));
  if (!source.tileset) throw new Error('Project source atlas. ' + source.diagnostics.map(({ message }) => message).join(' '));
  const base = restoreTileIds(source.tileset, sourceTileIds, nextTileId);
  const config = { ...base.config, labelCounts, variantsX, variantsY };
  if (!isTilesetConfig(config)) throw new Error('The project has invalid target atlas settings.');

  const { seed, width, height } = mapSettings;
  const sizeLimit = mapSizeLimit(config.shortSide);
  if (!isInteger(seed) || seed < 0 || seed > MAX_SEED
    || !isInteger(width) || width < 1 || width > sizeLimit
    || !isInteger(height) || height < 1 || height > sizeLimit) {
    throw new Error('The project has invalid map preview settings.');
  }

  const sourceById = new Map(base.tiles.map((tile) => [tile.id, tile]));
  if (savedTiles.length > sourceById.size) throw new Error('The project contains more tile assignments than source tiles.');
  const tiles = savedTiles.map((tile: unknown) => {
    if (!isRecord(tile) || typeof tile.id !== 'string' || !isTileLabels(tile.labels)
      || !isInteger(tile.variantX) || tile.variantX < 0 || !isInteger(tile.variantY) || tile.variantY < 0) {
      throw new Error('The project contains an unreadable tile assignment.');
    }
    const original = sourceById.get(tile.id);
    if (!original) throw new Error('The project references an unknown or repeated source tile ' + tile.id + '.');
    sourceById.delete(tile.id);
    return { ...original, labels: tile.labels, variantX: tile.variantX, variantY: tile.variantY };
  });
  return {
    fileName,
    mapSettings: { seed, width, height },
    draft: { ...openDraft(base, guides), config, tiles },
    extensionData: readExtensionEntries(extensions),
  };
}
