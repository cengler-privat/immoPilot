export interface WorkerDebugInfo {
  traceId: string;
  durationMs: number;
  model: string;
  hasAttachment: boolean;
  attachmentInfo?: string;
  contextCounts?: {
    wohnungen?: number;
    mieter?: number;
    regeln?: number;
  };
  geminiStatus?: number;
  rawPreview?: string;
}

export type AiLogAction =
  | 'TEXTBEFEHL'
  | 'SPRACHBEFEHL'
  | 'DATEI_UPLOAD'
  | 'EMAIL_KI'
  | 'KONTOAUSZUG'
  | 'KI_HELFER';

export type AiLogStatus = 'SUCCESS' | 'LOW_CONFIDENCE' | 'ERROR';

export interface AiLogEntry {
  id: string;
  timestamp: string;
  traceId: string;
  aktion: AiLogAction;
  endpoint: 'WORKER' | 'DIREKT';
  requestSummary: string;
  status: AiLogStatus;
  durationMs: number;
  parsedResult?: unknown;
  errorMessage?: string;
  _debug?: WorkerDebugInfo;
}

const STORAGE_KEY = 'immopilot_ai_logs';
const MAX_LOGS = 30;
const listeners = new Set<() => void>();

export function getAiLogs(): AiLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AiLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function addAiLog(entry: Omit<AiLogEntry, 'id' | 'timestamp'>): AiLogEntry {
  const full: AiLogEntry = {
    ...entry,
    id: `ailog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  const next = [full, ...getAiLogs()].slice(0, MAX_LOGS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Falls localStorage knapp ist, nur die letzten 10 behalten
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 10)));
    } catch {
      // ignore
    }
  }
  listeners.forEach((fn) => fn());
  return full;
}

export function clearAiLogs(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn());
}

export function subscribeAiLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatLatestLogForClipboard(): string {
  const logs = getAiLogs();
  if (logs.length === 0) return '[]';
  const latestError = logs.find((l) => l.status === 'ERROR');
  const target = latestError || logs[0];
  return JSON.stringify(target, null, 2);
}
