import { useCallback, useId, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import type { EditorExtension, ExtensionUiSettings, PaintColourTarget } from '../extension-api/editor-extension';
import { createTileSelector, extensionKey } from './extension-host';
import { Icon } from './Icon';
import { ARTWORK_TOOLS, BUILT_IN_TOOLS, type ArtworkEditor } from './useArtworkEditor';
import { Button, Checkbox, Disclosure, IconButton, SliderField } from './controls';
import { Popover, TooltipButton } from './Popover';
import './artwork-tools.css';

const colours = { foreground: 'Foreground color', secondary: 'Secondary color' } as const;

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
        <SliderField min={0} max={255} value={alpha} aria-label="Alpha" aria-valuetext={`${alpha} of 255`}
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
      {picker && <Disclosure className="colour-picker-advanced" label="RGBA controls">
        {exactRgba}
        {rgbaControls}
      </Disclosure>}
      {!picker && recentColours.length > 0 && (
        <div className="colour-picker-recents" role="group" aria-label="Recent colors">
          <span>Recent</span>
          <div>
            {recentColours.map((recent) => (
              <Button className="artwork-swatch" key={recent} style={swatchStyle(recent)}
                aria-label={rgbaHex(recent)} aria-pressed={recent === colour} title={rgbaHex(recent)} onClick={() => updateColour(recent)} />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function ArtworkPopover({ children, label, closeLabel, className = '', ...props }: ComponentProps<typeof Popover> & {
  label: string; closeLabel: string; children: (close: () => void) => ReactNode;
}) {
  return <Popover {...props} label={label} role="dialog" className={'artwork-popover ' + className}
    placement="beside" initialFocus="input, .artwork-extension-tool">
    {(close) => <><header>
      <strong>{label}</strong>
      <IconButton className="artwork-tool-button artwork-popover-close" label={closeLabel} onClick={close}><Icon name="x" /></IconButton>
    </header>{children(close)}</>}
  </Popover>;
}

export function ArtworkToolbar({ editor, selectedTileId, picker }: {
  editor: ArtworkEditor;
  selectedTileId: string | null;
  picker?: { Component: NonNullable<EditorExtension['paintColourPicker']>; settings: ExtensionUiSettings };
}) {
  const { tool, setTool, colour, secondaryColour, recentColours, setPaintColour, extensionHost } = editor;
  const tiles = editor.session?.current.draft.tiles;
  const { artwork, selection } = editor;
  const activeTileId = selection?.tileId ?? selectedTileId;
  const Picker = picker?.Component;
  const pixelTool = typeof tool === 'object' && 'pixelTool' in tool ? tool : undefined;
  const toolSettings = pixelTool && editor.settingsFor?.(pixelTool.extension.id);
  const Settings = pixelTool?.pixelTool.settings;
  const settingsLabel = pixelTool ? pixelTool.pixelTool.label + ' settings' : '';
  const readTiles = useCallback(() => tiles?.map((tile) => selectArtwork(artwork, tile)) ?? [], [tiles, artwork]);
  const readSelectedTile = useCallback(() => {
    const tile = tiles?.find(({ id }) => id === activeTileId);
    return tile && selectArtwork(artwork, tile);
  }, [tiles, artwork, activeTileId]);

  return (
    <div className="artwork-toolbar" role="group" aria-label="Artwork tools">
      {BUILT_IN_TOOLS.map((name) => {
        const { label, shortcut, icon } = ARTWORK_TOOLS[name];
        return <TooltipButton className="artwork-tool-button" key={name} label={label} aria-keyshortcuts={shortcut}
          tooltip={label + ' (' + shortcut + ')'} aria-pressed={tool === name} onClick={() => setTool(name)}>
          <Icon name={icon} />
        </TooltipButton>;
      })}
      {extensionHost.pixelTools.map((registered) => (
        <TooltipButton className="artwork-tool-button" key={extensionKey(registered.extension, registered.pixelTool)}
          label={registered.pixelTool.label} tooltip={registered.pixelTool.tooltip ?? registered.pixelTool.label}
          aria-pressed={tool === registered} onClick={() => setTool(registered)}>
          {registered.pixelTool.icon}
        </TooltipButton>
      ))}
      {Settings && toolSettings && <ArtworkPopover key={settingsLabel} label={settingsLabel} closeLabel={'Close ' + settingsLabel}
        trigger={<Icon name="ellipsis" />} triggerProps={{ className: 'artwork-tool-button', 'aria-label': settingsLabel, 'data-tooltip': settingsLabel }}>
        {() => <Settings key={toolSettings.documentId} settings={toolSettings}
          selection={selection?.rect} readSelectedTile={readSelectedTile}
          transformSelection={(transform) => editor.dispatch({ type: 'transform-selection', transform })} />}
      </ArtworkPopover>}
      <div className="artwork-colours" role="group" aria-label="Paint colors">
        <div className="artwork-swatches">
          {(['secondary', 'foreground'] as const).map((target) => (
            <ArtworkPopover key={target} label={colours[target]} closeLabel="Close color picker" trigger={null}
              anchorClassName={'artwork-swatch-anchor artwork-swatch-' + target} className={picker ? 'artwork-custom-picker' : undefined}
              triggerProps={{ className: 'artwork-swatch', style: swatchStyle(target === 'foreground' ? colour : secondaryColour),
                'aria-label': colours[target], 'data-tooltip': picker ? colours[target] + ' · Open palette' : colours[target] }}>
              {() => <ColourPicker target={target} colour={target === 'foreground' ? colour : secondaryColour}
                recentColours={recentColours} onColour={(next) => setPaintColour(target, next)}
                picker={picker && Picker && ((setCurrentColour) => <Picker settings={picker.settings} target={target}
                  foreground={colour} secondary={secondaryColour}
                  readTiles={readTiles} readSelectedTile={readSelectedTile} selection={selection?.rect} recentColours={recentColours}
                  setColour={(nextTarget, next) => nextTarget === target ? setCurrentColour(next) : setPaintColour(nextTarget, next)} />)} />}
            </ArtworkPopover>
          ))}
        </div>
      </div>
      {(extensionHost.tools.length > 0 || extensionHost.overlays.length > 0) &&
        <ArtworkPopover label="Tools and overlays" closeLabel="Close tools and overlays" trigger={<Icon name="layers" />}
          triggerProps={{ className: 'artwork-tool-button' + (typeof tool !== 'string' && !pixelTool ? ' artwork-tool-active' : ''),
            'aria-label': 'Tools and overlays', 'data-tooltip': 'Tools and overlays' }}>
          {(close) => <div className="artwork-extension-options">
            {extensionHost.tools.map((registered) => (
              <Button className="artwork-extension-tool" key={extensionKey(registered.extension, registered.tool)}
                aria-pressed={tool === registered} onClick={() => { setTool(registered); close(); }}>{registered.tool.label}</Button>
            ))}
            {extensionHost.overlays.map(({ key, label }) => (
              <Checkbox key={key} label={label} checked={!extensionHost.hiddenOverlays.has(key)}
                onChange={(event) => extensionHost.setOverlayVisible(key, event.target.checked)} />
            ))}
          </div>}
        </ArtworkPopover>}
    </div>
  );
}
