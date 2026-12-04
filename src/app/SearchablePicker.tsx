import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PopupPanel } from './Popover';

export interface SearchChoice {
  readonly value: string;
  readonly label?: string;
  readonly detail?: string;
  readonly group?: string;
  readonly search?: readonly string[];
  readonly sample?: ReactNode;
}

export function SearchablePicker({ label, value, sample, status, choices, onSearch, onCommit, validate, onOpen,
  inline = false, disabled = false, placeholder, emptyMessage, emptyLabel }: {
  label: string;
  value: string;
  sample?: ReactNode;
  status?: ReactNode;
  choices: readonly SearchChoice[];
  onSearch?: (query: string) => void;
  onCommit: (value: string) => void;
  validate?: (value: string) => string | undefined;
  onOpen?: () => void;
  inline?: boolean;
  disabled?: boolean;
  placeholder?: string;
  emptyMessage?: string;
  emptyLabel?: string;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const pointerFocus = useRef(false);
  const [draft, setDraft] = useState<{ value: string; original: string; attempted?: boolean }>();
  const [expanded, setExpanded] = useState(inline);
  const [activeValue, setActiveValue] = useState<string>();
  const custom = onSearch !== undefined;
  const selected = choices.find((choice) => choice.value === value);
  const currentDraft = draft?.original === value ? draft.value : undefined;
  const query = currentDraft ?? '';
  const input = custom ? currentDraft ?? value : expanded || inline ? query : selected?.label ?? (value || emptyLabel || '');
  const error = currentDraft === undefined || draft?.attempted ? validate?.(currentDraft ?? value) : undefined;
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const available = emptyLabel ? [{ value: '', label: emptyLabel }, ...choices] : choices;
  const groups = new Map<string, SearchChoice[]>();
  for (const choice of available) {
    const index = [choice.label, choice.value, choice.detail, choice.group, ...(choice.search ?? [])].join(' ').toLowerCase();
    if (!custom && !terms.every((term) => index.includes(term))) continue;
    const group = choice.group ?? '';
    const options = groups.get(group) ?? [];
    options.push(choice);
    groups.set(group, options);
  }
  const options = Array.from(groups.values()).flat();
  const open = expanded && !disabled && (options.length > 0 || emptyMessage !== undefined);
  const active = options.findIndex((choice) => choice.value === activeValue);
  const choiceId = (value: string) => id + '-choice-' + encodeURIComponent(value);
  const activeOption = options[active];
  const activeId = activeOption ? choiceId(activeOption.value) : undefined;

  useLayoutEffect(() => {
    const panel = popup.current;
    if (!panel) return;
    if (open && !panel.matches(':popover-open')) panel.showPopover({ source: field.current ?? undefined });
    if (!open && panel.matches(':popover-open')) panel.hidePopover();
  }, [open]);
  useLayoutEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeId]);

  function showChoices() {
    onSearch?.(query);
    onOpen?.();
    setExpanded(true);
  }

  function dismiss() {
    setExpanded(inline);
    setActiveValue(undefined);
    if (!inline) setDraft(undefined);
  }

  function commit(candidate: string) {
    dismiss();
    if (validate?.(candidate)) {
      if (currentDraft !== undefined) setDraft({ value: candidate, original: value, attempted: true });
      return;
    }
    if (candidate !== value) onCommit(candidate);
  }

  const list = <>
    {options.length > 0 && <div id={id + '-choices'} className="picker-list" role="listbox" aria-label={label + (custom ? ' choices' : ' results')}>
      {Array.from(groups).map(([group, entries]) => {
        const items = entries.map((choice) => <div key={choice.value} id={choiceId(choice.value)} className="picker-option"
          role="option" aria-selected={custom ? choice.value === activeValue : choice.value === value} data-active={choice.value === activeValue}
          onPointerDown={(event) => event.preventDefault()} onClick={() => commit(choice.value)}>
          {choice.sample}<div><span>{choice.label ?? choice.value}</span>{choice.detail && <small>{choice.detail}</small>}</div>
        </div>);
        return group ? <div key={group} role="group" aria-label={group}>
          <div className="picker-group" aria-hidden="true">{group}</div>{items}
        </div> : items;
      })}
    </div>}
    {!options.length && emptyMessage && <small role="status">{emptyMessage}</small>}
  </>;

  return <div className="searchable-picker" onBlur={(event) => {
    pointerFocus.current = false;
    if (inline || event.currentTarget.contains(event.relatedTarget) || !expanded) return;
    if (custom) commit(input);
    else dismiss();
  }}>
    <label htmlFor={id}>{label}</label>
    <div className="picker-field">
      {sample}
      <input id={id} ref={field} type="text" role="combobox" autoComplete="off" spellCheck={false}
        placeholder={placeholder} disabled={disabled} title={custom ? undefined : selected?.detail ?? value}
        aria-autocomplete="list" aria-expanded={open && options.length > 0}
        aria-controls={open && options.length > 0 ? id + '-choices' : undefined}
        aria-activedescendant={open ? activeId : undefined}
        aria-invalid={Boolean(error) || undefined} aria-describedby={error || status ? id + '-message' : undefined}
        value={input} onPointerDown={() => { pointerFocus.current = true; }}
        onPointerCancel={() => { pointerFocus.current = false; }}
        onFocus={() => { if (!pointerFocus.current) showChoices(); }}
        onClick={() => {
          pointerFocus.current = false;
          if (!expanded) showChoices();
        }} onChange={(event) => {
          const next = event.target.value;
          setDraft({ value: next, original: value, attempted: currentDraft !== undefined && draft?.attempted });
          onSearch?.(next);
          setExpanded(true);
          setActiveValue(undefined);
        }} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (currentDraft !== undefined && (event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key)) {
            event.stopPropagation();
            return;
          }
          if (event.key === 'Escape' && (expanded || currentDraft !== undefined)) {
            event.stopPropagation();
            event.preventDefault();
            setDraft(undefined);
            setExpanded(false);
            setActiveValue(undefined);
          } else if (event.key === 'Enter' && (custom || expanded)) {
            event.preventDefault();
            const candidate = options[active]?.value ?? (custom ? input : options[0]?.value);
            if (candidate !== undefined) commit(candidate);
          } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
            event.preventDefault();
            setExpanded(true);
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            const next = ((active >= 0 ? active : direction > 0 ? -1 : 0) + direction + options.length) % options.length;
            setActiveValue(options[next]?.value);
          }
        }} />
    </div>
    {inline ? open && <div className="picker-inline">{list}</div>
      : <PopupPanel anchor={field} shown={open} ref={popup} className="picker-popup" onToggle={(event) => {
        if (event.newState === 'closed' && expanded && options.length) dismiss();
      }}>{open && list}</PopupPanel>}
    {(error || status) && <small id={id + '-message'} className={error ? 'field-error' : 'field-status'} role="status">{error ?? status}</small>}
  </div>;
}
