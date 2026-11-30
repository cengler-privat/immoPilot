import React, { useEffect, useState } from 'react';
import { Bug, ChevronDown, ChevronRight, Copy, Trash2 } from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import {
  clearAiLogs,
  formatLatestLogForClipboard,
  getAiLogs,
  subscribeAiLogs,
  type AiLogEntry,
} from '../utils/aiLogger';
import { formatDateTimeDe } from '../utils/format';

interface AiDebugPanelProps {
  compact?: boolean;
}

export function AiDebugPanel({ compact = false }: AiDebugPanelProps) {
  const { showToast } = useImmo();
  const [logs, setLogs] = useState<AiLogEntry[]>(() => getAiLogs());
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setLogs(getAiLogs());
    return subscribeAiLogs(() => setLogs(getAiLogs()));
  }, []);

  const handleCopyLatest = async () => {
    try {
      const text = formatLatestLogForClipboard();
      await navigator.clipboard.writeText(text);
      showToast('Letzten Fehler/Log als JSON kopiert', 'emerald');
    } catch {
      showToast('Kopieren fehlgeschlagen', 'red');
    }
  };

  const handleClear = () => {
    clearAiLogs();
    showToast('KI-Diagnose-Logs geleert', 'gold');
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
          <Bug className="h-3.5 w-3.5 text-[#FACC15]" />
          {logs.length} / 30 Einträge gespeichert
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => void handleCopyLatest()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#EAB308]/45 bg-[#EAB308]/10 px-2.5 py-1 text-[11px] font-medium text-[#FACC15] hover:bg-[#EAB308]/20 disabled:opacity-40"
          >
            <Copy className="h-3 w-3" />
            Letzten Fehler/Log kopieren
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-300 hover:border-red-500/40 hover:text-red-300 disabled:opacity-40"
          >
            <Trash2 className="h-3 w-3" />
            Logs leeren
          </button>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#262E42] bg-[#141925] py-5 text-center text-[11px] text-slate-500">
          Noch keine KI-Aufrufe protokolliert.
        </div>
      ) : (
        <div className={`space-y-1.5 overflow-y-auto pr-0.5 ${compact ? 'max-h-72' : 'max-h-96'}`}>
          {logs.map((entry) => {
            const expanded = expandedId === entry.id;
            const toneClass =
              entry.status === 'SUCCESS'
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : entry.status === 'LOW_CONFIDENCE'
                ? 'border-[#EAB308]/35 bg-[#EAB308]/5'
                : 'border-red-500/40 bg-red-500/10';
            const badgeClass =
              entry.status === 'SUCCESS'
                ? 'bg-emerald-500/20 text-emerald-300'
                : entry.status === 'LOW_CONFIDENCE'
                ? 'bg-[#EAB308]/20 text-[#FACC15]'
                : 'bg-red-500/20 text-red-300';

            return (
              <div key={entry.id} className={`rounded-xl border ${toneClass}`}>
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                        {entry.status}
                      </span>
                      <span className="rounded bg-[#141925] px-1.5 py-0.5 text-[10px] text-slate-300">
                        {entry.aktion}
                      </span>
                      <span className="rounded bg-[#141925] px-1.5 py-0.5 text-[10px] text-slate-400">
                        {entry.endpoint}
                      </span>
                      <span className="tabular-nums text-[10px] text-slate-500">
                        {entry.durationMs} ms · {formatDateTimeDe(entry.timestamp)}
                      </span>
                    </div>
                    <div className="mt-1 truncate pl-5 text-[11px] text-slate-200">
                      {entry.requestSummary}
                    </div>
                  </div>
                  <span className="hidden shrink-0 font-mono text-[10px] text-slate-500 sm:inline">
                    {entry.traceId}
                  </span>
                </button>

                {expanded && (
                  <div className="space-y-2 border-t border-[#262E42]/70 bg-[#090B10]/80 p-3 text-[11px]">
                    <div className="flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
                      <span>traceId: {entry.traceId}</span>
                      {entry._debug?.model && <span>· model: {entry._debug.model}</span>}
                      {entry._debug?.geminiStatus !== undefined && (
                        <span>· HTTP {entry._debug.geminiStatus}</span>
                      )}
                      {entry._debug?.attachmentInfo && (
                        <span>· file: {entry._debug.attachmentInfo}</span>
                      )}
                    </div>

                    {entry.errorMessage && (
                      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 font-mono text-[10px] text-red-200">
                        {entry.errorMessage}
                      </div>
                    )}

                    {entry._debug?.rawPreview && (
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Gemini-Rohtext / Debug-Auszug
                        </div>
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#262E42] bg-[#0E121B] p-2 font-mono text-[10px] text-slate-300">
                          {entry._debug.rawPreview}
                        </pre>
                      </div>
                    )}

                    {entry.parsedResult !== undefined && (
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Geparstes Ergebnis
                        </div>
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#262E42] bg-[#0E121B] p-2 font-mono text-[10px] text-emerald-200">
                          {JSON.stringify(entry.parsedResult, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
