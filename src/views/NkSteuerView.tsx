import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Droplets,
  ExternalLink,
  FileCheck2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Printer,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { NkPrintLetter } from '../components/NkPrintLetter';
import { UploadPlusMenu } from '../components/UploadPlusMenu';
import { analyzeUploadedDocument } from '../services/geminiService';
import { useImmo } from '../store/useImmoStore';
import type { Eigentuemer, NkAbrechnung, NkPosition, UploadedSourceFile } from '../types/immo';
import {
  calcMieteinnahmenFuerJahr,
  calcVorauszahlungenFuerJahr,
  daysBetweenInclusive,
  daysInYear,
  downloadCsv,
  formatDateDe,
  formatEur,
  generateId,
  getEigentuemerLabel,
  getPersonenInfoFuerJahr,
  getWohnungLabel,
  getZeitraumInJahr,
  todayIso,
} from '../utils/format';
import { generateNkPdf } from '../utils/pdfGenerator';

interface NkSteuerViewProps {
  onOpenSettings: () => void;
}

export function NkSteuerView({ onOpenSettings }: NkSteuerViewProps) {
  const {
    data,
    settings,
    upsertNkAbrechnung,
    finalizeNkAbrechnung,
    addSteuerBeleg,
    updateSteuerBeleg,
    deleteSteuerBeleg,
    bookAnalyzedDocument,
    showToast,
  } = useImmo();
  const [subTab, setSubTab] = useState<'NK' | 'STEUER' | 'RENDITE'>('NK');
  const [finalizing, setFinalizing] = useState(false);
  const [editSteuerId, setEditSteuerId] = useState<string | null>(null);

  // Strikt nur MIETE-Objekte für NK, Anlage V & Rendite
  const mietWohnungen = useMemo(
    () => data.wohnungen.filter((w) => (w.objekt_typ || 'MIETE') === 'MIETE'),
    [data.wohnungen]
  );

  // --- NK State ---
  const [nkJahr, setNkJahr] = useState<number>(2025);
  const [selectedWhgId, setSelectedWhgId] = useState<string>(mietWohnungen[0]?.wohnung_id || '');
  const [selectedMieterId, setSelectedMieterId] = useState<string>('');
  const [draft, setDraft] = useState<NkAbrechnung | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);

  // Neue NK-Position
  const [newPosName, setNewPosName] = useState('');
  const [newPosBetrag, setNewPosBetrag] = useState('');
  const [newPosUmlage, setNewPosUmlage] = useState(true);

  // --- Steuer State ---
  const [steuerJahr, setSteuerJahr] = useState<number>(2025);
  const [steuerOwner, setSteuerOwner] = useState<'ALLE' | Eigentuemer>('ALLE');
  const [showSteuerModal, setShowSteuerModal] = useState(false);
  const [stBez, setStBez] = useState('');
  const [stKat, setStKat] = useState('Erhaltungsaufwand');
  const [stBetrag, setStBetrag] = useState('');
  const [stDatum, setStDatum] = useState(todayIso());
  const [stWhgId, setStWhgId] = useState('HAUS');
  const [stOwner, setStOwner] = useState<Eigentuemer>('ICH');
  const [stAbzug, setStAbzug] = useState(true);

  const whgMieter = useMemo(
    () => data.mieter.filter((m) => m.wohnung_id === selectedWhgId),
    [data.mieter, selectedWhgId]
  );

  useEffect(() => {
    if (!selectedWhgId && data.wohnungen[0]) {
      setSelectedWhgId(data.wohnungen[0].wohnung_id);
      return;
    }
    const existingForWhg = data.nk_abrechnungen.find(
      (n) => n.wohnung_id === selectedWhgId && n.jahr === nkJahr
    );
    if (existingForWhg) {
      setSelectedMieterId(existingForWhg.mieter_id);
      setDraft(existingForWhg);
      return;
    }
    const m =
      whgMieter.find((x) => getZeitraumInJahr(x, nkJahr).tage > 0) || whgMieter[0];
    if (m) {
      setSelectedMieterId(m.mieter_id);
      const zr = getZeitraumInJahr(m, nkJahr);
      const whg = data.wohnungen.find((w) => w.wohnung_id === selectedWhgId);
      setDraft({
        nk_id: generateId('NK'),
        jahr: nkJahr,
        wohnung_id: selectedWhgId,
        mieter_id: m.mieter_id,
        zeitraum_von: zr.von,
        zeitraum_bis: zr.bis,
        wasser_m3: 0,
        wasser_betrag: 0,
        positionen: whg?.grundsteuer_jahr
          ? [
              {
                id: 'pos-grst',
                bezeichnung: `Grundsteuer (Whg ${whg.wohnungs_nr})`,
                betrag: whg.grundsteuer_jahr,
                umlagefaehig: true,
                betrkv_kategorie: '§2 Nr. 1 Öffentliche Lasten',
              },
            ]
          : [],
        vorauszahlungen_gesamt: calcVorauszahlungenFuerJahr(m, nkJahr),
        status: 'ENTWURF',
        erstellt_am: todayIso(),
      });
    } else {
      setSelectedMieterId('');
      setDraft(null);
    }
  }, [selectedWhgId, nkJahr, data.nk_abrechnungen, data.wohnungen, whgMieter]);

  const handleSelectMieter = (mieterId: string) => {
    setSelectedMieterId(mieterId);
    const existing = data.nk_abrechnungen.find(
      (n) => n.wohnung_id === selectedWhgId && n.jahr === nkJahr && n.mieter_id === mieterId
    );
    if (existing) {
      setDraft(existing);
      return;
    }
    const m = data.mieter.find((x) => x.mieter_id === mieterId);
    if (!m) return;
    const zr = getZeitraumInJahr(m, nkJahr);
    setDraft((prev) => ({
      nk_id: generateId('NK'),
      jahr: nkJahr,
      wohnung_id: selectedWhgId,
      mieter_id: m.mieter_id,
      zeitraum_von: zr.von,
      zeitraum_bis: zr.bis,
      wasser_m3: prev?.wasser_m3 ?? 0,
      wasser_betrag: prev?.wasser_betrag ?? 0,
      positionen: prev?.positionen ?? [],
      vorauszahlungen_gesamt: calcVorauszahlungenFuerJahr(m, nkJahr),
      vorjahr_umlagefaehig_gesamt: prev?.vorjahr_umlagefaehig_gesamt,
      status: 'ENTWURF',
      erstellt_am: todayIso(),
    }));
  };

  const handleHvOcrUpload = async (file: UploadedSourceFile) => {
    if (!draft) return;
    setOcrLoading(true);
    try {
      const analysis = await analyzeUploadedDocument(file, data, settings, 'HV_ABRECHNUNG');
      const doc = await bookAnalyzedDocument({
        file,
        analysis: {
          ...analysis,
          typ: 'HV_ABRECHNUNG',
          wohnung_id: selectedWhgId,
          mieter_id: selectedMieterId || undefined,
        },
        createLinkedRecords: false,
      });

      if (analysis.nk_daten?.positionen && analysis.nk_daten.positionen.length > 0) {
        const extracted: NkPosition[] = analysis.nk_daten.positionen.map((p, idx) => ({
          id: `ocr-${Date.now()}-${idx}`,
          bezeichnung: p.bezeichnung,
          betrag: p.betrag,
          umlagefaehig: p.umlagefaehig,
          betrkv_kategorie: p.betrkv_kategorie,
        }));
        setDraft((prev) =>
          prev
            ? {
                ...prev,
                wasser_m3: analysis.nk_daten?.wasser_m3 ?? prev.wasser_m3,
                wasser_betrag: analysis.nk_daten?.wasser_betrag ?? prev.wasser_betrag,
                positionen: extracted,
                dokument_id: doc.dokument_id,
              }
            : prev
        );
        showToast(`${extracted.length} HV-Positionen per KI-OCR übernommen`, 'emerald');
      } else {
        setDraft((prev) => (prev ? { ...prev, dokument_id: doc.dokument_id } : prev));
        showToast(
          settings.geminiApiKey
            ? 'HV-Beleg archiviert – Positionen bitte ergänzen'
            : 'HV-Beleg archiviert (für automatisches OCR Gemini API Key hinterlegen)',
          'gold'
        );
      }
    } finally {
      setOcrLoading(false);
    }
  };

  const selectedWhg = data.wohnungen.find((w) => w.wohnung_id === selectedWhgId);
  const selectedMieter = data.mieter.find((m) => m.mieter_id === selectedMieterId);

  const nkCalc = useMemo(() => {
    if (!draft) return null;
    const tageJahr = daysInYear(draft.jahr);
    const tageMieter = daysBetweenInclusive(draft.zeitraum_von, draft.zeitraum_bis);
    const faktor = tageJahr > 0 ? Math.min(1, tageMieter / tageJahr) : 1;

    const umlageList = draft.positionen.filter((p) => p.umlagefaehig);
    const nichtUmlageList = draft.positionen.filter((p) => !p.umlagefaehig);

    const umlageJahr = umlageList.reduce((s, p) => s + p.betrag, 0) + draft.wasser_betrag;
    const umlageAnteilig = Math.round(umlageJahr * faktor * 100) / 100;
    const nichtUmlageGesamt = Math.round(nichtUmlageList.reduce((s, p) => s + p.betrag, 0) * 100) / 100;

    const saldo = Math.round((draft.vorauszahlungen_gesamt - umlageAnteilig) * 100) / 100;
    const vorjahrSum =
      draft.vorjahr_umlagefaehig_gesamt ??
      (umlageList.some((p) => p.vorjahr_betrag !== undefined)
        ? umlageList.reduce((s, p) => s + (p.vorjahr_betrag || 0), 0) +
          (draft.wasser_vorjahr_betrag || 0)
        : undefined);
    const yoyDiff = vorjahrSum !== undefined ? Math.round((umlageJahr - vorjahrSum) * 100) / 100 : undefined;
    const yoyPct =
      vorjahrSum && vorjahrSum > 0 && yoyDiff !== undefined
        ? Math.round((yoyDiff / vorjahrSum) * 1000) / 10
        : undefined;

    return {
      tageJahr,
      tageMieter,
      faktor,
      umlageList,
      nichtUmlageList,
      umlageJahr,
      umlageAnteilig,
      nichtUmlageGesamt,
      saldo,
      vorjahrSum,
      yoyDiff,
      yoyPct,
    };
  }, [draft]);

  const steuerSummary = useMemo(() => {
    const relevantWhgs = mietWohnungen.filter(
      (w) => steuerOwner === 'ALLE' || w.eigentuemer === steuerOwner
    );
    const whgIds = new Set(relevantWhgs.map((w) => w.wohnung_id));

    let einnahmenKalt = 0;
    let einnahmenNk = 0;
    data.mieter.forEach((m) => {
      if (!whgIds.has(m.wohnung_id)) return;
      const r = calcMieteinnahmenFuerJahr(m, steuerJahr);
      einnahmenKalt += r.kalt;
      einnahmenNk += r.nk;
    });
    const einnahmenGesamt = Math.round((einnahmenKalt + einnahmenNk) * 100) / 100;

    const grundsteuerSum = relevantWhgs.reduce((s, w) => s + w.grundsteuer_jahr, 0);

    const belege = data.steuer_belege.filter(
      (b) =>
        b.steuerjahr === steuerJahr &&
        (steuerOwner === 'ALLE' || b.eigentuemer === steuerOwner)
    );

    const werbungskostenBelege = belege
      .filter((b) => b.abzugsfaehig)
      .reduce((s, b) => s + b.betrag, 0);
    const nichtAbzugsfaehig = belege
      .filter((b) => !b.abzugsfaehig)
      .reduce((s, b) => s + b.betrag, 0);

    const werbungskostenGesamt = Math.round((werbungskostenBelege + grundsteuerSum) * 100) / 100;
    const ueberschuss = Math.round((einnahmenGesamt - werbungskostenGesamt) * 100) / 100;

    return {
      belege,
      einnahmenKalt: Math.round(einnahmenKalt * 100) / 100,
      einnahmenNk: Math.round(einnahmenNk * 100) / 100,
      einnahmenGesamt,
      grundsteuerSum: Math.round(grundsteuerSum * 100) / 100,
      werbungskostenGesamt,
      nichtAbzugsfaehig: Math.round(nichtAbzugsfaehig * 100) / 100,
      ueberschuss,
    };
  }, [data.mieter, data.steuer_belege, mietWohnungen, steuerJahr, steuerOwner]);

  // --- EÜR & Rendite pro Mietwohnung ---
  const renditeRows = useMemo(() => {
    const whgs = mietWohnungen.filter(
      (w) => steuerOwner === 'ALLE' || w.eigentuemer === steuerOwner
    );
    return whgs.map((w) => {
      const unitMieter = data.mieter.filter((m) => m.wohnung_id === w.wohnung_id);
      let kaltJahr = 0;
      let nkJahrSum = 0;
      unitMieter.forEach((m) => {
        const r = calcMieteinnahmenFuerJahr(m, steuerJahr);
        kaltJahr += r.kalt;
        nkJahrSum += r.nk;
      });
      const einnahmen = Math.round((kaltJahr + nkJahrSum) * 100) / 100;

      // Nicht umlagefähige Eigentümerkosten aus NK + Steuerbelege der Wohnung
      const nkRec = data.nk_abrechnungen.find(
        (n) => n.wohnung_id === w.wohnung_id && n.jahr === steuerJahr
      );
      const nichtUmlage = nkRec
        ? nkRec.positionen.filter((p) => !p.umlagefaehig).reduce((s, p) => s + p.betrag, 0)
        : 0;
      const belegAusgaben = data.steuer_belege
        .filter((b) => b.steuerjahr === steuerJahr && b.wohnung_id === w.wohnung_id && b.abzugsfaehig)
        .reduce((s, b) => s + b.betrag, 0);
      const ausgaben = Math.round((w.grundsteuer_jahr + nichtUmlage + belegAusgaben) * 100) / 100;
      const cashflow = Math.round((kaltJahr - ausgaben) * 100) / 100;

      const kaufpreis = w.kaufpreis_inkl_nk || 0;
      const bruttoRendite = kaufpreis > 0 ? Math.round((kaltJahr / kaufpreis) * 1000) / 10 : null;
      const nettoRendite = kaufpreis > 0 ? Math.round((cashflow / kaufpreis) * 1000) / 10 : null;

      return {
        wohnung: w,
        kaltJahr: Math.round(kaltJahr * 100) / 100,
        einnahmen,
        ausgaben,
        cashflow,
        kaufpreis,
        bruttoRendite,
        nettoRendite,
      };
    });
  }, [data.mieter, data.nk_abrechnungen, data.steuer_belege, mietWohnungen, steuerJahr, steuerOwner]);

  const handleExportRenditeCsv = () => {
    const headers = [
      'Jahr',
      'Eigentuemer',
      'Wohnung',
      'Kaltmiete_EUR',
      'Ausgaben_EUR',
      'Cashflow_EUR',
      'Kaufpreis_EUR',
      'Bruttorendite_Pct',
      'Nettorendite_Pct',
    ];
    const rows = renditeRows.map((r) => [
      steuerJahr,
      r.wohnung.eigentuemer,
      `Whg ${r.wohnung.wohnungs_nr} (${r.wohnung.lage})`,
      r.kaltJahr.toFixed(2).replace('.', ','),
      r.ausgaben.toFixed(2).replace('.', ','),
      r.cashflow.toFixed(2).replace('.', ','),
      r.kaufpreis.toFixed(2).replace('.', ','),
      r.bruttoRendite !== null ? r.bruttoRendite.toFixed(1).replace('.', ',') : '',
      r.nettoRendite !== null ? r.nettoRendite.toFixed(1).replace('.', ',') : '',
    ]);
    downloadCsv(`ImmoPilot_EUER_Rendite_${steuerJahr}_${steuerOwner}.csv`, headers, rows);
    showToast('EÜR & Rendite CSV exportiert', 'emerald');
  };

  const handleFinalizeNkPdf = async () => {
    if (!draft || !selectedWhg || !selectedMieter) return;
    setFinalizing(true);
    try {
      const pdf = generateNkPdf(draft, selectedWhg, selectedMieter, settings);
      await finalizeNkAbrechnung(draft, pdf.base64, pdf.dataUrl, pdf.fileName);
      // Auch direkt zum Download anbieten
      const a = document.createElement('a');
      a.href = pdf.dataUrl;
      a.download = pdf.fileName;
      a.click();
    } finally {
      setFinalizing(false);
    }
  };

  const handleExportAnlageVCsv = () => {
    const headers = [
      'Steuerjahr',
      'Eigentuemer',
      'Objekt',
      'Datum',
      'Kategorie',
      'Bezeichnung',
      'Betrag_EUR',
      'Abzugsfaehig',
      'Notiz',
    ];
    const rows = steuerSummary.belege.map((b) => [
      b.steuerjahr,
      b.eigentuemer,
      b.wohnung_id,
      b.datum,
      b.kategorie,
      b.bezeichnung,
      b.betrag.toFixed(2).replace('.', ','),
      b.abzugsfaehig ? 'JA' : 'NEIN (Rücklage)',
      b.notiz || '',
    ]);
    rows.unshift([
      steuerJahr,
      steuerOwner,
      'ALLE',
      `${steuerJahr}-12-31`,
      'Mieteinnahmen (Kalt + NK)',
      `Kalt ${steuerSummary.einnahmenKalt.toFixed(2)} € + NK ${steuerSummary.einnahmenNk.toFixed(2)} €`,
      steuerSummary.einnahmenGesamt.toFixed(2).replace('.', ','),
      'EINNAHME',
      '',
    ]);
    rows.push([
      steuerJahr,
      steuerOwner,
      'ALLE',
      `${steuerJahr}-12-31`,
      'Grundsteuer (Bestand)',
      'Summe Grundsteuer relevanter Wohnungen',
      steuerSummary.grundsteuerSum.toFixed(2).replace('.', ','),
      'JA',
      '',
    ]);
    downloadCsv(`ImmoPilot_AnlageV_${steuerJahr}_${steuerOwner}.csv`, headers, rows);
    showToast('Anlage V CSV exportiert', 'emerald');
  };

  const handleAddSteuerBeleg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stBez.trim()) return;
    const payload = {
      steuerjahr: steuerJahr,
      eigentuemer: stOwner,
      wohnung_id: stWhgId,
      kategorie: stKat,
      bezeichnung: stBez.trim(),
      datum: stDatum,
      betrag: Number(stBetrag.replace(',', '.')) || 0,
      abzugsfaehig: stAbzug,
    };
    if (editSteuerId) {
      updateSteuerBeleg(editSteuerId, payload);
      setEditSteuerId(null);
    } else {
      addSteuerBeleg(payload);
    }
    setShowSteuerModal(false);
    setStBez('');
    setStBetrag('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex flex-wrap rounded-xl border border-[#262E42] bg-[#0E121B] p-1">
          <button
            type="button"
            onClick={() => setSubTab('NK')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'NK' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Nebenkosten
          </button>
          <button
            type="button"
            onClick={() => setSubTab('STEUER')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'STEUER' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Anlage V
          </button>
          <button
            type="button"
            onClick={() => setSubTab('RENDITE')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'RENDITE' ? 'bg-[#EAB308] text-[#090B10]' : 'text-slate-400 hover:text-white'
            }`}
          >
            EÜR &amp; Rendite
          </button>
        </div>

        {subTab === 'STEUER' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportAnlageVCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => setShowSteuerModal(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
            >
              <Plus className="h-3.5 w-3.5" /> Beleg
            </button>
          </div>
        )}

        {subTab === 'RENDITE' && (
          <button
            type="button"
            onClick={handleExportRenditeCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        )}
      </div>

      {subTab === 'NK' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Abrechnungsjahr</label>
              <select
                value={nkJahr}
                onChange={(e) => setNkJahr(Number(e.target.value))}
                className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-xs text-white"
              >
                {[2022, 2023, 2024, 2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Mietwohnung (nur MIETE)</label>
              <select
                value={selectedWhgId}
                onChange={(e) => setSelectedWhgId(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-xs text-white"
              >
                {mietWohnungen.map((w) => (
                  <option key={w.wohnung_id} value={w.wohnung_id}>
                    Whg {w.wohnungs_nr} · {w.lage}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Mieter (aktiv &amp; historisch)</label>
              <select
                value={selectedMieterId}
                onChange={(e) => handleSelectMieter(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-xs text-white"
              >
                {whgMieter.length === 0 && <option value="">Kein Mieter zugeordnet</option>}
                {whgMieter.map((m) => (
                  <option key={m.mieter_id} value={m.mieter_id}>
                    {m.name} {m.auszugsdatum ? `(bis ${formatDateDe(m.auszugsdatum)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262E42] bg-[#141925] px-4 py-3 text-xs">
            <span className="text-slate-300">
              {ocrLoading
                ? 'KI-OCR extrahiert HV-Positionen & trennt BetrKV…'
                : 'HV-Abrechnung / historische NK-PDF per KI-OCR einlesen'}
            </span>
            <UploadPlusMenu
              buttonLabel={ocrLoading ? 'Analysiere…' : 'HV / PDF einlesen'}
              onFileSelected={(f) => void handleHvOcrUpload(f)}
              onOpenSettings={onOpenSettings}
              disabled={ocrLoading || !draft}
            />
          </div>
          {ocrLoading && (
            <div className="flex items-center gap-2 text-xs text-[#FACC15]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Extrahiere Positionen &amp; Wasserverbrauch…
            </div>
          )}

          {selectedMieter && (() => {
            const pInfo = getPersonenInfoFuerJahr(selectedMieter, nkJahr);
            if (!pInfo.hasChange) return null;
            return (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{pInfo.summary}</span>
              </div>
            );
          })()}

          {draft && nkCalc && selectedWhg && selectedMieter ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
                  <div className="text-[11px] text-slate-400">Umlagefähig (zeitanteilig)</div>
                  <div className="tabular-nums mt-1 text-xl font-bold text-white">
                    {formatEur(nkCalc.umlageAnteilig)}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span>
                      {nkCalc.tageMieter}/{nkCalc.tageJahr} Tage
                    </span>
                    {nkCalc.yoyDiff !== undefined && nkCalc.yoyPct !== undefined && (
                      <span
                        className={`tabular-nums inline-flex items-center gap-0.5 font-medium ${
                          nkCalc.yoyDiff > 0 ? 'text-red-400' : 'text-emerald-400'
                        }`}
                      >
                        {nkCalc.yoyDiff > 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {nkCalc.yoyDiff > 0 ? '+' : ''}
                        {formatEur(nkCalc.yoyDiff)} ({nkCalc.yoyPct > 0 ? '+' : ''}
                        {nkCalc.yoyPct}%) vs. VJ
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
                  <div className="text-[11px] text-slate-400">Geleistete Vorauszahlungen</div>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={draft.vorauszahlungen_gesamt}
                      onChange={(e) =>
                        setDraft({ ...draft, vorauszahlungen_gesamt: Number(e.target.value) || 0 })
                      }
                      className="tabular-nums w-32 rounded-lg border border-[#262E42] bg-[#0E121B] px-2.5 py-1 text-lg font-bold text-white focus:border-[#EAB308] focus:outline-none"
                    />
                    <span className="text-xs text-slate-400">€</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Auto-berechnet inkl. Anpassungen
                  </div>
                </div>

                <div
                  className={`rounded-2xl border p-4 ${
                    nkCalc.saldo >= 0
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="text-[11px] text-slate-300">
                    {nkCalc.saldo >= 0 ? 'Guthaben Mieter' : 'Nachzahlung Mieter'}
                  </div>
                  <div
                    className={`tabular-nums mt-1 text-xl font-bold ${
                      nkCalc.saldo >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {formatEur(Math.abs(nkCalc.saldo))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={draft.status === 'ARCHIVIERT'}
                      onClick={() => upsertNkAbrechnung(draft)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] font-medium text-white hover:border-[#EAB308] disabled:opacity-40"
                    >
                      <Check className="h-3 w-3 text-[#FACC15]" /> Speichern
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (draft.status !== 'ARCHIVIERT') upsertNkAbrechnung(draft);
                        setShowPrint(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]"
                    >
                      <Printer className="h-3 w-3 text-[#EAB308]" /> Drucken
                    </button>
                    <button
                      type="button"
                      disabled={finalizing}
                      onClick={() => void handleFinalizeNkPdf()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#EAB308] px-2.5 py-1 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15] disabled:opacity-50"
                    >
                      {finalizing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Lock className="h-3 w-3" />
                      )}
                      {draft.status === 'ARCHIVIERT'
                        ? `v${draft.version || 1} neu einfrieren`
                        : 'Finalisieren & PDF'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 3-Punkt-Vollständigkeits-Ampel + Archiv-Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262E42] bg-[#141925] px-4 py-2.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      draft.wasser_betrag > 0 || draft.wasser_m3 > 0
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Wasser/Verbrauch
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      nkCalc.umlageList.length > 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Umlagefähige Belege ({nkCalc.umlageList.length})
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      draft.vorauszahlungen_gesamt > 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Vorauszahlungen
                  </span>
                </div>
                {draft.status === 'ARCHIVIERT' && (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-300">
                      <Lock className="h-3 w-3" /> ARCHIVIERT (v{draft.version || 1})
                    </span>
                    {draft.archiviert_pdf_url && (
                      <a
                        href={draft.archiviert_pdf_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#FACC15] hover:underline"
                      >
                        Original-PDF <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
                  <div className="mb-2 text-xs font-semibold text-white">
                    Abrechnungszeitraum (zeitanteilig)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[10px] text-slate-400">Von</label>
                      <input
                        type="date"
                        value={draft.zeitraum_von}
                        onChange={(e) => setDraft({ ...draft, zeitraum_von: e.target.value })}
                        className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] text-slate-400">Bis</label>
                      <input
                        type="date"
                        value={draft.zeitraum_bis}
                        onChange={(e) => setDraft({ ...draft, zeitraum_bis: e.target.value })}
                        className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Droplets className="h-3.5 w-3.5 text-sky-400" />
                      Wasser (Messdienst / Thermomess)
                    </span>
                    <span className="text-[10px] text-slate-500">Nur m³ &amp; Betrag · kein Zählerzwang</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[10px] text-slate-400">Verbrauch (m³)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={draft.wasser_m3}
                        onChange={(e) => setDraft({ ...draft, wasser_m3: Number(e.target.value) || 0 })}
                        className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] text-slate-400">Betrag (€)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={draft.wasser_betrag}
                        onChange={(e) =>
                          setDraft({ ...draft, wasser_betrag: Number(e.target.value) || 0 })
                        }
                        className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-2xl border border-emerald-500/25 bg-[#141925] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <FileCheck2 className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-xs font-semibold text-white">Umlagefähig (BetrKV)</h3>
                    </div>
                    <span className="tabular-nums text-xs font-semibold text-emerald-400">
                      {formatEur(nkCalc.umlageJahr)} / Jahr
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {nkCalc.umlageList.map((p) => {
                      const diff =
                        p.vorjahr_betrag !== undefined ? p.betrag - p.vorjahr_betrag : undefined;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-100">{p.bezeichnung}</div>
                            {diff !== undefined && (
                              <div className="tabular-nums text-[10px] text-slate-500">
                                VJ: {formatEur(p.vorjahr_betrag)} ({diff >= 0 ? '+' : ''}
                                {formatEur(diff)})
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums font-semibold text-white">
                              {formatEur(p.betrag)}
                            </span>
                            <button
                              type="button"
                              title="Als nicht umlagefähig markieren"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  positionen: draft.positionen.map((x) =>
                                    x.id === p.id ? { ...x, umlagefaehig: false } : x
                                  ),
                                })
                              }
                              className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-[#262E42] hover:text-amber-300"
                            >
                              → Eig.
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  positionen: draft.positionen.filter((x) => x.id !== p.id),
                                })
                              }
                              className="text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4 text-amber-400" />
                      <h3 className="text-xs font-semibold text-white">
                        Nicht umlagefähig (Eigentümer)
                      </h3>
                    </div>
                    <span className="tabular-nums text-xs font-semibold text-slate-400">
                      {formatEur(nkCalc.nichtUmlageGesamt)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {nkCalc.nichtUmlageList.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] p-4 text-center text-xs text-slate-500">
                        Keine nicht-umlagefähigen Positionen erfasst.
                      </div>
                    ) : (
                      nkCalc.nichtUmlageList.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#262E42]/60 bg-[#0E121B]/60 px-3 py-2 text-xs text-slate-400"
                        >
                          <div className="min-w-0 truncate">{p.bezeichnung}</div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums">{formatEur(p.betrag)}</span>
                            <button
                              type="button"
                              title="Als umlagefähig markieren"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  positionen: draft.positionen.map((x) =>
                                    x.id === p.id ? { ...x, umlagefaehig: true } : x
                                  ),
                                })
                              }
                              className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-[#262E42] hover:text-emerald-300"
                            >
                              → BetrKV
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  positionen: draft.positionen.filter((x) => x.id !== p.id),
                                })
                              }
                              className="text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPosName.trim()) return;
                  const pos: NkPosition = {
                    id: `pos-${Date.now()}`,
                    bezeichnung: newPosName.trim(),
                    betrag: Number(newPosBetrag.replace(',', '.')) || 0,
                    umlagefaehig: newPosUmlage,
                  };
                  setDraft({ ...draft, positionen: [...draft.positionen, pos] });
                  setNewPosName('');
                  setNewPosBetrag('');
                }}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#262E42] bg-[#141925] p-3 text-xs"
              >
                <input
                  type="text"
                  value={newPosName}
                  onChange={(e) => setNewPosName(e.target.value)}
                  placeholder="Neue Position (z. B. Gartenpflege, Rücklage…)"
                  className="min-w-[180px] flex-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={newPosBetrag}
                  onChange={(e) => setNewPosBetrag(e.target.value)}
                  placeholder="Betrag €"
                  className="tabular-nums w-28 rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
                <select
                  value={newPosUmlage ? 'YES' : 'NO'}
                  onChange={(e) => setNewPosUmlage(e.target.value === 'YES')}
                  className="rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="YES">Umlagefähig (BetrKV)</option>
                  <option value="NO">Nicht umlagefähig</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3.5 py-2 font-semibold text-[#090B10] hover:bg-[#FACC15]"
                >
                  <Plus className="h-3.5 w-3.5" /> Position
                </button>
              </form>

              {showPrint && (
                <NkPrintLetter
                  abrechnung={draft}
                  wohnung={selectedWhg}
                  mieter={selectedMieter}
                  onClose={() => setShowPrint(false)}
                />
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#262E42] bg-[#141925] p-8 text-center text-xs text-slate-400">
              Bitte eine Wohnung mit zugeordnetem Mieter auswählen.
            </div>
          )}
        </div>
      ) : subTab === 'STEUER' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-3">
            <div className="flex items-center gap-1.5">
              {[2024, 2025, 2026, 2027].map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSteuerJahr(y)}
                  className={`tabular-nums rounded-lg px-2.5 py-1 text-xs font-medium ${
                    steuerJahr === y
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'bg-[#0E121B] text-slate-400 hover:text-white'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {(['ALLE', ...(data.eigentuemer || []).map((e) => e.eigentuemer_id)]).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setSteuerOwner(o)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    steuerOwner === o
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'bg-[#0E121B] text-slate-400 hover:text-white'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <div className="text-[11px] text-slate-400">Mieteinnahmen</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-emerald-400">
                {formatEur(steuerSummary.einnahmenGesamt)}
              </div>
              <div className="tabular-nums text-[10px] text-slate-500">
                Kalt {formatEur(steuerSummary.einnahmenKalt)} · NK {formatEur(steuerSummary.einnahmenNk)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <div className="text-[11px] text-slate-400">Abzugsf. Werbungskosten</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-white">
                {formatEur(steuerSummary.werbungskostenGesamt)}
              </div>
              <div className="tabular-nums text-[10px] text-slate-500">
                inkl. {formatEur(steuerSummary.grundsteuerSum)} GrSt + HAUS
              </div>
            </div>
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5">
              <div className="text-[11px] text-amber-300">Rücklagen (nicht abzugsf.)</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-amber-400">
                {formatEur(steuerSummary.nichtAbzugsfaehig)}
              </div>
              <div className="text-[10px] text-slate-500">Erst bei Verausgabung</div>
            </div>
            <div className="rounded-2xl border border-[#EAB308]/40 bg-[#141925] p-3.5">
              <div className="text-[11px] text-slate-400">Überschuss (Anlage V)</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-[#FACC15]">
                {formatEur(steuerSummary.ueberschuss)}
              </div>
              <div className="text-[10px] text-slate-500">Vor AfA &amp; Schuldzinsen</div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Erfasste Belege {steuerJahr} ({steuerSummary.belege.length})
            </h3>
            {steuerSummary.belege.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-6 text-center text-xs text-slate-500">
                Keine Steuerbelege für diese Filterung erfasst.
              </div>
            ) : (
              <div className="space-y-2">
                {steuerSummary.belege.map((b) => (
                  <div
                    key={b.beleg_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-white">{b.bezeichnung}</span>
                        {!b.abzugsfaehig && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            <AlertCircle className="h-3 w-3" /> Nicht abzugsfähig
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="tabular-nums">{formatDateDe(b.datum)}</span>
                        <span className="rounded bg-[#141925] px-1.5 py-0.5 text-[#FACC15]">
                          {getEigentuemerLabel(b.eigentuemer, data.eigentuemer)}
                        </span>
                        <span className="rounded bg-[#141925] px-1.5 py-0.5 text-slate-300">
                          {getWohnungLabel(b.wohnung_id, data.wohnungen)}
                        </span>
                        <span>· {b.kategorie}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div
                        className={`tabular-nums text-sm font-semibold ${
                          b.abzugsfaehig ? 'text-white' : 'text-amber-400 line-through decoration-amber-400/60'
                        }`}
                      >
                        {formatEur(b.betrag)}
                      </div>
                      <button
                        type="button"
                        title="Beleg bearbeiten"
                        onClick={() => {
                          setEditSteuerId(b.beleg_id);
                          setStOwner(b.eigentuemer);
                          setStWhgId(b.wohnung_id);
                          setStKat(b.kategorie);
                          setStBez(b.bezeichnung);
                          setStDatum(b.datum);
                          setStBetrag(String(b.betrag));
                          setStAbzug(b.abzugsfaehig);
                          setShowSteuerModal(true);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Beleg löschen"
                        onClick={() => {
                          if (window.confirm(`Steuerbeleg „${b.bezeichnung}“ wirklich löschen?`)) {
                            deleteSteuerBeleg(b.beleg_id);
                          }
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* EÜR & Rendite pro Mietwohnung (nur MIETE) */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#262E42] bg-[#141925] p-3">
            <div className="flex items-center gap-1.5">
              {[2024, 2025, 2026, 2027].map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSteuerJahr(y)}
                  className={`tabular-nums rounded-lg px-2.5 py-1 text-xs font-medium ${
                    steuerJahr === y
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'bg-[#0E121B] text-slate-400 hover:text-white'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {(['ALLE', ...(data.eigentuemer || []).map((e) => e.eigentuemer_id)]).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setSteuerOwner(o)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    steuerOwner === o
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'bg-[#0E121B] text-slate-400 hover:text-white'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {renditeRows.map((r) => (
              <article
                key={r.wohnung.wohnung_id}
                className="rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">
                      Whg {r.wohnung.wohnungs_nr} · {r.wohnung.lage}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {r.wohnung.eigentuemer} · {r.wohnung.wohnflaeche_qm} m²
                    </div>
                  </div>
                  {r.nettoRendite !== null && (
                    <span className="tabular-nums rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
                      {r.nettoRendite.toFixed(1)} % Netto
                    </span>
                  )}
                </div>

                <div className="tabular-nums mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#0E121B] p-2.5">
                    <div className="text-[10px] text-slate-400">Kaltmiete/J</div>
                    <div className="mt-0.5 font-semibold text-emerald-400">
                      {formatEur(r.kaltJahr)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0E121B] p-2.5">
                    <div className="text-[10px] text-slate-400">Ausgaben/J</div>
                    <div className="mt-0.5 font-semibold text-red-400">
                      {formatEur(r.ausgaben)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0E121B] p-2.5">
                    <div className="text-[10px] text-slate-400">Cashflow/J</div>
                    <div className="mt-0.5 font-semibold text-[#FACC15]">
                      {formatEur(r.cashflow)}
                    </div>
                  </div>
                </div>

                <div className="tabular-nums mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    Kaufpreis/Wert: {r.kaufpreis > 0 ? formatEur(r.kaufpreis) : 'nicht hinterlegt'}
                  </span>
                  {r.bruttoRendite !== null && <span>Brutto: {r.bruttoRendite.toFixed(1)} %</span>}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {showSteuerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
        >
          <form
            onSubmit={handleAddSteuerBeleg}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Neuer Steuerbeleg (Anlage V)</h3>
              <button type="button" onClick={() => setShowSteuerModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Bezeichnung</label>
                <input
                  required
                  value={stBez}
                  onChange={(e) => setStBez(e.target.value)}
                  placeholder="z.B. Schornsteinfeger, Reparatur Dach"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Betrag (€)</label>
                <input
                  required
                  inputMode="decimal"
                  value={stBetrag}
                  onChange={(e) => setStBetrag(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Datum</label>
                <input
                  type="date"
                  value={stDatum}
                  onChange={(e) => setStDatum(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Objekt</label>
                <select
                  value={stWhgId}
                  onChange={(e) => setStWhgId(e.target.value)}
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
                <label className="mb-1 block text-[11px] text-slate-400">Eigentümer</label>
                <select
                  value={stOwner}
                  onChange={(e) => setStOwner(e.target.value as Eigentuemer)}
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
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Kategorie</label>
                <select
                  value={stKat}
                  onChange={(e) => {
                    setStKat(e.target.value);
                    if (e.target.value === 'Instandhaltungsrücklage') setStAbzug(false);
                  }}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="Erhaltungsaufwand">Erhaltungsaufwand / Handwerker</option>
                  <option value="Verwaltungskosten">Verwaltungskosten (HV)</option>
                  <option value="Versicherungen">Versicherungen</option>
                  <option value="Schuldzinsen">Schuldzinsen</option>
                  <option value="Instandhaltungsrücklage">Instandhaltungsrücklage (nicht abzugsf.)</option>
                  <option value="Sonstige Werbungskosten">Sonstige Werbungskosten</option>
                </select>
              </div>
              <label className="col-span-2 flex items-center gap-2 pt-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={stAbzug}
                  onChange={(e) => setStAbzug(e.target.checked)}
                  className="accent-[#EAB308]"
                />
                Sofort als Werbungskosten in Anlage V abzugsfähig
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSteuerModal(false)}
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
