export interface DiagnosticLocation {
  readonly tileId: string;
  readonly x: number;
  readonly y: number;
}

export interface Diagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly location?: DiagnosticLocation;
}
