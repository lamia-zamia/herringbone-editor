import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { EditorExtension, ExtensionUiSettings, PaintColourTarget } from '../extension-api/editor-extension';
import { createTileSelector, extensionKey } from './extension-host';
import { Icon } from './Icon';
import { ARTWORK_TOOLS, BUILT_IN_TOOLS, type ArtworkEditor } from './useArtworkEditor';
import { usePopoverDismissal } from './usePopoverDismissal';
import './artwork-tools.css';

const colours = { foreground: 'Foreground color', secondary: 'Secondary color' } as const;
type Popover = PaintColourTarget | 'extensions' | 'pixel-settings';

function rgbaHex(colour: number): string {
  return '#' + colour.toString(16).padStart(8, '0').toUpperCase();
}

function swatchStyle(colour: number): CSSProperties & { '--swatch-colour': string } {
  return { '--swatch-colour': rgbaHex(colour) };
}

interface ColourPickerProps {
  readonly colour: number;
  readonly recentColours: readonly number[];
  readonly target: PaintColourTarget;
  readonly onColour: (colour: number) => void;
  readonly picker?: (setColour: ColourPickerProps['onColour']) => ReactNode;
}

const selectArtwork = createTileSelector();

function ColourPicker({ colour, recentColours, target, onColour, picker }: ColourPickerProps) {
  const [incompleteRgba, setIncompleteRgba] = useState<string | null>(null);
  const fieldHelpId = useId();
  const alpha = colour & 255;
  const rgba = rgbaHex(colour);
  const updateColour = (next: number) => {
    setIncompleteRgba(null);
    onColour(next);
  };

  const rgbaControls = <>
      <label className="colour-picker-rgb">
        Color
        <input type="color" value={rgba.slice(0, 7)}
          onChange={(event) => updateColour(Number.parseInt(event.target.value.slice(1), 16) * 256 + alpha)} />
      </label>
      <label className="colour-picker-alpha">
        <span>Alpha</span>
        <input type="range" min={0} max={255} value={alpha} aria-label="Alpha" aria-valuetext={`${alpha} of 255`}
          onChange={(event) => updateColour((colour >>> 8) * 256 + event.target.valueAsNumber)} />
        <span>{alpha}</span>
      </label>
  </>;

  const exactRgba = <>
      <label className="colour-picker-hex">
        Exact RGBA
        <input type="text" aria-label={target === 'foreground' ? 'RGBA paint colour' : 'Secondary RGBA paint colour'}
          aria-invalid={incompleteRgba !== null} aria-describedby={incompleteRgba !== null ? fieldHelpId : undefined}
          spellCheck={false} autoComplete="off" value={incompleteRgba ?? rgba} onChange={(event) => {
            const next = event.target.value;
            if (/^#[\da-f]{8}$/i.test(next)) updateColour(Number.parseInt(next.slice(1), 16));
            else setIncompleteRgba(next);
          }} />
      </label>
      {incompleteRgba !== null && <div className="colour-picker-feedback" id={fieldHelpId}>Enter #RRGGBBAA.</div>}
  </>;

  return (
    <>
      {!picker && <>{rgbaControls}{exactRgba}</>}
      {picker?.(updateColour)}
      {picker && <details className="colour-picker-advanced">
        <summary>RGBA controls</summary>
        {exactRgba}
        {rgbaControls}
      </details>}
      {!picker && recentColours.length > 0 && (
        <div className="colour-picker-recents" role="group" aria-label="Recent colors">
          <span>Recent</span>
          <div>
            {recentColours.map((recent) => (
              <button type="button" className="artwork-swatch" key={recent} style={swatchStyle(recent)}
                aria-label={rgbaHex(recent)} aria-pressed={recent === colour} title={rgbaHex(recent)} onClick={() => updateColour(recent)} />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function ArtworkToolbar({ editor, selectedTileId, picker }: {
  editor: ArtworkEditor;
  selectedTileId: string | null;
  picker?: { Component: NonNullable<EditorExtension['paintColourPicker']>; settings: ExtensionUiSettings };
}) {
  const { tool, setTool, colour, secondaryColour, recentColours, setPaintColour, extensionHost } = editor;
  const [requestedPopover, setOpen] = useState<Popover | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const headingId = useId();
  const tiles = editor.session?.current.draft.tiles;
  const { artwork, selection } = editor;
  const activeTileId = selection?.tileId ?? selectedTileId;
  const Picker = picker?.Component;
  const pixelTool = typeof tool === 'object' && 'pixelTool' in tool ? tool : undefined;
  const toolSettings = pixelTool && editor.settingsFor?.(pixelTool.extension.id);
  const Settings = pixelTool?.pixelTool.settings;
  const settingsLabel = pixelTool ? pixelTool.pixelTool.label + ' settings' : '';
  const open = requestedPopover === 'pixel-settings' && (!Settings || !toolSettings) ? null : requestedPopover;
  const heading = open === 'extensions' ? 'Tools and overlays' : open === 'pixel-settings' ? settingsLabel : open && colours[open];
  const readTiles = useCallback(() => tiles?.map((tile) => selectArtwork(artwork, tile)) ?? [], [tiles, artwork]);
  const readSelectedTile = useCallback(() => {
    const tile = tiles?.find(({ id }) => id === activeTileId);
    return tile && selectArtwork(artwork, tile);
  }, [tiles, artwork, activeTileId]);

  useEffect(() => {
    if (!open) return;
    const initialFocus = [...popover.current?.querySelectorAll<HTMLElement>('input, .artwork-extension-tool') ?? []]
      .find((element) => element.getClientRects().length > 0)
      ?? popover.current?.querySelector<HTMLElement>('.artwork-popover-close');
    initialFocus?.focus({ preventScroll: true });
  }, [open]);

  const close = (restoreFocus: boolean) => {
    if (restoreFocus) rail.current?.querySelector<HTMLButtonElement>(`[data-artwork-popover="${open}"]`)?.focus({ preventScroll: true });
    setOpen(null);
  };
  usePopoverDismissal(rail, open !== null, close, true);

  return (
    <div className="artwork-toolbar" role="group" aria-label="Artwork tools" ref={rail}>
      {BUILT_IN_TOOLS.map((name) => {
        const { label, shortcut, icon } = ARTWORK_TOOLS[name];
        return (
          <button type="button" className="artwork-tool-button" key={name} aria-label={label} aria-keyshortcuts={shortcut}
            data-tool-tooltip={`${label} (${shortcut})`} aria-pressed={tool === name} onClick={() => {
              setOpen(null);
              setTool(name);
            }}>
            <Icon name={icon} />
          </button>
        );
      })}
      {extensionHost.pixelTools.map((registered) => (
        <button type="button" className="artwork-tool-button" key={extensionKey(registered.extension, registered.pixelTool)}
          aria-label={registered.pixelTool.label} data-tool-tooltip={registered.pixelTool.tooltip}
          aria-pressed={tool === registered} onClick={() => {
            setOpen(null);
            setTool(registered);
          }}>
          {registered.pixelTool.icon}
        </button>
      ))}
      {Settings && toolSettings && (
        <button type="button" className="artwork-tool-button" aria-label={settingsLabel} aria-haspopup="dialog"
          aria-expanded={open === 'pixel-settings'} aria-controls={open === 'pixel-settings' ? popoverId : undefined}
          data-artwork-popover="pixel-settings" data-tool-tooltip={settingsLabel}
          onClick={() => setOpen(open === 'pixel-settings' ? null : 'pixel-settings')}>
          <Icon name="ellipsis" />
        </button>
      )}
      <div className="artwork-colours" role="group" aria-label="Paint colors">
        <div className="artwork-swatches">
          {(['secondary', 'foreground'] as const).map((target) => (
            <button type="button" className={`artwork-swatch artwork-swatch-${target}`} key={target}
              style={swatchStyle(target === 'foreground' ? colour : secondaryColour)}
              aria-label={colours[target]} aria-haspopup="dialog" aria-expanded={open === target}
              aria-controls={open === target ? popoverId : undefined} data-artwork-popover={target}
              data-tool-tooltip={picker ? colours[target] + ' · Open palette' : colours[target]}
              onClick={() => setOpen((current) => current === target ? null : target)} />
          ))}
        </div>
      </div>
      {(extensionHost.tools.length > 0 || extensionHost.overlays.length > 0) && (
        <button type="button" className="artwork-tool-button" aria-label="Tools and overlays" aria-haspopup="dialog"
          aria-expanded={open === 'extensions'} aria-controls={open === 'extensions' ? popoverId : undefined}
          data-artwork-popover="extensions" data-tool-tooltip="Tools and overlays" data-active={typeof tool !== 'string' && !pixelTool}
          onClick={() => setOpen((current) => current === 'extensions' ? null : 'extensions')}>
          <Icon name="layers" />
        </button>
      )}
      {open && (
        <div className="artwork-popover" data-custom-picker={(open === 'foreground' || open === 'secondary') && Boolean(picker)}
          id={popoverId} role="dialog" aria-labelledby={headingId} ref={popover}>
          <header>
            <strong id={headingId}>{heading}</strong>
            <button type="button" className="artwork-tool-button artwork-popover-close"
              aria-label={open === 'extensions' ? 'Close tools and overlays'
                : open === 'pixel-settings' ? 'Close ' + settingsLabel : 'Close color picker'} onClick={() => close(true)}>
              <Icon name="x" />
            </button>
          </header>
          {open === 'extensions' ? (
            <div className="artwork-extension-options">
              {extensionHost.tools.map((registered) => (
                <button type="button" className="artwork-extension-tool" key={extensionKey(registered.extension, registered.tool)}
                  aria-pressed={tool === registered} onClick={() => {
                    setTool(registered);
                    close(true);
                  }}>
                  {registered.tool.label}
                </button>
              ))}
              {extensionHost.overlays.map(({ key, label }) => (
                <label key={key}>
                  <input type="checkbox" checked={!extensionHost.hiddenOverlays.has(key)}
                    onChange={(event) => extensionHost.setOverlayVisible(key, event.target.checked)} />
                  {label}
                </label>
              ))}
            </div>
          ) : open === 'pixel-settings' ? (
            Settings && toolSettings && <Settings key={toolSettings.documentId} settings={toolSettings} />
          ) : (
            <ColourPicker key={open} target={open} colour={open === 'foreground' ? colour : secondaryColour}
              recentColours={recentColours} onColour={(next) => setPaintColour(open, next)}
              picker={picker && Picker && ((setCurrentColour) => <Picker settings={picker.settings} target={open}
                foreground={colour} secondary={secondaryColour}
                readTiles={readTiles} readSelectedTile={readSelectedTile} selection={selection?.rect} recentColours={recentColours}
                setColour={(target, next) => target === open ? setCurrentColour(next) : setPaintColour(target, next)}
                transformSelection={(transform) => editor.dispatch({ type: 'transform-selection', transform })} />)} />
          )}
        </div>
      )}
    </div>
  );
}
