import { useState } from 'react';
import type { Tile } from '../core/tileset';
import type { AtlasDraft, AtlasDraftAnalysis } from '../format-stb/atlas-draft';
import { atlasSlotId } from '../format-stb/layout';
import { AuthoringChoice, describeSlot } from './AuthoringIssues';

interface TileAssignmentsProps {
  readonly tile: Tile;
  readonly draft: AtlasDraft;
  readonly analysis: AtlasDraftAnalysis;
  readonly onChange: (tile: Tile) => void;
  readonly onSwapArtwork: (tile: Tile) => void;
  readonly onRemove: () => void;
}

export function TileAssignments({ tile, draft, analysis, onChange, onSwapArtwork, onRemove }: TileAssignmentsProps) {
  const [showActions, setShowActions] = useState(false);
  const destination = analysis.destinations.get(tile.id);
  const claimants = destination ? analysis.claims.get(destination) : undefined;
  const conflicting = (claimants?.length ?? 0) > 1;
  const others = showActions ? draft.tiles.filter(({ id, orientation }) => id !== tile.id && orientation === tile.orientation) : [];
  const emptySlots = showActions ? analysis.missing.filter(({ orientation }) => orientation === tile.orientation) : [];

  return (
    <section className="tile-assignment-details" aria-label="Atlas assignment">
      <p className={conflicting ? 'authoring-conflict-text' : 'muted'}>
        {destination ? 'Target slot ' + atlasSlotId(destination) : 'No valid target slot'}
        {conflicting && ` · ${claimants?.length} claims`}
      </p>
      <details onToggle={(event) => setShowActions(event.currentTarget.open)}>
        <summary>Tile actions</summary>
        {showActions && (
          <div className="tile-assignment-actions">
            <div className="config-fields">
              <label>Variant X
                <AssignmentValue value={tile.variantX} count={draft.config.variantsX} onChange={(variantX) => onChange({ ...tile, variantX })} />
              </label>
              <label>Variant Y
                <AssignmentValue value={tile.variantY} count={draft.config.variantsY} onChange={(variantY) => onChange({ ...tile, variantY })} />
              </label>
            </div>
            {emptySlots.length > 0 && (
              <AuthoringChoice label="Assign to empty slot" values={emptySlots} valueFor={atlasSlotId} labelFor={describeSlot}
                onChoose={({ labels, variantX, variantY }) => onChange({ ...tile, labels, variantX, variantY })} />
            )}
            {others.length > 0 && (
              <AuthoringChoice label="Swap artwork with" values={others} valueFor={({ id }) => id} labelFor={({ id }) => id}
                onChoose={onSwapArtwork} />
            )}
            <button type="button" onClick={onRemove}>Remove tile from draft</button>
          </div>
        )}
      </details>
    </section>
  );
}

export function AssignmentValue({ value, count, onChange, label }: {
  readonly value: number;
  readonly count: number;
  readonly onChange: (value: number) => void;
  readonly label?: string;
}) {
  const invalid = value < 0 || value >= count;
  return (
    <select aria-label={label} aria-invalid={invalid} value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {invalid && <option value={value} disabled>{value} (out of range)</option>}
      {Array.from({ length: count }, (_, index) => <option key={index} value={index}>{index}</option>)}
    </select>
  );
}
