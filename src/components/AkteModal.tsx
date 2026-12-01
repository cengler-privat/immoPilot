import React, { useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { Dokument, DokumentTyp } from '../types/immo';
import { formatDateDe, formatEur, getWohnungLabel } from '../utils/format';
import { DocumentPreviewModal } from './DocumentPreviewModal';

const DOC_TYP_OPTIONS: Array<{ id: DokumentTyp; label: string }> = [
  { id: 'STROMZAEHLER', label: 'Stromzähler' },
  { id: 'WASSERZAEHLER', label: 'Wasserzähler' },
  { id: 'OELSTAND', label: 'Ölstand' },
  { id: 'HV_ABRECHNUNG', label: 'HV-Abrechnung' },
  { id: 'STEUERBELEG', label: 'Steuerbeleg' },
  { id: 'HANDWERKER', label: 'Handwerker' },
  { id: 'MIETVERTRAG', label: 'Mietvertrag' },
  { id: 'KORRESPONDENZ', label: 'Korrespondenz' },
  { id: 'SONSTIGES', label: 'Sonstiges' },
];

interface AkteModalProps {
  wohnungId: string | null; // 'HAUS' oder konkrete wohnung_id
  onClose: () => void;
}

export function AkteModal({ wohnungId, onClose }: AkteModalProps) {
  const { data, toggleAktivitaetStatus, updateDokument, deleteDokument, deleteAktivitaet } = useImmo();
  const [previewDoc, setPreviewDoc] = useState<Dokument | null>(null);
  const [editDocId, setEditDocId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTyp, setEditTyp] = useState<DokumentTyp>('SONSTIGES');
  const [editDatum, setEditDatum] = useState('');
  const [editBetrag, setEditBetrag] = useState('');
  const [editObj, setEditObj] = useState('');

  if (!wohnungId) return null;

  const startEditDoc = (doc: Dokument) => {
    setEditDocId(doc.dokument_id);
    setEditName(doc.dateiname);
    setEditTyp(doc.typ);
    setEditDatum(doc.belegdatum || '');
    setEditBetrag(doc.betrag !== undefined ? String(doc.betrag) : '');
    setEditObj(doc.wohnung_id);
  };

  const saveEditDoc = (docId: string) => {
    const parsedBetrag = editBetrag.trim() ? Number(editBetrag.replace(',', '.')) : undefined;
    updateDokument(docId, {
      dateiname: editName.trim() || 'Beleg',
      typ: editTyp,
      belegdatum: editDatum || undefined,
      betrag: parsedBetrag !== undefined && Number.isFinite(parsedBetrag) ? parsedBetrag : undefined,
      wohnung_id: editObj || wohnungId,
    });
    setEditDocId(null);
  };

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
                      className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3 transition hover:border-[#EAB308]/50"
                    >
                      {editDocId === doc.dokument_id ? (
                        <div className="space-y-2 text-xs">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="Dateiname / Titel"
                              className="sm:col-span-2 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white focus:border-[#EAB308] focus:outline-none"
                            />
                            <select
                              value={editTyp}
                              onChange={(e) => setEditTyp(e.target.value as DokumentTyp)}
                              className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                            >
                              {DOC_TYP_OPTIONS.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            <select
                              value={editObj}
                              onChange={(e) => setEditObj(e.target.value)}
                              className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                            >
                              <option value="HAUS">Gesamthaus (HAUS)</option>
                              <option value="EIGENHEIM">Eigenheim (Privat)</option>
                              {data.wohnungen.map((w) => (
                                <option key={w.wohnung_id} value={w.wohnung_id}>
                                  Whg {w.wohnungs_nr} · {w.lage}
                                </option>
                              ))}
                            </select>
                            <input
                              type="date"
                              value={editDatum}
                              onChange={(e) => setEditDatum(e.target.value)}
                              className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                            />
                            <input
                              inputMode="decimal"
                              value={editBetrag}
                              onChange={(e) => setEditBetrag(e.target.value)}
                              placeholder="Betrag (€, optional)"
                              className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                            />
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditDocId(null)}
                              className="rounded-lg border border-[#262E42] px-2.5 py-1 text-[11px] text-slate-300"
                            >
                              Abbrechen
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditDoc(doc.dokument_id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#EAB308] px-2.5 py-1 text-[11px] font-semibold text-[#090B10]"
                            >
                              <Check className="h-3 w-3" /> Speichern
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          onClick={() => setPreviewDoc(doc)}
                          className="flex cursor-pointer items-center justify-between gap-2"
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
                                {doc.betrag !== undefined && doc.betrag > 0 && (
                                  <span className="tabular-nums font-medium text-slate-200">
                                    · {formatEur(doc.betrag)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => startEditDoc(doc)}
                              title="Beleg bearbeiten"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Beleg „${doc.dateiname}“ wirklich löschen?`)) {
                                  deleteDokument(doc.dokument_id);
                                }
                              }}
                              title="Beleg löschen"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            {doc.drive_url && (
                              <a
                                href={doc.drive_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                                title="In Google Drive öffnen"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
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
                    const m = data.mieter.find((x) => x.mieter_id === a.mieter_id);
                    return (
                      <div
                        key={a.aktivitaet_id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white">{a.betreff}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            <span>{formatDateDe(a.datum)}</span>
                            {m && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                👤 {m.name}
                              </span>
                            )}
                            {k && <span>· {k.name}</span>}
                          </div>
                          {a.notiz && <p className="mt-1 text-[11px] text-slate-500">{a.notiz}</p>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleAktivitaetStatus(a.aktivitaet_id)}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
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
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Vorgang „${a.betreff}“ wirklich löschen?`)) {
                                deleteAktivitaet(a.aktivitaet_id);
                              }
                            }}
                            title="Vorgang löschen"
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
