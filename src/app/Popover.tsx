import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Button, IconButton } from './controls';

const margin = 8;
const gap = 6;

export function dismissPopovers() {
  for (const panel of Array.from(document.querySelectorAll<HTMLElement>('.ui-popup:popover-open')).reverse()) {
    if (panel.matches(':popover-open')) panel.hidePopover();
  }
}

export function PopupPanel({ anchor, placement = 'below', shown, className = '', ...props }: Omit<ComponentProps<'div'>, 'ref' | 'popover'> & {
  anchor: RefObject<HTMLElement | null>;
  placement?: 'below' | 'beside';
  shown: boolean;
  ref?: RefObject<HTMLDivElement | null>;
}) {
  const internalRef = useRef<HTMLDivElement>(null);
  const { ref = internalRef, ...panelProps } = props;
  useLayoutEffect(() => {
    const panel = ref.current;
    const trigger = anchor.current;
    if (!shown || !panel || !trigger) return;

    const position = () => {
      if (!panel.matches(':popover-open')) return;
      const bounds = trigger.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      const panelWidth = panel.offsetWidth;
      const panelHeight = panel.offsetHeight;
      const nextX = placement === 'beside' && bounds.right + gap + panelWidth <= width - margin
        ? bounds.right + gap : placement === 'beside' && bounds.left - gap - panelWidth >= margin
          ? bounds.left - gap - panelWidth : bounds.left;
      const fitsBeside = placement === 'beside' && nextX !== bounds.left;
      const nextY = fitsBeside ? bounds.top
        : bounds.bottom + gap + panelHeight <= height - margin || bounds.top < height - bounds.bottom
          ? bounds.bottom + gap : bounds.top - gap - panelHeight;
      panel.style.left = Math.max(margin, Math.min(nextX, width - margin - panelWidth)) + 'px';
      panel.style.top = Math.max(margin, Math.min(nextY, height - margin - panelHeight)) + 'px';
      panel.dataset.positioned = '';
    };

    position();
    const resize = new ResizeObserver(position);
    resize.observe(panel);
    resize.observe(trigger);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      delete panel.dataset.positioned;
      resize.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [anchor, placement, ref, shown]);

  return <div {...panelProps} ref={ref} className={'ui-popup ' + className} popover="auto" />;
}

type PopoverProps = {
  id?: string;
  keepMounted?: boolean;
  trigger: ReactNode;
  triggerProps?: ComponentProps<typeof Button> & { 'data-tooltip'?: string };
  children: ReactNode | ((close: () => void) => ReactNode);
  className?: string;
  anchorClassName?: string;
  label?: string;
  role?: ComponentProps<'div'>['role'];
  placement?: 'below' | 'beside';
  onKeyDown?: ComponentProps<'div'>['onKeyDown'];
  initialFocus?: string;
};

export function Popover({ trigger, triggerProps, children, className, anchorClassName, label, role, placement,
  onKeyDown, initialFocus, id: panelId, keepMounted }: PopoverProps) {
  const generatedId = useId();
  const id = panelId ?? generatedId;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useLayoutEffect(() => {
    if (!shown || !initialFocus) return;
    Array.from(panel.current?.querySelectorAll<HTMLElement>(initialFocus) ?? [])
      .find((element) => element.getClientRects().length > 0)?.focus({ preventScroll: true });
  }, [shown, initialFocus]);

  function close() {
    document.getElementById(id)?.hidePopover();
    document.getElementById(id + '-trigger')?.focus({ preventScroll: true });
  }

  return <div className={'popup-anchor' + (anchorClassName ? ' ' + anchorClassName : '')} onKeyDown={onKeyDown}>
    <Button {...triggerProps} id={id + '-trigger'} ref={button} popoverTarget={id}
      aria-controls={id} aria-expanded={shown} aria-haspopup={role === 'dialog' ? 'dialog' : undefined}>{trigger}</Button>
    <PopupPanel id={id} ref={panel} anchor={button} shown={shown} placement={placement} className={className} role={role}
      aria-label={label} onToggle={(event) => {
        if (event.target === event.currentTarget) setShown(event.newState === 'open');
      }}>
      {(shown || keepMounted) && (typeof children === 'function' ? children(close) : children)}
    </PopupPanel>
  </div>;
}

const MenuClose = createContext<(() => void) | null>(null);

export function Menu({ children, ...props }: Omit<PopoverProps, 'children' | 'role' | 'className'> & {
  children: (close: () => void) => ReactNode;
}) {
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (!(event.target instanceof HTMLElement) || !event.target.matches('button, a[href]')) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.editor-menu:popover-open :is(button:not(:disabled), a[href])'))
      .filter((item) => item.closest('.popup-anchor') === event.currentTarget && item.getClientRects().length > 0);
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(event.target);
    const next = event.key === 'Home' || (index < 0 && event.key === 'ArrowDown') ? 0 : event.key === 'End' || index < 0 ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }

  return <Popover {...props} keepMounted className="editor-menu" onKeyDown={navigate}>
    {(close) => <MenuClose.Provider value={close}>{children(close)}</MenuClose.Provider>}
  </Popover>;
}

export function MenuItem({ onClick, className = '', ...props }: ComponentProps<typeof Button>) {
  const close = useContext(MenuClose);
  return <Button {...props} className={'menu-item ' + className} onClick={(event) => {
    close?.();
    onClick?.(event);
  }} />;
}

export function ContextualHelp({ topic, children }: { topic: string; children: ReactNode }) {
  return <Popover trigger="?" triggerProps={{ className: 'icon-button help-trigger', 'aria-label': 'Help: ' + topic }}
    className="help-popup" label={topic} role="note">{children}</Popover>;
}

export function TooltipButton({ tooltip, ...props }: ComponentProps<typeof IconButton> & { tooltip: string }) {
  return <IconButton {...props} data-tooltip={tooltip} />;
}
