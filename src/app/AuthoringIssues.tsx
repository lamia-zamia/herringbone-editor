import { useState } from 'react';
import type { Tile } from '../core/tileset';
import type { AtlasDraftAnalysis } from '../format-stb/atlas-draft';
import { atlasSlotId, type AtlasSlot } from '../format-stb/layout';
import { DiagnosticList } from './DiagnosticList';

const ISSUE_PAGE_SIZE = 18;
const CHOICE_PAGE_SIZE = 64;

export const describeSlot = (slot: AtlasSlot) =>
  `${atlasSlotId(slot)} · labels ${slot.labels.join(' ')} · variant ${slot.variantX}, ${slot.variantY}`;

interface AuthoringIssueListProps {
  readonly analysis: AtlasDraftAnalysis;
  readonly onInspectSlot: (slot: AtlasSlot) => void;
  readonly onInspectTile: (id: string) => void;
}

export function AuthoringIssueList({ analysis, onInspectSlot, onInspectTile }: AuthoringIssueListProps) {
  const { tileErrors, conflicts, missing, diagnostics, claims } = analysis;
  const [page, setPage] = useState(0);
  const issueCount = tileErrors.size + conflicts.length + missing.length;
  const pageCount = Math.ceil(issueCount / ISSUE_PAGE_SIZE);
  const shownPage = Math.max(0, Math.min(page, pageCount - 1));
  const start = shownPage * ISSUE_PAGE_SIZE;
  const end = start + ISSUE_PAGE_SIZE;
  const invalid = [...tileErrors.keys()].slice(start, end);
  const conflicting = conflicts.slice(Math.max(0, start - tileErrors.size), Math.max(0, end - tileErrors.size));
  const emptyOffset = tileErrors.size + conflicts.length;
  const empty = missing.slice(Math.max(0, start - emptyOffset), Math.max(0, end - emptyOffset));

  return (
    <section aria-label="Layout issues">
      <h3>Layout issues</h3>
      {diagnostics.length > 0 && <DiagnosticList diagnostics={diagnostics} />}
      {(invalid.length > 0 || conflicting.length > 0 || empty.length > 0) && (
        <ul className="authoring-issue-list">
          {invalid.map((id) => (
            <li key={id}><button type="button" onClick={() => onInspectTile(id)}><strong>{id}</strong> Invalid assignment</button></li>
          ))}
          {conflicting.map((slot) => (
            <li key={atlasSlotId(slot)}>
              <button type="button" onClick={() => onInspectSlot(slot)}>
                <strong>{atlasSlotId(slot)}</strong> Conflict · {claims.get(slot)?.length} tiles
              </button>
            </li>
          ))}
          {empty.map((slot) => (
            <li key={atlasSlotId(slot)}>
              <button type="button" onClick={() => onInspectSlot(slot)}><strong>{atlasSlotId(slot)}</strong> Empty slot</button>
            </li>
          ))}
        </ul>
      )}
      {pageCount > 1 && (
        <label className="authoring-range">Issue range
          <select value={shownPage} onChange={(event) => setPage(Number(event.target.value))}>
            {Array.from({ length: pageCount }, (_, index) => (
              <option key={index} value={index}>{index * ISSUE_PAGE_SIZE + 1}–{Math.min((index + 1) * ISSUE_PAGE_SIZE, issueCount)}</option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}

interface AuthoringSlotDetailsProps {
  readonly slot: AtlasSlot;
  readonly claimants: readonly Tile[];
  readonly selectedTile: Tile | undefined;
  readonly missing: readonly AtlasSlot[];
  readonly canRebuild: boolean;
  readonly onSelectTile: (id: string) => void;
  readonly onAssign: (slot: AtlasSlot) => void;
  readonly onRebuild: () => void;
}

export function AuthoringSlotDetails({
  slot, claimants, selectedTile, missing, canRebuild, onSelectTile, onAssign, onRebuild,
}: AuthoringSlotDetailsProps) {
  const conflict = claimants.length > 1;
  const movable = selectedTile?.orientation === slot.orientation;
  const destinations = conflict && claimants.some(({ id }) => id === selectedTile?.id)
    ? missing.filter(({ orientation }) => orientation === slot.orientation) : [];
  return (
    <section className="authoring-repair" aria-label={conflict ? 'Conflicting atlas slot' : 'Empty atlas slot'}>
      <h3>{conflict ? 'Conflicting atlas slot' : 'Empty atlas slot'}</h3>
      <p className="muted">{describeSlot(slot)}</p>
      {conflict ? (
        <>
          <AuthoringChoice label="Tiles claiming this slot" values={claimants}
            valueFor={({ id }) => id} labelFor={({ id }) => id} onChoose={({ id }) => onSelectTile(id)} />
          {destinations.length > 0 && (
            <AuthoringChoice label={`Move ${selectedTile?.id} to an empty slot`} values={destinations}
              valueFor={atlasSlotId} labelFor={describeSlot} onChoose={onAssign} />
          )}
        </>
      ) : (
        <div className="authoring-repair-actions">
          {movable && <button type="button" onClick={() => onAssign(slot)}>Move {selectedTile.id} here</button>}
          {canRebuild && (
            <button type="button" onClick={onRebuild} title="Rebuilds the source atlas">
              {missing.length === 1 ? 'Add blank tile' : 'Fill empty slots and rebuild'}
            </button>
          )}
          {!movable && !canRebuild && <p>Select a tile with the same orientation to move it here.</p>}
        </div>
      )}
    </section>
  );
}

interface AuthoringChoiceProps<Value> {
  readonly label: string;
  readonly values: readonly Value[];
  readonly valueFor: (value: Value) => string;
  readonly labelFor: (value: Value) => string;
  readonly onChoose: (value: Value) => void;
}

export function AuthoringChoice<Value>({ label, values, valueFor, labelFor, onChoose }: AuthoringChoiceProps<Value>) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(values.length / CHOICE_PAGE_SIZE);
  const shownPage = Math.max(0, Math.min(page, pages - 1));
  const first = shownPage * CHOICE_PAGE_SIZE;
  const options = values.slice(first, first + CHOICE_PAGE_SIZE);
  return (
    <div className="authoring-choice">
      <label>{label}
        <select value="" onChange={(event) => {
          const chosen = options.find((option) => valueFor(option) === event.target.value);
          if (chosen !== undefined) onChoose(chosen);
        }}>
          <option value="" disabled>Choose…</option>
          {options.map((option) => <option key={valueFor(option)} value={valueFor(option)}>{labelFor(option)}</option>)}
        </select>
      </label>
      {pages > 1 && (
        <label className="authoring-range">{label} range
          <select value={shownPage} onChange={(event) => setPage(Number(event.target.value))}>
            {Array.from({ length: pages }, (_, index) => (
              <option key={index} value={index}>{index * CHOICE_PAGE_SIZE + 1}–{Math.min((index + 1) * CHOICE_PAGE_SIZE, values.length)}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
