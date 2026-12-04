import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { compatibleSlots } from '../core/connectors';
import type { DiagnosticLocation } from '../core/diagnostic';
import { rectContains } from '../core/rgba-image';
import { SLOT_INDICES, type SlotIndex, type Tileset } from '../core/tileset';
import { inspectDraft, type AtlasDraft } from '../format-stb/atlas-draft';
import type { ArtworkWorkspace, EditorExtension, EditorMenu } from '../extension-api/editor-extension';
import { ArtworkPreviewContext } from './ArtworkPreview';
import { artworkDocumentBinding, canonicalTiles, type ArtworkDocument } from './artwork-document';
import { atlasArtworkSurface } from './atlas-artwork-surface';
import { tileArtwork } from './artwork';
import { ArtworkToolbar } from './ArtworkToolbar';
import { AtlasSummary } from './AtlasSummary';
import { AtlasView } from './AtlasView';
import { DiagnosticList } from './DiagnosticList';
import { isDirty } from './document-state';
import { ArtworkEditMenuItems, EditorChrome } from './EditorChrome';
import { Button, Disclosure, DockPanel } from './controls';
import { useEditorAppearance } from './useEditorAppearance';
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
import { openExtensionSession, openWorkingSession, readMapSettings, type WorkingSession } from './working-session';

const hiddenDocks = { left: false, right: false };
const extensionWorkspaceKey = (id: string): WorkspaceView => `extension:${id}`;

function readWorkingView(working: WorkingSession, draft: AtlasDraft,
  defaults: ReturnType<typeof readMapSettings>, workspaces: readonly WorkspaceView[]) {
  const fields = working.read();
  const tile = fields.tile === null ? null : draft.tiles.find(({ id }) => id === fields.tile) ?? draft.tiles[0];
  return {
    map: readMapSettings(fields, defaults, draft.config.shortSide),
    workspace: workspaces.find((key) => key === fields.workspace) ?? 'atlas',
    tile: tile?.id ?? null,
    slot: tile?.id === fields.tile ? SLOT_INDICES.find((slot) => slot === fields.slot) ?? null : null,
  } as const;
}

interface WorkspaceProps {
  extensions: readonly EditorExtension[];
  extensionRevision: number;
}

export interface ArtworkWorkspaceControls {
  readonly editMenu: () => ReactNode;
  readonly docks: ReactNode;
}

export interface ArtworkWorkspaceHost {
  readonly workspace: WorkspaceView;
  readonly onWorkspace: (workspace: WorkspaceView) => void;
  readonly renderToolbar?: (controls: ArtworkWorkspaceControls) => ReactNode;
  readonly onToolbarControls?: (controls: ArtworkWorkspaceControls | undefined) => void;
}

export function App(props: WorkspaceProps & { menus: readonly EditorMenu[] }) {
  const appearance = useEditorAppearance();
  const [workspace, setWorkspace] = useState<WorkspaceView>('atlas');
  return <EditorWorkspace {...props} workspaceView={workspace} onWorkspace={setWorkspace} appearance={appearance} />;
}

export function EditorWorkspace({ extensions, extensionRevision, active = true, ...shell }: WorkspaceProps & {
  active?: boolean;
} & ({
  documentHost: ArtworkDocument;
  host: ArtworkWorkspaceHost;
} | {
  workspaceView: WorkspaceView;
  onWorkspace: (workspace: WorkspaceView) => void;
  appearance: ReturnType<typeof useEditorAppearance>;
  menus: readonly EditorMenu[];
})) {
  const documentHost = 'documentHost' in shell ? shell.documentHost : undefined;
  const workspaceView = 'host' in shell ? shell.host.workspace : shell.workspaceView;
  const onWorkspace = 'host' in shell ? shell.host.onWorkspace : shell.onWorkspace;
  const host = 'host' in shell ? shell.host : undefined;
  const { renderToolbar, onToolbarControls } = host ?? {};
  const extensionWorkspaces = extensions.filter(({ workspaceLabel, artworkPreview }) => workspaceLabel && artworkPreview);
  const workspaces = [
    ...WORKSPACES.map((key) => ({ key, label: WORKSPACE_DETAILS[key].label })),
    ...extensionWorkspaces.map(({ id, workspaceLabel }) => ({ key: extensionWorkspaceKey(id), label: workspaceLabel ?? id })),
  ];
  const [embeddedWorking] = useState(() => documentHost && openWorkingSession(documentHost.id));
  const [initialWorkingView] = useState(() => {
    if (!documentHost || !embeddedWorking) return;
    const { draft, mapSettings } = documentHost.read();
    return readWorkingView(embeddedWorking, draft, mapSettings, workspaces.map(({ key }) => key));
  });
  const [selectedTileId, setSelectedTileId] = useState<string | null>(initialWorkingView?.tile ?? null);
  const [selectedSlot, setSelectedSlot] = useState<SlotIndex | null>(initialWorkingView?.slot ?? null);
  const [workingSession, setWorkingSession] = useState(embeddedWorking);
  const [workingMap, setWorkingMap] = useState(initialWorkingView?.map);
  const [creating, setCreating] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(readEditorPreferences);
  const [workspaceControls, setWorkspaceControls] = useState<HTMLDivElement | null>(null);
  const [seamInspector, setSeamInspector] = useState<HTMLDivElement | null>(null);
  const [atlasDetails, setAtlasDetails] = useState<HTMLDivElement | null>(null);
  const [diagnosticFocus, setDiagnosticFocus] = useState<(DiagnosticLocation & { readonly documentId: string }) | null>(null);
  const [lastWorkspace, setLastWorkspace] = useState(workspaceView);
  if (lastWorkspace !== workspaceView) {
    setLastWorkspace(workspaceView);
    if (workspaceView !== 'atlas') setDiagnosticFocus(null);
  }
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useArtworkEditor(extensions, extensionRevision, documentHost && artworkDocumentBinding(documentHost).store, active, workingSession?.extension);
  const { session, artwork, extensionHost, dispatch, strokeActive, store } = editor;
  const draft = session?.current.draft;
  const mapSettings = workingMap ?? session?.current.mapSettings;
  const base = draft?.base;
  const config = draft?.config;
  const tiles = draft?.tiles;
  const analysis = useMemo(() => base && config && tiles ? inspectDraft({ base, config, tiles }) : null, [base, config, tiles]);
  const tileset = useMemo<Tileset | null>(() => base && config && tiles ? { config, tiles, sourceAtlas: base.sourceAtlas } : null, [base, config, tiles]);
  const selectedTile = tiles?.find((tile) => tile.id === selectedTileId) ?? null;
  const docks = preferences.docks[workspaceView] ?? hiddenDocks;
  const activeExtension = extensionWorkspaces.find(({ id }) => extensionWorkspaceKey(id) === workspaceView);
  const artworkWorkspace: ArtworkWorkspace = WORKSPACES.find((workspace) => workspace === workspaceView) ?? 'extension';

  useEffect(() => {
    writeEditorPreferences({ docks: preferences.docks, outlines: preferences.outlines });
  }, [preferences.docks, preferences.outlines]);
  useEffect(() => {
    if (embeddedWorking) {
      for (const extension of extensions) extension.onWorkingSession?.(embeddedWorking.extension(extension.id));
    }
  }, [embeddedWorking, extensions]);

  const generationTiles = analysis?.generationTiles;
  const generationCandidates = useMemo(() => config && generationTiles?.some(({ orientation }) => orientation === 'H')
    && generationTiles.some(({ orientation }) => orientation === 'V') ? { config, tiles: generationTiles } : null, [config, generationTiles]);
  const previewExtension = activeExtension ?? extensions.find(({ artworkPreview }) => artworkPreview);
  const atlasTiles = useMemo(() => activeExtension && analysis ? canonicalTiles(analysis) : null, [analysis, activeExtension]);
  const atlas = useMemo(() => tileset && base && activeExtension ? atlasArtworkSurface(tileset, base) : undefined, [tileset, base, activeExtension]);
  const readAtlasTiles = useMemo(() => activeExtension && atlasTiles && config ? () => ({
    config, tiles: atlasTiles.map((tile) => ({ ...tile, pixels: tileArtwork(artwork, tile) })),
  }) : undefined, [activeExtension, atlasTiles, config, artwork]);
  const Preview = previewExtension?.artworkPreview;
  const pickerExtension = extensions.find(({ paintColourPicker }) => paintColourPicker);
  const WorkspaceControls = previewExtension?.workspaceControls;
  const controlSettings = useMemo(() => previewExtension && openExtensionSession(previewExtension.id), [previewExtension]);
  const fileName = session?.fileName ?? '';
  const previewContext = useMemo(() => Preview ? {
    Preview, workspace: artworkWorkspace, fileName, atlas, readAtlasTiles, contextRevision: extensionRevision,
  } : null, [Preview, artworkWorkspace, fileName, atlas, readAtlasTiles, extensionRevision]);
  const generation = useMapGeneration(generationCandidates, mapSettings, active && workspaceView === 'map' && !creating);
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
    const view = readWorkingView(working, project.draft, project.mapSettings, workspaces.map(({ key }) => key));
    setWorkingSession(working);
    setWorkingMap(view.map);
    onWorkspace(view.workspace);
    setSelectedTileId(view.tile);
    setSelectedSlot(view.slot);
    setCreating(false);
  }, !documentHost);
  const { recoveries, recoveryError, fileError } = files;
  const lastRecovery = recoveries[0];
  const extensionErrors = extensionHost.validation.some(({ severity }) => severity === 'error');
  const footerDiagnostics = [...(documentHost?.diagnostics ?? []), ...files.diagnostics, ...extensionHost.validation, ...extensionHost.diagnostics];

  const highlightedTileIds = useMemo(() => {
    if (!tileset || !selectedTile || selectedSlot === null) return new Set<string>();
    return new Set(compatibleSlots(tileset, selectedTile, selectedSlot).map((match) => match.tile.id));
  }, [tileset, selectedTile, selectedSlot]);

  const changeWorkspace = (workspace: WorkspaceView) => {
    if (creating) files.cancelOpen();
    setCreating(false);
    onWorkspace(workspace);
    if (!documentHost) workingSession?.write({ workspace });
  };

  const showDiagnosticLocation = (location: DiagnosticLocation) => {
    const tile = tiles?.find(({ id }) => id === location.tileId);
    const { x, y } = location;
    if (!session || !tile || !Number.isInteger(x) || !Number.isInteger(y) || !rectContains({ ...tile.atlasBounds, x: 0, y: 0 }, x, y)) return;
    changeWorkspace('atlas');
    selectTile(tile.id);
    setDiagnosticFocus({ ...location, documentId: session.id });
  };

  const toggleDock = (dock: Dock) => setPreferences((previous) => {
    const current = previous.docks[workspaceView] ?? hiddenDocks;
    return { ...previous, docks: { ...previous.docks, [workspaceView]: { ...current, [dock]: !current[dock] } } };
  });

  const changeOutlines = (workspace: 'atlas' | 'map' | 'seams', value: boolean) => setPreferences((previous) => ({
    ...previous, outlines: { ...previous.outlines, [workspace]: value },
  }));

  const dropFile = (event: DragEvent) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void files.load(file);
  };

  const showWorkspace = Boolean(draft && !creating);
  const layoutIssues = showWorkspace && workspaceView !== 'atlas' && !analysis?.exportable;
  const diagnosticTitle = footerDiagnostics.length === 1 ? '1 diagnostic' : footerDiagnostics.length + ' diagnostics';
  const startTemplate = () => {
    files.cancelOpen();
    setCreating(true);
  };

  const { left, right } = docks;
  const dockButtons = showWorkspace && active ? <>
    <Button className="dock-toggle" aria-label="Tile browser" aria-pressed={left} aria-controls="tile-browser-dock"
      title="Toggle tile browser" onClick={() => toggleDock('left')}><Icon name="panel-left" /></Button>
    <Button className="dock-toggle" aria-label="Inspector" aria-pressed={right} aria-controls="tile-inspector-dock"
      title="Toggle inspector" onClick={() => toggleDock('right')}><Icon name="panel-right" /></Button>
  </> : null;

  const { canUndo, canRedo, selection, swapColours } = editor;
  const hasSelection = Boolean(selection);
  const hasDocument = Boolean(session);
  const toolbarControls: ArtworkWorkspaceControls = {
    editMenu: () => <ArtworkEditMenuItems editor={{ canUndo, canRedo, dispatch, swapColours }}
      hasSelection={hasSelection} hasDocument={hasDocument} />,
    docks: dockButtons,
  };
  const publishToolbarControls = useEffectEvent(() => onToolbarControls?.(toolbarControls));
  useLayoutEffect(() => { publishToolbarControls(); }, [onToolbarControls, active, workspaceView, left, right, showWorkspace,
    canUndo, canRedo, dispatch, swapColours, hasSelection, hasDocument]);
  useLayoutEffect(() => () => onToolbarControls?.(undefined), [onToolbarControls]);

  const viewportControls = WorkspaceControls && <div className="viewport-extension-controls" ref={setWorkspaceControls} />;
  const openSourceTile = (tileId: string) => {
    const tile = tiles?.find(({ id }) => id === tileId);
    if (tile) showDiagnosticLocation({
      tileId, x: Math.floor(tile.atlasBounds.width / 2), y: Math.floor(tile.atlasBounds.height / 2),
    });
  };

  const content = (
    <ArtworkPreviewContext.Provider value={previewContext}>
    {renderToolbar?.(toolbarControls)}
    <div className={documentHost ? 'hosted-artwork-workspace' : 'app'} hidden={!active}
      data-workspace={showWorkspace ? workspaceView : 'start'}
      onDragOver={documentHost ? undefined : (event) => event.preventDefault()} onDrop={documentHost ? undefined : dropFile}>
      {'menus' in shell && <EditorChrome fileName={session?.fileName} hasDocument={Boolean(session)} dirty={Boolean(session && isDirty(session))}
        canSave={files.canSave} canExport={Boolean(analysis?.exportable && !extensionErrors)}
        canRestore={!draft && Boolean(lastRecovery)} workspace={workspaceView} workspaces={workspaces} theme={shell.appearance.theme} docks={dockButtons} editor={editor}
        onOpen={() => fileInput.current?.click()} onNew={startTemplate} onSave={() => void files.save()} onExport={files.exportPng} onRestore={() => void files.load()}
        onWorkspace={changeWorkspace} onTheme={shell.appearance.setTheme}
        menus={shell.menus} onMenuError={setMenuError} />}
      {!documentHost && <input ref={fileInput} type="file" accept=".png,.json,image/png,application/json" hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void files.load(file);
        }} />}
      <div className="editor-layout" data-left-dock={showWorkspace && docks.left} data-right-dock={showWorkspace && docks.right}>
        <DockPanel id="tile-browser-dock" className="browser" aria-label="Tile browser" hidden={!(showWorkspace && docks.left)}>
          {showWorkspace && tileset && <TileBrowser key={session?.id} tileset={tileset} artwork={artwork} selectedTileId={selectedTileId}
            highlightedTileIds={highlightedTileIds} onSelectTile={selectTile} />}
        </DockPanel>
        <main className="workspace">
          {creating ? (
            <div className="new-tileset">
              <h2>New tileset</h2>
              <TilesetConfigForm onSubmit={(config, guides) => void files.create(config, guides)} onCancel={() => { setCreating(false); files.cancelOpen(); }} />
            </div>
          ) : tileset && base && draft && analysis && mapSettings && workingSession ? (
            <div className="workspace-body">
              {(workspaceView !== 'seams' || selectedTile) && (
                <div className="workspace-tools">
                  <ArtworkToolbar editor={editor} selectedTileId={selectedTileId} picker={pickerExtension?.paintColourPicker
                    ? { Component: pickerExtension.paintColourPicker, settings: workingSession.extension(pickerExtension.id) } : undefined} />
                  {extensions.map(({ id, artworkPanel: Panel }) => Panel && (
                    <Panel key={id + workingSession.documentId} fileName={session?.fileName ?? ''} contextRevision={extensionRevision}
                      settings={workingSession.extension(id)}
                      foreground={editor.colour} secondary={editor.secondaryColour}
                      recentColours={editor.recentColours} setPaintColour={editor.setPaintColour} />
                  ))}
                </div>
              )}
              {workspaceView === 'atlas' ? (
                <AtlasView
                  key={session?.id}
                  tileset={tileset}
                  draft={draft}
                  analysis={analysis}
                  viewportControls={viewportControls}
                  detailsTarget={docks.right ? atlasDetails : null}
                  onOpenDetails={() => { if (!docks.right) toggleDock('right'); }}
                  onRebuild={files.rebuild}
                  workingSession={workingSession}
                  showOutlines={preferences.outlines.atlas}
                  onShowOutlines={(value) => changeOutlines('atlas', value)}
                  editor={editor}
                  selectedTileId={selectedTileId}
                  highlightedTileIds={highlightedTileIds}
                  focusLocation={diagnosticFocus?.documentId === session?.id ? diagnosticFocus : null}
                  onSelectTile={selectTile}
                />
              ) : workspaceView === 'map' || activeExtension ? (
                <MapView
                  key={session?.id + workspaceView}
                  extensionWorkspace={activeExtension?.workspaceLabel ? { id: activeExtension.id, label: activeExtension.workspaceLabel } : undefined}
                  tileset={tileset}
                  editor={editor}
                  atlas={atlas}
                  workingSession={workingSession}
                  showOutlines={preferences.outlines.map}
                  onShowOutlines={(value) => changeOutlines('map', value)}
                  generation={generation}
                  settings={mapSettings}
                  viewportControls={viewportControls}
                  candidateStatus={candidateStatus}
                  onChangeSettings={(settings) => {
                    setWorkingMap(settings);
                    workingSession.write({ map: { ...settings } });
                  }}
                  selectedTileId={selectedTileId}
                  highlightedTileIds={highlightedTileIds}
                  onSelectTile={selectTile}
                  onOpenSource={openSourceTile}
                />
              ) : selectedTile ? (
                <NeighbourView key={String(session?.id) + ':' + selectedTile.id} tileset={tileset} tile={selectedTile} editor={editor}
                  generationTiles={generationTiles} workingSession={workingSession}
                  viewportControls={viewportControls} onOpenSource={openSourceTile}
                  showOutlines={preferences.outlines.seams} onShowOutlines={(value) => changeOutlines('seams', value)}
                  inspectorTarget={docks.right ? seamInspector : null} />
              ) : (
                <p className="empty">
                  Select a tile to inspect its seams. {!docks.left && <Button onClick={() => toggleDock('left')}>Show tile browser</Button>}
                </p>
              )}
            </div>
          ) : (
            <section className="start-screen">
              <Icon name="blocks" size={32} />
              <h2>Open a tileset</h2>
              <p className="muted">Drop a tileset PNG or a .wang.json project here.</p>
              <div className="start-actions">
                <Button className="primary-action" onClick={() => fileInput.current?.click()}>Open…</Button>
                <Button onClick={startTemplate}>New tileset…</Button>
              </div>
              {lastRecovery && (
                <ul className="recovery-list" aria-label="Recovery snapshots">
                  {recoveries.map((entry) => (
                    <li key={entry.id}>
                      <Button className="restore-action" onClick={() => void files.load(entry)}>
                        {entry === lastRecovery ? 'Restore last session' : 'Restore ' + entry.fileName}
                      </Button>
                      {entry === lastRecovery && <span>{entry.fileName}</span>}
                      {entry.dirty && <span>Unsaved</span>}
                      <Button aria-label={'Discard recovery for ' + entry.fileName}
                        onClick={() => files.discardSnapshot(entry)}>Discard</Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </main>
        <DockPanel id="tile-inspector-dock" className="inspector" aria-label={workspaceView === 'seams' ? 'Neighbours' : 'Inspector'}
          hidden={!(showWorkspace && docks.right)}>
          {workspaceView === 'seams' ? <div ref={setSeamInspector} /> : <>
            <h2 className="dock-title">Inspector</h2>
            {tileset && selectedTile && draft && analysis && <>
              <TileInspector config={tileset.config} compatibleTileCount={highlightedTileIds.size} tile={selectedTile} selectedSlot={selectedSlot}
                onSelectSlot={(slot) => { setSelectedSlot(slot); workingSession?.write({ slot }); }}
                onChangeTile={(tile) => dispatch({ type: 'update-tile', tile })} editor={editor} editable={workspaceView === 'atlas'} />
              {workspaceView === 'atlas' && <TileAssignments tile={selectedTile} draft={draft} analysis={analysis}
                onChange={(tile) => dispatch({ type: 'update-tile', tile })}
                onSwapArtwork={(second) => dispatch({ type: 'swap-artwork', first: selectedTile, second })}
                onRemove={() => { dispatch({ type: 'remove-tile', id: selectedTile.id }); selectTile(null); }} />}
            </>}
            {workspaceView === 'atlas' && <div ref={setAtlasDetails} />}
            {workspaceView === 'atlas' && base && session && (
              <Disclosure className="tileset-details" label="Tileset details">
                <AtlasSummary tileset={base} fileName={session.fileName} />
              </Disclosure>
            )}
          </>}
        </DockPanel>
      </div>
      {(fileError || menuError || recoveryError || layoutIssues || extensionErrors || footerDiagnostics.length > 0) && (
        <footer className="status">
          {fileError && <p role="alert">{fileError}</p>}
          {menuError && <p role="alert">{menuError}</p>}
          {recoveryError && <p role="status">{recoveryError}</p>}
          {layoutIssues && (
            <p>PNG export requires layout repairs. <Button onClick={() => changeWorkspace('atlas')}>Review layout</Button></p>
          )}
          {extensionErrors && <p>Resolve extension errors before exporting a PNG.</p>}
          {footerDiagnostics.length > 0 && (
            <Disclosure open={footerDiagnostics.some(({ severity }) => severity === 'error') || undefined} label={diagnosticTitle}>
              <DiagnosticList diagnostics={footerDiagnostics} onLocation={showDiagnosticLocation} />
            </Disclosure>
          )}
        </footer>
      )}
    </div>
    </ArtworkPreviewContext.Provider>
  );
  return WorkspaceControls && controlSettings ? <WorkspaceControls fileName={fileName} workspace={artworkWorkspace} active={active}
    settings={controlSettings} contextRevision={extensionRevision}
    controlsTarget={active && showWorkspace ? workspaceControls : null}>{content}</WorkspaceControls> : content;
}
