# Editor controls

Import the shared controls from `src/app/ui`. Use the editor's `src/app/app.css` for the theme tokens and shared styles. Downstream apps compose these controls with their own fields, options, icons and callbacks.

| Control | Usage |
| --- | --- |
| `Button`, `IconButton` | Native buttons with a default type of `button`. Give icon-only buttons a text `label`; pass `type="submit"` for form submission. |
| `Menu`, `MenuItem` | Command menus with arrow-key, Home and End navigation. Menu items close before running their action. Use the close callback for custom command content. Keep editable settings in a popover. |
| `Popover` | Dismissible content anchored to a button. Pass `trigger`, `triggerProps`, and the popup content. Choose `placement="beside"` for a vertical tool rail. Use the close callback to dismiss after an explicit action. |
| `Checkbox`, `Switch` | Native checkbox inputs with shared label layout. Use a switch for a binary setting, and a checkbox for membership in a list or form. Supply a label or associate an external label with the input ID. |
| `NumericField`, `SliderField`, `PropertyRow` | Native form values with normal focus and selection. Pass a label to wrap an input in a property row. Use a separate label and ID when a row includes help or validation. |
| `SearchablePicker` | Searchable values with optional groups, details and samples. Supply static choices for local filtering or use `onSearch` for editable values and externally filtered choices. `inline` keeps results in the document flow. |
| `SegmentedControl` | A small set of mutually exclusive choices. Use `navigation` for workspace or section navigation with `aria-current`. |
| `DockPanel` | Labeled, scrollable side panels. Use `as="section"` when the panel belongs to the main workflow. |
| `TooltipButton`, `ContextualHelp` | Short hints for icon buttons, and clickable help for longer or selectable text. |
| `Disclosure` | Persistent inline expansion using native details and summary. |

`Popover` and popup pickers use the browser's auto popover stack for light dismissal, Escape and nesting. Place nested triggers inside their parent popup. A settings input stays open while users work with it. An explicit close restores trigger focus. Panels are clamped to the viewport and reposition on scrolling and resizing. The application toolbar dismisses the stack when its workspace or project changes.

Buttons, summaries, picker options and checkbox labels suppress incidental text selection. Text editing fields and explanatory content remain selectable. Status and validation messages are associated with their fields. Use shared surface, line, accent, hover and active tokens for feature-specific content.

## Removed — don't reintroduce

- Independent outside-click and Escape handlers for application menus, artwork palettes, map settings or atlas layout controls.
- Floating settings panels implemented with inline disclosures.
- Separate combobox keyboard, option and dismissal implementations for biome, material and asset choices.
