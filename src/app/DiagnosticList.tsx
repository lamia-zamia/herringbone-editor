import type { Diagnostic } from '../core/diagnostic';

export function DiagnosticList({ diagnostics }: { diagnostics: readonly Diagnostic[] }) {
  return (
    <ul className="diagnostics">
      {diagnostics.map((diagnostic, index) => (
        <li key={index} className={diagnostic.severity}>
          <strong>{diagnostic.severity}</strong> {diagnostic.message} <code>{diagnostic.code}</code>
        </li>
      ))}
    </ul>
  );
}
