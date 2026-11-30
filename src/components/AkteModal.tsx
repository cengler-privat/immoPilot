import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { Dokument } from '../types/immo';
import { formatDateDe, formatEur, getWohnungLabel } from '../utils/format';
import { DocumentPreviewModal } from './DocumentPreviewModal';

interface AkteModalProps {
  wohnungId: string | null; // 'HAUS' oder konkrete wohnung_id
  onClose: () => void;
}

export function AkteModal({ wohnungId, onClose }: AkteModalProps) {
  const { data, toggleAktivitaetStatus } = useImmo();
  const [previewDoc, setPreviewDoc] = useState<Dokument | null>(null);

  if (!wohnungId) return null;

  const isHaus = wohnungId === 'HAUS';
  const isEigenheim = wohnungId === 'EIGENHEIM';
  const whg = data.wohnungen.find((w) => w.wohnung_id === wohnungId);
  const title = isHaus
    ? 'Haus-Akte (Gesamthaus / Allgemein)'
    : isEigenheim
    ? 'Eigenheim-Akte (Privat)'
    : `Akte · ${getWohnungLabel(wohnungId, data.wohnungen)}`;
  const typBadge = isHaus
    ? 'HAUS'
    : isEigenheim
    ? 'EIGEN'
    : whg?.objekt_typ || 'MIETE';

  const docs = data.dokumente.filter((d) => d.wohnung_id === wohnungId);
  const acts = data.aktivitaeten.filter((a) => a.wohnung_id === wohnungId);
  const meters = data.stromzaehler.filter((z) => z.wohnung_id === wohnungId);

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#262E42] bg-[#141925]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Aktiver Objekt-Banner */}
          <div className="flex items-center justify-between border-b border-[#EAB308]/30 bg-gradient-to-r from-[#1a2030] to-[#141925] px-4 py-3.5">
            <div className="flex items-center gap-3">
              {whg?.titelbild_url ? (
                <img
                  src={whg.titelbild_url}
                  alt={title}
                  className="h-10 w-10 rounded-xl border border-[#EAB308]/40 object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAB308]/15 text-lg text-[#FACC15]">
                  {whg?.icon_badge ? (
                    whg.icon_badge
                  ) : isHaus ? (
                    <Building2 className="h-5 w-5" />
                  ) : (
                    <FolderOpen className="h-5 w-5" />
                  )}
                </span>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">{title}</h2>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      typBadge === 'EIGEN'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : typBadge === 'FERIEN'
                        ? 'bg-sky-500/15 text-sky-300'
                        : 'bg-[#EAB308]/15 text-[#FACC15]'
                    }`}
                  >
                    {typBadge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {docs.length} Belege · {acts.length} Vorgänge · {meters.length} Zähler
                </p>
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

          {/* Content */}
          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            {/* Dokumente & Belege */}
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Belege, Verträge &amp; Fotos ({docs.length})
              </h3>
              {docs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] p-4 text-center text-xs text-slate-500">
                  Noch keine Dokumente für dieses Objekt archiviert.
                </div>
              ) : (
                <div className="space-y-2">
                  {docs.map((doc) => (
                    <div
                      key={doc.dokument_id}
                      onClick={() => setPreviewDoc(doc)}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3 transition hover:border-[#EAB308]/50"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#141925] text-[#EAB308]">
                          {doc.mime_type.startsWith('image/') ? (
                            <ImageIcon className="h-4 w-4" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">{doc.dateiname}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                doc.typ === 'WASSERZAEHLER'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : doc.typ === 'OELSTAND'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-[#141925] text-[#FACC15]'
                              }`}
                            >
                              {doc.typ === 'STROMZAEHLER'
                                ? 'Stromzähler'
                                : doc.typ === 'WASSERZAEHLER'
                                  ? 'Wasserzähler'
                                  : doc.typ === 'OELSTAND'
                                    ? 'Ölstand'
                                    : doc.typ}
                            </span>
                            <span>{formatDateDe(doc.belegdatum)}</span>
                            {doc.betrag !== undefined && (
                              <span className="tabular-nums font-medium text-slate-200">
                                · {formatEur(doc.betrag)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {doc.drive_url && (
                        <a
                          href={doc.drive_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                          title="In Google Drive öffnen"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Vorgänge & Aktivitäten */}
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Vorgänge &amp; Aktivitäten ({acts.length})
              </h3>
              {acts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] p-4 text-center text-xs text-slate-500">
                  Keine Aktivitäten erfasst.
                </div>
              ) : (
                <div className="space-y-2">
                  {acts.map((a) => {
                    const k = data.kontakte.find((x) => x.kontakt_id === a.kontakt_id);
                    return (
                      <div
                        key={a.aktivitaet_id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white">{a.betreff}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {formatDateDe(a.datum)}
                            {k ? ` · ${k.name}` : ''}
                          </div>
                          {a.notiz && <p className="mt-1 text-[11px] text-slate-500">{a.notiz}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleAktivitaetStatus(a.aktivitaet_id)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                            a.status === 'ERLEDIGT'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-red-500/15 text-red-400'
                          }`}
                        >
                          {a.status === 'ERLEDIGT' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {a.status}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      <DocumentPreviewModal dokument={previewDoc} onClose={() => setPreviewDoc(null)} />
    </>
  );
}
