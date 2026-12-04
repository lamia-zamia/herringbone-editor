import { Button } from './controls';
import type { Diagnostic, DiagnosticLocation } from '../core/diagnostic';

export function DiagnosticList({ diagnostics, onLocation }: {
  diagnostics: readonly Diagnostic[];
  onLocation?: (location: DiagnosticLocation) => void;
}) {
  return (
    <ul className="diagnostics">
      {diagnostics.map(({ severity, message, code, location }, index) => (
        <li key={index} className={severity}>
          <strong>{severity}</strong> {message} <code>{code}</code>
          {location && onLocation && (
            <Button onClick={() => onLocation(location)}>Go to {location.tileId} ({location.x}, {location.y})</Button>
          )}
        </li>
      ))}
    </ul>
  );
}
