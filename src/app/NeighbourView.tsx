import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { SLOT_NAMES } from '../core/connectors';
import { neighbourChoices, neighbourPositions, type NeighbourPosition } from '../core/neighbours';
import { rectContains, type Rect } from '../core/rgba-image';
import { tileDimensions, type Tile, type Tileset } from '../core/tileset';
import { validatePlacements } from '../core/validate-placements';
import { tileArtwork } from './artwork';
import { DiagnosticList } from './DiagnosticList';
import { PixelCanvas } from './PixelCanvas';
import { TileGrid } from './TileGrid';
import { tileOutlines, type OutlineRole } from './tile-outlines';
import type { ArtworkEditor } from './useArtworkEditor';
import { ZoomableCanvas } from './ZoomableCanvas';

interface NeighbourViewProps {
  tileset: Tileset;
  editor: ArtworkEditor;
  tile: Tile;
  generationTiles: readonly Tile[] | undefined;
  inspectorTarget?: HTMLElement | null;
}

const positionKey = ({ orientation, x, y }: NeighbourPosition) => orientation + ':' + x + ':' + y;
const describeContacts = ({ contacts }: NeighbourPosition) =>
  contacts.map(({ slot, neighbourSlot }) => SLOT_NAMES[slot] + '–' + SLOT_NAMES[neighbourSlot]).join(', ');

function location(rect: Rect, centre: Rect): string {
  const x = rect.x + rect.width / 2 - centre.x - centre.width / 2;
  const y = rect.y + rect.height / 2 - centre.y - centre.height / 2;
  const angle = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  switch (angle) {
    case 0: return 'East';
    case 1: return 'South-east';
    case 2: return 'South';
    case 3: return 'South-west';
    case 4:
    case -4: return 'West';
    case -3: return 'North-west';
    case -2: return 'North';
    default: return 'North-east';
  }
}

export function NeighbourView({ tileset, tile, editor, generationTiles, inspectorTarget }: NeighbourViewProps) {
  const { mode, shortSide } = tileset.config;
  const positions = useMemo(() => neighbourPositions(mode, tile.orientation), [mode, tile.orientation]);
  const options = useMemo(() => neighbourChoices(tileset, tile, positions), [tileset, tile, positions]);
  const [choices, setChoices] = useState<Readonly<Record<string, string>>>({});
  const [selectedPosition, setSelectedPosition] = useState('');
  const [showOutlines, setShowOutlines] = useState(true);

  const context = useMemo(() => {
    const left = Math.min(0, ...positions.map(({ x }) => x));
    const top = Math.min(0, ...positions.map(({ y }) => y));
    const centre = { x: -left * shortSide, y: -top * shortSide, width: tile.pixels.width, height: tile.pixels.height };
    const neighbours = options.map(({ position, candidates, suggested }) => {
      const { orientation, x, y } = position;
      const rect = {
        x: (x - left) * shortSide,
        y: (y - top) * shortSide,
        ...tileDimensions(orientation, shortSide),
      };
      const key = positionKey(position);
      const chosenId = choices[key];
      const neighbour = candidates.find(({ id }) => id === chosenId) ?? suggested;
      return { key, position, candidates, rect, tile: neighbour };
    });
    const bounds = [centre, ...neighbours.map(({ rect }) => rect)];
    const placements = [{ tile, rect: centre }, ...neighbours.flatMap(({ tile, rect }) => tile ? [{ tile, rect }] : [])];
    const surface = {
      width: Math.max(...bounds.map(({ x, width }) => x + width)),
      height: Math.max(...bounds.map(({ y, height }) => y + height)),
      placements,
    };
    const diagnostics = validatePlacements(tileset, placements.map(({ tile, rect }) => ({
      tileId: tile.id, x: rect.x / shortSide, y: rect.y / shortSide,
    })));
    return { surface, centre, neighbours, diagnostics };
  }, [tileset, tile, positions, shortSide, choices, options]);

  const active = context.neighbours.find(({ key }) => key === selectedPosition) ?? context.neighbours[0];
  const generationEligible = useMemo(() => new Set(generationTiles), [generationTiles]);
  const centreEligible = generationEligible.has(tile);
  const mapMatches: Tile[] = [];
  const symbolicMatches: Tile[] = [];
  for (const candidate of active?.candidates ?? []) {
    (centreEligible && generationEligible.has(candidate) ? mapMatches : symbolicMatches).push(candidate);
  }
  const matchGroups = [
    { label: 'Map-eligible matches', tiles: mapMatches, description: null },
    {
      label: 'Symbolic matches only',
      tiles: symbolicMatches,
      description: 'Their labels match for seam inspection. Map generation excludes these pairings.',
    },
  ];

  const outlines = useMemo(() => {
    const occupied = context.neighbours.flatMap(({ tile, rect, key }) => tile
      ? [{ rect, role: key === active?.key ? 'highlighted' as const : 'plain' as const }]
      : []);
    const centreRole: OutlineRole = 'selected';
    const empty = context.neighbours.flatMap(({ tile, rect, key }) => !tile && (showOutlines || key === active?.key)
      ? [{ rect, colour: key === active?.key ? 'var(--seam-vacant-active)' : 'var(--seam-vacant)', lineWidth: 1 }]
      : []);
    return [...empty, ...tileOutlines([{ rect: context.centre, role: centreRole }, ...occupied], showOutlines)];
  }, [context, active, showOutlines]);

  const previewFit = Math.min(120 / tile.pixels.width, 80 / tile.pixels.height);
  const previewScale = previewFit >= 1 ? Math.floor(previewFit) : previewFit;
  const emptyCount = context.neighbours.filter(({ tile }) => !tile).length;
  const idleReadout = tile.id + ' · ' + positions.length + ' neighbour positions'
    + (emptyCount ? ' · ' + emptyCount + ' empty' : '')
    + (context.diagnostics.length ? ' · ' + context.diagnostics.length + ' issues' : '');

  const inspector = active && (
    <section className="seam-inspector" aria-label="Seam neighbours">
      <h2>Neighbours</h2>
      <div className="seam-source">
        <strong>{tile.id}</strong>
        <span className="muted">{tile.orientation === 'H' ? 'Horizontal' : 'Vertical'} · {tile.pixels.width} × {tile.pixels.height} px</span>
        <div className="seam-preview"><PixelCanvas image={tileArtwork(editor.artwork, tile)} scale={previewScale} /></div>
      </div>
      <label className="seam-position">
        Position
        <select value={active.key} onChange={(event) => setSelectedPosition(event.target.value)}>
          {context.neighbours.map(({ key, position, rect }) => (
            <option key={key} value={key}>
              {location(rect, context.centre)} · {position.orientation} ({position.x}, {position.y})
            </option>
          ))}
        </select>
      </label>
      <p className="muted seam-contacts">Contacts {describeContacts(active.position)}</p>
      {!centreEligible && <p className="muted">The centre tile is excluded from map generation.</p>}
      {context.diagnostics.length > 0 && <DiagnosticList diagnostics={context.diagnostics} />}
      {active.candidates.length > 0 ? (
        matchGroups.map(({ label, tiles, description }) => tiles.length > 0 && (
          <section key={label} aria-label={label}>
            <h3>{label} <span className="muted">{tiles.length}</span></h3>
            {description && <p className="muted">{description}</p>}
            <TileGrid key={active.key} tiles={tiles} artwork={editor.artwork}
              rangeLabel={label + ' tile range'}
              roleOf={(candidate) => candidate.id === active.tile?.id ? 'highlighted' : 'plain'}
              onSelect={(candidate) => setChoices((previous) => ({ ...previous, [active.key]: candidate.id }))} />
          </section>
        ))
      ) : (
        <p className="muted">No tile matches these connectors.</p>
      )}
    </section>
  );

  return (
    <div className="neighbour-view">
      <ZoomableCanvas
        surface={context.surface}
        editor={editor}
        label="Seam context artwork"
        outlines={outlines}
        tileCheckerboard
        tileOutlineControl={{ visible: showOutlines, onChange: setShowOutlines }}
        idleReadout={idleReadout}
        onInspectPoint={({ x, y }) => {
          const neighbour = context.neighbours.find(({ rect }) => rectContains(rect, x, y));
          if (neighbour) setSelectedPosition(neighbour.key);
        }}
      />
      {inspectorTarget ? createPortal(inspector, inspectorTarget)
        : inspectorTarget === undefined && <div className="seam-inspector-inline">{inspector}</div>}
    </div>
  );
}
