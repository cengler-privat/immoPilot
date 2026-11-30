import React, { useEffect, useState } from 'react';
import { ExternalLink, FileText, X } from 'lucide-react';
import { loadLocalBlob } from '../services/localBlobStore';
import { useImmo } from '../store/useImmoStore';
import type { Dokument } from '../types/immo';
import { formatDateDe, formatEur, getWohnungLabel } from '../utils/format';

interface DocumentPreviewModalProps {
  dokument: Dokument | null;
  onClose: () => void;
}

export function DocumentPreviewModal({ dokument, onClose }: DocumentPreviewModalProps) {
  const { data } = useImmo();
  const [blobDataUrl, setBlobDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setBlobDataUrl(null);
    if (dokument?.local_blob_id) {
      void loadLocalBlob(dokument.local_blob_id).then((res) => {
        if (active) setBlobDataUrl(res);
      });
    }
    return () => {
      active = false;
    };
  }, [dokument]);

  if (!dokument) return null;

  const isImage = dokument.mime_type.startsWith('image/');
  const isPdf = dokument.mime_type === 'application/pdf';
  const mieter = data.mieter.find((m) => m.mieter_id === dokument.mieter_id);
  const kontakt = data.kontakte.find((k) => k.kontakt_id === dokument.kontakt_id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#262E42] bg-[#141925]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#262E42] px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-white">{dokument.dateiname}</h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span className="rounded bg-[#EAB308]/15 px-1.5 py-0.5 font-medium text-[#FACC15]">
                {dokument.typ}
              </span>
              <span>{getWohnungLabel(dokument.wohnung_id, data.wohnungen)}</span>
              {dokument.belegdatum && <span>· {formatDateDe(dokument.belegdatum)}</span>}
              {dokument.betrag !== undefined && (
                <span className="tabular-nums font-medium text-slate-200">
                  · {formatEur(dokument.betrag)}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {dokument.zusammenfassung && (
            <p className="mb-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-xs text-slate-300">
              {dokument.zusammenfassung}
            </p>
          )}

          {(mieter || kontakt) && (
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {mieter && (
                <span className="rounded-lg border border-[#262E42] bg-[#0E121B] px-2.5 py-1 text-slate-300">
                  Mieter: <strong className="text-white">{mieter.name}</strong>
                </span>
              )}
              {kontakt && (
                <span className="rounded-lg border border-[#262E42] bg-[#0E121B] px-2.5 py-1 text-slate-300">
                  Kontakt: <strong className="text-white">{kontakt.name}</strong>
                </span>
              )}
            </div>
          )}

          {blobDataUrl && isImage && (
            <div className="overflow-hidden rounded-xl border border-[#262E42] bg-[#090B10]">
              <img src={blobDataUrl} alt={dokument.dateiname} className="max-h-[55vh] w-full object-contain" />
            </div>
          )}

          {blobDataUrl && isPdf && (
            <iframe
              title={dokument.dateiname}
              src={blobDataUrl}
              className="h-[55vh] w-full rounded-xl border border-[#262E42] bg-white"
            />
          )}

          {!blobDataUrl && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-10 text-center">
              <FileText className="mb-2 h-9 w-9 text-[#EAB308]" />
              <p className="text-xs text-slate-400">
                {dokument.drive_url
                  ? 'Dokument ist im Google Drive Archiv gespeichert.'
                  : 'Vorschau nur auf dem Gerät verfügbar, auf dem die Datei hochgeladen wurde.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#262E42] px-4 py-3">
          <span className="text-[11px] text-slate-500">Quelle: {dokument.quelle}</span>
          <div className="flex items-center gap-2">
            {dokument.drive_url && (
              <a
                href={dokument.drive_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAB308] px-3.5 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                In Google Drive öffnen
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#262E42] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#262E42]"
            >
              Schließen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
