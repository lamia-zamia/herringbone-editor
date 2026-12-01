import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DiagnosticLocation } from '../core/diagnostic';
import type { Tileset } from '../core/tileset';
import type { AtlasDraft, AtlasDraftAnalysis } from '../format-stb/atlas-draft';
import { HEADER_PIXEL_COUNT } from '../format-stb/header';
import { atlasSlotId, type AtlasSlot } from '../format-stb/layout';
import { atlasArtworkSurface } from './atlas-artwork-surface';
import type { PixelPoint } from './artwork';
import { indexRects, type Outline } from './ArtworkCanvas';
import { ArtworkPreview } from './ArtworkPreview';
import { AtlasIssueList, AtlasSlotDetails } from './AtlasIssues';
import { tileOutlines, tileRole } from './tile-outlines';
import { TilesetConfigForm } from './TilesetConfigForm';
import type { ArtworkEditor } from './useArtworkEditor';
import { usePopoverDismissal } from './usePopoverDismissal';
import { isSettingsRecord, readCamera, writeCamera, type WorkingSession } from './working-session';
import { ZoomableCanvas } from './ZoomableCanvas';
import './atlas-layout.css';

type LayoutInspection = { readonly kind: 'slot' | 'tile'; readonly id: string };

interface AtlasViewProps {
  readonly tileset: Tileset;
  readonly draft: AtlasDraft;
  readonly analysis: AtlasDraftAnalysis;
  readonly editor: ArtworkEditor;
  readonly workingSession: WorkingSession;
  readonly showOutlines: boolean;
  readonly onShowOutlines: (show: boolean) => void;
  readonly selectedTileId: string | null;
  readonly highlightedTileIds: ReadonlySet<string>;
  readonly focusLocation: DiagnosticLocation | null;
  readonly controlsTarget: HTMLElement | null;
  readonly detailsTarget: HTMLElement | null;
  readonly onOpenDetails: () => void;
  readonly onRebuild: () => boolean;
  readonly onSelectTile: (id: string) => void;
}

export function AtlasView({
  tileset, draft, analysis, editor, workingSession, showOutlines, onShowOutlines, selectedTileId,
  highlightedTileIds, focusLocation, controlsTarget, detailsTarget, onOpenDetails, onRebuild, onSelectTile,
}: AtlasViewProps) {
  const [initialCamera] = useState(() => readCamera(workingSession.read(), 'atlasCamera'));
  const [showLayout, setShowLayout] = useState(() => workingSession.read().atlasLayoutOverlay === true);
  const [layoutFocus, setLayoutFocus] = useState<{ point: PixelPoint; focusLocation: DiagnosticLocation | null }>();
  const [panel, setPanel] = useState<'issues' | 'settings' | null>(null);
  const [inspection, setInspection] = useState<LayoutInspection | null>(() => {
    const saved = workingSession.read().atlasInspection;
    return isSettingsRecord(saved) && (saved.kind === 'slot' || saved.kind === 'tile') && typeof saved.id === 'string'
      ? { kind: saved.kind, id: saved.id } : null;
  });
  const tools = useRef<HTMLDivElement>(null);
  const issuesButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const { config, base } = draft;
  const atlas = base.sourceAtlas;
  const { slots, claims, destinations, missing, conflicts, tileErrors, diagnostics, canRebuild } = analysis;
  const issueCount = missing.length + conflicts.length + tileErrors.size + diagnostics.length;
  const inspectedSlot = useMemo(() => inspection?.kind === 'slot'
    ? slots.find((slot) => atlasSlotId(slot) === inspection.id) : undefined, [inspection, slots]);
  const selectedTarget = selectedTileId === null ? undefined : destinations.get(selectedTileId);
  const selectedTile = selectedTileId === null ? undefined : draft.tiles.find(({ id }) => id === selectedTileId);
  const invalidNotes = inspection?.kind === 'tile' && inspection.id === selectedTileId ? tileErrors.get(inspection.id) : undefined;
  const diagnosticBounds = focusLocation && tileset.tiles.find(({ id }) => id === focusLocation.tileId)?.atlasBounds;
  const diagnosticPoint = useMemo(() => focusLocation && diagnosticBounds
    ? { x: diagnosticBounds.x + focusLocation.x, y: diagnosticBounds.y + focusLocation.y }
    : undefined, [focusLocation, diagnosticBounds]);
  const focusPoint = layoutFocus?.focusLocation === focusLocation ? layoutFocus?.point : diagnosticPoint;
  const surface = useMemo(() => atlasArtworkSurface(tileset, base), [tileset, base]);
  const viewSize = analysis.layout && slots.length > 0 ? {
    width: Math.max(surface.width, analysis.layout.minimumWidth),
    height: Math.max(surface.height, analysis.layout.minimumHeight),
  } : undefined;
  const findSlot = useMemo(() => indexRects(slots, ({ bounds }) => bounds), [slots]);
  const findSourceTile = useMemo(() => indexRects(tileset.tiles, ({ atlasBounds }) => atlasBounds), [tileset.tiles]);
  const outlines = useMemo(() => {
    const marks: Outline[] = [{
      rect: { x: atlas.width - HEADER_PIXEL_COUNT, y: 0, width: HEADER_PIXEL_COUNT, height: 1 },
      colour: '#e0007a', lineWidth: 2,
    }];
    const rects = tileset.tiles.map((tile) => ({ rect: tile.atlasBounds, role: tileRole(tile.id, selectedTileId, highlightedTileIds) }));
    marks.push(...tileOutlines(rects, showOutlines));
    if (showLayout) {
      const outlineGroup = (group: readonly AtlasSlot[], colour: string, lineWidth: number): Outline[] =>
        group.map(({ bounds }) => ({ rect: bounds, colour, lineWidth }));
      const picked = inspectedSlot ?? selectedTarget;
      marks.push(
        ...outlineGroup(slots, 'var(--atlas-slot)', 1),
        ...outlineGroup(missing, 'var(--atlas-empty)', 2),
        ...outlineGroup(conflicts, 'var(--atlas-conflict)', 2),
        ...(picked ? outlineGroup([picked], 'var(--accent)', 3) : []),
      );
    }
    if (diagnosticPoint) marks.push({ rect: { ...diagnosticPoint, width: 1, height: 1 }, colour: 'var(--accent)', lineWidth: 2 });
    return marks;
  }, [atlas, tileset, selectedTileId, highlightedTileIds, showOutlines, showLayout, slots, missing, conflicts, inspectedSlot, selectedTarget, diagnosticPoint]);

  usePopoverDismissal(tools, panel !== null, (restoreFocus) => {
    if (restoreFocus) (panel === 'issues' ? issuesButton : settingsButton).current?.focus();
    setPanel(null);
  });

  const changeLayoutVisibility = (visible: boolean) => {
    setShowLayout(visible);
    workingSession.write({ atlasLayoutOverlay: visible });
  };

  const changeInspection = (next: LayoutInspection | null) => {
    setInspection(next);
    workingSession.write({ atlasInspection: next });
  };

  const inspectSlot = (slot: AtlasSlot) => {
    const claimants = claims.get(slot) ?? [];
    changeInspection(claimants.length === 1 ? null : { kind: 'slot', id: atlasSlotId(slot) });
    const tile = claimants.find(({ id }) => id === selectedTileId) ?? claimants[0];
    if (tile && tile.id !== selectedTileId) onSelectTile(tile.id);
    if (claimants.length !== 1) onOpenDetails();
  };

  const inspectPoint = (point: PixelPoint) => {
    const slot = findSlot(point);
    if (slot) inspectSlot(slot);
    else {
      const tile = findSourceTile(point);
      if (tile && tile.id !== selectedTileId) onSelectTile(tile.id);
    }
  };

  const rebuild = () => {
    if (onRebuild()) changeInspection(null);
  };

  const changeSlot = (slot: AtlasSlot) => {
    if (!selectedTile || slot.orientation !== selectedTile.orientation || claims.has(slot)) return;
    const { labels, variantX, variantY } = slot;
    editor.dispatch({ type: 'update-tile', tile: { ...selectedTile, labels, variantX, variantY } });
    changeInspection(null);
  };

  const closeIssues = () => {
    setPanel(null);
    issuesButton.current?.focus();
  };

  const controls = (
    <div className="atlas-layout-controls" ref={tools}>
      <button type="button" aria-pressed={showLayout} onClick={() => changeLayoutVisibility(!showLayout)}>Target slots</button>
      {issueCount > 0 && (
        <button type="button" className="atlas-layout-issue-button" ref={issuesButton} aria-expanded={panel === 'issues'}
          onClick={() => setPanel((current) => current === 'issues' ? null : 'issues')}>
          {issueCount} {issueCount === 1 ? 'layout issue' : 'layout issues'}
        </button>
      )}
      <button type="button" ref={settingsButton} aria-expanded={panel === 'settings'}
        onClick={() => setPanel((current) => current === 'settings' ? null : 'settings')}>Layout settings</button>
      {panel === 'issues' && issueCount > 0 && (
        <div className="atlas-layout-popover">
          <AtlasIssueList analysis={analysis} onInspectSlot={(slot) => {
            changeLayoutVisibility(true);
            setLayoutFocus({ point: { x: slot.bounds.x, y: slot.bounds.y }, focusLocation });
            inspectSlot(slot);
            closeIssues();
          }} onInspectTile={(id) => {
            const tile = tileset.tiles.find((candidate) => candidate.id === id);
            if (tile) setLayoutFocus({ point: { x: tile.atlasBounds.x, y: tile.atlasBounds.y }, focusLocation });
            onOpenDetails();
            onSelectTile(id);
            changeInspection({ kind: 'tile', id });
            closeIssues();
          }} />
        </div>
      )}
      {panel === 'settings' && (
        <div className="atlas-layout-popover">
          <p className="muted">{config.mode === 'corner' ? 'Corner' : 'Edge'} matching · {config.shortSide} px short side</p>
          <TilesetConfigForm key={JSON.stringify(config)} config={config} onSubmit={(next) => {
            changeInspection(null);
            editor.dispatch({ type: 'config', config: next });
            setPanel(null);
            settingsButton.current?.focus();
          }} />
          <label className="atlas-layout-guide-setting">
            <input type="checkbox" checked={draft.guides} onChange={(event) => editor.dispatch({ type: 'guides', guides: event.target.checked })} /> Include guides when rebuilding
          </label>
          <button type="button" disabled={!canRebuild} onClick={() => {
            setPanel(null);
            rebuild();
            settingsButton.current?.focus();
          }}>{missing.length > 0 ? 'Fill empty slots and rebuild atlas' : 'Rebuild atlas'}</button>
        </div>
      )}
    </div>
  );

  const repair = (
    <>
      {inspectedSlot && (claims.get(inspectedSlot)?.length ?? 0) !== 1 && (
        <AtlasSlotDetails slot={inspectedSlot} claimants={claims.get(inspectedSlot) ?? []}
          selectedTile={selectedTile} missing={missing} canRebuild={canRebuild}
          onSelectTile={onSelectTile} onAssign={changeSlot} onRebuild={rebuild} />
      )}
      {invalidNotes && (
        <section className="atlas-layout-repair" aria-label="Invalid assignment">
          <h3>Invalid assignment</h3>
          <ul>{invalidNotes.map((note) => <li key={note}>{note}</li>)}</ul>
        </section>
      )}
    </>
  );

  return (
    <div className="atlas-view">
      {controlsTarget && createPortal(controls, controlsTarget)}
      <ArtworkPreview surface={surface} editor={editor}>
        {(_display, viewport) => (
          <ZoomableCanvas {...viewport} surface={surface} viewSize={viewSize} editor={editor} label="Tileset atlas artwork"
            outlines={outlines} tileOutlineControl={{ visible: showOutlines, onChange: onShowOutlines }}
            initialCamera={initialCamera} onCameraChange={(camera) => writeCamera(workingSession, 'atlasCamera', camera)}
            idleReadout="Header: magenta mark, top right" focusPoint={focusPoint}
            onInspectPoint={showLayout ? inspectPoint : undefined}
            onInspect={({ tile }) => { if (tile.id !== selectedTileId) onSelectTile(tile.id); }} />
        )}
      </ArtworkPreview>
      {detailsTarget && createPortal(repair, detailsTarget)}
    </div>
  );
}
