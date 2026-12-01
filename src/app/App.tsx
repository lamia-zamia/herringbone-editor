import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { compatibleSlots } from '../core/connectors';
import type { DiagnosticLocation } from '../core/diagnostic';
import { rectContains } from '../core/rgba-image';
import { SLOT_INDICES, type SlotIndex, type Tile, type Tileset } from '../core/tileset';
import { inspectDraft } from '../format-stb/atlas-draft';
import type { EditorExtension, EditorMenu } from '../extension-api/editor-extension';
import { ArtworkToolbar } from './ArtworkToolbar';
import { AtlasSummary } from './AtlasSummary';
import { AtlasView } from './AtlasView';
import { AuthoringView } from './AuthoringView';
import { DiagnosticList } from './DiagnosticList';
import { isDirty } from './document-state';
import { EditorChrome } from './EditorChrome';
import { readEditorPreferences, WORKSPACES, WORKSPACE_DETAILS, writeEditorPreferences, type Dock, type WorkspaceView } from './editor-preferences';
import { Icon } from './Icon';
import { MapView } from './MapView';
import { NeighbourView } from './NeighbourView';
import { TileAssignments } from './TileAssignments';
import { TileBrowser } from './TileBrowser';
import { TileInspector } from './TileInspector';
import { TilesetConfigForm } from './TilesetConfigForm';
import { useArtworkEditor } from './useArtworkEditor';
import { useDocumentFiles } from './useDocumentFiles';
import { useMapGeneration } from './useMapGeneration';
import { readMapSettings, type WorkingSession } from './working-session';

export function App({ extensions, menus, extensionRevision }: {
  extensions: readonly EditorExtension[];
  menus: readonly EditorMenu[];
  extensionRevision: number;
}) {
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<SlotIndex | null>(null);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('atlas');
  const [workingSession, setWorkingSession] = useState<WorkingSession>();
  const [workingMap, setWorkingMap] = useState<ReturnType<typeof readMapSettings>>();
  const [creating, setCreating] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(readEditorPreferences);
  const [workspaceControls, setWorkspaceControls] = useState<HTMLDivElement | null>(null);
  const [seamInspector, setSeamInspector] = useState<HTMLDivElement | null>(null);
  const [authoringDetails, setAuthoringDetails] = useState<HTMLDivElement | null>(null);
  const [diagnosticFocus, setDiagnosticFocus] = useState<(DiagnosticLocation & { readonly documentId: string }) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useArtworkEditor(extensions, extensionRevision);
  const { session, artwork, extensionHost, dispatch, strokeActive, store } = editor;
  const draft = session?.current.draft;
  const mapSettings = workingMap ?? session?.current.mapSettings;
  const base = draft?.base;
  const config = draft?.config;
  const tiles = draft?.tiles;
  const analysis = useMemo(() => base && config && tiles ? inspectDraft({ base, config, tiles }) : null, [base, config, tiles]);
  const tileset = useMemo<Tileset | null>(() => base && config && tiles ? { config, tiles, sourceAtlas: base.sourceAtlas } : null, [base, config, tiles]);
  const selectedTile = tiles?.find((tile) => tile.id === selectedTileId) ?? null;
  const docks = preferences.docks[workspaceView];

  useEffect(() => { writeEditorPreferences(preferences); }, [preferences]);

  const generationTiles = analysis?.generationTiles;
  const generationCandidates = useMemo(() => config && generationTiles?.some(({ orientation }) => orientation === 'H')
    && generationTiles.some(({ orientation }) => orientation === 'V') ? { config, tiles: generationTiles } : null, [config, generationTiles]);
  const previewExtension = extensions.find(({ mapPreview }) => mapPreview);
  const atlasTiles = useMemo(() => previewExtension && analysis?.exportable
    ? analysis.slots.map((slot) => (analysis.claims.get(slot) as readonly Tile[])[0] as Tile) : undefined, [analysis, previewExtension]);
  const generation = useMapGeneration(generationCandidates, mapSettings, workspaceView === 'map' && !creating);
  const candidateStatus = !generationCandidates
    ? 'Map preview needs at least one horizontal and one vertical tile with in-range connector labels.'
    : analysis?.exportable ? '' : 'Draft preview is using ' + generationCandidates.tiles.length + ' of ' + (tiles?.length ?? 0)
      + ' tiles. Incomplete connector combinations can stop generation.';

  const selectTile = (id: string | null) => {
    workingSession?.write({ tile: id, slot: null });
    setSelectedTileId(id);
    setSelectedSlot(null);
  };

  const files = useDocumentFiles(extensions, store, session, strokeActive, (project, working) => {
    const fields = working.read();
    setWorkingSession(working);
    setWorkingMap(readMapSettings(fields, project.mapSettings, project.draft.config.shortSide));
    setWorkspaceView(WORKSPACES.find((workspace) => workspace === fields.workspace) ?? 'atlas');
    const tile = fields.tile === null ? null : project.draft.tiles.find(({ id }) => id === fields.tile) ?? project.draft.tiles[0];
    setSelectedTileId(tile?.id ?? null);
    setSelectedSlot(tile?.id === fields.tile ? SLOT_INDICES.find((slot) => slot === fields.slot) ?? null : null);
    setCreating(false);
  });
  const { recoveries, recoveryError, fileError } = files;
  const lastRecovery = recoveries[0];
  const extensionErrors = extensionHost.validation.some(({ severity }) => severity === 'error');
  const footerDiagnostics = [...files.diagnostics, ...extensionHost.validation, ...extensionHost.diagnostics];

  const highlightedTileIds = useMemo(() => {
    if (!tileset || !selectedTile || selectedSlot === null) return new Set<string>();
    return new Set(compatibleSlots(tileset, selectedTile, selectedSlot).map((match) => match.tile.id));
  }, [tileset, selectedTile, selectedSlot]);

  const changeWorkspace = (workspace: WorkspaceView) => {
    if (creating) files.cancelOpen();
    setCreating(false);
    setWorkspaceView(workspace);
    workingSession?.write({ workspace });
  };

  const showDiagnosticLocation = (location: DiagnosticLocation) => {
    const tile = tiles?.find(({ id }) => id === location.tileId);
    const { x, y } = location;
    if (!session || !tile || !Number.isInteger(x) || !Number.isInteger(y) || !rectContains({ ...tile.atlasBounds, x: 0, y: 0 }, x, y)) return;
    changeWorkspace('atlas');
    selectTile(tile.id);
    setDiagnosticFocus({ ...location, documentId: session.id });
  };

  const toggleDock = (dock: Dock) => setPreferences((previous) => ({
    ...previous,
    docks: {
      ...previous.docks,
      [workspaceView]: { ...previous.docks[workspaceView], [dock]: !previous.docks[workspaceView][dock] },
    },
  }));

  const changeOutlines = (workspace: 'atlas' | 'map', value: boolean) => setPreferences((previous) => ({
    ...previous, outlines: { ...previous.outlines, [workspace]: value },
  }));

  const dropFile = (event: DragEvent) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void files.load(file);
  };

  const showWorkspace = Boolean(draft && !creating);
  const layoutIssues = showWorkspace && workspaceView !== 'authoring' && !analysis?.exportable;
  const diagnosticTitle = footerDiagnostics.length === 1 ? '1 diagnostic' : footerDiagnostics.length + ' diagnostics';
  const startTemplate = () => {
    files.cancelOpen();
    setCreating(true);
  };

  return (
    <div className="app" data-theme={preferences.theme} data-workspace={showWorkspace ? workspaceView : 'start'}
      onDragOver={(event) => event.preventDefault()} onDrop={dropFile}>
      <EditorChrome fileName={session?.fileName} hasDocument={Boolean(session)} dirty={Boolean(session && isDirty(session))} canSave={files.canSave}
        canExport={Boolean(analysis?.exportable && !extensionErrors)}
        canRestore={!draft && Boolean(lastRecovery)} workspace={workspaceView} theme={preferences.theme} docks={docks} editor={editor}
        onOpen={() => fileInput.current?.click()} onNew={startTemplate} onSave={() => void files.save()} onExport={files.exportPng} onRestore={() => void files.load()}
        onWorkspace={changeWorkspace} onTheme={(theme) => setPreferences((previous) => ({ ...previous, theme }))}
        onToggleDock={toggleDock} menus={menus} onMenuError={setMenuError} />
      <input ref={fileInput} type="file" accept=".png,.json,image/png,application/json" hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void files.load(file);
        }} />
      {showWorkspace && (
        <div className="workspace-bar">
          <button type="button" className="dock-toggle" aria-label="Tile browser" aria-pressed={docks.left} aria-controls="tile-browser-dock"
            title="Toggle tile browser" onClick={() => toggleDock('left')}><Icon name="panel-left" /></button>
          <h2 className="workspace-title">{WORKSPACE_DETAILS[workspaceView].heading}</h2>
          <div className="workspace-actions" ref={setWorkspaceControls}>
            {workspaceView === 'atlas' && selectedTile && (
              <button type="button" className="icon-label" onClick={() => changeWorkspace('seams')}>
                <Icon name="panels-top-left" /> Inspect seams
              </button>
            )}
          </div>
          <button type="button" className="dock-toggle" aria-label="Inspector" aria-pressed={docks.right} aria-controls="tile-inspector-dock"
            title="Toggle inspector" onClick={() => toggleDock('right')}><Icon name="panel-right" /></button>
        </div>
      )}
      <div className="editor-layout" data-left-dock={showWorkspace && docks.left} data-right-dock={showWorkspace && docks.right}>
        <aside id="tile-browser-dock" className="browser" aria-label="Tile browser" hidden={!(showWorkspace && docks.left)}>
          {showWorkspace && tileset && <TileBrowser key={session?.id} tileset={tileset} artwork={artwork} selectedTileId={selectedTileId}
            highlightedTileIds={highlightedTileIds} onSelectTile={selectTile} />}
        </aside>
        <main className="workspace">
          {creating ? (
            <div className="new-tileset">
              <h2>New tileset</h2>
              <TilesetConfigForm onSubmit={(config, guides) => void files.create(config, guides)} onCancel={() => { setCreating(false); files.cancelOpen(); }} />
            </div>
          ) : tileset && base && draft && analysis && mapSettings && workingSession ? (
            <div className="workspace-body">
              {workspaceView !== 'authoring' && (workspaceView !== 'seams' || selectedTile) && (
                <div className="workspace-tools">
                  <ArtworkToolbar editor={editor} />
                  {extensions.map(({ id, artworkPanel: Panel }) => Panel && (
                    <Panel key={id + workingSession.documentId} fileName={session?.fileName ?? ''} contextRevision={extensionRevision}
                      settings={workingSession.extension(id)}
                      foreground={editor.colour} secondary={editor.secondaryColour}
                      recentColours={editor.recentColours} setPaintColour={editor.setPaintColour} />
                  ))}
                </div>
              )}
              {workspaceView === 'authoring' ? (
                <AuthoringView draft={draft} analysis={analysis} editor={editor} selectedTileId={selectedTileId}
                  detailsTarget={docks.right ? authoringDetails : null} controlsTarget={workspaceControls}
                  onConfig={(config) => dispatch({ type: 'config', config })}
                  onGuides={(guides) => dispatch({ type: 'guides', guides })}
                  onRebuild={() => { if (files.rebuild()) selectTile(null); }}
                  onSelectTile={selectTile} />
              ) : workspaceView === 'atlas' ? (
                <AtlasView
                  key={session?.id}
                  tileset={tileset}
                  base={base}
                  workingSession={workingSession}
                  showOutlines={preferences.outlines.atlas}
                  onShowOutlines={(value) => changeOutlines('atlas', value)}
                  editor={editor}
                  selectedTileId={selectedTileId}
                  highlightedTileIds={highlightedTileIds}
                  focusLocation={diagnosticFocus?.documentId === session?.id ? diagnosticFocus : null}
                  onSelectTile={selectTile}
                />
              ) : workspaceView === 'map' ? (
                <MapView
                  key={session?.id}
                  tileset={tileset}
                  editor={editor}
                  base={base}
                  workingSession={workingSession}
                  showOutlines={preferences.outlines.map}
                  onShowOutlines={(value) => changeOutlines('map', value)}
                  fileName={session?.fileName ?? ''}
                  generation={generation}
                  previewExtension={previewExtension}
                  atlasTiles={atlasTiles}
                  contextRevision={extensionRevision}
                  settings={mapSettings}
                  controlsTarget={workspaceControls}
                  candidateStatus={candidateStatus}
                  onChangeSettings={(settings) => {
                    setWorkingMap(settings);
                    workingSession.write({ map: { ...settings } });
                  }}
                  selectedTileId={selectedTileId}
                  highlightedTileIds={highlightedTileIds}
                  onSelectTile={selectTile}
                />
              ) : selectedTile ? (
                <NeighbourView key={String(session?.id) + ':' + selectedTile.id} tileset={tileset} tile={selectedTile} editor={editor}
                  generationTiles={generationTiles}
                  inspectorTarget={docks.right ? seamInspector : null} />
              ) : (
                <p className="empty">
                  Select a tile to inspect its seams. {!docks.left && <button type="button" onClick={() => toggleDock('left')}>Show tile browser</button>}
                </p>
              )}
            </div>
          ) : (
            <section className="start-screen">
              <Icon name="blocks" size={32} />
              <h2>Open a tileset</h2>
              <p className="muted">Drop a tileset PNG or a .wang.json project here.</p>
              <div className="start-actions">
                <button type="button" className="primary-action" onClick={() => fileInput.current?.click()}>Open…</button>
                <button type="button" onClick={startTemplate}>New tileset…</button>
              </div>
              {lastRecovery && (
                <ul className="recovery-list" aria-label="Recovery snapshots">
                  {recoveries.map((entry) => (
                    <li key={entry.id}>
                      <button type="button" className="restore-action" onClick={() => void files.load(entry)}>
                        {entry === lastRecovery ? 'Restore last session' : 'Restore ' + entry.fileName}
                      </button>
                      {entry === lastRecovery && <span>{entry.fileName}</span>}
                      {entry.dirty && <span>Unsaved</span>}
                      <button type="button" aria-label={'Discard recovery for ' + entry.fileName}
                        onClick={() => files.discardSnapshot(entry)}>Discard</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </main>
        <aside id="tile-inspector-dock" className="inspector" aria-label={workspaceView === 'seams' ? 'Neighbours' : 'Inspector'}
          hidden={!(showWorkspace && docks.right)}>
          {workspaceView === 'seams' ? <div ref={setSeamInspector} /> : <>
            <h2 className="dock-title">{workspaceView === 'authoring' ? 'Connectors' : 'Inspector'}</h2>
            {tileset && selectedTile && draft && analysis && <>
              <TileInspector config={tileset.config} compatibleTileCount={highlightedTileIds.size} tile={selectedTile} selectedSlot={selectedSlot}
                onSelectSlot={(slot) => { setSelectedSlot(slot); workingSession?.write({ slot }); }}
                onChangeTile={(tile) => dispatch({ type: 'update-tile', tile })} editor={editor} editable={workspaceView === 'authoring'} />
              {workspaceView === 'atlas' && (
                <button className="inspector-authoring" type="button" onClick={() => changeWorkspace('authoring')}>Edit connectors</button>
              )}
              {workspaceView === 'authoring' && <TileAssignments tile={selectedTile} draft={draft} analysis={analysis}
                onChange={(tile) => dispatch({ type: 'update-tile', tile })}
                onSwapArtwork={(second) => dispatch({ type: 'swap-artwork', first: selectedTile, second })}
                onRemove={() => { dispatch({ type: 'remove-tile', id: selectedTile.id }); selectTile(null); }} />}
            </>}
            {workspaceView === 'authoring' && <div ref={setAuthoringDetails} />}
            {base && session && workspaceView !== 'authoring' && (
              <details className="tileset-details">
                <summary>Tileset details</summary>
                <AtlasSummary tileset={base} fileName={session.fileName} />
              </details>
            )}
          </>}
        </aside>
      </div>
      {(fileError || menuError || recoveryError || layoutIssues || extensionErrors || footerDiagnostics.length > 0) && (
        <footer className="status">
          {fileError && <p role="alert">{fileError}</p>}
          {menuError && <p role="alert">{menuError}</p>}
          {recoveryError && <p role="status">{recoveryError}</p>}
          {layoutIssues && (
            <p>PNG export requires layout repairs. <button type="button" onClick={() => changeWorkspace('authoring')}>Review layout</button></p>
          )}
          {extensionErrors && <p>Resolve extension errors before exporting a PNG.</p>}
          {footerDiagnostics.length > 0 && (
            <details open={footerDiagnostics.some(({ severity }) => severity === 'error') || undefined}>
              <summary>{diagnosticTitle}</summary>
              <DiagnosticList diagnostics={footerDiagnostics} onLocation={showDiagnosticLocation} />
            </details>
          )}
        </footer>
      )}
    </div>
  );
}
