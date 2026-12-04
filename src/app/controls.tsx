import type { ComponentPropsWithoutRef, ReactNode, RefObject } from 'react';

export function Button({ type = 'button', ...props }: ComponentPropsWithoutRef<'button'> & { ref?: RefObject<HTMLButtonElement | null> }) {
  return <button type={type} {...props} />;
}

export function IconButton({ label, className = '', ...props }: ComponentPropsWithoutRef<typeof Button> & { label: string }) {
  return <Button aria-label={label} className={'icon-button ' + className} {...props} />;
}

type LabeledInput = Omit<ComponentPropsWithoutRef<'input'>, 'type'> & { label?: ReactNode };

export function PropertyRow({ label, children, className = '' }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <label className={'property-row ' + className}><span>{label}</span>{children}</label>;
}

export function NumericField({ label, ...props }: LabeledInput) {
  const field = <input type="number" {...props} />;
  return label === undefined ? field : <PropertyRow label={label}>{field}</PropertyRow>;
}

export function SliderField({ label, ...props }: LabeledInput) {
  const field = <input type="range" {...props} />;
  return label === undefined ? field : <PropertyRow label={label}>{field}</PropertyRow>;
}

export function Checkbox({ label, ...props }: LabeledInput) {
  const field = <input type="checkbox" {...props} />;
  return label === undefined ? field : <label className="check-control">{field}<span>{label}</span></label>;
}

export function Switch(props: LabeledInput) {
  return <Checkbox {...props} role="switch" />;
}

export interface Segment<Value extends string> {
  readonly value: Value;
  readonly label: ReactNode;
  readonly title?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

export function SegmentedControl<Value extends string>({ label, options, value, onChange, navigation, className = '' }: {
  label: string; options: readonly Segment<Value>[]; value?: Value; onChange: (value: Value) => void; navigation?: boolean; className?: string;
}) {
  return <div className={'segmented-control ' + className} role="group" aria-label={navigation ? undefined : label}>
    {options.map((option) => <Button key={option.value} disabled={option.disabled} title={option.title} aria-keyshortcuts={option.shortcut}
      aria-pressed={navigation ? undefined : value === option.value} aria-current={navigation && value === option.value ? 'page' : undefined}
      onClick={() => onChange(option.value)}>{option.label}</Button>)}
  </div>;
}

export function DockPanel({ as: Element = 'aside', className = '', ...props }: ComponentPropsWithoutRef<'aside'> & { as?: 'aside' | 'section' }) {
  return <Element className={'dock-panel ' + className} {...props} />;
}

export function Disclosure({ label, children, ...props }: ComponentPropsWithoutRef<'details'> & { label: ReactNode }) {
  return <details {...props}><summary>{label}</summary>{children}</details>;
}
