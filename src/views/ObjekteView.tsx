import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  FolderOpen,
  History,
  Home,
  Mail,
  Phone,
  Plus,
  UserPlus,
  X,
} from 'lucide-react';
import { AkteModal } from '../components/AkteModal';
import { MultiSourceUploader } from '../components/MultiSourceUploader';
import { useImmo } from '../store/useImmoStore';
import type { Eigentuemer, KontaktKategorie, UploadedSourceFile } from '../types/immo';
import { formatDateDe, formatEur, getWohnungLabel, isMieterAktiv, todayIso } from '../utils/format';

interface ObjekteViewProps {
  onOpenSettings: () => void;
}

export function ObjekteView({ onOpenSettings }: ObjekteViewProps) {
  const { data, addWohnung, addMieter, addKontakt, addAktivitaet, toggleAktivitaetStatus } = useImmo();
  const [subTab, setSubTab] = useState<'OBJEKTE' | 'KONTAKTE'>('OBJEKTE');
  const [akteTarget, setAkteTarget] = useState<string | null>(null);
  const [showHistoryMap, setShowHistoryMap] = useState<Record<string, boolean>>({});

  // Modals
  const [showWhgModal, setShowWhgModal] = useState(false);
  const [showMieterModal, setShowMieterModal] = useState(false);
  const [showKontaktModal, setShowKontaktModal] = useState(false);
  const [showAktModal, setShowAktModal] = useState(false);

  // + Wohnung State
  const [whgNr, setWhgNr] = useState('');
  const [whgEigentuemer, setWhgEigentuemer] = useState<Eigentuemer>('ICH');
  const [whgStrasse, setWhgStrasse] = useState('Bahnhofstraße 18');
  const [whgPlzOrt, setWhgPlzOrt] = useState('71034 Böblingen');
  const [whgLage, setWhgLage] = useState('');
  const [whgQm, setWhgQm] = useState('65');
  const [whgBaujahr, setWhgBaujahr] = useState('1994');
  const [whgMe, setWhgMe] = useState('100');
  const [whgGrundsteuer, setWhgGrundsteuer] = useState('220');

  // + Mieter State
  const [mWhgId, setMWhgId] = useState(data.wohnungen[0]?.wohnung_id || '');
  const [mName, setMName] = useState('');
  const [mTel, setMTel] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPersonen, setMPersonen] = useState('2');
  const [mEinzug, setMEinzug] = useState(todayIso());
  const [mKalt, setMKalt] = useState('700');
  const [mNk, setMNk] = useState('190');
  const [mContractFile, setMContractFile] = useState<UploadedSourceFile | null>(null);

  // + Kontakt State
  const [kName, setKName] = useState('');
  const [kKat, setKKat] = useState<KontaktKategorie>('HANDWERKER');
  const [kTel, setKTel] = useState('');
  const [kEmail, setKEmail] = useState('');
  const [kKundenNr, setKKundenNr] = useState('');
  const [kWhgId, setKWhgId] = useState('HAUS');

  // + Aktivität State
  const [aBetreff, setABetreff] = useState('');
  const [aDatum, setADatum] = useState(todayIso());
  const [aWhgId, setAWhgId] = useState('HAUS');
  const [aKontaktId, setAKontaktId] = useState('');
  const [aNotiz, setANotiz] = useState('');

  const hausDocsCount = data.dokumente.filter((d) => d.wohnung_id === 'HAUS').length;
  const hausOpenActs = data.aktivitaeten.filter((a) => a.wohnung_id === 'HAUS' && a.status === 'OFFEN').length;

  const handleSaveWhg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whgLage.trim()) return;
    addWohnung({
      eigentuemer: whgEigentuemer,
      strasse_hausnr: whgStrasse.trim(),
      plz_ort: whgPlzOrt.trim(),
      wohnungs_nr: whgNr.trim() || String(data.wohnungen.length + 1).padStart(3, '0'),
      lage: whgLage.trim(),
      wohnflaeche_qm: Number(whgQm.replace(',', '.')) || 0,
      baujahr: Number(whgBaujahr) || 1990,
      me_anteil: Number(whgMe.replace(',', '.')) || 0,
      grundsteuer_jahr: Number(whgGrundsteuer.replace(',', '.')) || 0,
      breitbandkabel_jahr: 0,
    });
    setShowWhgModal(false);
    setWhgNr('');
    setWhgLage('');
  };

  const handleSaveMieter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mName.trim() || !mWhgId) return;
    await addMieter(
      {
        wohnung_id: mWhgId,
        name: mName.trim(),
        telefon: mTel.trim(),
        email: mEmail.trim(),
        personen_anzahl: Number(mPersonen) || 1,
        einzugsdatum: mEinzug,
        kaltmiete_monat: Number(mKalt.replace(',', '.')) || 0,
        nk_vorauszahlung_monat: Number(mNk.replace(',', '.')) || 0,
      },
      mContractFile
    );
    setShowMieterModal(false);
    setMName('');
    setMTel('');
    setMEmail('');
    setMContractFile(null);
  };

  const handleSaveKontakt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kName.trim()) return;
    addKontakt({
      name: kName.trim(),
      kategorie: kKat,
      telefon: kTel.trim(),
      email: kEmail.trim(),
      kunden_nr: kKundenNr.trim(),
      wohnung_id: kWhgId,
    });
    setShowKontaktModal(false);
    setKName('');
    setKTel('');
    setKEmail('');
    setKKundenNr('');
  };

  const handleSaveAkt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aBetreff.trim()) return;
    addAktivitaet({
      datum: aDatum,
      wohnung_id: aWhgId,
      kontakt_id: aKontaktId || undefined,
      betreff: aBetreff.trim(),
      status: 'OFFEN',
      notiz: aNotiz.trim() || undefined,
    });
    setShowAktModal(false);
    setABetreff('');
    setANotiz('');
  };

  return (
    <div className="space-y-4">
      {/* Segment-Switch + Aktionen */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-xl border border-[#262E42] bg-[#0E121B] p-1">
          <button
            type="button"
            onClick={() => setSubTab('OBJEKTE')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'OBJEKTE' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Objekte &amp; Akten
          </button>
          <button
            type="button"
            onClick={() => setSubTab('KONTAKTE')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'KONTAKTE' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Kontakte &amp; Vorgänge
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'OBJEKTE' ? (
            <>
              <button
                type="button"
                onClick={() => setShowWhgModal(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Whg.
              </button>
              <button
                type="button"
                onClick={() => {
                  setMWhgId(data.wohnungen[0]?.wohnung_id || '');
                  setShowMieterModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <UserPlus className="h-3.5 w-3.5" /> Mieter
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowKontaktModal(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Kontakt
              </button>
              <button
                type="button"
                onClick={() => setShowAktModal(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Aktivität
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === 'OBJEKTE' ? (
        <div className="space-y-3.5">
          {/* Zentrale Haus-Akte (Wohnung_ID = "HAUS") */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#EAB308]/35 bg-gradient-to-r from-[#141925] to-[#171d2c] p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAB308]/15 text-[#FACC15]">
                <Building2 className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">Gesamthaus / Allgemein</h2>
                  <span className="rounded bg-[#EAB308]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FACC15]">
                    HAUS
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Versicherung, Dach, Treppenhaus, WEG &amp; Grundsteuer · {hausDocsCount} Belege ·{' '}
                  {hausOpenActs} offen
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAkteTarget('HAUS')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#EAB308]/50 bg-[#0E121B] px-3.5 py-2 text-xs font-semibold text-[#FACC15] transition hover:bg-[#EAB308]/15"
            >
              <Building2 className="h-3.5 w-3.5" />
              Haus-Akte
            </button>
          </div>

          {/* Wohnungskarten (Strikte Trennung Wohnung vs. Mieter) */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {data.wohnungen.map((w) => {
              const allMieter = data.mieter.filter((m) => m.wohnung_id === w.wohnung_id);
              const activeMieter = allMieter.filter((m) => isMieterAktiv(m));
              const historicMieter = allMieter.filter((m) => !isMieterAktiv(m));
              const docCount = data.dokumente.filter((d) => d.wohnung_id === w.wohnung_id).length;
              const showHist = Boolean(showHistoryMap[w.wohnung_id]);

              return (
                <article
                  key={w.wohnung_id}
                  className="flex flex-col justify-between rounded-2xl border border-[#262E42] bg-[#141925] p-4"
                >
                  <div>
                    {/* Kopfzeile Wohnung */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Home className="h-4 w-4 text-[#EAB308]" />
                          <h3 className="text-sm font-semibold text-white">
                            Whg {w.wohnungs_nr} · {w.lage}
                          </h3>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              w.eigentuemer === 'ICH'
                                ? 'bg-[#EAB308]/15 text-[#FACC15]'
                                : 'bg-slate-700/60 text-slate-300'
                            }`}
                          >
                            {w.eigentuemer}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          {w.strasse_hausnr}, {w.plz_ort}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAkteTarget(w.wohnung_id)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-[#EAB308]" />
                        Akte ({docCount})
                      </button>
                    </div>

                    {/* Eckdaten */}
                    <div className="tabular-nums mt-3 flex flex-wrap gap-2 text-[11px] text-slate-400">
                      <span className="rounded-lg bg-[#0E121B] px-2 py-1">{w.wohnflaeche_qm} m²</span>
                      <span className="rounded-lg bg-[#0E121B] px-2 py-1">BJ {w.baujahr}</span>
                      <span className="rounded-lg bg-[#0E121B] px-2 py-1">MEA {w.me_anteil}</span>
                      <span className="rounded-lg bg-[#0E121B] px-2 py-1">
                        GrSt {formatEur(w.grundsteuer_jahr)}/J
                      </span>
                    </div>

                    {/* Aktiver Mieter */}
                    <div className="mt-3.5 space-y-2 border-t border-[#262E42] pt-3">
                      {activeMieter.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] px-3 py-2.5 text-xs text-slate-500">
                          Aktuell Leerstand
                        </div>
                      ) : (
                        activeMieter.map((m) => (
                          <div
                            key={m.mieter_id}
                            className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-white">{m.name}</div>
                                <div className="text-[11px] text-slate-400">
                                  {m.personen_anzahl} Pers. · seit {formatDateDe(m.einzugsdatum)}
                                </div>
                              </div>
                              <div className="tabular-nums text-right">
                                <div className="text-xs font-semibold text-emerald-400">
                                  {formatEur(m.kaltmiete_monat)} Kalt
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  + {formatEur(m.nk_vorauszahlung_monat)} NK
                                </div>
                              </div>
                            </div>
                            {m.nk_vorauszahlung_ab && (
                              <div className="mt-1.5 text-[10px] text-[#FACC15]">
                                NK-Anpassung ab {formatDateDe(m.nk_vorauszahlung_ab)} (vorher{' '}
                                {formatEur(m.nk_vorauszahlung_alt_monat)})
                              </div>
                            )}
                            {(m.telefon || m.email) && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {m.telefon && (
                                  <a
                                    href={`tel:${m.telefon}`}
                                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#FACC15]"
                                  >
                                    <Phone className="h-3 w-3" /> {m.telefon}
                                  </a>
                                )}
                                {m.email && (
                                  <a
                                    href={`mailto:${m.email}`}
                                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#FACC15]"
                                  >
                                    <Mail className="h-3 w-3" /> {m.email}
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Historische Vormieter */}
                  {historicMieter.length > 0 && (
                    <div className="mt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShowHistoryMap((prev) => ({ ...prev, [w.wohnung_id]: !prev[w.wohnung_id] }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-300"
                      >
                        <History className="h-3 w-3" />
                        {showHist ? 'Vormieter ausblenden' : `${historicMieter.length} historischer Vormieter`}
                      </button>
                      {showHist && (
                        <div className="mt-2 space-y-1.5">
                          {historicMieter.map((hm) => (
                            <div
                              key={hm.mieter_id}
                              className="flex items-center justify-between rounded-lg border border-[#262E42]/60 bg-[#090B10] px-2.5 py-1.5 text-[11px] text-slate-400"
                            >
                              <span>
                                {hm.name} ({formatDateDe(hm.einzugsdatum)} – {formatDateDe(hm.auszugsdatum)})
                              </span>
                              <span className="tabular-nums">{formatEur(hm.kaltmiete_monat)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        /* Kontakte & Aktivitäten */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Kontakte */}
          <section className="space-y-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Kontakte ({data.kontakte.length})
            </h3>
            <div className="space-y-2">
              {data.kontakte.map((k) => (
                <div
                  key={k.kontakt_id}
                  className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-white">{k.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="rounded bg-[#EAB308]/15 px-1.5 py-0.5 font-medium text-[#FACC15]">
                          {k.kategorie}
                        </span>
                        <span>{getWohnungLabel(k.wohnung_id, data.wohnungen)}</span>
                        {k.kunden_nr && <span className="tabular-nums">· Kd-Nr: {k.kunden_nr}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {k.telefon && (
                      <a
                        href={`tel:${k.telefon}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                      >
                        <Phone className="h-3 w-3 text-[#EAB308]" /> {k.telefon}
                      </a>
                    )}
                    {k.email && (
                      <a
                        href={`mailto:${k.email}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                      >
                        <Mail className="h-3 w-3 text-[#EAB308]" /> {k.email}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Aktivitäten / Vorgänge */}
          <section className="space-y-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Aktivitäten &amp; Vorgänge ({data.aktivitaeten.length})
            </h3>
            <div className="space-y-2">
              {data.aktivitaeten.map((a) => {
                const k = data.kontakte.find((x) => x.kontakt_id === a.kontakt_id);
                return (
                  <div
                    key={a.aktivitaet_id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white">{a.betreff}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="tabular-nums">{formatDateDe(a.datum)}</span>
                        <span className="rounded bg-[#141925] px-1.5 py-0.5 text-slate-300">
                          {getWohnungLabel(a.wohnung_id, data.wohnungen)}
                        </span>
                        {k && <span>· {k.name}</span>}
                      </div>
                      {a.notiz && <p className="mt-1 text-[11px] text-slate-500">{a.notiz}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleAktivitaetStatus(a.aktivitaet_id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                        a.status === 'ERLEDIGT'
                          ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                          : 'bg-red-500/15 text-red-400 hover:bg-red-500/25'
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
          </section>
        </div>
      )}

      {/* Akten-Modal */}
      <AkteModal wohnungId={akteTarget} onClose={() => setAkteTarget(null)} />

      {/* Modal: + Wohnung */}
      {showWhgModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onClick={() => setShowWhgModal(false)}
        >
          <form
            onSubmit={handleSaveWhg}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Neue Wohnung anlegen</h3>
              <button type="button" onClick={() => setShowWhgModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Eigentümer</label>
                <select
                  value={whgEigentuemer}
                  onChange={(e) => setWhgEigentuemer(e.target.value as Eigentuemer)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="ICH">ICH</option>
                  <option value="MUTTER">MUTTER</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Whg-Nr.</label>
                <input
                  value={whgNr}
                  onChange={(e) => setWhgNr(e.target.value)}
                  placeholder="z.B. 006"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Lage</label>
                <input
                  required
                  value={whgLage}
                  onChange={(e) => setWhgLage(e.target.value)}
                  placeholder="z.B. EG rechts"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Straße / Hausnr.</label>
                <input
                  value={whgStrasse}
                  onChange={(e) => setWhgStrasse(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">PLZ / Ort</label>
                <input
                  value={whgPlzOrt}
                  onChange={(e) => setWhgPlzOrt(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Wohnfläche (m²)</label>
                <input
                  value={whgQm}
                  onChange={(e) => setWhgQm(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Baujahr</label>
                <input
                  value={whgBaujahr}
                  onChange={(e) => setWhgBaujahr(e.target.value)}
                  inputMode="numeric"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">ME-Anteil</label>
                <input
                  value={whgMe}
                  onChange={(e) => setWhgMe(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Grundsteuer (€/Jahr)</label>
                <input
                  value={whgGrundsteuer}
                  onChange={(e) => setWhgGrundsteuer(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowWhgModal(false)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                Speichern
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: + Mieter (inkl. optionalem Vertrags-Upload) */}
      {showMieterModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onClick={() => setShowMieterModal(false)}
        >
          <form
            onSubmit={(e) => void handleSaveMieter(e)}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Neuen Mieter anlegen</h3>
              <button type="button" onClick={() => setShowMieterModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Wohnung</label>
                <select
                  required
                  value={mWhgId}
                  onChange={(e) => setMWhgId(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  {data.wohnungen.map((w) => (
                    <option key={w.wohnung_id} value={w.wohnung_id}>
                      Whg {w.wohnungs_nr} · {w.lage} ({w.eigentuemer})
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Name</label>
                <input
                  required
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="z.B. Familie Weber"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Einzugsdatum</label>
                <input
                  type="date"
                  value={mEinzug}
                  onChange={(e) => setMEinzug(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Personen</label>
                <input
                  value={mPersonen}
                  onChange={(e) => setMPersonen(e.target.value)}
                  inputMode="numeric"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Kaltmiete (€/Monat)</label>
                <input
                  value={mKalt}
                  onChange={(e) => setMKalt(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">NK-Vorauszahlung (€/Monat)</label>
                <input
                  value={mNk}
                  onChange={(e) => setMNk(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Telefon</label>
                <input
                  value={mTel}
                  onChange={(e) => setMTel(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">E-Mail</label>
                <input
                  type="email"
                  value={mEmail}
                  onChange={(e) => setMEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>

            <div>
              <MultiSourceUploader
                compact
                label={
                  mContractFile
                    ? `Mietvertrag angehängt: ${mContractFile.name}`
                    : 'Optional: Mietvertrag direkt anhängen'
                }
                onFileSelected={(f) => setMContractFile(f)}
                onOpenSettings={onOpenSettings}
              />
            </div>

            <p className="text-[11px] text-slate-500">
              Hinweis: Ein bisher aktiver Mieter in derselben Wohnung wird automatisch als historischer
              Vormieter erhalten.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowMieterModal(false)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                Speichern
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: + Kontakt */}
      {showKontaktModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onClick={() => setShowKontaktModal(false)}
        >
          <form
            onSubmit={handleSaveKontakt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Neuer Kontakt</h3>
              <button type="button" onClick={() => setShowKontaktModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Name / Firma</label>
                <input
                  required
                  value={kName}
                  onChange={(e) => setKName(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Kategorie</label>
                <select
                  value={kKat}
                  onChange={(e) => setKKat(e.target.value as KontaktKategorie)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="HAUSVERWALTUNG">Hausverwaltung</option>
                  <option value="HANDWERKER">Handwerker</option>
                  <option value="MESSDIENST">Messdienst</option>
                  <option value="VERSORGER">Versorger</option>
                  <option value="SONSTIGE">Sonstige</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Zuordnung</label>
                <select
                  value={kWhgId}
                  onChange={(e) => setKWhgId(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="HAUS">Gesamthaus (HAUS)</option>
                  {data.wohnungen.map((w) => (
                    <option key={w.wohnung_id} value={w.wohnung_id}>
                      Whg {w.wohnungs_nr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Telefon</label>
                <input
                  value={kTel}
                  onChange={(e) => setKTel(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">E-Mail</label>
                <input
                  value={kEmail}
                  onChange={(e) => setKEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Kunden- / Objekt-Nr.</label>
                <input
                  value={kKundenNr}
                  onChange={(e) => setKKundenNr(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowKontaktModal(false)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                Speichern
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: + Aktivität */}
      {showAktModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onClick={() => setShowAktModal(false)}
        >
          <form
            onSubmit={handleSaveAkt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Neue Aktivität / Vorgang</h3>
              <button type="button" onClick={() => setShowAktModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Betreff</label>
                <input
                  required
                  value={aBetreff}
                  onChange={(e) => setABetreff(e.target.value)}
                  placeholder="z.B. Telefonat HV Schaeffner wegen Dachrinne"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Datum</label>
                  <input
                    type="date"
                    value={aDatum}
                    onChange={(e) => setADatum(e.target.value)}
                    className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Objekt</label>
                  <select
                    value={aWhgId}
                    onChange={(e) => setAWhgId(e.target.value)}
                    className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  >
                    <option value="HAUS">Gesamthaus (HAUS)</option>
                    {data.wohnungen.map((w) => (
                      <option key={w.wohnung_id} value={w.wohnung_id}>
                        Whg {w.wohnungs_nr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Kontakt (optional)</label>
                <select
                  value={aKontaktId}
                  onChange={(e) => setAKontaktId(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="">– Kein Kontakt –</option>
                  {data.kontakte.map((k) => (
                    <option key={k.kontakt_id} value={k.kontakt_id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Notiz (optional)</label>
                <textarea
                  rows={2}
                  value={aNotiz}
                  onChange={(e) => setANotiz(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAktModal(false)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                Speichern
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
