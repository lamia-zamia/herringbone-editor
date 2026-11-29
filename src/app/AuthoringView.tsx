import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { rectContains } from '../core/rgba-image';
import type { TilesetConfig } from '../core/tileset';
import type { AtlasDraft, AtlasDraftAnalysis } from '../format-stb/atlas-draft';
import { atlasSlotId, type AtlasSlot } from '../format-stb/layout';
import type { PixelPoint } from './artwork';
import type { ArtworkSurface, Outline } from './ArtworkCanvas';
import { AuthoringIssueList, AuthoringSlotDetails } from './AuthoringIssues';
import { TilesetConfigForm } from './TilesetConfigForm';
import type { ArtworkEditor } from './useArtworkEditor';
import { usePopoverDismissal } from './usePopoverDismissal';
import { ZoomableCanvas } from './ZoomableCanvas';
import './authoring.css';

interface AuthoringViewProps {
  readonly draft: AtlasDraft;
  readonly analysis: AtlasDraftAnalysis;
  readonly editor: ArtworkEditor;
  readonly selectedTileId: string | null;
  readonly controlsTarget?: HTMLElement | null;
  readonly detailsTarget?: HTMLElement | null;
  readonly onConfig: (config: TilesetConfig) => void;
  readonly onGuides: (guides: boolean) => void;
  readonly onRebuild: () => void;
  readonly onSelectTile: (id: string) => void;
}

function targetArtwork(analysis: AtlasDraftAnalysis, selectedTileId: string | null): ArtworkSurface | null {
  const { layout, slots, claims } = analysis;
  if (!layout || slots.length === 0) return null;
  const placements = slots.flatMap((slot) => {
    const claimants = claims.get(slot);
    if (!claimants) return [];
    const tile = claimants.find(({ id }) => id === selectedTileId) ?? claimants[0];
    return tile ? [{ tile, rect: slot.bounds }] : [];
  });
  return { width: layout.minimumWidth, height: layout.minimumHeight, placements };
}

export function AuthoringView({
  draft, analysis, editor, selectedTileId, controlsTarget, detailsTarget, onConfig, onGuides, onRebuild, onSelectTile,
}: AuthoringViewProps) {
  const [panel, setPanel] = useState<'issues' | 'settings' | null>(null);
  const [inspectedSlotId, setInspectedSlotId] = useState<string | null>(null);
  const [inspectedTileId, setInspectedTileId] = useState<string | null>(null);
  const tools = useRef<HTMLDivElement>(null);
  const issuesButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const { config } = draft;
  const { slots, claims, destinations, missing, conflicts, tileErrors, diagnostics, canRebuild } = analysis;
  const issueCount = missing.length + conflicts.length + tileErrors.size + diagnostics.length;
  const inspectedSlot = useMemo(() => inspectedSlotId === null ? undefined
    : slots.find((slot) => atlasSlotId(slot) === inspectedSlotId), [inspectedSlotId, slots]);
  const selectedTarget = selectedTileId === null ? undefined : destinations.get(selectedTileId);
  const selectedConflict = selectedTarget && (claims.get(selectedTarget)?.length ?? 0) > 1 ? selectedTileId : null;
  const selectedTile = selectedTileId === null ? undefined : draft.tiles.find(({ id }) => id === selectedTileId);
  const invalidNotes = inspectedTileId && inspectedTileId === selectedTileId ? tileErrors.get(inspectedTileId) : undefined;
  const surface = useMemo(() => targetArtwork(analysis, selectedConflict), [analysis, selectedConflict]);
  const outlines = useMemo(() => {
    const outlineGroup = (group: readonly AtlasSlot[], colour: string, lineWidth: number): Outline[] =>
      group.map(({ bounds }) => ({ rect: bounds, colour, lineWidth }));
    const picked = inspectedSlot ?? selectedTarget;
    return [
      ...outlineGroup(slots, 'var(--authoring-slot)', 1),
      ...(picked ? outlineGroup([picked], 'var(--accent)', 3) : []),
      ...outlineGroup(missing, 'var(--authoring-empty)', 2),
      ...outlineGroup(conflicts, 'var(--authoring-conflict)', 2),
    ];
  }, [slots, missing, conflicts, inspectedSlot, selectedTarget]);

  usePopoverDismissal(tools, panel !== null, (restoreFocus) => {
    if (restoreFocus) (panel === 'issues' ? issuesButton : settingsButton).current?.focus();
    setPanel(null);
  });

  const inspectSlot = (slot: AtlasSlot) => {
    const claimants = claims.get(slot) ?? [];
    setInspectedTileId(null);
    setInspectedSlotId(claimants.length === 1 ? null : atlasSlotId(slot));
    const tile = claimants.find(({ id }) => id === selectedTileId) ?? claimants[0];
    if (tile) onSelectTile(tile.id);
  };

  const inspectPoint = ({ x, y }: PixelPoint) => {
    const slot = slots.find(({ bounds }) => rectContains(bounds, x, y));
    if (slot) inspectSlot(slot);
  };

  const changeSlot = (slot: AtlasSlot) => {
    if (!selectedTile || slot.orientation !== selectedTile.orientation || claims.has(slot)) return;
    const { labels, variantX, variantY } = slot;
    editor.dispatch({ type: 'update-tile', tile: { ...selectedTile, labels, variantX, variantY } });
    setInspectedSlotId(null);
  };

  const closeIssues = () => {
    setPanel(null);
    issuesButton.current?.focus();
  };

  const controls = (
    <div className="authoring-controls" ref={tools}>
      {issueCount > 0 ? (
        <button type="button" className="authoring-issue-button" ref={issuesButton} aria-expanded={panel === 'issues'}
          onClick={() => setPanel((current) => current === 'issues' ? null : 'issues')}>
          {issueCount} {issueCount === 1 ? 'layout issue' : 'layout issues'}
        </button>
      ) : <span className="authoring-ready" role="status">Layout ready</span>}
      <button type="button" ref={settingsButton} aria-expanded={panel === 'settings'}
        onClick={() => setPanel((current) => current === 'settings' ? null : 'settings')}>Layout settings</button>
      {panel === 'issues' && issueCount > 0 && (
        <div className="authoring-popover">
          <AuthoringIssueList analysis={analysis} onInspectSlot={(slot) => {
            inspectSlot(slot);
            closeIssues();
          }} onInspectTile={(id) => {
            onSelectTile(id);
            setInspectedTileId(id);
            setInspectedSlotId(null);
            closeIssues();
          }} />
        </div>
      )}
      {panel === 'settings' && (
        <div className="authoring-popover">
          <p className="muted">{config.mode === 'corner' ? 'Corner' : 'Edge'} matching · {config.shortSide} px short side</p>
          <TilesetConfigForm key={JSON.stringify(config)} config={config} onSubmit={(next) => {
            setInspectedSlotId(null);
            onConfig(next);
            setPanel(null);
            settingsButton.current?.focus();
          }} />
          <label className="authoring-guide-setting">
            <input type="checkbox" checked={draft.guides} onChange={(event) => onGuides(event.target.checked)} /> Include guides when rebuilding
          </label>
          <button type="button" disabled={!canRebuild} onClick={() => {
            setPanel(null);
            onRebuild();
            settingsButton.current?.focus();
          }}>{missing.length > 0 ? 'Fill empty slots and rebuild atlas' : 'Rebuild atlas'}</button>
        </div>
      )}
    </div>
  );

  const repair = (
    <>
      {inspectedSlot && (claims.get(inspectedSlot)?.length ?? 0) !== 1 && (
        <AuthoringSlotDetails slot={inspectedSlot} claimants={claims.get(inspectedSlot) ?? []}
          selectedTile={selectedTile} missing={missing} canRebuild={canRebuild}
          onSelectTile={onSelectTile} onAssign={changeSlot} onRebuild={onRebuild} />
      )}
      {invalidNotes && (
        <section className="authoring-repair" aria-label="Invalid assignment">
          <h3>Invalid assignment</h3>
          <ul>{invalidNotes.map((note) => <li key={note}>{note}</li>)}</ul>
        </section>
      )}
    </>
  );

  return (
    <div className="authoring-view authoring-workspace">
      {controlsTarget ? createPortal(controls, controlsTarget) : (
        <div className="authoring-local-tools"><strong>Atlas layout</strong>{controls}</div>
      )}
      {surface ? (
        <ZoomableCanvas surface={surface} editor={editor} readOnly label="Target atlas layout"
          outlines={outlines} idleReadout={`${surface.width} × ${surface.height} px`} onInspectPoint={inspectPoint} />
      ) : <p className="empty">Update the layout settings to preview the target atlas.</p>}
      {detailsTarget ? createPortal(repair, detailsTarget) : repair}
    </div>
  );
}
