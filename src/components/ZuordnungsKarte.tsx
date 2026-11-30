import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Droplets,
  FileText,
  Flame,
  Home,
  Loader2,
  Plus,
  Sparkles,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type {
  DocumentAnalysisResult,
  DokumentTyp,
  ObjektTyp,
  UploadedSourceFile,
  ZaehlerFotoKategorie,
} from '../types/immo';
import { formatEur, isMieterAktiv } from '../utils/format';

interface ZuordnungsKarteProps {
  file: UploadedSourceFile;
  initialAnalysis: DocumentAnalysisResult;
  onConfirm: (finalAnalysis: DocumentAnalysisResult, exchangeZaehlerId?: string) => Promise<void>;
  onCancel: () => void;
}

const DOC_TYPES: Array<{ id: DokumentTyp; label: string }> = [
  { id: 'HV_ABRECHNUNG', label: 'HV-Abrechnung' },
  { id: 'STEUERBELEG', label: 'Steuerbeleg' },
  { id: 'HANDWERKER', label: 'Handwerker' },
  { id: 'MIETVERTRAG', label: 'Mietvertrag' },
  { id: 'STROMZAEHLER', label: 'Zählerstand' },
  { id: 'KORRESPONDENZ', label: 'Korrespondenz' },
  { id: 'SONSTIGES', label: 'Sonstiges' },
];

function isMeterDocTyp(t: DokumentTyp): boolean {
  return t === 'STROMZAEHLER' || t === 'WASSERZAEHLER' || t === 'OELSTAND';
}

function docTypForZaehlerKat(k: ZaehlerFotoKategorie): DokumentTyp {
  if (k === 'WASSER') return 'WASSERZAEHLER';
  if (k === 'OELTANK') return 'OELSTAND';
  return 'STROMZAEHLER';
}

function guessInitialZaehlerKategorie(a: DocumentAnalysisResult): ZaehlerFotoKategorie {
  if (a.typ === 'OELSTAND') return 'OELTANK';
  if (a.typ === 'WASSERZAEHLER') return 'WASSER';
  if (a.zaehler_daten?.kategorie) return a.zaehler_daten.kategorie;
  const txt = `${a.titel} ${a.zusammenfassung} ${a.reason || ''}`.toLowerCase();
  if (/(öl|oel|tank|peilstab|füllstand|fuellstand)/i.test(txt)) return 'OELTANK';
  if (/(wasser|m³|m3)/i.test(txt)) return 'WASSER';
  return 'STROM';
}

function parseOptionalNumber(raw: string): number | undefined {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function ZuordnungsKarte({
  file,
  initialAnalysis,
  onConfirm,
  onCancel,
}: ZuordnungsKarteProps) {
  const { data, addWohnung, addKiRegel } = useImmo();
  const [typ, setTyp] = useState<DokumentTyp>(initialAnalysis.typ);
  const [wohnungId, setWohnungId] = useState<string>(initialAnalysis.wohnung_id || 'HAUS');
  const [mieterId, setMieterId] = useState<string>(initialAnalysis.mieter_id || '');
  const [kontaktId, setKontaktId] = useState<string>(initialAnalysis.kontakt_id || '');
  const [titel, setTitel] = useState<string>(initialAnalysis.titel);
  const [betragStr, setBetragStr] = useState<string>(
    initialAnalysis.betrag !== undefined ? String(initialAnalysis.betrag) : ''
  );
  const [belegdatum, setBelegdatum] = useState<string>(initialAnalysis.belegdatum);
  const [rememberAsRule, setRememberAsRule] = useState(false);
  const [ruleText, setRuleText] = useState('');
  const [saving, setSaving] = useState(false);

  // Zählerdaten (Strom / Wasser / Ölstand 0–170 -> Liter)
  const oelTank = useMemo(
    () => data.eigenheim_zaehler.find((z) => z.kategorie === 'OELTANK'),
    [data.eigenheim_zaehler]
  );
  const oelKapazitaet = oelTank?.kapazitaet_liter || 7000;
  const oelSkalaMax = oelTank?.skala_max_cm || 170;

  const [zaehlerKategorie, setZaehlerKategorie] = useState<ZaehlerFotoKategorie>(() =>
    guessInitialZaehlerKategorie(initialAnalysis)
  );
  const [zaehlerNr, setZaehlerNr] = useState<string>(
    initialAnalysis.zaehler_daten?.zaehlernummer || ''
  );
  const [standHtStr, setStandHtStr] = useState<string>(
    initialAnalysis.zaehler_daten?.stand_ht !== undefined &&
      initialAnalysis.zaehler_daten?.stand_ht !== null
      ? String(initialAnalysis.zaehler_daten.stand_ht)
      : ''
  );
  const [standNtStr, setStandNtStr] = useState<string>(
    initialAnalysis.zaehler_daten?.stand_nt !== undefined &&
      initialAnalysis.zaehler_daten?.stand_nt !== null
      ? String(initialAnalysis.zaehler_daten.stand_nt)
      : ''
  );
  const [standGesamtStr, setStandGesamtStr] = useState<string>(
    initialAnalysis.zaehler_daten?.stand_gesamt !== undefined &&
      initialAnalysis.zaehler_daten?.stand_gesamt !== null
      ? String(initialAnalysis.zaehler_daten.stand_gesamt)
      : ''
  );
  const [skalaWertStr, setSkalaWertStr] = useState<string>(
    initialAnalysis.zaehler_daten?.skala_wert !== undefined &&
      initialAnalysis.zaehler_daten?.skala_wert !== null
      ? String(initialAnalysis.zaehler_daten.skala_wert)
      : ''
  );

  // Schnell-Anlage für ein neues Objekt direkt in der Zuordnungskarte (für jeden Belegtyp!)
  const [showQuickNewObj, setShowQuickNewObj] = useState(false);
  const [newObjNr, setNewObjNr] = useState(() =>
    String(data.wohnungen.length + 1).padStart(3, '0')
  );
  const [newObjLage, setNewObjLage] = useState('');
  const [newObjTyp, setNewObjTyp] = useState<ObjektTyp>('MIETE');
  const [newObjStrasse, setNewObjStrasse] = useState(data.wohnungen[0]?.strasse_hausnr || '');
  const [newObjOwner, setNewObjOwner] = useState<string>(
    data.eigentuemer?.[0]?.eigentuemer_id || 'ICH'
  );

  const handleQuickCreateObjekt = () => {
    if (!newObjLage.trim()) return;
    const created = addWohnung({
      objekt_typ: newObjTyp,
      eigentuemer: newObjOwner,
      strasse_hausnr: newObjStrasse.trim() || 'Carl-Spitzweg-Str. 9a',
      plz_ort: data.wohnungen[0]?.plz_ort || '69190 Walldorf',
      wohnungs_nr: newObjNr.trim() || String(data.wohnungen.length + 1).padStart(3, '0'),
      lage: newObjLage.trim(),
      wohnflaeche_qm: 65,
      baujahr: 1980,
      me_anteil: 100,
      grundsteuer_jahr: 0,
      breitbandkabel_jahr: 0,
    });
    setWohnungId(created.wohnung_id);
    setMieterId('');
    setShowQuickNewObj(false);
    setNewObjLage('');
    setNewObjNr(String(data.wohnungen.length + 2).padStart(3, '0'));
  };

  // 3-Wege-Flow für unbekannte Strom-/Wasserzähler: Erstanlage | Zählertausch | Neue Wohnung
  const [zaehlerMode, setZaehlerMode] = useState<'NEU' | 'TAUSCH' | 'NEUE_WHG'>('NEU');
  const [exchangeId, setExchangeId] = useState<string>(
    data.stromzaehler.find((z) => z.status !== 'AUSGEBAUT')?.zaehler_id || ''
  );
  const [quickWhgNr, setQuickWhgNr] = useState('');
  const [quickWhgLage, setQuickWhgLage] = useState('');
  const [quickWhgStrasse, setQuickWhgStrasse] = useState(
    data.wohnungen[0]?.strasse_hausnr || ''
  );
  const [quickWhgOwner, setQuickWhgOwner] = useState<string>(
    data.eigentuemer?.[0]?.eigentuemer_id || 'ICH'
  );

  const activeMeters = useMemo(
    () => data.stromzaehler.filter((z) => z.status !== 'AUSGEBAUT'),
    [data.stromzaehler]
  );

  const isUnknownMeter = useMemo(() => {
    if (!isMeterDocTyp(typ) || zaehlerKategorie === 'OELTANK') return false;
    const nr = zaehlerNr.replace(/\s+/g, '').toLowerCase();
    if (!nr) return true;
    return !activeMeters.some((z) => z.zaehlernummer.replace(/\s+/g, '').toLowerCase() === nr);
  }, [activeMeters, zaehlerNr, typ, zaehlerKategorie]);

  const filteredMieter = useMemo(() => {
    if (wohnungId === 'HAUS' || wohnungId === 'EIGENHEIM') return [];
    return data.mieter.filter((m) => m.wohnung_id === wohnungId);
  }, [data.mieter, wohnungId]);

  const isImage = file.mimeType.startsWith('image/');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      let targetWhgId = wohnungId;
      let targetExchangeId: string | undefined;

      if (isMeterDocTyp(typ) && isUnknownMeter) {
        if (zaehlerMode === 'NEUE_WHG' && quickWhgLage.trim()) {
          const created = addWohnung({
            eigentuemer: quickWhgOwner,
            strasse_hausnr: quickWhgStrasse.trim() || 'Hauptstr. 1',
            plz_ort: data.wohnungen[0]?.plz_ort || '',
            wohnungs_nr: quickWhgNr.trim() || String(data.wohnungen.length + 1).padStart(3, '0'),
            lage: quickWhgLage.trim(),
            wohnflaeche_qm: 65,
            baujahr: 1995,
            me_anteil: 100,
            grundsteuer_jahr: 0,
            breitbandkabel_jahr: 0,
          });
          targetWhgId = created.wohnung_id;
        } else if (zaehlerMode === 'TAUSCH' && exchangeId) {
          targetExchangeId = exchangeId;
          const oldM = activeMeters.find((z) => z.zaehler_id === exchangeId);
          if (oldM) targetWhgId = oldM.wohnung_id;
        }
      }

      const parsedBetrag = betragStr.trim()
        ? Number(betragStr.replace(',', '.'))
        : undefined;

      if (rememberAsRule) {
        const autoRule =
          ruleText.trim() ||
          `Belege wie „${titel.trim() || file.name}“ immer als ${typ} dem Objekt ${targetWhgId} zuordnen.`;
        addKiRegel(autoRule);
      }

      const parsedSkala = parseOptionalNumber(skalaWertStr);
      const parsedGesamt = parseOptionalNumber(standGesamtStr);
      const computedOelLiter =
        zaehlerKategorie === 'OELTANK'
          ? parsedGesamt !== undefined
            ? Math.round(parsedGesamt)
            : parsedSkala !== undefined
              ? Math.round((Math.max(0, Math.min(oelSkalaMax, parsedSkala)) / oelSkalaMax) * oelKapazitaet)
              : undefined
          : parsedGesamt;

      const effectiveTyp: DokumentTyp = isMeterDocTyp(typ)
        ? docTypForZaehlerKat(zaehlerKategorie)
        : typ;

      const updatedZaehlerDaten =
        isMeterDocTyp(effectiveTyp)
          ? {
              ...initialAnalysis.zaehler_daten,
              kategorie: zaehlerKategorie,
              zaehlernummer: zaehlerNr.trim() || undefined,
              einheit: (zaehlerKategorie === 'OELTANK'
                ? 'L'
                : zaehlerKategorie === 'WASSER'
                  ? 'm³'
                  : 'kWh') as 'kWh' | 'm³' | 'L',
              typ:
                zaehlerKategorie === 'WASSER'
                  ? ('WASSERZAEHLER' as const)
                  : parseOptionalNumber(standHtStr) !== undefined ||
                      parseOptionalNumber(standNtStr) !== undefined
                    ? ('DIGITAL_HT_NT' as const)
                    : ('DREHSTROM_ANALOG' as const),
              stand_ht: zaehlerKategorie === 'STROM' ? parseOptionalNumber(standHtStr) : undefined,
              stand_nt: zaehlerKategorie === 'STROM' ? parseOptionalNumber(standNtStr) : undefined,
              stand_gesamt: computedOelLiter,
              skala_wert: zaehlerKategorie === 'OELTANK' ? parsedSkala : undefined,
            }
          : initialAnalysis.zaehler_daten;

      await onConfirm(
        {
          ...initialAnalysis,
          typ: effectiveTyp,
          wohnung_id: targetWhgId,
          mieter_id: targetWhgId === 'HAUS' || targetWhgId === 'EIGENHEIM' ? undefined : mieterId || undefined,
          kontakt_id: kontaktId || undefined,
          titel: titel.trim() || file.name,
          betrag: Number.isFinite(parsedBetrag) ? parsedBetrag : undefined,
          belegdatum,
          zaehler_daten: updatedZaehlerDaten,
          needsConfirmation: false,
        },
        targetExchangeId
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-2xl border border-[#EAB308]/60 bg-[#141925] p-4 shadow-xl shadow-black/40"
    >
      {/* Header */}
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EAB308]/15 text-[#FACC15]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-white">Zuordnung bestätigen</h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EAB308]/15 px-2 py-0.5 text-[10px] font-medium text-[#FACC15]">
                <AlertTriangle className="h-3 w-3" /> Rückfrage
              </span>
            </div>
            {initialAnalysis.reason && (
              <p className="text-xs text-slate-400">{initialAnalysis.reason}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Vorschau + Kerndaten */}
      <div className="mb-4 grid gap-3 sm:grid-cols-[120px_1fr]">
        <div className="flex h-28 items-center justify-center overflow-hidden rounded-xl border border-[#262E42] bg-[#090B10]">
          {isImage ? (
            <img src={file.dataUrl} alt={file.name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex flex-col items-center gap-1 px-2 text-center">
              <FileText className="h-7 w-7 text-[#EAB308]" />
              <span className="line-clamp-2 text-[10px] text-slate-400">{file.name}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Titel / Betreff</label>
            <input
              type="text"
              value={titel}
              onChange={(e) => setTitel(e.target.value)}
              className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Betrag (€)</label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="z.B. 185,50"
              value={betragStr}
              onChange={(e) => setBetragStr(e.target.value)}
              className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Belegdatum</label>
            <input
              type="date"
              value={belegdatum}
              onChange={(e) => setBelegdatum(e.target.value)}
              className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* 1-Klick Belegtyp */}
      <div className="mb-3">
        <div className="mb-1.5 text-[11px] font-medium text-slate-400">1. Belegtyp</div>
        <div className="flex flex-wrap gap-1.5">
          {DOC_TYPES.map((t) => {
            const isSelected =
              t.id === 'STROMZAEHLER' ? isMeterDocTyp(typ) : typ === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  setTyp(t.id === 'STROMZAEHLER' ? docTypForZaehlerKat(zaehlerKategorie) : t.id)
                }
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  isSelected
                    ? 'bg-[#EAB308] text-[#090B10]'
                    : 'border border-[#262E42] bg-[#0E121B] text-slate-300 hover:border-[#EAB308]/50'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1-Klick Zuordnung: HAUS, EIGENHEIM oder Wohnung */}
      <div className="mb-3">
        <div className="mb-1.5 text-[11px] font-medium text-slate-400">
          2. Objektzuordnung (Gesamthaus, Eigenheim oder Wohnung)
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setWohnungId('HAUS');
              setMieterId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              wohnungId === 'HAUS'
                ? 'bg-[#EAB308] text-[#090B10]'
                : 'border border-[#262E42] bg-[#0E121B] text-slate-300 hover:border-[#EAB308]/50'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Gesamthaus (HAUS)
          </button>
          <button
            type="button"
            onClick={() => {
              setWohnungId('EIGENHEIM');
              setMieterId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              wohnungId === 'EIGENHEIM'
                ? 'bg-emerald-400 text-[#090B10]'
                : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            Eigenheim (Privat)
          </button>
          {data.wohnungen.map((w) => (
            <button
              key={w.wohnung_id}
              type="button"
              onClick={() => {
                setWohnungId(w.wohnung_id);
                const active = data.mieter.find((m) => m.wohnung_id === w.wohnung_id && isMieterAktiv(m));
                setMieterId(active?.mieter_id || '');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                wohnungId === w.wohnung_id
                  ? 'bg-[#EAB308] text-[#090B10]'
                  : 'border border-[#262E42] bg-[#0E121B] text-slate-300 hover:border-[#EAB308]/50'
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              Whg {w.wohnungs_nr} · {w.lage}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowQuickNewObj((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              showQuickNewObj
                ? 'border border-[#EAB308] bg-[#EAB308]/20 text-[#FACC15]'
                : 'border border-dashed border-[#EAB308]/50 bg-[#0E121B] text-[#FACC15] hover:bg-[#EAB308]/10'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Neues Objekt
          </button>
        </div>

        {/* Inline Schnell-Anlage eines neuen Objekts */}
        {showQuickNewObj && (
          <div className="mt-2.5 space-y-2 rounded-xl border border-[#EAB308]/40 bg-[#0E121B] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#FACC15]">Neues Objekt direkt anlegen</span>
              <button
                type="button"
                onClick={() => setShowQuickNewObj(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={newObjNr}
                onChange={(e) => setNewObjNr(e.target.value)}
                placeholder="Nr. (z.B. 001)"
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
              />
              <input
                value={newObjLage}
                onChange={(e) => setNewObjLage(e.target.value)}
                placeholder="Bezeichnung / Lage (z.B. EG links)*"
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
              />
              <input
                value={newObjStrasse}
                onChange={(e) => setNewObjStrasse(e.target.value)}
                placeholder="Straße / Hausnr."
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newObjTyp}
                  onChange={(e) => setNewObjTyp(e.target.value as ObjektTyp)}
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1.5 text-xs text-white"
                >
                  <option value="MIETE">Mietobjekt</option>
                  <option value="EIGEN">Eigenheim</option>
                  <option value="FERIEN">Ferienwhg</option>
                </select>
                <select
                  value={newObjOwner}
                  onChange={(e) => setNewObjOwner(e.target.value)}
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1.5 text-xs text-white"
                >
                  {(data.eigentuemer || []).map((eig) => (
                    <option key={eig.eigentuemer_id} value={eig.eigentuemer_id}>
                      {eig.kuerzel}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!newObjLage.trim()}
                onClick={handleQuickCreateObjekt}
                className="inline-flex items-center gap-1 rounded-lg bg-[#EAB308] px-3 py-1.5 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15] disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Anlegen &amp; auswählen
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3-Wege Zähler-Aktion bei unbekanntem Stromzähler */}
      {isUnknownMeter && wohnungId !== 'EIGENHEIM' && (
        <div className="mb-3 space-y-2.5 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-3 text-xs">
          <div className="font-semibold text-[#FACC15]">
            Unbekannter Zähler erkannt – wie soll verbucht werden?
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setZaehlerMode('NEU')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                zaehlerMode === 'NEU'
                  ? 'bg-[#EAB308] text-[#090B10]'
                  : 'border border-[#262E42] bg-[#141925] text-slate-300'
              }`}
            >
              Erstanlage an gewähltem Objekt
            </button>
            {activeMeters.length > 0 && (
              <button
                type="button"
                onClick={() => setZaehlerMode('TAUSCH')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  zaehlerMode === 'TAUSCH'
                    ? 'bg-[#EAB308] text-[#090B10]'
                    : 'border border-[#262E42] bg-[#141925] text-slate-300'
                }`}
              >
                Zählertausch (alten Zähler ersetzen)
              </button>
            )}
            <button
              type="button"
              onClick={() => setZaehlerMode('NEUE_WHG')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                zaehlerMode === 'NEUE_WHG'
                  ? 'bg-[#EAB308] text-[#090B10]'
                  : 'border border-[#262E42] bg-[#141925] text-slate-300'
              }`}
            >
              + Neue Wohnung anlegen
            </button>
          </div>

          {zaehlerMode === 'TAUSCH' && activeMeters.length > 0 && (
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Welcher Zähler wird ausgebaut &amp; archiviert?
              </label>
              <select
                value={exchangeId}
                onChange={(e) => setExchangeId(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs text-white"
              >
                {activeMeters.map((m) => (
                  <option key={m.zaehler_id} value={m.zaehler_id}>
                    {m.zaehlernummer} ({m.wohnung_id})
                  </option>
                ))}
              </select>
            </div>
          )}

          {zaehlerMode === 'NEUE_WHG' && (
            <div className="grid grid-cols-2 gap-2">
              <input
                value={quickWhgNr}
                onChange={(e) => setQuickWhgNr(e.target.value)}
                placeholder="Whg-Nr (z.B. 006)"
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
              />
              <input
                required
                value={quickWhgLage}
                onChange={(e) => setQuickWhgLage(e.target.value)}
                placeholder="Lage (z.B. EG rechts)"
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
              />
              <input
                value={quickWhgStrasse}
                onChange={(e) => setQuickWhgStrasse(e.target.value)}
                placeholder="Straße / Hausnr."
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={quickWhgOwner}
                onChange={(e) => setQuickWhgOwner(e.target.value)}
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
              >
                {(data.eigentuemer || []).map((eig) => (
                  <option key={eig.eigentuemer_id} value={eig.eigentuemer_id}>
                    Eigentümer: {eig.kuerzel}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Optional: Mieter & Kontakt */}
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-400">
            <User className="h-3 w-3" /> Mieter (optional)
          </label>
          <select
            disabled={wohnungId === 'HAUS'}
            value={mieterId}
            onChange={(e) => setMieterId(e.target.value)}
            className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none disabled:opacity-40"
          >
            <option value="">{wohnungId === 'HAUS' ? 'Kein Mieter (Gesamthaus)' : '– Kein Mieter –'}</option>
            {filteredMieter.map((m) => (
              <option key={m.mieter_id} value={m.mieter_id}>
                {m.name} {m.auszugsdatum ? '(historisch)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-400">
            <Users className="h-3 w-3" /> Kontakt / HV / Handwerker (optional)
          </label>
          <select
            value={kontaktId}
            onChange={(e) => setKontaktId(e.target.value)}
            className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
          >
            <option value="">– Kein Kontakt –</option>
            {data.kontakte.map((k) => (
              <option key={k.kontakt_id} value={k.kontakt_id}>
                {k.name} ({k.kategorie})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Extrahierte Zusatzinfos (NK / Zähler) */}
      {initialAnalysis.nk_daten?.positionen && initialAnalysis.nk_daten.positionen.length > 0 && (
        <div className="mb-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-2.5 text-xs">
          <div className="font-medium text-[#FACC15]">
            KI-OCR: {initialAnalysis.nk_daten.positionen.length} HV-Positionen erkannt
            {initialAnalysis.nk_daten.wasser_m3
              ? ` · Wasser: ${initialAnalysis.nk_daten.wasser_m3} m³ (${formatEur(
                  initialAnalysis.nk_daten.wasser_betrag
                )})`
              : ''}
          </div>
        </div>
      )}

      {/* Editierbare Zählerdaten (Strom kWh / Wasser m³ / Ölstand 0–170 → Liter) */}
      {isMeterDocTyp(typ) && (
        <div className="mb-3 space-y-2.5 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#FACC15]">Zähler- &amp; Füllstandsdaten</span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setZaehlerKategorie('STROM');
                  setTyp('STROMZAEHLER');
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                  zaehlerKategorie === 'STROM'
                    ? 'bg-[#EAB308] text-[#090B10]'
                    : 'border border-[#262E42] bg-[#141925] text-slate-300'
                }`}
              >
                <Zap className="h-3 w-3" /> Strom (kWh)
              </button>
              <button
                type="button"
                onClick={() => {
                  setZaehlerKategorie('WASSER');
                  setTyp('WASSERZAEHLER');
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                  zaehlerKategorie === 'WASSER'
                    ? 'bg-sky-400 text-[#090B10]'
                    : 'border border-[#262E42] bg-[#141925] text-slate-300'
                }`}
              >
                <Droplets className="h-3 w-3" /> Wasser (m³)
              </button>
              <button
                type="button"
                onClick={() => {
                  setZaehlerKategorie('OELTANK');
                  setTyp('OELSTAND');
                  if (wohnungId === 'HAUS') setWohnungId('EIGENHEIM');
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                  zaehlerKategorie === 'OELTANK'
                    ? 'bg-amber-400 text-[#090B10]'
                    : 'border border-[#262E42] bg-[#141925] text-slate-300'
                }`}
              >
                <Flame className="h-3 w-3" /> Ölstand (0–{oelSkalaMax} → L)
              </button>
            </div>
          </div>

          {zaehlerKategorie === 'STROM' && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-[10px] text-slate-400">Zählernummer</label>
                <input
                  value={zaehlerNr}
                  onChange={(e) => setZaehlerNr(e.target.value)}
                  placeholder="z.B. 1EMH..."
                  className="w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">HT (kWh)</label>
                <input
                  inputMode="decimal"
                  value={standHtStr}
                  onChange={(e) => setStandHtStr(e.target.value)}
                  placeholder="OBIS 1.8.1"
                  className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">NT (kWh)</label>
                <input
                  inputMode="decimal"
                  value={standNtStr}
                  onChange={(e) => setStandNtStr(e.target.value)}
                  placeholder="OBIS 1.8.2"
                  className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">Gesamt (kWh)</label>
                <input
                  inputMode="decimal"
                  value={standGesamtStr}
                  onChange={(e) => setStandGesamtStr(e.target.value)}
                  placeholder="Analog"
                  className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
          )}

          {zaehlerKategorie === 'WASSER' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">Zählernummer</label>
                <input
                  value={zaehlerNr}
                  onChange={(e) => setZaehlerNr(e.target.value)}
                  placeholder="z.B. CH-MI001-17075"
                  className="w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-400">Zählerstand (m³)</label>
                <input
                  inputMode="decimal"
                  value={standGesamtStr}
                  onChange={(e) => setStandGesamtStr(e.target.value)}
                  placeholder="z.B. 433,2"
                  className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
          )}

          {zaehlerKategorie === 'OELTANK' && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Skalenwert (0 – {oelSkalaMax})
                  </label>
                  <input
                    inputMode="decimal"
                    value={skalaWertStr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSkalaWertStr(val);
                      const num = parseOptionalNumber(val);
                      if (num !== undefined) {
                        const clamped = Math.max(0, Math.min(oelSkalaMax, num));
                        setStandGesamtStr(String(Math.round((clamped / oelSkalaMax) * oelKapazitaet)));
                      }
                    }}
                    placeholder={`0 bis ${oelSkalaMax}`}
                    className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Umgerechnet in Liter (Tank {oelKapazitaet.toLocaleString('de-DE')} L)
                  </label>
                  <input
                    inputMode="decimal"
                    value={standGesamtStr}
                    onChange={(e) => setStandGesamtStr(e.target.value)}
                    placeholder="z.B. 3500"
                    className="tabular-nums w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              {(() => {
                const s = parseOptionalNumber(skalaWertStr);
                const l = parseOptionalNumber(standGesamtStr);
                if (s === undefined && l === undefined) return null;
                const liters =
                  l !== undefined
                    ? Math.round(l)
                    : Math.round((Math.max(0, Math.min(oelSkalaMax, s || 0)) / oelSkalaMax) * oelKapazitaet);
                const pct = Math.min(100, Math.max(0, Math.round((liters / oelKapazitaet) * 100)));
                return (
                  <div className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    🛢️ Füllstand: <strong>{liters.toLocaleString('de-DE')} L</strong> ({pct} % von{' '}
                    {oelKapazitaet.toLocaleString('de-DE')} L)
                    {s !== undefined ? ` · Skala ${s} / ${oelSkalaMax}` : ''}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Selbstlernende KI: Als Regel merken */}
      <div className="mb-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-2.5 text-xs">
        <label className="flex cursor-pointer items-center gap-2 text-slate-200">
          <input
            type="checkbox"
            checked={rememberAsRule}
            onChange={(e) => setRememberAsRule(e.target.checked)}
            className="accent-[#EAB308]"
          />
          <span>Als Regel für künftige Belege merken (KI_Regeln)</span>
        </label>
        {rememberAsRule && (
          <input
            type="text"
            value={ruleText}
            onChange={(e) => setRuleText(e.target.value)}
            placeholder={`z.B. Belege wie „${titel}“ immer als ${typ} für ${wohnungId} buchen`}
            className="mt-2 w-full rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] text-white focus:border-[#EAB308] focus:outline-none"
          />
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-[#262E42] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-[#262E42]"
        >
          Abbrechen
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAB308] px-4 py-2 text-xs font-semibold text-[#090B10] transition hover:bg-[#FACC15] disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          Verbindlich verbuchen
        </button>
      </div>
    </form>
  );
}
