import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  History,
  Home,
  Mail,
  Pencil,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AkteModal } from '../components/AkteModal';
import { UploadPlusMenu } from '../components/UploadPlusMenu';
import { VorlagenModal } from '../components/VorlagenModal';
import { useImmo } from '../store/useImmoStore';
import type {
  Aktivitaet,
  Eigentuemer,
  EigentuemerProfil,
  Kontakt,
  KontaktKategorie,
  Mieter,
  ObjektTyp,
  UploadedSourceFile,
  Wohnung,
} from '../types/immo';
import { formatDateDe, formatEur, getEigentuemerLabel, getWohnungLabel, isMieterAktiv, todayIso } from '../utils/format';

interface ObjekteViewProps {
  onOpenSettings: () => void;
}

export function ObjekteView({ onOpenSettings }: ObjekteViewProps) {
  const {
    data,
    addEigentuemer,
    updateEigentuemer,
    deleteEigentuemer,
    addWohnung,
    updateWohnung,
    deleteWohnung,
    addMieter,
    updateMieter,
    deleteMieter,
    deleteMieterAenderung,
    addKontakt,
    updateKontakt,
    deleteKontakt,
    addAktivitaet,
    updateAktivitaet,
    deleteAktivitaet,
    toggleAktivitaetStatus,
  } = useImmo();
  const [subTab, setSubTab] = useState<'OBJEKTE' | 'KONTAKTE' | 'EIGENTUEMER'>('OBJEKTE');
  const [portfolioFilter, setPortfolioFilter] = useState<'ALLE' | 'MIETE' | 'EIGEN_FERIEN'>('ALLE');
  const [akteTarget, setAkteTarget] = useState<string | null>(null);
  const [vorlagenTarget, setVorlagenTarget] = useState<Wohnung | null>(null);
  const [showHistoryMap, setShowHistoryMap] = useState<Record<string, boolean>>({});
  const [showMieterChangesMap, setShowMieterChangesMap] = useState<Record<string, boolean>>({});
  const [kontaktFilter, setKontaktFilter] = useState<'ALLE' | 'KONTAKTE' | 'MIETER'>('ALLE');

  // Modals (doppelt nutzbar für Neu + Bearbeiten)
  const [showEigModal, setShowEigModal] = useState(false);
  const [editEigId, setEditEigId] = useState<string | null>(null);
  const [showWhgModal, setShowWhgModal] = useState(false);

  // + Eigentümer State
  const [eigKuerzel, setEigKuerzel] = useState('');
  const [eigName, setEigName] = useState('');
  const [eigEmail, setEigEmail] = useState('');
  const [eigTelefon, setEigTelefon] = useState('');
  const [eigMobile, setEigMobile] = useState('');
  const [eigAdresse, setEigAdresse] = useState('');
  const [eigIban, setEigIban] = useState('');
  const [editWhgId, setEditWhgId] = useState<string | null>(null);
  const [showMieterModal, setShowMieterModal] = useState(false);
  const [editMieterId, setEditMieterId] = useState<string | null>(null);
  const [showKontaktModal, setShowKontaktModal] = useState(false);
  const [editKontaktId, setEditKontaktId] = useState<string | null>(null);
  const [showAktModal, setShowAktModal] = useState(false);
  const [editAktId, setEditAktId] = useState<string | null>(null);

  // + Wohnung State
  const [whgObjTyp, setWhgObjTyp] = useState<ObjektTyp>('MIETE');
  const [whgIcon, setWhgIcon] = useState('🏢');
  const [whgKaufpreis, setWhgKaufpreis] = useState('');
  const [whgNr, setWhgNr] = useState('');
  const [whgEigentuemer, setWhgEigentuemer] = useState<Eigentuemer>('ICH');
  const [whgStrasse, setWhgStrasse] = useState('Carl-Spitzweg-Str. 9a');
  const [whgPlzOrt, setWhgPlzOrt] = useState('69190 Walldorf');
  const [whgLage, setWhgLage] = useState('');
  const [whgQm, setWhgQm] = useState('65');
  const [whgBaujahr, setWhgBaujahr] = useState('1980');
  const [whgMe, setWhgMe] = useState('100');
  const [whgGrundsteuer, setWhgGrundsteuer] = useState('220');

  // + Mieter State
  const [mWhgId, setMWhgId] = useState(data.wohnungen[0]?.wohnung_id || '');
  const [mName, setMName] = useState('');
  const [mTel, setMTel] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPersonen, setMPersonen] = useState('2');
  const [mEinzug, setMEinzug] = useState(todayIso());
  const [mAuszug, setMAuszug] = useState('');
  const [mKalt, setMKalt] = useState('700');
  const [mNk, setMNk] = useState('190');
  const [mContractFile, setMContractFile] = useState<UploadedSourceFile | null>(null);
  const [mGueltigAb, setMGueltigAb] = useState(todayIso());
  const [mChangeNotiz, setMChangeNotiz] = useState('');
  const [mCreateVorgang, setMCreateVorgang] = useState(false);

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
  const [aMieterId, setAMieterId] = useState('');
  const [aNotiz, setANotiz] = useState('');

  const hausDocsCount = data.dokumente.filter((d) => d.wohnung_id === 'HAUS').length;
  const hausOpenActs = data.aktivitaeten.filter((a) => a.wohnung_id === 'HAUS' && a.status === 'OFFEN').length;

  const openEditEig = (eig: EigentuemerProfil) => {
    setEditEigId(eig.eigentuemer_id);
    setEigKuerzel(eig.kuerzel);
    setEigName(eig.name);
    setEigEmail(eig.email || '');
    setEigTelefon(eig.telefon || '');
    setEigMobile(eig.mobile || '');
    setEigAdresse(eig.adresse || '');
    setEigIban(eig.iban || '');
    setShowEigModal(true);
  };

  const handleSaveEig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eigName.trim() && !eigKuerzel.trim()) return;
    const payload = {
      kuerzel: eigKuerzel.trim() || eigName.trim().split(/\s+/)[0].toUpperCase(),
      name: eigName.trim(),
      email: eigEmail.trim(),
      telefon: eigTelefon.trim(),
      mobile: eigMobile.trim(),
      adresse: eigAdresse.trim(),
      iban: eigIban.trim(),
    };
    if (editEigId) {
      updateEigentuemer(editEigId, payload);
    } else {
      addEigentuemer(payload);
    }
    setShowEigModal(false);
    setEditEigId(null);
    setEigKuerzel('');
    setEigName('');
    setEigEmail('');
    setEigTelefon('');
    setEigMobile('');
    setEigAdresse('');
    setEigIban('');
  };

  const openEditWhg = (w: Wohnung) => {
    setEditWhgId(w.wohnung_id);
    setWhgObjTyp(w.objekt_typ || 'MIETE');
    setWhgIcon(w.icon_badge || '🏢');
    setWhgKaufpreis(w.kaufpreis_inkl_nk !== undefined ? String(w.kaufpreis_inkl_nk) : '');
    setWhgNr(w.wohnungs_nr);
    setWhgEigentuemer(w.eigentuemer);
    setWhgStrasse(w.strasse_hausnr);
    setWhgPlzOrt(w.plz_ort);
    setWhgLage(w.lage);
    setWhgQm(String(w.wohnflaeche_qm));
    setWhgBaujahr(String(w.baujahr));
    setWhgMe(String(w.me_anteil));
    setWhgGrundsteuer(String(w.grundsteuer_jahr));
    setShowWhgModal(true);
  };

  const openEditMieter = (m: Mieter) => {
    setEditMieterId(m.mieter_id);
    setMWhgId(m.wohnung_id);
    setMName(m.name);
    setMTel(m.telefon || '');
    setMEmail(m.email || '');
    setMPersonen(String(m.personen_anzahl));
    setMEinzug(m.einzugsdatum);
    setMAuszug(m.auszugsdatum || '');
    setMKalt(String(m.kaltmiete_monat));
    setMNk(String(m.nk_vorauszahlung_monat));
    setMGueltigAb(todayIso());
    setMChangeNotiz('');
    setMCreateVorgang(false);
    setMContractFile(null);
    setShowMieterModal(true);
  };

  const openEditKontakt = (k: Kontakt) => {
    setEditKontaktId(k.kontakt_id);
    setKName(k.name);
    setKKat(k.kategorie);
    setKTel(k.telefon || '');
    setKEmail(k.email || '');
    setKKundenNr(k.kunden_nr || '');
    setKWhgId(k.wohnung_id);
    setShowKontaktModal(true);
  };

  const openEditAkt = (a: Aktivitaet) => {
    setEditAktId(a.aktivitaet_id);
    setABetreff(a.betreff);
    setADatum(a.datum);
    setAWhgId(a.wohnung_id);
    setAKontaktId(a.kontakt_id || '');
    setAMieterId(a.mieter_id || '');
    setANotiz(a.notiz || '');
    setShowAktModal(true);
  };

  const handleSaveWhg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whgLage.trim()) return;
    const payload = {
      objekt_typ: whgObjTyp,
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
      kaufpreis_inkl_nk: whgKaufpreis ? Number(whgKaufpreis.replace(',', '.')) : undefined,
      icon_badge: whgIcon,
    };
    if (editWhgId) {
      updateWohnung(editWhgId, payload);
    } else {
      addWohnung(payload);
    }
    setShowWhgModal(false);
    setEditWhgId(null);
    setWhgNr('');
    setWhgLage('');
    setWhgKaufpreis('');
  };

  const handleSaveMieter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mName.trim() || !mWhgId) return;
    const payload = {
      wohnung_id: mWhgId,
      name: mName.trim(),
      telefon: mTel.trim(),
      email: mEmail.trim(),
      personen_anzahl: Number(mPersonen) || 1,
      einzugsdatum: mEinzug,
      auszugsdatum: mAuszug.trim() || undefined,
      kaltmiete_monat: Number(mKalt.replace(',', '.')) || 0,
      nk_vorauszahlung_monat: Number(mNk.replace(',', '.')) || 0,
    };
    if (editMieterId) {
      updateMieter(editMieterId, payload, {
        gueltig_ab: mGueltigAb,
        notiz: mChangeNotiz,
        createVorgang: mCreateVorgang,
      });
    } else {
      await addMieter(payload, mContractFile);
    }
    setShowMieterModal(false);
    setEditMieterId(null);
    setMName('');
    setMTel('');
    setMEmail('');
    setMAuszug('');
    setMContractFile(null);
  };

  const handleSaveKontakt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kName.trim()) return;
    const payload = {
      name: kName.trim(),
      kategorie: kKat,
      telefon: kTel.trim(),
      email: kEmail.trim(),
      kunden_nr: kKundenNr.trim(),
      wohnung_id: kWhgId,
    };
    if (editKontaktId) {
      updateKontakt(editKontaktId, payload);
    } else {
      addKontakt(payload);
    }
    setShowKontaktModal(false);
    setEditKontaktId(null);
    setKName('');
    setKTel('');
    setKEmail('');
    setKKundenNr('');
  };

  const handleSaveAkt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aBetreff.trim()) return;
    const payload = {
      datum: aDatum,
      wohnung_id: aWhgId,
      kontakt_id: aKontaktId || undefined,
      mieter_id: aMieterId || undefined,
      betreff: aBetreff.trim(),
      notiz: aNotiz.trim() || undefined,
    };
    if (editAktId) {
      updateAktivitaet(editAktId, payload);
    } else {
      addAktivitaet({ ...payload, status: 'OFFEN' });
    }
    setShowAktModal(false);
    setEditAktId(null);
    setABetreff('');
    setAMieterId('');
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
          <button
            type="button"
            onClick={() => setSubTab('EIGENTUEMER')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'EIGENTUEMER' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Eigentümer ({(data.eigentuemer || []).length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'OBJEKTE' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditWhgId(null);
                  setShowWhgModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Objekt
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditMieterId(null);
                  setMAuszug('');
                  setMWhgId(data.wohnungen[0]?.wohnung_id || '');
                  setShowMieterModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <UserPlus className="h-3.5 w-3.5" /> Mieter
              </button>
            </>
          ) : subTab === 'EIGENTUEMER' ? (
            <button
              type="button"
              onClick={() => {
                setEditEigId(null);
                setEigKuerzel('');
                setEigName('');
                setEigEmail('');
                setEigTelefon('');
                setEigMobile('');
                setEigAdresse('');
                setEigIban('');
                setShowEigModal(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
            >
              <Plus className="h-3.5 w-3.5" /> Eigentümer
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditKontaktId(null);
                  setShowKontaktModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Kontakt
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditAktId(null);
                  setShowAktModal(true);
                }}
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
          {/* Portfolio-Filter-Pill: Alle | Vermietung | Eigennutzung & FeWo */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALLE', label: 'Alle' },
                { id: 'MIETE', label: 'Vermietung' },
                { id: 'EIGEN_FERIEN', label: 'Eigennutzung & FeWo' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPortfolioFilter(f.id)}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                  portfolioFilter === f.id
                    ? 'bg-[#EAB308]/20 text-[#FACC15] ring-1 ring-[#EAB308]/50'
                    : 'border border-[#262E42] bg-[#141925] text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Zentrale Haus-Akte (Wohnung_ID = "HAUS") */}
          {portfolioFilter !== 'EIGEN_FERIEN' && (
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
          )}

          {/* Wohnungskarten (Strikte Trennung MIETE vs. EIGEN/FERIEN) */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {data.wohnungen
              .filter((w) => {
                const typ = w.objekt_typ || 'MIETE';
                if (portfolioFilter === 'MIETE') return typ === 'MIETE';
                if (portfolioFilter === 'EIGEN_FERIEN') return typ === 'EIGEN' || typ === 'FERIEN';
                return true;
              })
              .map((w) => {
                const objTyp = w.objekt_typ || 'MIETE';
                const isMiete = objTyp === 'MIETE';
                const allMieter = data.mieter.filter((m) => m.wohnung_id === w.wohnung_id);
                const activeMieter = allMieter.filter((m) => isMieterAktiv(m));
                const historicMieter = allMieter.filter((m) => !isMieterAktiv(m));
                const docCount = data.dokumente.filter((d) => d.wohnung_id === w.wohnung_id).length;
                const showHist = Boolean(showHistoryMap[w.wohnung_id]);

                // Dezentes Netto-Rendite-Badge nur für MIETE mit Kaufpreis
                const jahresKalt = activeMieter.reduce((s, m) => s + m.kaltmiete_monat * 12, 0);
                const nettoRendite =
                  isMiete && w.kaufpreis_inkl_nk && w.kaufpreis_inkl_nk > 0 && jahresKalt > 0
                    ? Math.round(((jahresKalt - w.grundsteuer_jahr) / w.kaufpreis_inkl_nk) * 1000) / 10
                    : null;

                return (
                  <article
                    key={w.wohnung_id}
                    className="flex flex-col justify-between rounded-2xl border border-[#262E42] bg-[#141925] p-4"
                  >
                    <div>
                      {/* Kopfzeile Wohnung */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#262E42] bg-[#0E121B] text-base">
                            {w.icon_badge || (objTyp === 'FERIEN' ? '🌴' : objTyp === 'EIGEN' ? '🏡' : <Home className="h-4 w-4 text-[#EAB308]" />)}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-sm font-semibold text-white">
                                {isMiete ? `Whg ${w.wohnungs_nr} · ` : ''}
                                {w.lage}
                              </h3>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  objTyp === 'EIGEN'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : objTyp === 'FERIEN'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : w.eigentuemer === 'ICH'
                                    ? 'bg-[#EAB308]/15 text-[#FACC15]'
                                    : 'bg-slate-700/60 text-slate-300'
                                }`}
                              >
                                {objTyp === 'MIETE'
                                  ? getEigentuemerLabel(w.eigentuemer, data.eigentuemer)
                                  : objTyp}
                              </span>
                              {nettoRendite !== null && (
                                <span className="tabular-nums rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                  {nettoRendite.toFixed(1)} % Rendite
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isMiete && (
                            <button
                              type="button"
                              onClick={() => setVorlagenTarget(w)}
                              title="1-Klick-Dokumentenvorlagen (PDF)"
                              className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                            >
                              <FileText className="h-3.5 w-3.5 text-[#EAB308]" />
                              <span className="hidden sm:inline">Vorlagen</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAkteTarget(w.wohnung_id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-2 py-1.5 text-xs font-medium text-slate-200 transition hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                          >
                            <FolderOpen className="h-3.5 w-3.5 text-[#EAB308]" />
                            Akte ({docCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditWhg(w)}
                            title="Objekt bearbeiten"
                            className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Objekt „${w.wohnungs_nr} · ${w.lage}“ wirklich löschen?`)) {
                                deleteWohnung(w.wohnung_id);
                              }
                            }}
                            title="Objekt löschen"
                            className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-red-500/50 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Eckdaten */}
                      <div className="tabular-nums mt-3 flex flex-wrap gap-2 text-[11px] text-slate-400">
                        <span className="rounded-lg bg-[#0E121B] px-2 py-1">{w.wohnflaeche_qm} m²</span>
                        <span className="rounded-lg bg-[#0E121B] px-2 py-1">BJ {w.baujahr}</span>
                        {isMiete && (
                          <>
                            <span className="rounded-lg bg-[#0E121B] px-2 py-1">MEA {w.me_anteil}</span>
                            <span className="rounded-lg bg-[#0E121B] px-2 py-1">
                              GrSt {formatEur(w.grundsteuer_jahr)}/J
                            </span>
                          </>
                        )}
                      </div>

                      {/* Mieter-Sektion STRIKT nur bei MIETE-Objekten */}
                      {isMiete ? (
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
                                  <div className="flex items-start gap-2">
                                    <div className="tabular-nums text-right">
                                      <div className="text-xs font-semibold text-emerald-400">
                                        {formatEur(m.kaltmiete_monat)} Kalt
                                      </div>
                                      <div className="text-[11px] text-slate-400">
                                        + {formatEur(m.nk_vorauszahlung_monat)} NK
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => openEditMieter(m)}
                                        title="Mieter bearbeiten"
                                        className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (window.confirm(`Mieter „${m.name}“ wirklich löschen?`)) {
                                            deleteMieter(m.mieter_id);
                                          }
                                        }}
                                        title="Mieter löschen"
                                        className="rounded-lg p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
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
                                {/* Ausklappbare Änderungs-Historie am Mieter */}
                                {(m.aenderungen || []).length > 0 && (
                                  <div className="mt-2 border-t border-[#262E42]/70 pt-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setShowMieterChangesMap((prev) => ({
                                          ...prev,
                                          [m.mieter_id]: !prev[m.mieter_id],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 hover:text-[#FACC15]"
                                    >
                                      <History className="h-3 w-3" />
                                      {showMieterChangesMap[m.mieter_id]
                                        ? 'Änderungs-Historie ausblenden'
                                        : `Historie (${(m.aenderungen || []).length})`}
                                    </button>
                                    {showMieterChangesMap[m.mieter_id] && (
                                      <div className="mt-1.5 space-y-1">
                                        {[...(m.aenderungen || [])]
                                          .sort((a, b) => b.gueltig_ab.localeCompare(a.gueltig_ab))
                                          .map((chg) => (
                                            <div
                                              key={chg.id}
                                              className="flex items-start justify-between gap-2 rounded-lg border border-[#262E42]/60 bg-[#141925] px-2 py-1.5 text-[10px]"
                                            >
                                              <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="tabular-nums font-semibold text-[#FACC15]">
                                                    ab {formatDateDe(chg.gueltig_ab)}
                                                  </span>
                                                  <span className="rounded bg-[#0E121B] px-1 py-0.5 text-[9px] text-slate-400">
                                                    {chg.typ}
                                                  </span>
                                                </div>
                                                <div className="mt-0.5 text-slate-200">
                                                  {chg.kaltmiete_neu !== undefined && (
                                                    <span>
                                                      Kalt: {formatEur(chg.kaltmiete_alt)} →{' '}
                                                      <strong>{formatEur(chg.kaltmiete_neu)}</strong>{' '}
                                                    </span>
                                                  )}
                                                  {chg.nk_neu !== undefined && (
                                                    <span>
                                                      NK: {formatEur(chg.nk_alt)} →{' '}
                                                      <strong>{formatEur(chg.nk_neu)}</strong>{' '}
                                                    </span>
                                                  )}
                                                  {chg.personen_neu !== undefined && (
                                                    <span>
                                                      Personen: {chg.personen_alt} →{' '}
                                                      <strong>{chg.personen_neu}</strong>{' '}
                                                    </span>
                                                  )}
                                                  {chg.kontakt_neu && (
                                                    <span>
                                                      Kontakt: {chg.kontakt_alt} → {chg.kontakt_neu}
                                                    </span>
                                                  )}
                                                </div>
                                                {chg.notiz && (
                                                  <div className="text-slate-500">{chg.notiz}</div>
                                                )}
                                              </div>
                                              <button
                                                type="button"
                                                title="Eintrag löschen"
                                                onClick={() => {
                                                  if (window.confirm('Historien-Eintrag löschen?')) {
                                                    deleteMieterAenderung(m.mieter_id, chg.id);
                                                  }
                                                }}
                                                className="shrink-0 rounded p-0.5 text-slate-500 hover:text-red-400"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </button>
                                            </div>
                                          ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      ) : (
                        <div className="mt-3.5 rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2.5 text-[11px] text-slate-400">
                          {objTyp === 'FERIEN'
                            ? 'Ferienobjekt · Fokus auf Akte, Instandhaltung & Kontakte (getrennt von Anlage V / NK).'
                            : 'Eigennutzung · Fokus auf Akte, § 35a EStG, Instandhaltung & Zähler (getrennt von Anlage V / NK).'}
                        </div>
                      )}
                    </div>

                    {/* Historische Vormieter (nur MIETE) */}
                    {isMiete && historicMieter.length > 0 && (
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
      ) : subTab === 'EIGENTUEMER' ? (
        /* Eigentümer-Stammdaten */
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {(data.eigentuemer || []).map((eig) => {
            const objCount = data.wohnungen.filter(
              (w) => w.eigentuemer === eig.eigentuemer_id || w.eigentuemer === eig.kuerzel
            ).length;
            return (
              <article
                key={eig.eigentuemer_id}
                className="rounded-2xl border border-[#262E42] bg-[#141925] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#EAB308]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FACC15]">
                        {eig.kuerzel}
                      </span>
                      <h3 className="text-sm font-semibold text-white">
                        {eig.name || eig.kuerzel}
                      </h3>
                      <span className="text-[10px] text-slate-500">
                        {objCount} {objCount === 1 ? 'Objekt' : 'Objekte'}
                      </span>
                    </div>
                    {eig.adresse && (
                      <div className="mt-1 text-xs text-slate-400">{eig.adresse}</div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditEig(eig)}
                      title="Eigentümer bearbeiten"
                      className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Eigentümer „${eig.name || eig.kuerzel}“ wirklich löschen?`)) {
                          deleteEigentuemer(eig.eigentuemer_id);
                        }
                      }}
                      title="Eigentümer löschen"
                      className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-red-500/50 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-xs">
                  <div className="flex flex-wrap gap-2">
                    {eig.email && (
                      <a
                        href={`mailto:${eig.email}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                      >
                        <Mail className="h-3 w-3 text-[#EAB308]" /> {eig.email}
                      </a>
                    )}
                    {eig.telefon && (
                      <a
                        href={`tel:${eig.telefon}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                      >
                        <Phone className="h-3 w-3 text-[#EAB308]" /> Tel: {eig.telefon}
                      </a>
                    )}
                    {eig.mobile && (
                      <a
                        href={`tel:${eig.mobile}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                      >
                        <Phone className="h-3 w-3 text-emerald-400" /> Mobil: {eig.mobile}
                      </a>
                    )}
                  </div>
                  {eig.iban ? (
                    <div className="pt-1 font-mono text-[11px] text-slate-300">
                      <span className="text-slate-500">IBAN: </span>
                      {eig.iban}
                    </div>
                  ) : (
                    !eig.email &&
                    !eig.telefon &&
                    !eig.mobile && (
                      <div className="text-[11px] text-slate-500">
                        Noch keine Kontaktdaten oder IBAN hinterlegt – klicke oben auf ✏️ zum Ergänzen.
                      </div>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Kontakte & Aktivitäten */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Kontakte + Aktive Mieter */}
          <section className="space-y-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Kontakte &amp; Mieter ({data.kontakte.length + data.mieter.filter((m) => isMieterAktiv(m)).length})
              </h3>
              <div className="inline-flex rounded-lg border border-[#262E42] bg-[#0E121B] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'ALLE', label: 'Alle' },
                    { id: 'KONTAKTE', label: `Kontakte (${data.kontakte.length})` },
                    { id: 'MIETER', label: `Mieter (${data.mieter.filter((m) => isMieterAktiv(m)).length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setKontaktFilter(f.id)}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      kontaktFilter === f.id
                        ? 'bg-[#EAB308] text-[#090B10]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              {kontaktFilter !== 'MIETER' &&
                data.kontakte.map((k) => (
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
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditKontakt(k)}
                          title="Kontakt bearbeiten"
                          className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Kontakt „${k.name}“ wirklich löschen?`)) {
                              deleteKontakt(k.kontakt_id);
                            }
                          }}
                          title="Kontakt löschen"
                          className="rounded-lg p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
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

              {kontaktFilter !== 'KONTAKTE' &&
                data.mieter.filter((m) => isMieterAktiv(m)).map((m) => (
                  <div
                    key={m.mieter_id}
                    className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-white">{m.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
                            MIETER
                          </span>
                          <span>{getWohnungLabel(m.wohnung_id, data.wohnungen)}</span>
                          <span>· {m.personen_anzahl} Pers.</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditMieter(m)}
                        title="Mieter bearbeiten"
                        className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {(m.telefon || m.email) && (
                      <div className="mt-2 flex flex-wrap gap-3">
                        {m.telefon && (
                          <a
                            href={`tel:${m.telefon}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                          >
                            <Phone className="h-3 w-3 text-emerald-400" /> {m.telefon}
                          </a>
                        )}
                        {m.email && (
                          <a
                            href={`mailto:${m.email}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                          >
                            <Mail className="h-3 w-3 text-emerald-400" /> {m.email}
                          </a>
                        )}
                      </div>
                    )}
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
                const m = data.mieter.find((x) => x.mieter_id === a.mieter_id);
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
                        {m && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
                            👤 {m.name}
                          </span>
                        )}
                        {k && <span>· {k.name}</span>}
                      </div>
                      {a.notiz && <p className="mt-1 text-[11px] text-slate-500">{a.notiz}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleAktivitaetStatus(a.aktivitaet_id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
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
                      <button
                        type="button"
                        onClick={() => openEditAkt(a)}
                        title="Vorgang bearbeiten"
                        className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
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
          </section>
        </div>
      )}

      {/* Akten- & Vorlagen-Modals */}
      <AkteModal wohnungId={akteTarget} onClose={() => setAkteTarget(null)} />

      {/* Modal: Eigentümer anlegen / bearbeiten */}
      {showEigModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveEig}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {editEigId ? 'Eigentümer bearbeiten' : 'Neuen Eigentümer anlegen'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEigModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Kürzel *</label>
                <input
                  required
                  value={eigKuerzel}
                  onChange={(e) => setEigKuerzel(e.target.value)}
                  placeholder="z.B. ICH, MUTTER"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Name *</label>
                <input
                  required
                  value={eigName}
                  onChange={(e) => setEigName(e.target.value)}
                  placeholder="Vor- und Nachname"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">E-Mail</label>
                <input
                  type="email"
                  value={eigEmail}
                  onChange={(e) => setEigEmail(e.target.value)}
                  placeholder="name@beispiel.de"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Telefon</label>
                <input
                  type="tel"
                  value={eigTelefon}
                  onChange={(e) => setEigTelefon(e.target.value)}
                  placeholder="Festnetz"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Mobil</label>
                <input
                  type="tel"
                  value={eigMobile}
                  onChange={(e) => setEigMobile(e.target.value)}
                  placeholder="Handynummer"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Adresse</label>
                <input
                  value={eigAdresse}
                  onChange={(e) => setEigAdresse(e.target.value)}
                  placeholder="Straße Hausnr., PLZ Ort"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">IBAN</label>
                <input
                  value={eigIban}
                  onChange={(e) => setEigIban(e.target.value)}
                  placeholder="DE00 0000 0000 0000 0000 00"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 font-mono text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowEigModal(false)}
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
      <VorlagenModal
        wohnung={vorlagenTarget}
        mieter={
          vorlagenTarget
            ? data.mieter.find((m) => m.wohnung_id === vorlagenTarget.wohnung_id && isMieterAktiv(m))
            : undefined
        }
        onClose={() => setVorlagenTarget(null)}
      />

      {/* Modal: + Wohnung */}
      {showWhgModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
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
                <label className="mb-1 block text-[11px] text-slate-400">Objekt-Typ</label>
                <select
                  value={whgObjTyp}
                  onChange={(e) => {
                    const v = e.target.value as ObjektTyp;
                    setWhgObjTyp(v);
                    setWhgIcon(v === 'FERIEN' ? '🌴' : v === 'EIGEN' ? '🏡' : '🏢');
                  }}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="MIETE">Vermietung (MIETE)</option>
                  <option value="EIGEN">Eigennutzung (EIGEN)</option>
                  <option value="FERIEN">Ferienwohnung (FERIEN)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Eigentümer</label>
                <select
                  value={whgEigentuemer}
                  onChange={(e) => setWhgEigentuemer(e.target.value as Eigentuemer)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  {(data.eigentuemer || []).map((eig) => (
                    <option key={eig.eigentuemer_id} value={eig.eigentuemer_id}>
                      {eig.kuerzel}
                      {eig.name && eig.name !== eig.kuerzel ? ` · ${eig.name}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Whg-Nr. / Kürzel</label>
                <input
                  value={whgNr}
                  onChange={(e) => setWhgNr(e.target.value)}
                  placeholder="z.B. 006 oder DENIA"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Kaufpreis inkl. NK (€)</label>
                <input
                  value={whgKaufpreis}
                  onChange={(e) => setWhgKaufpreis(e.target.value)}
                  inputMode="decimal"
                  placeholder="optional (Rendite)"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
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
        >
          <form
            onSubmit={(e) => void handleSaveMieter(e)}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {editMieterId ? 'Mieter bearbeiten / Änderung erfassen' : 'Neuen Mieter anlegen'}
              </h3>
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
              {editMieterId && (
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Auszugsdatum (optional · nur bei Auszug)
                  </label>
                  <input
                    type="date"
                    value={mAuszug}
                    onChange={(e) => setMAuszug(e.target.value)}
                    className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  />
                </div>
              )}
            </div>

            {editMieterId ? (
              <div className="space-y-2 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-3">
                <div className="text-[11px] font-semibold text-[#FACC15]">
                  Änderungs-Historie (automatisch bei Änderung von Miete, NK, Personen oder Kontakt)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Gültig ab</label>
                    <input
                      type="date"
                      value={mGueltigAb}
                      onChange={(e) => setMGueltigAb(e.target.value)}
                      className="w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Grund / Notiz (optional)</label>
                    <input
                      value={mChangeNotiz}
                      onChange={(e) => setMChangeNotiz(e.target.value)}
                      placeholder="z.B. Mieterhöhung / Geburt Kind"
                      className="w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                    />
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={mCreateVorgang}
                    onChange={(e) => setMCreateVorgang(e.target.checked)}
                    className="accent-[#EAB308]"
                  />
                  Zusätzlich als Vorgang am Mieter anlegen (z. B. Mieterhöhung)
                </label>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2">
                  <span className="truncate text-[11px] text-slate-300">
                    {mContractFile
                      ? `Mietvertrag: ${mContractFile.name}`
                      : 'Optional: Mietvertrag direkt anhängen'}
                  </span>
                  <UploadPlusMenu
                    buttonLabel="Anhängen"
                    onFileSelected={(f) => setMContractFile(f)}
                    onOpenSettings={onOpenSettings}
                  />
                </div>

                <p className="text-[11px] text-slate-500">
                  Hinweis: Ein bisher aktiver Mieter in derselben Wohnung wird automatisch als historischer
                  Vormieter erhalten.
                </p>
              </>
            )}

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
        >
          <form
            onSubmit={handleSaveAkt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {editAktId ? 'Aktivität / Vorgang bearbeiten' : 'Neue Aktivität / Vorgang'}
              </h3>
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
                  placeholder="z.B. Mieterhöhung / Telefonat HV Schaeffner"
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
                    onChange={(e) => {
                      setAWhgId(e.target.value);
                      setAMieterId('');
                    }}
                    className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  >
                    <option value="HAUS">Gesamthaus (HAUS)</option>
                    <option value="EIGENHEIM">Eigenheim (Privat)</option>
                    {data.wohnungen.map((w) => (
                      <option key={w.wohnung_id} value={w.wohnung_id}>
                        Whg {w.wohnungs_nr} · {w.lage}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Mieter (optional)</label>
                  <select
                    value={aMieterId}
                    onChange={(e) => setAMieterId(e.target.value)}
                    className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  >
                    <option value="">– Kein Mieter –</option>
                    {data.mieter
                      .filter((m) => aWhgId === 'HAUS' || aWhgId === 'EIGENHEIM' || m.wohnung_id === aWhgId)
                      .map((m) => (
                        <option key={m.mieter_id} value={m.mieter_id}>
                          {m.name} {m.auszugsdatum ? '(historisch)' : ''}
                        </option>
                      ))}
                  </select>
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
