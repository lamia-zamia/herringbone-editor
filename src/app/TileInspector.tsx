import { SLOT_NAMES, slotLabelCounts, slotLayout } from '../core/connectors';
import { mapSlots, SLOT_INDICES, type SlotIndex, type Tile, type TilesetConfig } from '../core/tileset';
import { tileArtwork } from './artwork';
import { PixelCanvas } from './PixelCanvas';
import { AssignmentValue } from './TileAssignments';
import type { ArtworkEditor } from './useArtworkEditor';

const PREVIEW_LONG_SIDE = 108;
const VISIBLE_LABEL_LIMIT = 6;

interface TileInspectorProps {
  readonly config: TilesetConfig;
  readonly compatibleTileCount: number;
  readonly tile: Tile;
  readonly editor: ArtworkEditor;
  readonly selectedSlot: SlotIndex | null;
  readonly editable?: boolean;
  readonly onSelectSlot: (slot: SlotIndex | null) => void;
  readonly onChangeTile: (tile: Tile) => void;
}

export function TileInspector({ config, compatibleTileCount, tile, editor, selectedSlot, editable = false, onSelectSlot, onChangeTile }: TileInspectorProps) {
  const { mode, shortSide } = config;
  const geometry = slotLayout(mode, tile.orientation);
  const image = tileArtwork(editor.artwork, tile);
  const { width, height } = image;
  const scale = PREVIEW_LONG_SIDE / Math.max(width, height);
  const connector = selectedSlot === null ? null : {
    index: selectedSlot, name: SLOT_NAMES[selectedSlot], label: tile.labels[selectedSlot], family: geometry[selectedSlot].family,
  };

  const changeLabel = (label: number) => {
    if (!connector || label === connector.label) return;
    const labels = mapSlots((index) => index === connector.index ? label : tile.labels[index]);
    onChangeTile({ ...tile, labels });
  };

  return (
    <section className="tile-inspector">
      <h2>Tile {tile.id}</h2>
      <p className="muted">{tile.orientation === 'H' ? 'Horizontal' : 'Vertical'} · {width} × {height} px</p>
      <div className="tile-inspector-preview">
        <div className="tile-inspector-artwork" style={{ width: width * scale, aspectRatio: `${width} / ${height}` }}>
          <PixelCanvas image={image} scale={scale} />
          {SLOT_INDICES.map((slot) => {
            const { family, position } = geometry[slot];
            return (
            <button type="button" key={slot} className="tile-connector"
              style={{ left: `${position[0] * shortSide / width * 100}%`, top: `${position[1] * shortSide / height * 100}%` }}
              aria-label={`Connector ${SLOT_NAMES[slot]}, family ${family}, label ${tile.labels[slot]}`}
              title={`Connector ${SLOT_NAMES[slot]} · Family ${family} · Label ${tile.labels[slot]}`}
              aria-pressed={selectedSlot === slot} onClick={() => onSelectSlot(selectedSlot === slot ? null : slot)}>
              {editable ? tile.labels[slot] : SLOT_NAMES[slot]}
            </button>
            );
          })}
        </div>
      </div>
      {connector ? (
        <div className="tile-connector-info">
          <p><strong>Connector {connector.name}</strong><span className="muted">Family {connector.family}</span></p>
          {editable ? (
            <ConnectorLabels label={connector.label} count={slotLabelCounts(config, tile.orientation)[connector.index]} name={connector.name} onChange={changeLabel} />
          ) : (
            <p className="muted">Label {connector.label} · {compatibleTileCount} matching {compatibleTileCount === 1 ? 'tile' : 'tiles'}</p>
          )}
        </div>
      ) : editable ? (
        <p className="muted">Select a connector to edit its label.</p>
      ) : (
        <dl className="tile-inspector-properties">
          <dt>Matching</dt><dd>{mode === 'corner' ? 'Corner' : 'Edge'}</dd>
          <dt>Variant</dt><dd>{tile.variantX}, {tile.variantY}</dd>
        </dl>
      )}
    </section>
  );
}

function ConnectorLabels({ label, count, name, onChange }: {
  readonly label: number;
  readonly count: number;
  readonly name: string;
  readonly onChange: (label: number) => void;
}) {
  if (count > VISIBLE_LABEL_LIMIT) return <AssignmentValue value={label} count={count} onChange={onChange} label={`Connector ${name} label`} />;
  return (
    <>
      {(label < 0 || label >= count) && <p className="authoring-conflict-text">Label {label} is out of range.</p>}
      <div className="tile-connector-labels" role="group" aria-label={`Connector ${name} label`}>
        {Array.from({ length: count }, (_, value) => (
          <button type="button" key={value} aria-pressed={value === label} aria-label={`Set connector ${name} to label ${value}`}
            onClick={() => onChange(value)}>{value}</button>
        ))}
      </div>
    </>
  );
}
