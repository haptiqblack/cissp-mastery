export interface ClientErrorRecord {
  kind: string;
  message: string;
  path?: string;
  status?: number;
  at: string;
}

export interface ClientDiagnostics {
  viewport: string;
  userAgent: string;
  appVersion: string;
  isStandalonePwa: boolean;
  recentErrors: ClientErrorRecord[];
}

const MAX_ERRORS = 8;
const recentErrors: ClientErrorRecord[] = [];
let initialized = false;

export function recordClientError(entry: Omit<ClientErrorRecord, 'at'>): void {
  recentErrors.push({
    kind: entry.kind.slice(0, 32),
    message: entry.message.slice(0, 400),
    path: entry.path ? entry.path.slice(0, 200) : undefined,
    status: entry.status,
    at: new Date().toISOString(),
  });
  if (recentErrors.length > MAX_ERRORS) {
    recentErrors.splice(0, recentErrors.length - MAX_ERRORS);
  }
}

export function initDiagnostics(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', (event) => {
    recordClientError({
      kind: 'js_error',
      message: event.message || 'Uncaught window error',
      path: event.filename ? `${event.filename}:${event.lineno}` : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Unhandled promise rejection';
    recordClientError({
      kind: 'promise_rejection',
      message,
    });
  });
}

export function collectDiagnostics(): ClientDiagnostics {
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches === true ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone));

  return {
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : 'unknown',
    appVersion: '1.0.0',
    isStandalonePwa,
    recentErrors: [...recentErrors],
  };
}
