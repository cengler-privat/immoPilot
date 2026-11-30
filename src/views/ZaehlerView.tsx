import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  Gauge,
  History,
  Home,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AkteModal } from '../components/AkteModal';
import { UploadPlusMenu } from '../components/UploadPlusMenu';
import { analyzeUploadedDocument } from '../services/geminiService';
import { loadLocalBlob, saveLocalBlob } from '../services/localBlobStore';
import { useImmo } from '../store/useImmoStore';
import type {
  EigenheimSteuerKategorie,
  EigenheimZaehler,
  EigenheimZaehlerKategorie,
  Stromzaehler,
  StromzaehlerTyp,
  UploadedSourceFile,
} from '../types/immo';
import { downloadCsv, formatDateDe, formatEur, getWohnungLabel, todayIso } from '../utils/format';

/**
 * Interpoliert Liter aus mechanischem Skalenwert (cm) über hinterlegte Kalibrier-Stützpunkte.
 * Falls noch keine Stützpunkte vorliegen: lineare Berechnung über tankvolumen / skala_max_cm.
 */
function interpolateOilLiters(skalaCm: number, tank: EigenheimZaehler): number {
  const cap = tank.kapazitaet_liter || 7000;
  const maxCm = tank.skala_max_cm || 170;
  const pts = [
    { skala_cm: 0, liter: 0 },
    ...(tank.kalibrierpunkte || []),
    { skala_cm: maxCm, liter: cap },
  ].sort((a, b) => a.skala_cm - b.skala_cm);

  const clamped = Math.max(0, Math.min(maxCm, skalaCm));
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    if (clamped >= p1.skala_cm && clamped <= p2.skala_cm) {
      const span = p2.skala_cm - p1.skala_cm;
      if (span <= 0) return Math.round(p2.liter);
      const t = (clamped - p1.skala_cm) / span;
      return Math.round(p1.liter + t * (p2.liter - p1.liter));
    }
  }
  return Math.round((clamped / maxCm) * cap);
}

/**
 * Stille Plausibilitätsprüfung für Stromzählerstände:
 * Gibt nur bei Auffälligkeit (Rücklauf / Zahlendreher > 15.000 kWh) eine Warnung zurück.
 */
function checkMeterPlausibility(oldVal: number | undefined, newVal: number | undefined): string | null {
  if (oldVal === undefined || newVal === undefined) return null;
  if (newVal < oldVal) {
    return `Auffällig: Neuer Stand (${newVal}) liegt unter dem letzten Stand (${oldVal}) – Zahlendreher oder Zählertausch?`;
  }
  if (newVal - oldVal > 15000) {
    return `Auffällig: Sprung von +${(newVal - oldVal).toLocaleString('de-DE')} kWh erscheint ungewöhnlich hoch – bitte prüfen.`;
  }
  return null;
}

interface ZaehlerViewProps {
  onOpenSettings: () => void;
}

export function ZaehlerView({ onOpenSettings }: ZaehlerViewProps) {
  const {
    data,
    settings,
    addWohnung,
    addStromzaehler,
    updateStromzaehler,
    deleteStromzaehler,
    deleteZaehlerAblesung,
    exchangeStromzaehler,
    recordZaehlerAblesung,
    addEigenheimZaehler,
    updateEigenheimZaehler,
    deleteEigenheimZaehler,
    deleteEigenheimAblesung,
    recordEigenheimAblesung,
    addOelBetankung,
    addOelKalibrierung,
    addEigenheimSteuerBeleg,
    updateEigenheimSteuerBeleg,
    deleteEigenheimSteuerBeleg,
    bookAnalyzedDocument,
    showToast,
  } = useImmo();

  const [subTab, setSubTab] = useState<'EIGENHEIM' | 'EH_STEUER' | 'VERMIETUNG'>('EIGENHEIM');
  const [akteTarget, setAkteTarget] = useState<string | null>(null);
  const [showPinMap, setShowPinMap] = useState<Record<string, boolean>>({});
  const [cardViewMode, setCardViewMode] = useState<Record<string, 'AKTUELL' | 'LISTE'>>({});
  const [editEhMeterId, setEditEhMeterId] = useState<string | null>(null);
  const [editEhSteuerId, setEditEhSteuerId] = useState<string | null>(null);
  const [editRentMeterId, setEditRentMeterId] = useState<string | null>(null);
  const [showOldMeters, setShowOldMeters] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [plausibilityWarning, setPlausibilityWarning] = useState<string | null>(null);

  // Öltank Kalibrier-Modal
  const [kalTarget, setKalTarget] = useState<EigenheimZaehler | null>(null);
  const [kalDatum, setKalDatum] = useState(todayIso());
  const [kalSkalaVorher, setKalSkalaVorher] = useState('');
  const [kalSkalaNachher, setKalSkalaNachher] = useState('');
  const [kalGetankt, setKalGetankt] = useState('2500');
  const [kalPreis, setKalPreis] = useState('0.98');
  const [kalLieferant, setKalLieferant] = useState('');
  const [kalLieferschein, setKalLieferschein] = useState<UploadedSourceFile | null>(null);

  // Referenzbild-Modal für Stromzähler
  const [refTarget, setRefTarget] = useState<Stromzaehler | null>(null);
  const [refWert, setRefWert] = useState('');
  const [refFile, setRefFile] = useState<UploadedSourceFile | null>(null);

  // --- Eigenheim Modals ---
  const [ehReadTarget, setEhReadTarget] = useState<EigenheimZaehler | null>(null);
  const [ehDatum, setEhDatum] = useState(todayIso());
  const [ehWert, setEhWert] = useState('');
  const [ehNeben, setEhNeben] = useState('');
  const [ehNotiz, setEhNotiz] = useState('');

  const [oelTarget, setOelTarget] = useState<EigenheimZaehler | null>(null);
  const [oelDatum, setOelDatum] = useState(todayIso());
  const [oelLiter, setOelLiter] = useState('2500');
  const [oelPreis, setOelPreis] = useState('0.98');
  const [oelLieferant, setOelLieferant] = useState('');

  const [showNewEhMeter, setShowNewEhMeter] = useState(false);
  const [newEhKat, setNewEhKat] = useState<EigenheimZaehlerKategorie>('WASSER');
  const [newEhName, setNewEhName] = useState('');
  const [newEhNr, setNewEhNr] = useState('');
  const [newEhStand, setNewEhStand] = useState('');

  // --- Eigenheim Steuer (§ 35a) ---
  const [ehSteuerJahr, setEhSteuerJahr] = useState<number>(2026);
  const [showEhSteuerModal, setShowEhSteuerModal] = useState(false);
  const [ehStKat, setEhStKat] = useState<EigenheimSteuerKategorie>('HANDWERKER_35A');
  const [ehStBez, setEhStBez] = useState('');
  const [ehStAnbieter, setEhStAnbieter] = useState('');
  const [ehStDatum, setEhStDatum] = useState(todayIso());
  const [ehStGesamt, setEhStGesamt] = useState('');
  const [ehStLohn, setEhStLohn] = useState('');
  const [ehStUeberwiesen, setEhStUeberwiesen] = useState(true);

  // --- Vermietung Stromzähler Modals (+ 3-Wege: Erstanlage | Zählertausch | Neue Whg) ---
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'NEU' | 'TAUSCH' | 'NEUE_WHG'>('NEU');
  const [exchangeOldId, setExchangeOldId] = useState('');
  const [exchangeEndstand, setExchangeEndstand] = useState('');
  const [quickWhgNr, setQuickWhgNr] = useState('');
  const [quickWhgLage, setQuickWhgLage] = useState('');
  const [quickWhgStrasse, setQuickWhgStrasse] = useState(data.wohnungen[0]?.strasse_hausnr || '');
  const [quickWhgOwner, setQuickWhgOwner] = useState<'ICH' | 'MUTTER'>('ICH');

  const [zWhgId, setZWhgId] = useState('HAUS');
  const [zNr, setZNr] = useState('');
  const [zTyp, setZTyp] = useState<StromzaehlerTyp>('DIGITAL_HT_NT');
  const [zPin, setZPin] = useState('');
  const [zHt, setZHt] = useState('');
  const [zNt, setZNt] = useState('');
  const [zGesamt, setZGesamt] = useState('');
  const [zLat, setZLat] = useState<number | undefined>(undefined);
  const [zLng, setZLng] = useState<number | undefined>(undefined);
  const [zAdresse, setZAdresse] = useState('');
  const [locating, setLocating] = useState(false);

  const [readingTarget, setReadingTarget] = useState<Stromzaehler | null>(null);
  const [rDatum, setRDatum] = useState(todayIso());
  const [rHt, setRHt] = useState('');
  const [rNt, setRNt] = useState('');
  const [rGesamt, setRGesamt] = useState('');
  const [rNotiz, setRNotiz] = useState('');

  const activeMeters = useMemo(
    () => data.stromzaehler.filter((z) => z.status !== 'AUSGEBAUT'),
    [data.stromzaehler]
  );
  const oldMeters = useMemo(
    () => data.stromzaehler.filter((z) => z.status === 'AUSGEBAUT'),
    [data.stromzaehler]
  );

  // PV Eigenverbrauch KPI (wenn Strom 2.8.0 + PV-Erzeugung vorhanden)
  const pvMetrics = useMemo(() => {
    const pv = data.eigenheim_zaehler.find((z) => z.kategorie === 'PV');
    const strom = data.eigenheim_zaehler.find((z) => z.kategorie === 'STROM');
    const erzeugung = pv?.aktueller_stand || 0;
    const einspeisung = strom?.aktueller_nebenwert || 0;
    const eigenverbrauch = Math.max(0, erzeugung - einspeisung);
    const quote = erzeugung > 0 ? Math.round((eigenverbrauch / erzeugung) * 100) : 0;
    return { kwp: pv?.pv_kwp ?? 18.6, erzeugung, einspeisung, eigenverbrauch, quote };
  }, [data.eigenheim_zaehler]);

  // Eigenheim Steuer (§ 35a EStG) Zusammenfassung
  const ehSteuerCalc = useMemo(() => {
    const items = data.eigenheim_steuer.filter((b) => b.steuerjahr === ehSteuerJahr);
    const handwerkerLohn = items
      .filter((b) => b.kategorie === 'HANDWERKER_35A' && b.ueberwiesen)
      .reduce((s, b) => s + b.lohnanteil_betrag, 0);
    const handwerkerBonus = Math.min(1200, Math.round(handwerkerLohn * 0.2 * 100) / 100);
    const handwerkerPct = Math.min(100, Math.round((handwerkerBonus / 1200) * 100));

    const haushaltLohn = items
      .filter((b) => b.kategorie === 'HAUSHALTSNAH_35A' && b.ueberwiesen)
      .reduce((s, b) => s + b.lohnanteil_betrag, 0);
    const haushaltBonus = Math.min(4000, Math.round(haushaltLohn * 0.2 * 100) / 100);

    const gesamtAusgaben = items.reduce((s, b) => s + b.gesamt_betrag, 0);
    return {
      items,
      handwerkerLohn,
      handwerkerBonus,
      handwerkerPct,
      haushaltLohn,
      haushaltBonus,
      gesamtAusgaben,
    };
  }, [data.eigenheim_steuer, ehSteuerJahr]);

  const captureGps = (): Promise<{ lat: number; lng: number; adresse: string } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        showToast('GPS auf diesem Gerät nicht verfügbar', 'red');
        resolve(null);
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Math.round(pos.coords.latitude * 100000) / 100000;
          const lng = Math.round(pos.coords.longitude * 100000) / 100000;
          setLocating(false);
          resolve({ lat, lng, adresse: `GPS ${lat}, ${lng}` });
        },
        () => {
          setLocating(false);
          showToast('Standortfreigabe abgelehnt oder kein GPS-Signal', 'gold');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 7000 }
      );
    });
  };

  const handlePhotoScan = async (file: UploadedSourceFile, targetScope: 'VERMIETUNG' | 'EIGENHEIM') => {
    setScanning(true);
    setPlausibilityWarning(null);
    try {
      // Optionales Referenzbild (Visual Few-Shot) laden, falls ein aktiver Zähler eines hinterlegt hat
      const meterWithRef = activeMeters.find((z) => z.referenz_bild_blob_id);
      let refFewShot: { base64: string; mimeType: string; referenceValue?: string } | undefined;
      if (meterWithRef?.referenz_bild_blob_id) {
        const refDataUrl = await loadLocalBlob(meterWithRef.referenz_bild_blob_id);
        if (refDataUrl) {
          const comma = refDataUrl.indexOf(',');
          const mimeMatch = refDataUrl.match(/^data:([^;]+);/);
          refFewShot = {
            base64: comma >= 0 ? refDataUrl.slice(comma + 1) : refDataUrl,
            mimeType: mimeMatch?.[1] || 'image/jpeg',
            referenceValue: meterWithRef.referenz_wert,
          };
        }
      }

      const analysis = await analyzeUploadedDocument(
        file,
        data,
        settings,
        'STROMZAEHLER',
        refFewShot
      );
      const zd = analysis.zaehler_daten;

      if (targetScope === 'EIGENHEIM') {
        const doc = await bookAnalyzedDocument({
          file,
          analysis: {
            ...analysis,
            typ: 'STROMZAEHLER',
            wohnung_id: 'EIGENHEIM',
          },
          createLinkedRecords: false,
        });
        const stromTarget = data.eigenheim_zaehler.find((z) => z.kategorie === 'STROM');
        const mainVal = zd?.stand_ht ?? zd?.stand_gesamt ?? zd?.stand_nt;
        if (stromTarget && mainVal !== undefined) {
          recordEigenheimAblesung(stromTarget.id, {
            datum: analysis.belegdatum || todayIso(),
            wert: mainVal,
            wert_neben: zd?.stand_nt,
            dokument_id: doc.dokument_id,
            notiz: 'KI-Foto-Scan (Eigenheim)',
          });
        } else if (stromTarget) {
          setEhReadTarget(stromTarget);
          setEhDatum(analysis.belegdatum || todayIso());
          setEhWert(mainVal !== undefined ? String(mainVal) : String(stromTarget.aktueller_stand));
          setEhNeben(
            stromTarget.aktueller_nebenwert !== undefined
              ? String(stromTarget.aktueller_nebenwert)
              : ''
          );
          showToast('Foto in Eigenheim-Akte gespeichert – bitte Stand bestätigen', 'gold');
        }
        return;
      }

      const matched = zd?.zaehlernummer
        ? activeMeters.find(
            (z) =>
              z.zaehlernummer.replace(/\s+/g, '').toLowerCase() ===
              zd.zaehlernummer?.replace(/\s+/g, '').toLowerCase()
          )
        : undefined;

      const doc = await bookAnalyzedDocument({
        file,
        analysis: {
          ...analysis,
          typ: 'STROMZAEHLER',
          wohnung_id: matched?.wohnung_id || analysis.wohnung_id || 'HAUS',
        },
        createLinkedRecords: false,
      });

      if (matched) {
        const warn =
          checkMeterPlausibility(matched.letzter_stand_ht, zd?.stand_ht) ||
          checkMeterPlausibility(matched.letzter_stand_gesamt, zd?.stand_gesamt);
        if (warn) setPlausibilityWarning(warn);
        recordZaehlerAblesung(
          matched.zaehler_id,
          {
            datum: analysis.belegdatum || todayIso(),
            stand_ht: zd?.stand_ht,
            stand_nt: zd?.stand_nt,
            stand_gesamt: zd?.stand_gesamt,
            dokument_id: doc.dokument_id,
            notiz: 'KI-Zählerfoto-Scan',
          },
          'KI_UPLOAD'
        );
        showToast(`Zähler ${matched.zaehlernummer} automatisch aktualisiert`, 'emerald');
      } else {
        const gps = await captureGps();
        setAddMode('NEU');
        setExchangeOldId(activeMeters[0]?.zaehler_id || '');
        setZNr(zd?.zaehlernummer || '');
        setZTyp(
          zd?.typ ||
            (zd?.stand_ht !== undefined || zd?.stand_nt !== undefined
              ? 'DIGITAL_HT_NT'
              : 'DREHSTROM_ANALOG')
        );
        setZHt(zd?.stand_ht !== undefined ? String(zd.stand_ht) : '');
        setZNt(zd?.stand_nt !== undefined ? String(zd.stand_nt) : '');
        setZGesamt(zd?.stand_gesamt !== undefined ? String(zd.stand_gesamt) : '');
        setZWhgId(analysis.wohnung_id || 'HAUS');
        if (gps) {
          setZLat(gps.lat);
          setZLng(gps.lng);
          setZAdresse(gps.adresse);
        }
        setShowAddModal(true);
        showToast(
          zd?.zaehlernummer
            ? `Unbekannter Zähler ${zd.zaehlernummer} erkannt – Erstanlage, Tausch oder neue Wohnung wählen`
            : 'Foto archiviert – bitte Zählernummer & Zuordnung wählen',
          'gold'
        );
      }
    } finally {
      setScanning(false);
    }
  };

  const handleCreateOrExchangeZaehler = (e: React.FormEvent) => {
    e.preventDefault();
    if (!zNr.trim()) return;

    let targetWhgId = zWhgId;
    if (addMode === 'NEUE_WHG' && quickWhgLage.trim()) {
      const createdWhg = addWohnung({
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
      targetWhgId = createdWhg.wohnung_id;
    }

    const meterPayload = {
      wohnung_id: targetWhgId,
      zaehlernummer: zNr.trim(),
      typ: zTyp,
      status: 'AKTIV' as const,
      pin: zPin.trim() || undefined,
      gps_lat: zLat,
      gps_lng: zLng,
      gps_adresse: zAdresse.trim() || undefined,
      letzter_stand_ht: zTyp === 'DIGITAL_HT_NT' && zHt ? Number(zHt.replace(',', '.')) : undefined,
      letzter_stand_nt: zTyp === 'DIGITAL_HT_NT' && zNt ? Number(zNt.replace(',', '.')) : undefined,
      letzter_stand_gesamt:
        zTyp !== 'DIGITAL_HT_NT' && zGesamt ? Number(zGesamt.replace(',', '.')) : undefined,
      einheit: (zTyp === 'WASSERZAEHLER' ? 'm³' : 'kWh') as 'kWh' | 'm³',
      ablesedatum: todayIso(),
    };

    if (editRentMeterId) {
      updateStromzaehler(editRentMeterId, meterPayload);
      setEditRentMeterId(null);
    } else if (addMode === 'TAUSCH' && exchangeOldId) {
      const oldM = activeMeters.find((m) => m.zaehler_id === exchangeOldId);
      exchangeStromzaehler(
        exchangeOldId,
        { ...meterPayload, wohnung_id: oldM?.wohnung_id || targetWhgId },
        todayIso(),
        exchangeEndstand.trim() || undefined
      );
    } else {
      addStromzaehler(meterPayload);
    }

    setShowAddModal(false);
    setZNr('');
    setZPin('');
    setZHt('');
    setZNt('');
    setZGesamt('');
    setExchangeEndstand('');
    setQuickWhgNr('');
    setQuickWhgLage('');
  };

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    if (!readingTarget) return;
    const nextHt =
      readingTarget.typ === 'DIGITAL_HT_NT' && rHt ? Number(rHt.replace(',', '.')) : undefined;
    const nextGesamt =
      readingTarget.typ !== 'DIGITAL_HT_NT' && rGesamt
        ? Number(rGesamt.replace(',', '.'))
        : undefined;
    const warn =
      checkMeterPlausibility(readingTarget.letzter_stand_ht, nextHt) ||
      checkMeterPlausibility(readingTarget.letzter_stand_gesamt, nextGesamt);
    setPlausibilityWarning(warn);

    recordZaehlerAblesung(readingTarget.zaehler_id, {
      datum: rDatum,
      stand_ht: nextHt,
      stand_nt:
        readingTarget.typ === 'DIGITAL_HT_NT' && rNt ? Number(rNt.replace(',', '.')) : undefined,
      stand_gesamt: nextGesamt,
      notiz: rNotiz.trim() || undefined,
    });
    setReadingTarget(null);
  };

  const handleExportEhSteuerCsv = () => {
    const headers = [
      'Steuerjahr',
      'Datum',
      'Kategorie',
      'Bezeichnung',
      'Anbieter',
      'Gesamt_EUR',
      'Lohnanteil_35a_EUR',
      'Material_EUR',
      'Steuerermaessigung_20pct_EUR',
      'Ueberwiesen',
    ];
    const rows = ehSteuerCalc.items.map((b) => {
      const eligible =
        b.ueberwiesen && (b.kategorie === 'HANDWERKER_35A' || b.kategorie === 'HAUSHALTSNAH_35A');
      const bonus = eligible ? Math.round(b.lohnanteil_betrag * 0.2 * 100) / 100 : 0;
      return [
        b.steuerjahr,
        b.datum,
        b.kategorie,
        b.bezeichnung,
        b.anbieter || '',
        b.gesamt_betrag.toFixed(2).replace('.', ','),
        b.lohnanteil_betrag.toFixed(2).replace('.', ','),
        b.material_betrag.toFixed(2).replace('.', ','),
        bonus.toFixed(2).replace('.', ','),
        b.ueberwiesen ? 'JA' : 'NEIN (Barzahlung)',
      ];
    });
    downloadCsv(`ImmoPilot_Eigenheim_35a_${ehSteuerJahr}.csv`, headers, rows);
    showToast('Eigenheim § 35a CSV exportiert', 'emerald');
  };

  const renderEhIcon = (kat: EigenheimZaehlerKategorie) => {
    if (kat === 'PV') return <Sun className="h-4 w-4 text-[#FACC15]" />;
    if (kat === 'WASSER') return <Droplets className="h-4 w-4 text-sky-400" />;
    if (kat === 'OELTANK') return <Flame className="h-4 w-4 text-amber-400" />;
    return <Zap className="h-4 w-4 text-[#FACC15]" />;
  };

  return (
    <div className="space-y-4">
      {/* 3-Wege Segment-Switch: Eigenheim | Eigenheim Steuer (§35a) | Vermietung-Zähler */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex flex-wrap rounded-xl border border-[#262E42] bg-[#0E121B] p-1">
          <button
            type="button"
            onClick={() => setSubTab('EIGENHEIM')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'EIGENHEIM'
                ? 'bg-[#EAB308] text-[#090B10]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🏡 Eigenheim
          </button>
          <button
            type="button"
            onClick={() => setSubTab('EH_STEUER')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'EH_STEUER'
                ? 'bg-[#EAB308] text-[#090B10]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🧾 Eigenheim § 35a
          </button>
          <button
            type="button"
            onClick={() => setSubTab('VERMIETUNG')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'VERMIETUNG'
                ? 'bg-[#EAB308] text-[#090B10]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            ⚡ Vermietung-Zähler
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'EIGENHEIM' && (
            <>
              <button
                type="button"
                onClick={() => setAkteTarget('EIGENHEIM')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#EAB308]" /> Eigenheim-Akte
              </button>
              <button
                type="button"
                onClick={() => setShowNewEhMeter(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Zähler
              </button>
            </>
          )}
          {subTab === 'EH_STEUER' && (
            <>
              <button
                type="button"
                onClick={handleExportEhSteuerCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                <Download className="h-3.5 w-3.5" /> CSV (§ 35a)
              </button>
              <button
                type="button"
                onClick={() => setShowEhSteuerModal(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Beleg
              </button>
            </>
          )}
          {subTab === 'VERMIETUNG' && (
            <button
              type="button"
              onClick={() => {
                setAddMode('NEU');
                setExchangeOldId(activeMeters[0]?.zaehler_id || '');
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
            >
              <Plus className="h-3.5 w-3.5" /> Zähler
            </button>
          )}
        </div>
      </div>

      {/* ===================== SEGMENT 1: EIGENHEIM (STROM, PV 18,6 kWp, WASSER, ÖLTANK 7.000 L) ===================== */}
      {subTab === 'EIGENHEIM' && (
        <div className="space-y-4">
          {/* Kompakte PV 18,6 kWp & Eigenheim Info-Zeile */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#EAB308]/35 bg-[#141925] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>PV-Anlage</span>
                <Sun className="h-3.5 w-3.5 text-[#FACC15]" />
              </div>
              <div className="tabular-nums mt-1 text-lg font-bold text-[#FACC15]">
                {pvMetrics.kwp.toLocaleString('de-DE')} kWp
              </div>
              <div className="text-[10px] text-emerald-400">§ 3 Nr. 72 EStG frei</div>
            </div>
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <div className="text-[11px] text-slate-400">PV-Erzeugung</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-white">
                {pvMetrics.erzeugung.toLocaleString('de-DE')} kWh
              </div>
              <div className="tabular-nums text-[10px] text-slate-500">
                Einspeisung: {pvMetrics.einspeisung.toLocaleString('de-DE')} kWh
              </div>
            </div>
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <div className="text-[11px] text-slate-400">PV-Eigenverbrauch</div>
              <div className="tabular-nums mt-1 text-lg font-bold text-emerald-400">
                {pvMetrics.eigenverbrauch.toLocaleString('de-DE')} kWh
              </div>
              <div className="tabular-nums text-[10px] text-slate-500">Quote: {pvMetrics.quote} %</div>
            </div>
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Eigenheim-Status</span>
                <Home className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-1 text-sm font-semibold text-white">Privat / Getrennt</div>
              <div className="text-[10px] text-slate-500">Nicht in Anlage V / NK</div>
            </div>
          </div>

          {/* KI-Foto-Scan für Eigenheim-Zähler (kompakter + Button) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262E42] bg-[#141925] px-4 py-3 text-xs">
            <span className="text-slate-300">
              {scanning
                ? 'KI liest Eigenheim-Zählerfoto aus…'
                : 'Eigenheim-Zählerfoto scannen (Strom, PV, Wasser, Öl)'}
            </span>
            <UploadPlusMenu
              buttonLabel={scanning ? 'Scanne…' : 'Foto scannen'}
              onFileSelected={(f) => void handlePhotoScan(f, 'EIGENHEIM')}
              onOpenSettings={onOpenSettings}
              disabled={scanning}
            />
          </div>

          {/* Eigenheim Zählerkarten */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {data.eigenheim_zaehler.map((z) => {
              const isOel = z.kategorie === 'OELTANK';
              const cap = z.kapazitaet_liter || 7000;
              const oelPct = isOel ? Math.min(100, Math.round((z.aktueller_stand / cap) * 100)) : 0;

              return (
                <article
                  key={z.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#262E42] bg-[#141925] p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          {renderEhIcon(z.kategorie)}
                          <h3 className="text-sm font-semibold text-white">{z.bezeichnung}</h3>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          <span className="rounded bg-[#0E121B] px-1.5 py-0.5 font-medium text-[#FACC15]">
                            {z.kategorie}
                          </span>
                          {z.zaehlernummer && <span className="tabular-nums">Nr. {z.zaehlernummer}</span>}
                          <span>· Stand {formatDateDe(z.ablesedatum)}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isOel && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setKalTarget(z);
                                setKalDatum(todayIso());
                                setKalSkalaVorher(
                                  z.aktueller_skala_cm !== undefined
                                    ? String(z.aktueller_skala_cm)
                                    : ''
                                );
                                setKalSkalaNachher('');
                                setKalLieferschein(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#EAB308]/50 bg-[#EAB308]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#FACC15] hover:bg-[#EAB308]/20"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" /> Kalibrieren
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOelTarget(z);
                                setOelDatum(todayIso());
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-2.5 py-1.5 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15]"
                            >
                              <Flame className="h-3.5 w-3.5" /> Tanken
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEhReadTarget(z);
                            setEhDatum(todayIso());
                            setEhWert(String(z.aktueller_stand));
                            setEhNeben(
                              z.aktueller_nebenwert !== undefined ? String(z.aktueller_nebenwert) : ''
                            );
                            setEhNotiz('');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                        >
                          <Gauge className="h-3.5 w-3.5 text-[#EAB308]" /> Stand
                        </button>
                        <button
                          type="button"
                          title="Zähler bearbeiten"
                          onClick={() => {
                            setEditEhMeterId(z.id);
                            setNewEhKat(z.kategorie);
                            setNewEhName(z.bezeichnung);
                            setNewEhNr(z.zaehlernummer || '');
                            setNewEhStand(String(z.aktueller_stand));
                            setShowNewEhMeter(true);
                          }}
                          className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Zähler löschen"
                          onClick={() => {
                            if (window.confirm(`Zähler „${z.bezeichnung}“ wirklich löschen?`)) {
                              deleteEigenheimZaehler(z.id);
                            }
                          }}
                          className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-red-500/50 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Umschalter Aktuell <-> Liste direkt in der Kachel */}
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-lg border border-[#262E42] bg-[#0E121B] p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() =>
                            setCardViewMode((prev) => ({ ...prev, [z.id]: 'AKTUELL' }))
                          }
                          className={`rounded-md px-2 py-0.5 font-medium transition ${
                            (cardViewMode[z.id] || 'AKTUELL') === 'AKTUELL'
                              ? 'bg-[#EAB308] text-[#090B10]'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Aktuell
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCardViewMode((prev) => ({ ...prev, [z.id]: 'LISTE' }))
                          }
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition ${
                            cardViewMode[z.id] === 'LISTE'
                              ? 'bg-[#EAB308] text-[#090B10]'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <History className="h-2.5 w-2.5" />
                          Liste ({z.historie.length})
                        </button>
                      </div>
                    </div>

                    {/* Hauptwert ODER Zählerstands-Liste */}
                    {cardViewMode[z.id] === 'LISTE' ? (
                      <div className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-[#262E42] bg-[#0E121B] p-2.5 text-xs">
                        {z.historie.length === 0 ? (
                          <div className="py-3 text-center text-[11px] text-slate-500">
                            Noch keine historischen Ablesungen erfasst.
                          </div>
                        ) : (
                          (() => {
                            const sortedAsc = [...z.historie].sort((a, b) =>
                              a.datum.localeCompare(b.datum)
                            );
                            const rows = sortedAsc.map((h, idx) => {
                              const prevVal = idx > 0 ? sortedAsc[idx - 1].wert : undefined;
                              const diff = prevVal !== undefined ? h.wert - prevVal : undefined;
                              return { h, diff };
                            });
                            return rows.reverse().map(({ h, diff }, idx) => (
                              <div
                                key={`${h.datum}-${h.wert}-${idx}`}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#262E42]/70 bg-[#141925] px-2.5 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <div className="tabular-nums font-medium text-slate-200">
                                    {formatDateDe(h.datum)}
                                  </div>
                                  {h.notiz && (
                                    <div className="truncate text-[10px] text-slate-400">
                                      {h.notiz}
                                    </div>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <div className="tabular-nums text-right">
                                    <div className="font-semibold text-white">
                                      {h.wert.toLocaleString('de-DE')} {z.einheit}
                                      {isOel && (
                                        <span className="ml-1 text-[10px] text-[#FACC15]">
                                          ({Math.round((h.wert / cap) * (z.skala_max_cm || 170))} cm)
                                        </span>
                                      )}
                                    </div>
                                    {h.wert_neben !== undefined && (
                                      <div className="text-[10px] text-emerald-400">
                                        2.8.0: {h.wert_neben.toLocaleString('de-DE')} {z.einheit}
                                      </div>
                                    )}
                                    {diff !== undefined && diff !== 0 && (
                                      <div
                                        className={`text-[10px] ${
                                          diff > 0 ? 'text-emerald-400' : 'text-amber-300'
                                        }`}
                                      >
                                        {diff > 0 ? '+' : ''}
                                        {diff.toLocaleString('de-DE')} {z.einheit}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    title="Ablesung löschen"
                                    onClick={() => {
                                      if (window.confirm(`Ablesung vom ${formatDateDe(h.datum)} löschen?`)) {
                                        deleteEigenheimAblesung(z.id, h.datum, h.wert);
                                      }
                                    }}
                                    className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            ));
                          })()
                        )}
                      </div>
                    ) : (
                      <div className="mt-2.5 rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2.5">
                            <span className="tabular-nums text-2xl font-bold text-white">
                              {z.aktueller_stand.toLocaleString('de-DE')} {z.einheit}
                            </span>
                            {isOel && (
                              <span className="tabular-nums rounded-lg border border-[#EAB308]/30 bg-[#EAB308]/10 px-2 py-0.5 text-sm font-semibold text-[#FACC15]">
                                {(
                                  z.aktueller_skala_cm ??
                                  Math.round((z.aktueller_stand / cap) * (z.skala_max_cm || 170))
                                ).toLocaleString('de-DE')}{' '}
                                cm
                              </span>
                            )}
                          </div>
                          {isOel && (
                            <span
                              className={`tabular-nums text-xs font-semibold ${
                                oelPct <= 20 ? 'text-red-400' : 'text-[#FACC15]'
                              }`}
                            >
                              {oelPct} % von {cap.toLocaleString('de-DE')} L
                            </span>
                          )}
                        </div>

                        {isOel && (
                          <>
                            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#141925]">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  oelPct <= 20 ? 'bg-red-500' : 'bg-gradient-to-r from-[#EAB308] to-[#FACC15]'
                                }`}
                                style={{ width: `${oelPct}%` }}
                              />
                            </div>
                            <div className="tabular-nums mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                              <span>
                                Nutzbar: {Math.max(0, z.aktueller_stand - (z.reserve_bodensatz_liter || 0)).toLocaleString('de-DE')} L
                                {z.reserve_bodensatz_liter ? ` (Reserve ${z.reserve_bodensatz_liter} L)` : ''}
                              </span>
                              <span>
                                Skala:{' '}
                                {z.aktueller_skala_cm ??
                                  Math.round((z.aktueller_stand / cap) * (z.skala_max_cm || 170))}
                                /{z.skala_max_cm || 170} cm · {(z.kalibrierpunkte || []).length} Stützpunkte
                              </span>
                            </div>
                          </>
                        )}

                        {z.aktueller_nebenwert !== undefined && (
                          <div className="mt-2 flex items-center justify-between border-t border-[#262E42] pt-2 text-xs">
                            <span className="text-slate-400">
                              {z.nebenwert_label || 'OBIS 2.8.0 (Einspeisung)'}
                            </span>
                            <span className="tabular-nums font-semibold text-emerald-400">
                              {z.aktueller_nebenwert.toLocaleString('de-DE')} {z.einheit}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Letzte Öl-Betankungen */}
                    {isOel && z.betankungen && z.betankungen.length > 0 && (
                      <div className="mt-2.5 space-y-1">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          Letzte Betankungen
                        </div>
                        {z.betankungen.slice(0, 2).map((b) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between rounded-lg bg-[#0E121B]/70 px-2.5 py-1.5 text-[11px] text-slate-300"
                          >
                            <span>
                              {formatDateDe(b.datum)} · +{b.liter.toLocaleString('de-DE')} L ({b.lieferant})
                            </span>
                            <span className="tabular-nums font-medium text-[#FACC15]">
                              {formatEur(b.gesamt_betrag)} ({b.preis_pro_liter.toFixed(2)} €/L)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================== SEGMENT 2: EIGENHEIM STEUER (§ 35a EStG + PV) ===================== */}
      {subTab === 'EH_STEUER' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262E42] bg-[#141925] p-3">
            <div className="flex items-center gap-1.5">
              {[2024, 2025, 2026, 2027].map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setEhSteuerJahr(y)}
                  className={`tabular-nums rounded-lg px-2.5 py-1 text-xs font-medium ${
                    ehSteuerJahr === y
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'bg-[#0E121B] text-slate-400 hover:text-white'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-emerald-400">
              Strikt getrennt von Anlage V (Vermietung)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {/* § 35a Abs. 3 Handwerker */}
            <div className="rounded-2xl border border-[#EAB308]/35 bg-[#141925] p-4">
              <div className="text-[11px] text-slate-400">§ 35a Abs. 3 Handwerker (20 % Lohn)</div>
              <div className="tabular-nums mt-1 text-xl font-bold text-[#FACC15]">
                {formatEur(ehSteuerCalc.handwerkerBonus)}
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0E121B]">
                <div
                  className="h-full rounded-full bg-[#EAB308]"
                  style={{ width: `${ehSteuerCalc.handwerkerPct}%` }}
                />
              </div>
              <div className="tabular-nums mt-1 text-[10px] text-slate-400">
                Lohnanteil: {formatEur(ehSteuerCalc.handwerkerLohn)} · Max. 1.200 €/Jahr
              </div>
            </div>

            {/* § 35a Abs. 2 Haushaltsnah */}
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
              <div className="text-[11px] text-slate-400">§ 35a Abs. 2 Haushaltsnah (20 %)</div>
              <div className="tabular-nums mt-1 text-xl font-bold text-emerald-400">
                {formatEur(ehSteuerCalc.haushaltBonus)}
              </div>
              <div className="tabular-nums mt-2 text-[10px] text-slate-400">
                Lohnanteil: {formatEur(ehSteuerCalc.haushaltLohn)} · Max. 4.000 €/Jahr
              </div>
            </div>

            {/* PV-Hinweis */}
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
              <div className="text-[11px] text-slate-400">PV-Anlage (18,6 kWp)</div>
              <div className="mt-1 text-sm font-semibold text-white">Einkommensteuerfrei</div>
              <div className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
                Gemäß § 3 Nr. 72 EStG (&le; 30 kWp EFH) keine EÜR nötig. Handwerker-Lohnanteil für
                Wartung ggf. nach § 35a ansetzbar.
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Eigenheim-Belege {ehSteuerJahr} ({ehSteuerCalc.items.length})
            </h3>
            {ehSteuerCalc.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-6 text-center text-xs text-slate-500">
                Noch keine § 35a / Eigenheim-Steuerbelege für {ehSteuerJahr} erfasst.
              </div>
            ) : (
              <div className="space-y-2">
                {ehSteuerCalc.items.map((b) => (
                  <div
                    key={b.beleg_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-white">{b.bezeichnung}</span>
                        {b.ueberwiesen ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Überwiesen
                          </span>
                        ) : (
                          <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300">
                            Bar (nicht § 35a-fähig)
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="tabular-nums">{formatDateDe(b.datum)}</span>
                        <span className="rounded bg-[#141925] px-1.5 py-0.5 text-[#FACC15]">
                          {b.kategorie}
                        </span>
                        {b.anbieter && <span>· {b.anbieter}</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="tabular-nums text-right">
                        <div className="text-sm font-semibold text-white">
                          {formatEur(b.gesamt_betrag)}
                        </div>
                        <div className="text-[10px] text-emerald-400">
                          Lohn § 35a: {formatEur(b.lohnanteil_betrag)}
                        </div>
                      </div>
                      <button
                        type="button"
                        title="Beleg bearbeiten"
                        onClick={() => {
                          setEditEhSteuerId(b.beleg_id);
                          setEhStKat(b.kategorie);
                          setEhStDatum(b.datum);
                          setEhStBez(b.bezeichnung);
                          setEhStAnbieter(b.anbieter || '');
                          setEhStGesamt(String(b.gesamt_betrag));
                          setEhStLohn(String(b.lohnanteil_betrag));
                          setEhStUeberwiesen(b.ueberwiesen);
                          setShowEhSteuerModal(true);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-[#FACC15]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Beleg löschen"
                        onClick={() => {
                          if (window.confirm(`Beleg „${b.bezeichnung}“ wirklich löschen?`)) {
                            deleteEigenheimSteuerBeleg(b.beleg_id);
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
      )}

      {/* ===================== SEGMENT 3: VERMIETUNG-STROMZÄHLER (INTERN + ZÄHLERTAUSCH) ===================== */}
      {subTab === 'VERMIETUNG' && (
        <div className="space-y-4">
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#EAB308]/35 bg-[#EAB308]/10 px-3 py-1.5 text-[11px] font-semibold text-[#FACC15]">
            <Lock className="h-3.5 w-3.5" />
            EXKLUSIV EIGENTÜMER · NIEMALS IN MIETER-NK
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262E42] bg-[#141925] px-4 py-3 text-xs">
            <span className="text-slate-300">
              {scanning
                ? 'KI erkennt Zählernummer & OBIS 1.8.1 / 1.8.2…'
                : 'KI-Zählerfoto-Scan (mit Referenzbild-Abgleich & Tausch-Erkennung)'}
            </span>
            <UploadPlusMenu
              buttonLabel={scanning ? 'Scanne…' : 'Zähler scannen'}
              onFileSelected={(f) => void handlePhotoScan(f, 'VERMIETUNG')}
              onOpenSettings={onOpenSettings}
              disabled={scanning}
            />
          </div>

          {plausibilityWarning && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{plausibilityWarning}</span>
              </div>
              <button
                type="button"
                onClick={() => setPlausibilityWarning(null)}
                className="text-amber-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {scanning && (
            <div className="flex items-center gap-2 text-xs text-[#FACC15]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <Sparkles className="h-3.5 w-3.5" /> Lese Zählernummer &amp; Stände aus…
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {activeMeters.map((z) => {
              const pinVisible = Boolean(showPinMap[z.zaehler_id]);
              const isDigital = z.typ === 'DIGITAL_HT_NT';
              const isWater = z.typ === 'WASSERZAEHLER' || z.einheit === 'm³';
              const unit = isWater ? 'm³' : 'kWh';

              return (
                <article
                  key={z.zaehler_id}
                  className="rounded-2xl border border-[#262E42] bg-[#141925] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        {isWater ? (
                          <Droplets className="h-4 w-4 text-sky-400" />
                        ) : (
                          <Zap className="h-4 w-4 text-[#FACC15]" />
                        )}
                        <span className="tabular-nums text-sm font-semibold text-white">
                          {z.zaehlernummer}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="rounded bg-[#0E121B] px-1.5 py-0.5 text-[#FACC15]">
                          {getWohnungLabel(z.wohnung_id, data.wohnungen)}
                        </span>
                        <span className="rounded bg-[#0E121B] px-1.5 py-0.5">
                          {isWater
                            ? 'Wasserzähler (m³)'
                            : isDigital
                              ? 'Digital HT/NT'
                              : 'Drehstrom Analog'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        title="Referenzfoto & Referenzwert für KI-Scan hinterlegen"
                        onClick={() => {
                          setRefTarget(z);
                          setRefWert(z.referenz_wert || '');
                          setRefFile(null);
                        }}
                        className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] ${
                          z.referenz_bild_blob_id
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-[#262E42] bg-[#0E121B] text-slate-400 hover:border-[#EAB308]/60 hover:text-[#FACC15]'
                        }`}
                      >
                        <Camera className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Zählertausch durchführen"
                        onClick={() => {
                          setAddMode('TAUSCH');
                          setExchangeOldId(z.zaehler_id);
                          setZWhgId(z.wohnung_id);
                          setZTyp(z.typ);
                          setShowAddModal(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-2 py-1.5 text-[11px] text-slate-300 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                      >
                        <RefreshCw className="h-3 w-3" /> Tausch
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReadingTarget(z);
                          setRDatum(todayIso());
                          setRHt(z.letzter_stand_ht !== undefined ? String(z.letzter_stand_ht) : '');
                          setRNt(z.letzter_stand_nt !== undefined ? String(z.letzter_stand_nt) : '');
                          setRGesamt(
                            z.letzter_stand_gesamt !== undefined
                              ? String(z.letzter_stand_gesamt)
                              : ''
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                      >
                        <Gauge className="h-3.5 w-3.5 text-[#EAB308]" /> Ablesen
                      </button>
                      <button
                        type="button"
                        title="Zähler bearbeiten"
                        onClick={() => {
                          setEditRentMeterId(z.zaehler_id);
                          setAddMode('NEU');
                          setZWhgId(z.wohnung_id);
                          setZNr(z.zaehlernummer);
                          setZTyp(z.typ);
                          setZPin(z.pin || '');
                          setZHt(z.letzter_stand_ht !== undefined ? String(z.letzter_stand_ht) : '');
                          setZNt(z.letzter_stand_nt !== undefined ? String(z.letzter_stand_nt) : '');
                          setZGesamt(
                            z.letzter_stand_gesamt !== undefined ? String(z.letzter_stand_gesamt) : ''
                          );
                          setShowAddModal(true);
                        }}
                        className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Zähler löschen"
                        onClick={() => {
                          if (window.confirm(`Zähler „${z.zaehlernummer}“ wirklich löschen?`)) {
                            deleteStromzaehler(z.zaehler_id);
                          }
                        }}
                        className="rounded-xl border border-[#262E42] bg-[#0E121B] p-1.5 text-slate-400 hover:border-red-500/50 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Umschalter Aktuell <-> Liste */}
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-[#262E42] bg-[#0E121B] p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() =>
                          setCardViewMode((prev) => ({ ...prev, [z.zaehler_id]: 'AKTUELL' }))
                        }
                        className={`rounded-md px-2 py-0.5 font-medium transition ${
                          (cardViewMode[z.zaehler_id] || 'AKTUELL') === 'AKTUELL'
                            ? 'bg-[#EAB308] text-[#090B10]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Aktuell
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCardViewMode((prev) => ({ ...prev, [z.zaehler_id]: 'LISTE' }))
                        }
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition ${
                          cardViewMode[z.zaehler_id] === 'LISTE'
                            ? 'bg-[#EAB308] text-[#090B10]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <History className="h-2.5 w-2.5" />
                        Liste ({z.historie.length})
                      </button>
                    </div>
                  </div>

                  {cardViewMode[z.zaehler_id] === 'LISTE' ? (
                    <div className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-[#262E42] bg-[#0E121B] p-2.5 text-xs">
                      {z.historie.length === 0 ? (
                        <div className="py-3 text-center text-[11px] text-slate-500">
                          Noch keine historischen Ablesungen erfasst.
                        </div>
                      ) : (
                        [...z.historie]
                          .sort((a, b) => b.datum.localeCompare(a.datum))
                          .map((h, idx) => (
                            <div
                              key={`${h.datum}-${idx}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#262E42]/70 bg-[#141925] px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="tabular-nums font-medium text-slate-200">
                                  {formatDateDe(h.datum)}
                                </div>
                                {h.notiz && (
                                  <div className="truncate text-[10px] text-slate-400">
                                    {h.notiz}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <div className="tabular-nums text-right font-semibold text-white">
                                  {h.stand_ht !== undefined || h.stand_nt !== undefined ? (
                                    <div>
                                      HT {h.stand_ht?.toLocaleString('de-DE') ?? '–'} / NT{' '}
                                      {h.stand_nt?.toLocaleString('de-DE') ?? '–'} {unit}
                                    </div>
                                  ) : (
                                    <div>
                                      {h.stand_gesamt !== undefined
                                        ? `${h.stand_gesamt.toLocaleString('de-DE')} ${unit}`
                                        : '–'}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  title="Ablesung löschen"
                                  onClick={() => {
                                    if (window.confirm(`Ablesung vom ${formatDateDe(h.datum)} löschen?`)) {
                                      deleteZaehlerAblesung(
                                        z.zaehler_id,
                                        h.datum,
                                        h.stand_gesamt ?? h.stand_ht
                                      );
                                    }
                                  }}
                                  className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  ) : (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      {isDigital ? (
                        <>
                          <div className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
                            <div className="text-[10px] uppercase tracking-wider text-slate-400">
                              OBIS 1.8.1 (HT)
                            </div>
                            <div className="tabular-nums mt-0.5 text-lg font-bold text-white">
                              {z.letzter_stand_ht !== undefined
                                ? `${z.letzter_stand_ht.toLocaleString('de-DE')} ${unit}`
                                : '–'}
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
                            <div className="text-[10px] uppercase tracking-wider text-slate-400">
                              OBIS 1.8.2 (NT)
                            </div>
                            <div className="tabular-nums mt-0.5 text-lg font-bold text-white">
                              {z.letzter_stand_nt !== undefined
                                ? `${z.letzter_stand_nt.toLocaleString('de-DE')} ${unit}`
                                : '–'}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="col-span-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            {isWater ? 'Zählerstand (Wasser)' : 'Gesamtstand (Analog)'}
                          </div>
                          <div className="tabular-nums mt-0.5 text-lg font-bold text-white">
                            {z.letzter_stand_gesamt !== undefined
                              ? `${z.letzter_stand_gesamt.toLocaleString('de-DE')} ${unit}`
                              : '–'}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-3">
                      <span>Stand: {formatDateDe(z.ablesedatum)}</span>
                      {z.pin && (
                        <button
                          type="button"
                          onClick={() =>
                            setShowPinMap((prev) => ({
                              ...prev,
                              [z.zaehler_id]: !prev[z.zaehler_id],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded bg-[#0E121B] px-2 py-0.5 font-mono text-slate-200 hover:text-[#FACC15]"
                        >
                          PIN: {pinVisible ? z.pin : '••••'}
                          {pinVisible ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                      )}
                    </div>

                    {z.gps_lat !== undefined && z.gps_lng !== undefined && (
                      <a
                        href={`https://maps.google.com/?q=${z.gps_lat},${z.gps_lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-[#FACC15]"
                      >
                        <MapPin className="h-3 w-3 text-[#EAB308]" />
                        <span className="max-w-[190px] truncate">
                          {z.gps_adresse || 'GPS-Standort'}
                        </span>
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Ausgebaute / Historische Zähler (nach Zählertausch) */}
          {oldMeters.length > 0 && (
            <div className="rounded-2xl border border-[#262E42] bg-[#141925] p-3.5">
              <button
                type="button"
                onClick={() => setShowOldMeters((s) => !s)}
                className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                <History className="h-3.5 w-3.5" />
                {showOldMeters
                  ? 'Ausgebaute Zähler ausblenden'
                  : `${oldMeters.length} ausgebaute Zähler (Historie) anzeigen`}
              </button>
              {showOldMeters && (
                <div className="mt-2.5 space-y-1.5">
                  {oldMeters.map((om) => (
                    <div
                      key={om.zaehler_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0E121B] px-3 py-2 text-xs text-slate-400"
                    >
                      <span>
                        <strong className="text-slate-300">{om.zaehlernummer}</strong> (
                        {getWohnungLabel(om.wohnung_id, data.wohnungen)})
                      </span>
                      <span>
                        Ausgebaut {formatDateDe(om.ausbaudatum)} → ersetzt durch{' '}
                        <strong className="text-[#FACC15]">{om.ersetzt_durch || '–'}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Eigenheim-Akte Modal */}
      <AkteModal wohnungId={akteTarget} onClose={() => setAkteTarget(null)} />

      {/* Modal: Öltank Kalibrierung (Vorher/Nachher-Skala + Betankung + Lieferschein) */}
      {kalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setKalTarget(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const skalaNach = Number(kalSkalaNachher.replace(',', '.')) || 0;
              const getankt = Number(kalGetankt.replace(',', '.')) || 0;
              const vorherLiter = kalSkalaVorher.trim()
                ? interpolateOilLiters(Number(kalSkalaVorher.replace(',', '.')), kalTarget)
                : kalTarget.aktueller_stand;
              const nachherLiter = Math.min(
                kalTarget.kapazitaet_liter || 7000,
                Math.round(vorherLiter + getankt)
              );
              await addOelKalibrierung(kalTarget.id, {
                datum: kalDatum,
                skala_cm: skalaNach,
                liter: nachherLiter,
                getankt_liter: getankt > 0 ? getankt : undefined,
                preis_pro_liter: kalPreis ? Number(kalPreis.replace(',', '.')) : undefined,
                lieferant: kalLieferant.trim() || undefined,
                lieferscheinFile: kalLieferschein,
              });
              setKalTarget(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">⛽ Tankvorgang kalibrieren</h3>
              <button type="button" onClick={() => setKalTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Datum</label>
                <input
                  type="date"
                  value={kalDatum}
                  onChange={(e) => setKalDatum(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Skala vorher (cm)</label>
                <input
                  inputMode="decimal"
                  value={kalSkalaVorher}
                  onChange={(e) => setKalSkalaVorher(e.target.value)}
                  placeholder="z.B. 55"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Skala nachher (cm) *</label>
                <input
                  required
                  inputMode="decimal"
                  value={kalSkalaNachher}
                  onChange={(e) => setKalSkalaNachher(e.target.value)}
                  placeholder="z.B. 128"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Getankte Liter *</label>
                <input
                  required
                  inputMode="decimal"
                  value={kalGetankt}
                  onChange={(e) => setKalGetankt(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Preis (€ / Liter)</label>
                <input
                  inputMode="decimal"
                  value={kalPreis}
                  onChange={(e) => setKalPreis(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Lieferant</label>
                <input
                  value={kalLieferant}
                  onChange={(e) => setKalLieferant(e.target.value)}
                  placeholder="z.B. Heizöl-Express"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2">
              <span className="truncate text-[11px] text-slate-300">
                {kalLieferschein
                  ? `Lieferschein: ${kalLieferschein.name}`
                  : 'Optional: Lieferschein-Foto / PDF'}
              </span>
              <UploadPlusMenu
                buttonLabel="Anhängen"
                onFileSelected={(f) => setKalLieferschein(f)}
                onOpenSettings={onOpenSettings}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setKalTarget(null)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                Stützpunkt speichern
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Zähler-Referenzbild (Visual Few-Shot) */}
      {refTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRefTarget(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              let blobId = refTarget.referenz_bild_blob_id;
              if (refFile) {
                blobId = `ref_${refTarget.zaehler_id}`;
                await saveLocalBlob(blobId, refFile.dataUrl);
              }
              updateStromzaehler(refTarget.zaehler_id, {
                referenz_bild_blob_id: blobId,
                referenz_wert: refWert.trim() || undefined,
              });
              setRefTarget(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Referenzfoto · {refTarget.zaehlernummer}
              </h3>
              <button type="button" onClick={() => setRefTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Wird bei künftigen Scans als visuelle Vorlage an Gemini gesendet (Visual Few-Shot).
            </p>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Bekannter Referenzwert (z.B. HT 14822.4 / NT 6214.8)
              </label>
              <input
                value={refWert}
                onChange={(e) => setRefWert(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2">
              <span className="truncate text-[11px] text-slate-300">
                {refFile
                  ? refFile.name
                  : refTarget.referenz_bild_blob_id
                  ? 'Referenzfoto gespeichert'
                  : 'Referenzfoto wählen'}
              </span>
              <UploadPlusMenu
                buttonLabel="Foto"
                onFileSelected={(f) => setRefFile(f)}
                onOpenSettings={onOpenSettings}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRefTarget(null)}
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

      {/* Modal: Eigenheim Stand ablesen */}
      {ehReadTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEhReadTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordEigenheimAblesung(ehReadTarget.id, {
                datum: ehDatum,
                wert: Number(ehWert.replace(',', '.')) || 0,
                wert_neben: ehNeben.trim() ? Number(ehNeben.replace(',', '.')) : undefined,
                notiz: ehNotiz.trim() || undefined,
              });
              setEhReadTarget(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">{ehReadTarget.bezeichnung}</h3>
              <button type="button" onClick={() => setEhReadTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Datum</label>
              <input
                type="date"
                value={ehDatum}
                onChange={(e) => setEhDatum(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Aktueller Stand ({ehReadTarget.einheit})
              </label>
              <input
                required
                inputMode="decimal"
                value={ehWert}
                onChange={(e) => setEhWert(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            {ehReadTarget.kategorie === 'STROM' && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  OBIS 2.8.0 PV-Einspeisung (kWh, optional)
                </label>
                <input
                  inputMode="decimal"
                  value={ehNeben}
                  onChange={(e) => setEhNeben(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Notiz (optional)</label>
              <input
                value={ehNotiz}
                onChange={(e) => setEhNotiz(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEhReadTarget(null)}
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

      {/* Modal: Öltank Betankung (7.000 L) */}
      {oelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOelTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const liter = Number(oelLiter.replace(',', '.')) || 0;
              const preis = Number(oelPreis.replace(',', '.')) || 0;
              addOelBetankung(oelTarget.id, {
                datum: oelDatum,
                liter,
                preis_pro_liter: preis,
                gesamt_betrag: Math.round(liter * preis * 100) / 100,
                lieferant: oelLieferant.trim() || 'Heizöl-Lieferant',
              });
              setOelTarget(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Öltank Betankung erfassen</h3>
              <button type="button" onClick={() => setOelTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Datum</label>
                <input
                  type="date"
                  value={oelDatum}
                  onChange={(e) => setOelDatum(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Getankte Liter</label>
                <input
                  required
                  inputMode="decimal"
                  value={oelLiter}
                  onChange={(e) => setOelLiter(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Preis (€ / Liter)</label>
                <input
                  required
                  inputMode="decimal"
                  value={oelPreis}
                  onChange={(e) => setOelPreis(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Lieferant</label>
                <input
                  value={oelLieferant}
                  onChange={(e) => setOelLieferant(e.target.value)}
                  placeholder="z.B. Heizöl-Express"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOelTarget(null)}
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

      {/* Modal: Weiterer Eigenheim-Zähler (z.B. Gartenwasser, Wallbox) */}
      {showNewEhMeter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowNewEhMeter(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newEhName.trim()) return;
              if (editEhMeterId) {
                updateEigenheimZaehler(editEhMeterId, {
                  kategorie: newEhKat,
                  bezeichnung: newEhName.trim(),
                  zaehlernummer: newEhNr.trim() || undefined,
                  einheit: newEhKat === 'WASSER' ? 'm³' : newEhKat === 'OELTANK' ? 'L' : 'kWh',
                  aktueller_stand: Number(newEhStand.replace(',', '.')) || 0,
                });
                setEditEhMeterId(null);
              } else {
                addEigenheimZaehler({
                  kategorie: newEhKat,
                  bezeichnung: newEhName.trim(),
                  zaehlernummer: newEhNr.trim() || undefined,
                  einheit: newEhKat === 'WASSER' ? 'm³' : newEhKat === 'OELTANK' ? 'L' : 'kWh',
                  aktueller_stand: Number(newEhStand.replace(',', '.')) || 0,
                  kapazitaet_liter: newEhKat === 'OELTANK' ? 7000 : undefined,
                  skala_max_cm: newEhKat === 'OELTANK' ? 170 : undefined,
                  ablesedatum: todayIso(),
                });
              }
              setShowNewEhMeter(false);
              setNewEhName('');
              setNewEhNr('');
              setNewEhStand('');
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Eigenheim-Zähler hinzufügen</h3>
              <button type="button" onClick={() => setShowNewEhMeter(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              <select
                value={newEhKat}
                onChange={(e) => setNewEhKat(e.target.value as EigenheimZaehlerKategorie)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              >
                <option value="WASSER">Wasser (z.B. Gartenwasser m³)</option>
                <option value="STROM">Strom (z.B. Wallbox / Wärmepumpe kWh)</option>
                <option value="PV">PV-Anlage (kWh)</option>
                <option value="OELTANK">Öltank (Liter)</option>
              </select>
              <input
                required
                value={newEhName}
                onChange={(e) => setNewEhName(e.target.value)}
                placeholder="Bezeichnung (z.B. Gartenwasserzähler)"
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
              <input
                value={newEhNr}
                onChange={(e) => setNewEhNr(e.target.value)}
                placeholder="Zählernummer (optional)"
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
              <input
                inputMode="decimal"
                value={newEhStand}
                onChange={(e) => setNewEhStand(e.target.value)}
                placeholder="Aktueller Stand"
                className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewEhMeter(false)}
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

      {/* Modal: + Eigenheim § 35a Beleg */}
      {showEhSteuerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowEhSteuerModal(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!ehStBez.trim()) return;
              const gesamt = Number(ehStGesamt.replace(',', '.')) || 0;
              const lohn = ehStLohn.trim() ? Number(ehStLohn.replace(',', '.')) || 0 : gesamt;
              const ehStPayload = {
                steuerjahr: ehSteuerJahr,
                datum: ehStDatum,
                kategorie: ehStKat,
                bezeichnung: ehStBez.trim(),
                anbieter: ehStAnbieter.trim() || undefined,
                gesamt_betrag: gesamt,
                lohnanteil_betrag: lohn,
                material_betrag: Math.max(0, Math.round((gesamt - lohn) * 100) / 100),
                ueberwiesen: ehStUeberwiesen,
              };
              if (editEhSteuerId) {
                updateEigenheimSteuerBeleg(editEhSteuerId, ehStPayload);
                setEditEhSteuerId(null);
              } else {
                addEigenheimSteuerBeleg(ehStPayload);
              }
              setShowEhSteuerModal(false);
              setEhStBez('');
              setEhStAnbieter('');
              setEhStGesamt('');
              setEhStLohn('');
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Eigenheim Steuerbeleg (§ 35a)</h3>
              <button
                type="button"
                onClick={() => setShowEhSteuerModal(false)}
                className="text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Kategorie</label>
                <select
                  value={ehStKat}
                  onChange={(e) => setEhStKat(e.target.value as EigenheimSteuerKategorie)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="HANDWERKER_35A">§ 35a Abs. 3 Handwerkerleistung (20 % Lohn)</option>
                  <option value="HAUSHALTSNAH_35A">§ 35a Abs. 2 Haushaltsnahe Dienstleistung</option>
                  <option value="PV_ANLAGE">PV-Anlage (Wartung / Versicherung)</option>
                  <option value="SONSTIGES_EIGENHEIM">Sonstiges Eigenheim</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Bezeichnung</label>
                <input
                  required
                  value={ehStBez}
                  onChange={(e) => setEhStBez(e.target.value)}
                  placeholder="z.B. Heizungswartung, Schornsteinfeger"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Anbieter / Firma</label>
                <input
                  value={ehStAnbieter}
                  onChange={(e) => setEhStAnbieter(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Rechnungsdatum</label>
                <input
                  type="date"
                  value={ehStDatum}
                  onChange={(e) => setEhStDatum(e.target.value)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Gesamtbetrag (€)</label>
                <input
                  required
                  inputMode="decimal"
                  value={ehStGesamt}
                  onChange={(e) => setEhStGesamt(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Lohnanteil § 35a (€)
                </label>
                <input
                  inputMode="decimal"
                  value={ehStLohn}
                  onChange={(e) => setEhStLohn(e.target.value)}
                  placeholder="inkl. Fahrtkosten"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              <label className="col-span-2 flex items-center gap-2 pt-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={ehStUeberwiesen}
                  onChange={(e) => setEhStUeberwiesen(e.target.checked)}
                  className="accent-[#EAB308]"
                />
                Unbar per Überweisung bezahlt (Pflicht für § 35a EStG)
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowEhSteuerModal(false)}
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

      {/* Modal: + Vermietung-Stromzähler (3-Wege: Erstanlage | Zählertausch | + Neue Wohnung) */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
        >
          <form
            onSubmit={handleCreateOrExchangeZaehler}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Stromzähler anlegen / tauschen</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3-Wege Modus */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setAddMode('NEU')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  addMode === 'NEU'
                    ? 'bg-[#EAB308] text-[#090B10]'
                    : 'border border-[#262E42] bg-[#0E121B] text-slate-300'
                }`}
              >
                Erstanlage
              </button>
              {activeMeters.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAddMode('TAUSCH')}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    addMode === 'TAUSCH'
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'border border-[#262E42] bg-[#0E121B] text-slate-300'
                  }`}
                >
                  Zählertausch
                </button>
              )}
              <button
                type="button"
                onClick={() => setAddMode('NEUE_WHG')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  addMode === 'NEUE_WHG'
                    ? 'bg-[#EAB308] text-[#090B10]'
                    : 'border border-[#262E42] bg-[#0E121B] text-slate-300'
                }`}
              >
                + Neue Wohnung
              </button>
            </div>

            {addMode === 'TAUSCH' && activeMeters.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Ausgebauter Zähler (wird archiviert)
                  </label>
                  <select
                    value={exchangeOldId}
                    onChange={(e) => setExchangeOldId(e.target.value)}
                    className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-white"
                  >
                    {activeMeters.map((m) => (
                      <option key={m.zaehler_id} value={m.zaehler_id}>
                        {m.zaehlernummer} ({getWohnungLabel(m.wohnung_id, data.wohnungen)})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  value={exchangeEndstand}
                  onChange={(e) => setExchangeEndstand(e.target.value)}
                  placeholder="Optional: Ausbau-Endstand / Notiz"
                  className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-white"
                />
              </div>
            )}

            {addMode === 'NEUE_WHG' && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-2.5">
                <input
                  value={quickWhgNr}
                  onChange={(e) => setQuickWhgNr(e.target.value)}
                  placeholder="Whg-Nr (z.B. 006)"
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                />
                <input
                  required
                  value={quickWhgLage}
                  onChange={(e) => setQuickWhgLage(e.target.value)}
                  placeholder="Lage (z.B. EG rechts)"
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                />
                <input
                  value={quickWhgStrasse}
                  onChange={(e) => setQuickWhgStrasse(e.target.value)}
                  placeholder="Straße / Hausnr."
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                />
                <select
                  value={quickWhgOwner}
                  onChange={(e) => setQuickWhgOwner(e.target.value as 'ICH' | 'MUTTER')}
                  className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
                >
                  <option value="ICH">ICH</option>
                  <option value="MUTTER">MUTTER</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-400">Neue Zählernummer</label>
                <input
                  required
                  value={zNr}
                  onChange={(e) => setZNr(e.target.value)}
                  placeholder="z.B. 1 LGZ00 6025 8331"
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
              {addMode === 'NEU' && (
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Objekt</label>
                  <select
                    value={zWhgId}
                    onChange={(e) => setZWhgId(e.target.value)}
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
              )}
              <div className={addMode === 'NEU' ? '' : 'col-span-2'}>
                <label className="mb-1 block text-[11px] text-slate-400">Typ</label>
                <select
                  value={zTyp}
                  onChange={(e) => setZTyp(e.target.value as StromzaehlerTyp)}
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                >
                  <option value="DIGITAL_HT_NT">Digital HT/NT (1.8.1/1.8.2)</option>
                  <option value="DREHSTROM_ANALOG">Drehstrom Analog (kWh)</option>
                  <option value="WASSERZAEHLER">Wasserzähler (m³)</option>
                </select>
              </div>

              {zTyp === 'DIGITAL_HT_NT' ? (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Stand HT (1.8.1)</label>
                    <input
                      inputMode="decimal"
                      value={zHt}
                      onChange={(e) => setZHt(e.target.value)}
                      className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Stand NT (1.8.2)</label>
                    <input
                      inputMode="decimal"
                      value={zNt}
                      onChange={(e) => setZNt(e.target.value)}
                      className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] text-slate-400">Zähler-PIN (optional)</label>
                    <input
                      value={zPin}
                      onChange={(e) => setZPin(e.target.value)}
                      placeholder="4-stellige PIN"
                      className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                    />
                  </div>
                </>
              ) : (
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] text-slate-400">Zählerstand Gesamt (kWh)</label>
                  <input
                    inputMode="decimal"
                    value={zGesamt}
                    onChange={(e) => setZGesamt(e.target.value)}
                    className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  />
                </div>
              )}

              <div className="col-span-2">
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] text-slate-400">Standort / GPS</label>
                  <button
                    type="button"
                    disabled={locating}
                    onClick={async () => {
                      const gps = await captureGps();
                      if (gps) {
                        setZLat(gps.lat);
                        setZLng(gps.lng);
                        setZAdresse(gps.adresse);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FACC15]"
                  >
                    {locating ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <MapPin className="h-3 w-3" />
                    )}
                    GPS erfassen
                  </button>
                </div>
                <input
                  value={zAdresse}
                  onChange={(e) => setZAdresse(e.target.value)}
                  placeholder="z.B. Bahnhofstr. 18 (Keller links)"
                  className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-[#262E42] px-3 py-2 text-slate-300"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#EAB308] px-4 py-2 font-semibold text-[#090B10]"
              >
                {addMode === 'TAUSCH' ? 'Zählertausch speichern' : 'Speichern'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: + Ablesung Vermietung */}
      {readingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setReadingTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveReading}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Ablesung · {readingTarget.zaehlernummer}
              </h3>
              <button type="button" onClick={() => setReadingTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Ablesedatum</label>
              <input
                type="date"
                value={rDatum}
                onChange={(e) => setRDatum(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            {readingTarget.typ === 'DIGITAL_HT_NT' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">OBIS 1.8.1 (HT)</label>
                  <input
                    inputMode="decimal"
                    value={rHt}
                    onChange={(e) => setRHt(e.target.value)}
                    className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">OBIS 1.8.2 (NT)</label>
                  <input
                    inputMode="decimal"
                    value={rNt}
                    onChange={(e) => setRNt(e.target.value)}
                    className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Gesamtstand (kWh)</label>
                <input
                  required
                  inputMode="decimal"
                  value={rGesamt}
                  onChange={(e) => setRGesamt(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Notiz (optional)</label>
              <input
                value={rNotiz}
                onChange={(e) => setRNotiz(e.target.value)}
                placeholder="z.B. Kellerablesung"
                className="w-full rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReadingTarget(null)}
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
