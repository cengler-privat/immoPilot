import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { EMPTY_DATA_STATE, SEED_DATA_STATE } from '../data/seedData';
import { parseNaturalCommand } from '../services/geminiService';
import { fetchAllFromSheets, syncAllToSheets, triggerGmailSync, uploadFileToDrive } from '../services/googleSync';
import { saveLocalBlob } from '../services/localBlobStore';
import type {
  Aktivitaet,
  AppSettings,
  DocumentAnalysisResult,
  Dokument,
  EigenheimSteuerBeleg,
  EigenheimZaehler,
  EmailEingang,
  ImmoDataState,
  KiIntentResult,
  KiProtokoll,
  Kontakt,
  Mieter,
  NkAbrechnung,
  OelBetankung,
  ProtokollQuelle,
  SteuerBeleg,
  Stromzaehler,
  UploadedSourceFile,
  Wohnung,
} from '../types/immo';
import { calcVorauszahlungenFuerJahr, generateId, getZeitraumInJahr, isMieterAktiv, todayIso } from '../utils/format';

const STORAGE_DATA_KEY = 'immopilot_data_v1';
const STORAGE_SETTINGS_KEY = 'immopilot_settings_v1';
const STORAGE_PENDING_SYNC_KEY = 'immopilot_pending_sync_v1';

type DataSnapshot = Omit<ImmoDataState, 'ki_protokoll'>;

function extractSnapshot(state: ImmoDataState): DataSnapshot {
  return {
    wohnungen: state.wohnungen,
    mieter: state.mieter,
    kontakte: state.kontakte,
    aktivitaeten: state.aktivitaeten,
    dokumente: state.dokumente,
    stromzaehler: state.stromzaehler,
    nk_abrechnungen: state.nk_abrechnungen,
    steuer_belege: state.steuer_belege,
    eigenheim_zaehler: state.eigenheim_zaehler,
    eigenheim_steuer: state.eigenheim_steuer,
    email_posteingang: state.email_posteingang,
  };
}

function defaultSettings(): AppSettings {
  const env = import.meta.env;
  return {
    geminiApiKey: env.VITE_GEMINI_API_KEY || '',
    googleAppsScriptUrl: env.VITE_GOOGLE_APPS_SCRIPT_URL || '',
    googleSyncSecret: '',
    googleClientId: env.VITE_GOOGLE_CLIENT_ID || '',
    googlePickerApiKey: env.VITE_GOOGLE_PICKER_API_KEY || '',
    vermieterName: 'Christoph Engler',
    vermieterAdresse: 'Bahnhofstraße 18, 71034 Böblingen',
    vermieterIban: 'DE00 0000 0000 0000 0000 00',
  };
}

function loadInitialSettings(): AppSettings {
  const defaults = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      geminiApiKey: parsed.geminiApiKey || defaults.geminiApiKey,
      googleAppsScriptUrl: parsed.googleAppsScriptUrl || defaults.googleAppsScriptUrl,
      googleSyncSecret: parsed.googleSyncSecret || defaults.googleSyncSecret,
      googleClientId: parsed.googleClientId || defaults.googleClientId,
      googlePickerApiKey: parsed.googlePickerApiKey || defaults.googlePickerApiKey,
      vermieterName: parsed.vermieterName || defaults.vermieterName,
      vermieterAdresse: parsed.vermieterAdresse || defaults.vermieterAdresse,
      vermieterIban: parsed.vermieterIban || defaults.vermieterIban,
    };
  } catch {
    return defaults;
  }
}

function loadInitialData(): ImmoDataState {
  try {
    const raw = localStorage.getItem(STORAGE_DATA_KEY);
    if (!raw) return SEED_DATA_STATE;
    const parsed = JSON.parse(raw) as Partial<ImmoDataState>;
    return {
      wohnungen: parsed.wohnungen ?? [],
      mieter: parsed.mieter ?? [],
      kontakte: parsed.kontakte ?? [],
      aktivitaeten: parsed.aktivitaeten ?? [],
      dokumente: parsed.dokumente ?? [],
      stromzaehler: parsed.stromzaehler ?? [],
      nk_abrechnungen: parsed.nk_abrechnungen ?? [],
      steuer_belege: parsed.steuer_belege ?? [],
      eigenheim_zaehler:
        parsed.eigenheim_zaehler && parsed.eigenheim_zaehler.length > 0
          ? parsed.eigenheim_zaehler
          : SEED_DATA_STATE.eigenheim_zaehler,
      eigenheim_steuer: parsed.eigenheim_steuer ?? SEED_DATA_STATE.eigenheim_steuer,
      email_posteingang: parsed.email_posteingang ?? [],
      ki_protokoll: parsed.ki_protokoll ?? [],
    };
  } catch {
    return SEED_DATA_STATE;
  }
}

export type SyncState = 'LOCAL_ONLY' | 'SYNCED' | 'SYNCING' | 'OFFLINE_QUEUED' | 'ERROR';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'gold' | 'emerald' | 'red';
}

interface BookDocumentInput {
  file: UploadedSourceFile;
  analysis: DocumentAnalysisResult;
  createLinkedRecords?: boolean;
  exchangeZaehlerId?: string;
}

interface ImmoContextValue {
  data: ImmoDataState;
  settings: AppSettings;
  syncState: SyncState;
  syncError: string | null;
  lastSyncedAt: string | null;
  isOnline: boolean;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  syncNow: () => Promise<void>;
  pullFromSheets: () => Promise<void>;
  // Audited CRUD actions
  addWohnung: (w: Omit<Wohnung, 'wohnung_id'>, quelle?: ProtokollQuelle) => Wohnung;
  addMieter: (
    m: Omit<Mieter, 'mieter_id'>,
    contractFile?: UploadedSourceFile | null,
    quelle?: ProtokollQuelle
  ) => Promise<Mieter>;
  updateMieterNkVorauszahlung: (
    mieterId: string,
    neuerBetrag: number,
    abDatum: string,
    quelle?: ProtokollQuelle
  ) => void;
  addKontakt: (k: Omit<Kontakt, 'kontakt_id'>, quelle?: ProtokollQuelle) => Kontakt;
  addAktivitaet: (a: Omit<Aktivitaet, 'aktivitaet_id'>, quelle?: ProtokollQuelle) => Aktivitaet;
  toggleAktivitaetStatus: (aktivitaetId: string) => void;
  bookAnalyzedDocument: (input: BookDocumentInput) => Promise<Dokument>;
  upsertNkAbrechnung: (nk: NkAbrechnung, quelle?: ProtokollQuelle) => void;
  addSteuerBeleg: (b: Omit<SteuerBeleg, 'beleg_id'>, quelle?: ProtokollQuelle) => SteuerBeleg;
  addStromzaehler: (z: Omit<Stromzaehler, 'zaehler_id' | 'historie'>, quelle?: ProtokollQuelle) => Stromzaehler;
  exchangeStromzaehler: (
    oldZaehlerId: string,
    newMeter: Omit<Stromzaehler, 'zaehler_id' | 'historie'>,
    ausbaudatum: string,
    endstandHinweis?: string,
    quelle?: ProtokollQuelle
  ) => Stromzaehler;
  recordZaehlerAblesung: (
    zaehlerId: string,
    reading: {
      datum: string;
      stand_ht?: number;
      stand_nt?: number;
      stand_gesamt?: number;
      dokument_id?: string;
      notiz?: string;
      gps_lat?: number;
      gps_lng?: number;
      gps_adresse?: string;
    },
    quelle?: ProtokollQuelle
  ) => void;
  addEigenheimZaehler: (z: Omit<EigenheimZaehler, 'id' | 'historie'>) => EigenheimZaehler;
  recordEigenheimAblesung: (
    zaehlerId: string,
    reading: { datum: string; wert: number; wert_neben?: number; notiz?: string; dokument_id?: string }
  ) => void;
  addOelBetankung: (zaehlerId: string, betankung: Omit<OelBetankung, 'id'>) => void;
  addEigenheimSteuerBeleg: (b: Omit<EigenheimSteuerBeleg, 'beleg_id'>, quelle?: ProtokollQuelle) => EigenheimSteuerBeleg;
  fetchGmailInbox: () => Promise<number>;
  updateEmailAnalysis: (mailId: string, patch: { wohnung_id?: string; ki_zusammenfassung?: string }) => void;
  adoptEmailEntry: (
    mailId: string,
    wohnungId: string,
    kontaktId?: string,
    intent?: KiIntentResult
  ) => Promise<void>;
  dismissEmailEntry: (mailId: string) => void;
  executeKiCommand: (commandText: string) => Promise<{ ok: boolean; message: string }>;
  undoProtokollEntry: (protokollId: string) => void;
  loadDemoData: () => void;
  resetToEmpty: () => void;
}

const ImmoContext = createContext<ImmoContextValue | null>(null);

export function ImmoProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<ImmoDataState>(loadInitialData);
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncState, setSyncState] = useState<SyncState>(() =>
    loadInitialSettings().googleAppsScriptUrl ? 'SYNCED' : 'LOCAL_ONLY'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'gold') => {
    setToast({ id: String(Date.now()), text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const persistLocal = useCallback((next: ImmoDataState) => {
    try {
      localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(next));
    } catch {
      // Falls localStorage voll ist, kürze ältere Protokoll-Snapshots
      const trimmed: ImmoDataState = {
        ...next,
        ki_protokoll: next.ki_protokoll.slice(0, 30),
      };
      try {
        localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(trimmed));
      } catch {
        // ignore
      }
    }
  }, []);

  const pushToCloud = useCallback(async (snapshot: ImmoDataState) => {
    const scriptUrl = settingsRef.current.googleAppsScriptUrl.trim();
    if (!scriptUrl) {
      setSyncState('LOCAL_ONLY');
      return;
    }
    if (!navigator.onLine) {
      localStorage.setItem(STORAGE_PENDING_SYNC_KEY, '1');
      setSyncState('OFFLINE_QUEUED');
      return;
    }
    setSyncState('SYNCING');
    setSyncError(null);
    try {
      await syncAllToSheets(scriptUrl, snapshot, settingsRef.current.googleSyncSecret);
      localStorage.removeItem(STORAGE_PENDING_SYNC_KEY);
      setSyncState('SYNCED');
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      localStorage.setItem(STORAGE_PENDING_SYNC_KEY, '1');
      setSyncState('ERROR');
      setSyncError(err instanceof Error ? err.message : 'Sync-Fehler');
    }
  }, []);

  const pullFromSheets = useCallback(async () => {
    const scriptUrl = settingsRef.current.googleAppsScriptUrl.trim();
    if (!scriptUrl) {
      setSyncState('LOCAL_ONLY');
      return;
    }
    if (!navigator.onLine) {
      setSyncState('OFFLINE_QUEUED');
      return;
    }
    setSyncState('SYNCING');
    setSyncError(null);
    try {
      const remote = await fetchAllFromSheets(scriptUrl, settingsRef.current.googleSyncSecret);
      if (remote) {
        setData(remote);
        persistLocal(remote);
      }
      setSyncState('SYNCED');
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setSyncState('ERROR');
      setSyncError(err instanceof Error ? err.message : 'Abruf fehlgeschlagen');
    }
  }, [persistLocal]);

  // Initialer Pull beim Start, falls Apps Script konfiguriert ist
  useEffect(() => {
    if (settingsRef.current.googleAppsScriptUrl.trim() && navigator.onLine) {
      const hasPending = localStorage.getItem(STORAGE_PENDING_SYNC_KEY) === '1';
      if (hasPending) {
        void pushToCloud(dataRef.current);
      } else {
        void pullFromSheets();
      }
    }
  }, [pullFromSheets, pushToCloud]);

  // Online/Offline Listener (Keller-Modus -> Auto-Sync bei Netzrückkehr)
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (
        settingsRef.current.googleAppsScriptUrl.trim() &&
        localStorage.getItem(STORAGE_PENDING_SYNC_KEY) === '1'
      ) {
        void pushToCloud(dataRef.current);
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      if (settingsRef.current.googleAppsScriptUrl.trim()) {
        setSyncState('OFFLINE_QUEUED');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [pushToCloud]);

  /**
   * Zentrale transaktionale Mutation:
   * - Schreibt automatisch Vorher-/Nachher-Snapshot in KI_Protokoll
   * - Speichert im localStorage Offline-Cache
   * - Synchronisiert im Hintergrund mit Google Sheets
   */
  const commitMutation = useCallback(
    (
      meta: { quelle: ProtokollQuelle; aktion: string; zusammenfassung: string },
      updater: (prev: ImmoDataState) => ImmoDataState
    ): ImmoDataState => {
      const prev = dataRef.current;
      const beforeSnap = extractSnapshot(prev);
      const updated = updater(prev);
      const afterSnap = extractSnapshot(updated);

      const entry: KiProtokoll = {
        protokoll_id: generateId('LOG'),
        zeitstempel: new Date().toISOString(),
        quelle: meta.quelle,
        aktion: meta.aktion,
        zusammenfassung: meta.zusammenfassung,
        vorher_snapshot: JSON.stringify(beforeSnap),
        nachher_snapshot: JSON.stringify(afterSnap),
        rueckgaengig_gemacht: false,
      };

      const finalState: ImmoDataState = {
        ...updated,
        ki_protokoll: [entry, ...updated.ki_protokoll].slice(0, 120),
      };

      dataRef.current = finalState;
      setData(finalState);
      persistLocal(finalState);
      void pushToCloud(finalState);
      return finalState;
    },
    [persistLocal, pushToCloud]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
      settingsRef.current = next;
      if (!next.googleAppsScriptUrl.trim()) {
        setSyncState('LOCAL_ONLY');
      }
      return next;
    });
  }, []);

  const syncNow = useCallback(async () => {
    await pushToCloud(dataRef.current);
  }, [pushToCloud]);

  const addWohnung = useCallback(
    (w: Omit<Wohnung, 'wohnung_id'>, quelle: ProtokollQuelle = 'MANUELL'): Wohnung => {
      const cleanNr = w.wohnungs_nr.trim() || String(dataRef.current.wohnungen.length + 1).padStart(3, '0');
      const created: Wohnung = {
        ...w,
        wohnungs_nr: cleanNr,
        wohnung_id: `WHG-${cleanNr.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${Date.now().toString(36).slice(-2).toUpperCase()}`,
      };
      commitMutation(
        {
          quelle,
          aktion: 'WOHNUNG_ANGELEGT',
          zusammenfassung: `Wohnung ${created.wohnungs_nr} (${created.lage}, ${created.strasse_hausnr}, ${created.eigentuemer}) angelegt`,
        },
        (prev) => ({
          ...prev,
          wohnungen: [...prev.wohnungen, created],
        })
      );
      showToast(`Wohnung ${created.wohnungs_nr} angelegt`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const addMieter = useCallback(
    async (
      m: Omit<Mieter, 'mieter_id'>,
      contractFile?: UploadedSourceFile | null,
      quelle: ProtokollQuelle = 'MANUELL'
    ): Promise<Mieter> => {
      const created: Mieter = {
        ...m,
        mieter_id: generateId('MTR'),
      };

      let createdDoc: Dokument | null = null;
      if (contractFile) {
        const docId = generateId('DOK');
        const blobId = `blob_${docId}`;
        await saveLocalBlob(blobId, contractFile.dataUrl);
        let driveUrl = contractFile.driveUrl;
        let finalName = contractFile.name;

        if (settingsRef.current.googleAppsScriptUrl.trim() && navigator.onLine) {
          try {
            const uploaded = await uploadFileToDrive({
              scriptUrl: settingsRef.current.googleAppsScriptUrl,
              secret: settingsRef.current.googleSyncSecret,
              base64Data: contractFile.base64,
              mimeType: contractFile.mimeType,
              originalName: contractFile.name,
              wohnungId: created.wohnung_id,
              docType: 'MIETVERTRAG',
              belegdatum: created.einzugsdatum,
            });
            if (uploaded) {
              driveUrl = uploaded.driveUrl;
              finalName = uploaded.fileName;
            }
          } catch {
            // Offline-Fallback bleibt im IndexedDB-Cache
          }
        }

        createdDoc = {
          dokument_id: docId,
          zeitstempel: new Date().toISOString(),
          dateiname: finalName,
          typ: 'MIETVERTRAG',
          wohnung_id: created.wohnung_id,
          mieter_id: created.mieter_id,
          belegdatum: created.einzugsdatum,
          drive_url: driveUrl,
          local_blob_id: blobId,
          mime_type: contractFile.mimeType,
          zusammenfassung: `Mietvertrag ${created.name} (ab ${created.einzugsdatum})`,
          quelle: contractFile.quelle,
        };
      }

      // Falls ein bisher aktiver Mieter in derselben Wohnung existiert -> automatisch als historisch abschließen
      const dayBeforeMoveIn = (() => {
        const d = new Date(`${created.einzugsdatum}T00:00:00Z`);
        if (Number.isNaN(d.getTime())) return todayIso();
        d.setUTCDate(d.getUTCDate() - 1);
        return d.toISOString().slice(0, 10);
      })();

      commitMutation(
        {
          quelle,
          aktion: 'MIETER_ANGELEGT',
          zusammenfassung: `Mieter ${created.name} in ${created.wohnung_id} ab ${created.einzugsdatum} angelegt${
            createdDoc ? ' (+ Mietvertrag archiviert)' : ''
          }`,
        },
        (prev) => ({
          ...prev,
          mieter: [
            ...prev.mieter.map((existing) =>
              existing.wohnung_id === created.wohnung_id && !existing.auszugsdatum && !created.auszugsdatum
                ? { ...existing, auszugsdatum: dayBeforeMoveIn }
                : existing
            ),
            created,
          ],
          dokumente: createdDoc ? [createdDoc, ...prev.dokumente] : prev.dokumente,
        })
      );

      showToast(`Mieter ${created.name} gespeichert`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const updateMieterNkVorauszahlung = useCallback(
    (mieterId: string, neuerBetrag: number, abDatum: string, quelle: ProtokollQuelle = 'MANUELL') => {
      const target = dataRef.current.mieter.find((m) => m.mieter_id === mieterId);
      if (!target) return;
      commitMutation(
        {
          quelle,
          aktion: 'NK_VORAUSZAHLUNG_GEAENDERT',
          zusammenfassung: `${target.name}: NK-Vorauszahlung ab ${abDatum} von ${target.nk_vorauszahlung_monat} € auf ${neuerBetrag} €`,
        },
        (prev) => ({
          ...prev,
          mieter: prev.mieter.map((m) =>
            m.mieter_id === mieterId
              ? {
                  ...m,
                  nk_vorauszahlung_alt_monat: m.nk_vorauszahlung_monat,
                  nk_vorauszahlung_monat: neuerBetrag,
                  nk_vorauszahlung_ab: abDatum,
                }
              : m
          ),
        })
      );
      showToast(`NK-Vorauszahlung für ${target.name} aktualisiert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const addKontakt = useCallback(
    (k: Omit<Kontakt, 'kontakt_id'>, quelle: ProtokollQuelle = 'MANUELL'): Kontakt => {
      const created: Kontakt = { ...k, kontakt_id: generateId('KNT') };
      commitMutation(
        {
          quelle,
          aktion: 'KONTAKT_ANGELEGT',
          zusammenfassung: `Kontakt ${created.name} (${created.kategorie}, ${created.wohnung_id}) angelegt`,
        },
        (prev) => ({
          ...prev,
          kontakte: [created, ...prev.kontakte],
        })
      );
      showToast(`Kontakt ${created.name} gespeichert`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const addAktivitaet = useCallback(
    (a: Omit<Aktivitaet, 'aktivitaet_id'>, quelle: ProtokollQuelle = 'MANUELL'): Aktivitaet => {
      const created: Aktivitaet = { ...a, aktivitaet_id: generateId('AKT') };
      commitMutation(
        {
          quelle,
          aktion: 'AKTIVITAET_ERFASST',
          zusammenfassung: `Vorgang „${created.betreff}“ (${created.wohnung_id}) protokolliert`,
        },
        (prev) => ({
          ...prev,
          aktivitaeten: [created, ...prev.aktivitaeten],
        })
      );
      showToast('Vorgang protokolliert', 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const toggleAktivitaetStatus = useCallback(
    (aktivitaetId: string) => {
      const target = dataRef.current.aktivitaeten.find((a) => a.aktivitaet_id === aktivitaetId);
      if (!target) return;
      const nextStatus = target.status === 'OFFEN' ? 'ERLEDIGT' : 'OFFEN';
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'AKTIVITAET_STATUS',
          zusammenfassung: `Vorgang „${target.betreff}“ auf ${nextStatus} gesetzt`,
        },
        (prev) => ({
          ...prev,
          aktivitaeten: prev.aktivitaeten.map((a) =>
            a.aktivitaet_id === aktivitaetId ? { ...a, status: nextStatus } : a
          ),
        })
      );
    },
    [commitMutation]
  );

  const bookAnalyzedDocument = useCallback(
    async ({
      file,
      analysis,
      createLinkedRecords = true,
      exchangeZaehlerId,
    }: BookDocumentInput): Promise<Dokument> => {
      const docId = generateId('DOK');
      const blobId = `blob_${docId}`;
      await saveLocalBlob(blobId, file.dataUrl);

      const wohnungId = analysis.wohnung_id || 'HAUS';
      let driveUrl = file.driveUrl;
      let finalName = file.name;

      if (settingsRef.current.googleAppsScriptUrl.trim() && navigator.onLine) {
        try {
          const uploaded = await uploadFileToDrive({
            scriptUrl: settingsRef.current.googleAppsScriptUrl,
            secret: settingsRef.current.googleSyncSecret,
            base64Data: file.base64,
            mimeType: file.mimeType,
            originalName: file.name,
            wohnungId,
            docType: analysis.typ,
            belegdatum: analysis.belegdatum,
          });
          if (uploaded) {
            driveUrl = uploaded.driveUrl;
            finalName = uploaded.fileName;
          }
        } catch {
          // Offline-Modus: Datei bleibt im IndexedDB-Cache
        }
      }

      const createdDoc: Dokument = {
        dokument_id: docId,
        zeitstempel: new Date().toISOString(),
        dateiname: finalName,
        typ: analysis.typ,
        wohnung_id: wohnungId,
        mieter_id: analysis.mieter_id,
        kontakt_id: analysis.kontakt_id,
        betrag: analysis.betrag,
        belegdatum: analysis.belegdatum || todayIso(),
        drive_url: driveUrl,
        local_blob_id: blobId,
        mime_type: file.mimeType,
        zusammenfassung: analysis.zusammenfassung || analysis.titel,
        quelle: file.quelle,
      };

      const matchedWhg = dataRef.current.wohnungen.find((w) => w.wohnung_id === wohnungId);
      const year = Number((analysis.belegdatum || todayIso()).slice(0, 4)) || new Date().getFullYear();

      commitMutation(
        {
          quelle: 'KI_UPLOAD',
          aktion: `BELEG_${analysis.typ}`,
          zusammenfassung: `${analysis.titel} → ${wohnungId} archiviert${
            analysis.betrag ? ` (${analysis.betrag.toFixed(2)} €)` : ''
          }`,
        },
        (prev) => {
          let nextSteuer = prev.steuer_belege;
          let nextEigenheimSteuer = prev.eigenheim_steuer;
          let nextEigenheimZaehler = prev.eigenheim_zaehler;
          let nextNk = prev.nk_abrechnungen;
          let nextZaehler = prev.stromzaehler;
          let nextAktivitaeten = prev.aktivitaeten;

          if (createLinkedRecords) {
            // Steuerbeleg / Handwerkerrechnung -> STRIKTE Trennung Eigenheim (§35a) vs. Vermietung (Anlage V)
            if (
              (analysis.typ === 'STEUERBELEG' || analysis.typ === 'HANDWERKER') &&
              analysis.betrag &&
              analysis.betrag > 0
            ) {
              if (wohnungId === 'EIGENHEIM') {
                const ehBeleg: EigenheimSteuerBeleg = {
                  beleg_id: generateId('EHST'),
                  steuerjahr: year,
                  datum: analysis.belegdatum || todayIso(),
                  kategorie:
                    analysis.typ === 'HANDWERKER' ? 'HANDWERKER_35A' : 'HAUSHALTSNAH_35A',
                  bezeichnung: analysis.titel,
                  anbieter: analysis.kontakt_name_vorschlag,
                  gesamt_betrag: analysis.betrag,
                  lohnanteil_betrag: analysis.betrag,
                  material_betrag: 0,
                  ueberwiesen: true,
                  dokument_id: docId,
                };
                nextEigenheimSteuer = [ehBeleg, ...prev.eigenheim_steuer];
              } else {
                const steuerBeleg: SteuerBeleg = {
                  beleg_id: generateId('ST'),
                  steuerjahr: year,
                  eigentuemer: matchedWhg?.eigentuemer || 'ICH',
                  wohnung_id: wohnungId,
                  kategorie:
                    analysis.steuer_kategorie ||
                    (analysis.typ === 'HANDWERKER' ? 'Erhaltungsaufwand' : 'Sonstige Werbungskosten'),
                  bezeichnung: analysis.titel,
                  datum: analysis.belegdatum || todayIso(),
                  betrag: analysis.betrag,
                  abzugsfaehig: analysis.abzugsfaehig ?? true,
                  dokument_id: docId,
                };
                nextSteuer = [steuerBeleg, ...prev.steuer_belege];
              }
            }

            // HV-Abrechnung -> Entwurf in NK_Abrechnungen erstellen (wenn Wohnung zugeordnet)
            if (analysis.typ === 'HV_ABRECHNUNG' && wohnungId !== 'HAUS' && analysis.nk_daten?.positionen?.length) {
              const nkJahr = analysis.nk_daten.jahr || year - 1;
              const targetMieter =
                prev.mieter.find((m) => m.mieter_id === analysis.mieter_id) ||
                prev.mieter.find((m) => m.wohnung_id === wohnungId && isMieterAktiv(m)) ||
                prev.mieter.find((m) => m.wohnung_id === wohnungId);

              if (targetMieter) {
                const zr = getZeitraumInJahr(targetMieter, nkJahr);
                const nkEntwurf: NkAbrechnung = {
                  nk_id: generateId('NK'),
                  jahr: nkJahr,
                  wohnung_id: wohnungId,
                  mieter_id: targetMieter.mieter_id,
                  zeitraum_von: zr.von,
                  zeitraum_bis: zr.bis,
                  wasser_m3: analysis.nk_daten.wasser_m3 ?? 0,
                  wasser_betrag: analysis.nk_daten.wasser_betrag ?? 0,
                  positionen: analysis.nk_daten.positionen.map((p, i) => ({
                    id: `pos-${Date.now()}-${i}`,
                    bezeichnung: p.bezeichnung,
                    betrag: p.betrag,
                    umlagefaehig: p.umlagefaehig,
                    betrkv_kategorie: p.betrkv_kategorie,
                  })),
                  vorauszahlungen_gesamt: calcVorauszahlungenFuerJahr(targetMieter, nkJahr),
                  status: 'ENTWURF',
                  dokument_id: docId,
                  erstellt_am: todayIso(),
                };
                nextNk = [nkEntwurf, ...prev.nk_abrechnungen];
              }
            }

            // Stromzählerfoto -> Eigenheim-Zähler ODER Vermietungs-Zähler (inkl. Zählertausch!)
            if (analysis.typ === 'STROMZAEHLER' && analysis.zaehler_daten) {
              const zd = analysis.zaehler_daten;
              if (wohnungId === 'EIGENHEIM') {
                const stromTarget = prev.eigenheim_zaehler.find((z) => z.kategorie === 'STROM');
                const mainVal = zd.stand_ht ?? zd.stand_gesamt ?? zd.stand_nt;
                if (stromTarget && mainVal !== undefined) {
                  nextEigenheimZaehler = prev.eigenheim_zaehler.map((z) =>
                    z.id === stromTarget.id
                      ? {
                          ...z,
                          zaehlernummer: zd.zaehlernummer || z.zaehlernummer,
                          aktueller_stand: mainVal,
                          aktueller_nebenwert: zd.stand_nt ?? z.aktueller_nebenwert,
                          ablesedatum: analysis.belegdatum || todayIso(),
                          historie: [
                            ...z.historie,
                            {
                              datum: analysis.belegdatum || todayIso(),
                              wert: mainVal,
                              wert_neben: zd.stand_nt,
                              dokument_id: docId,
                              notiz: 'KI-Foto-Scan (Eigenheim)',
                            },
                          ],
                        }
                      : z
                  );
                }
              } else if (exchangeZaehlerId) {
                const newMeterId = generateId('ZHL');
                const newMeter: Stromzaehler = {
                  zaehler_id: newMeterId,
                  wohnung_id: wohnungId,
                  zaehlernummer: zd.zaehlernummer || `Z-${Date.now().toString().slice(-6)}`,
                  typ: zd.typ || (zd.stand_ht !== undefined || zd.stand_nt !== undefined ? 'DIGITAL_HT_NT' : 'DREHSTROM_ANALOG'),
                  status: 'AKTIV',
                  letzter_stand_ht: zd.stand_ht,
                  letzter_stand_nt: zd.stand_nt,
                  letzter_stand_gesamt: zd.stand_gesamt,
                  ablesedatum: analysis.belegdatum || todayIso(),
                  dokument_id: docId,
                  historie: [
                    {
                      datum: analysis.belegdatum || todayIso(),
                      stand_ht: zd.stand_ht,
                      stand_nt: zd.stand_nt,
                      stand_gesamt: zd.stand_gesamt,
                      dokument_id: docId,
                      notiz: 'Zählertausch per KI-Foto-Scan',
                    },
                  ],
                };
                nextZaehler = [
                  newMeter,
                  ...prev.stromzaehler.map((z) =>
                    z.zaehler_id === exchangeZaehlerId
                      ? {
                          ...z,
                          status: 'AUSGEBAUT' as const,
                          ausbaudatum: analysis.belegdatum || todayIso(),
                          ersetzt_durch: newMeter.zaehlernummer,
                        }
                      : z
                  ),
                ];
              } else {
                const existing = zd.zaehlernummer
                  ? prev.stromzaehler.find(
                      (z) =>
                        z.status !== 'AUSGEBAUT' &&
                        z.zaehlernummer.replace(/\s+/g, '') === zd.zaehlernummer?.replace(/\s+/g, '')
                    )
                  : undefined;

                if (existing) {
                  nextZaehler = prev.stromzaehler.map((z) =>
                    z.zaehler_id === existing.zaehler_id
                      ? {
                          ...z,
                          letzter_stand_ht: zd.stand_ht ?? z.letzter_stand_ht,
                          letzter_stand_nt: zd.stand_nt ?? z.letzter_stand_nt,
                          letzter_stand_gesamt: zd.stand_gesamt ?? z.letzter_stand_gesamt,
                          ablesedatum: analysis.belegdatum || todayIso(),
                          dokument_id: docId,
                          historie: [
                            ...z.historie,
                            {
                              datum: analysis.belegdatum || todayIso(),
                              stand_ht: zd.stand_ht,
                              stand_nt: zd.stand_nt,
                              stand_gesamt: zd.stand_gesamt,
                              dokument_id: docId,
                              notiz: 'KI-Zählerfoto-Scan',
                            },
                          ],
                        }
                      : z
                  );
                } else if (zd.zaehlernummer || zd.stand_ht || zd.stand_nt || zd.stand_gesamt) {
                  const newMeter: Stromzaehler = {
                    zaehler_id: generateId('ZHL'),
                    wohnung_id: wohnungId,
                    zaehlernummer: zd.zaehlernummer || `Z-${Date.now().toString().slice(-6)}`,
                    typ: zd.typ || (zd.stand_ht !== undefined || zd.stand_nt !== undefined ? 'DIGITAL_HT_NT' : 'DREHSTROM_ANALOG'),
                    status: 'AKTIV',
                    letzter_stand_ht: zd.stand_ht,
                    letzter_stand_nt: zd.stand_nt,
                    letzter_stand_gesamt: zd.stand_gesamt,
                    ablesedatum: analysis.belegdatum || todayIso(),
                    dokument_id: docId,
                    historie: [
                      {
                        datum: analysis.belegdatum || todayIso(),
                        stand_ht: zd.stand_ht,
                        stand_nt: zd.stand_nt,
                        stand_gesamt: zd.stand_gesamt,
                        dokument_id: docId,
                        notiz: 'Erstanlage per KI-Foto-Scan',
                      },
                    ],
                  };
                  nextZaehler = [newMeter, ...prev.stromzaehler];
                }
              }
            }

            // Korrespondenz -> Aktivität anhängen
            if (analysis.typ === 'KORRESPONDENZ') {
              const akt: Aktivitaet = {
                aktivitaet_id: generateId('AKT'),
                datum: analysis.belegdatum || todayIso(),
                kontakt_id: analysis.kontakt_id,
                wohnung_id: wohnungId,
                betreff: analysis.titel,
                status: 'OFFEN',
                dokument_id: docId,
                notiz: analysis.zusammenfassung,
              };
              nextAktivitaeten = [akt, ...prev.aktivitaeten];
            }
          }

          return {
            ...prev,
            dokumente: [createdDoc, ...prev.dokumente],
            steuer_belege: nextSteuer,
            eigenheim_steuer: nextEigenheimSteuer,
            eigenheim_zaehler: nextEigenheimZaehler,
            nk_abrechnungen: nextNk,
            stromzaehler: nextZaehler,
            aktivitaeten: nextAktivitaeten,
          };
        }
      );

      showToast(`Beleg archiviert (${wohnungId})`, 'emerald');
      return createdDoc;
    },
    [commitMutation, showToast]
  );

  const upsertNkAbrechnung = useCallback(
    (nk: NkAbrechnung, quelle: ProtokollQuelle = 'MANUELL') => {
      const exists = dataRef.current.nk_abrechnungen.some((x) => x.nk_id === nk.nk_id);
      commitMutation(
        {
          quelle,
          aktion: exists ? 'NK_AKTUALISIERT' : 'NK_ERSTELLT',
          zusammenfassung: `NK-Abrechnung ${nk.jahr} für ${nk.wohnung_id} gespeichert`,
        },
        (prev) => ({
          ...prev,
          nk_abrechnungen: exists
            ? prev.nk_abrechnungen.map((x) => (x.nk_id === nk.nk_id ? nk : x))
            : [nk, ...prev.nk_abrechnungen],
        })
      );
      showToast(`NK-Abrechnung ${nk.jahr} gespeichert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const addSteuerBeleg = useCallback(
    (b: Omit<SteuerBeleg, 'beleg_id'>, quelle: ProtokollQuelle = 'MANUELL'): SteuerBeleg => {
      const created: SteuerBeleg = { ...b, beleg_id: generateId('ST') };
      commitMutation(
        {
          quelle,
          aktion: 'STEUERBELEG_ERFASST',
          zusammenfassung: `Steuerbeleg „${created.bezeichnung}“ (${created.betrag.toFixed(2)} €, ${created.wohnung_id})`,
        },
        (prev) => ({
          ...prev,
          steuer_belege: [created, ...prev.steuer_belege],
        })
      );
      showToast('Steuerbeleg erfasst', 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const addStromzaehler = useCallback(
    (z: Omit<Stromzaehler, 'zaehler_id' | 'historie'>, quelle: ProtokollQuelle = 'MANUELL'): Stromzaehler => {
      const created: Stromzaehler = {
        ...z,
        zaehler_id: generateId('ZHL'),
        historie:
          z.letzter_stand_ht !== undefined || z.letzter_stand_gesamt !== undefined
            ? [
                {
                  datum: z.ablesedatum || todayIso(),
                  stand_ht: z.letzter_stand_ht,
                  stand_nt: z.letzter_stand_nt,
                  stand_gesamt: z.letzter_stand_gesamt,
                  notiz: 'Erstanlage',
                },
              ]
            : [],
      };
      commitMutation(
        {
          quelle,
          aktion: 'STROMZAEHLER_ANGELEGT',
          zusammenfassung: `Interner Stromzähler ${created.zaehlernummer} (${created.wohnung_id}) angelegt`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: [created, ...prev.stromzaehler],
        })
      );
      showToast(`Zähler ${created.zaehlernummer} angelegt`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const exchangeStromzaehler = useCallback(
    (
      oldZaehlerId: string,
      newMeter: Omit<Stromzaehler, 'zaehler_id' | 'historie'>,
      ausbaudatum: string,
      endstandHinweis?: string,
      quelle: ProtokollQuelle = 'MANUELL'
    ): Stromzaehler => {
      const oldMeter = dataRef.current.stromzaehler.find((z) => z.zaehler_id === oldZaehlerId);
      const created: Stromzaehler = {
        ...newMeter,
        status: 'AKTIV',
        zaehler_id: generateId('ZHL'),
        historie:
          newMeter.letzter_stand_ht !== undefined ||
          newMeter.letzter_stand_nt !== undefined ||
          newMeter.letzter_stand_gesamt !== undefined
            ? [
                {
                  datum: newMeter.ablesedatum || ausbaudatum || todayIso(),
                  stand_ht: newMeter.letzter_stand_ht,
                  stand_nt: newMeter.letzter_stand_nt,
                  stand_gesamt: newMeter.letzter_stand_gesamt,
                  notiz: `Einbau (Zählertausch für ${oldMeter?.zaehlernummer || oldZaehlerId})`,
                },
              ]
            : [],
      };
      commitMutation(
        {
          quelle,
          aktion: 'ZAEHLERTAUSCH',
          zusammenfassung: `Zählertausch ${oldMeter?.zaehlernummer || oldZaehlerId} → ${created.zaehlernummer} (${created.wohnung_id})`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: [
            created,
            ...prev.stromzaehler.map((z) =>
              z.zaehler_id === oldZaehlerId
                ? {
                    ...z,
                    status: 'AUSGEBAUT' as const,
                    ausbaudatum: ausbaudatum || todayIso(),
                    ersetzt_durch: created.zaehlernummer,
                    historie: endstandHinweis
                      ? [
                          ...z.historie,
                          {
                            datum: ausbaudatum || todayIso(),
                            notiz: `Ausbau: ${endstandHinweis}`,
                          },
                        ]
                      : z.historie,
                  }
                : z
            ),
          ],
        })
      );
      showToast(`Zählertausch auf ${created.zaehlernummer} durchgeführt`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const addEigenheimZaehler = useCallback(
    (z: Omit<EigenheimZaehler, 'id' | 'historie'>): EigenheimZaehler => {
      const created: EigenheimZaehler = {
        ...z,
        id: generateId('EH'),
        historie:
          z.aktueller_stand > 0
            ? [
                {
                  datum: z.ablesedatum || todayIso(),
                  wert: z.aktueller_stand,
                  wert_neben: z.aktueller_nebenwert,
                  notiz: 'Erstanlage',
                },
              ]
            : [],
        betankungen: z.kategorie === 'OELTANK' ? [] : undefined,
      };
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_ZAEHLER_ANGELEGT',
          zusammenfassung: `Eigenheim-Zähler „${created.bezeichnung}“ (${created.kategorie}) angelegt`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: [...prev.eigenheim_zaehler, created],
        })
      );
      showToast(`Eigenheim-Zähler „${created.bezeichnung}“ angelegt`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const recordEigenheimAblesung = useCallback(
    (
      zaehlerId: string,
      reading: { datum: string; wert: number; wert_neben?: number; notiz?: string; dokument_id?: string }
    ) => {
      const target = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!target) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_ABLESUNG',
          zusammenfassung: `Eigenheim ${target.bezeichnung}: ${reading.wert} ${target.einheit} (${reading.datum})`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.map((z) =>
            z.id === zaehlerId
              ? {
                  ...z,
                  aktueller_stand: reading.wert,
                  aktueller_nebenwert: reading.wert_neben ?? z.aktueller_nebenwert,
                  ablesedatum: reading.datum,
                  historie: [...z.historie, reading],
                }
              : z
          ),
        })
      );
      showToast(`${target.bezeichnung} aktualisiert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const addOelBetankung = useCallback(
    (zaehlerId: string, betankung: Omit<OelBetankung, 'id'>) => {
      const target = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!target) return;
      const cap = target.kapazitaet_liter || 7000;
      const newLevel =
        betankung.fuellstand_nachher_liter ??
        Math.min(cap, Math.round(target.aktueller_stand + betankung.liter));
      const entry: OelBetankung = {
        ...betankung,
        id: generateId('OEL'),
        fuellstand_nachher_liter: newLevel,
      };
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_OEL_BETANKUNG',
          zusammenfassung: `Öltank betankt: +${entry.liter} L (${entry.gesamt_betrag.toFixed(2)} € · ${entry.lieferant})`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.map((z) =>
            z.id === zaehlerId
              ? {
                  ...z,
                  aktueller_stand: newLevel,
                  ablesedatum: entry.datum,
                  betankungen: [entry, ...(z.betankungen ?? [])],
                  historie: [
                    ...z.historie,
                    {
                      datum: entry.datum,
                      wert: newLevel,
                      notiz: `Betankung +${entry.liter} L (${entry.preis_pro_liter.toFixed(3)} €/L)`,
                    },
                  ],
                }
              : z
          ),
        })
      );
      showToast(`Öl-Betankung (+${entry.liter} L) gespeichert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const addEigenheimSteuerBeleg = useCallback(
    (b: Omit<EigenheimSteuerBeleg, 'beleg_id'>, quelle: ProtokollQuelle = 'MANUELL'): EigenheimSteuerBeleg => {
      const created: EigenheimSteuerBeleg = { ...b, beleg_id: generateId('EHST') };
      commitMutation(
        {
          quelle,
          aktion: 'EIGENHEIM_STEUER_ERFASST',
          zusammenfassung: `Eigenheim §35a/Steuer „${created.bezeichnung}“ (${created.gesamt_betrag.toFixed(2)} €, Lohn ${created.lohnanteil_betrag.toFixed(2)} €)`,
        },
        (prev) => ({
          ...prev,
          eigenheim_steuer: [created, ...prev.eigenheim_steuer],
        })
      );
      showToast('Eigenheim-Steuerbeleg gespeichert', 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const recordZaehlerAblesung = useCallback(
    (
      zaehlerId: string,
      reading: {
        datum: string;
        stand_ht?: number;
        stand_nt?: number;
        stand_gesamt?: number;
        dokument_id?: string;
        notiz?: string;
        gps_lat?: number;
        gps_lng?: number;
        gps_adresse?: string;
      },
      quelle: ProtokollQuelle = 'MANUELL'
    ) => {
      const target = dataRef.current.stromzaehler.find((z) => z.zaehler_id === zaehlerId);
      if (!target) return;
      commitMutation(
        {
          quelle,
          aktion: 'ZAEHLER_ABLESUNG',
          zusammenfassung: `Zähler ${target.zaehlernummer}: neuer Stand erfasst (${reading.datum})`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: prev.stromzaehler.map((z) =>
            z.zaehler_id === zaehlerId
              ? {
                  ...z,
                  letzter_stand_ht: reading.stand_ht ?? z.letzter_stand_ht,
                  letzter_stand_nt: reading.stand_nt ?? z.letzter_stand_nt,
                  letzter_stand_gesamt: reading.stand_gesamt ?? z.letzter_stand_gesamt,
                  ablesedatum: reading.datum,
                  dokument_id: reading.dokument_id ?? z.dokument_id,
                  gps_lat: reading.gps_lat ?? z.gps_lat,
                  gps_lng: reading.gps_lng ?? z.gps_lng,
                  gps_adresse: reading.gps_adresse ?? z.gps_adresse,
                  historie: [
                    ...z.historie,
                    {
                      datum: reading.datum,
                      stand_ht: reading.stand_ht,
                      stand_nt: reading.stand_nt,
                      stand_gesamt: reading.stand_gesamt,
                      dokument_id: reading.dokument_id,
                      notiz: reading.notiz,
                    },
                  ],
                }
              : z
          ),
        })
      );
      showToast(`Zählerstand für ${target.zaehlernummer} gespeichert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const fetchGmailInbox = useCallback(async (): Promise<number> => {
    const scriptUrl = settingsRef.current.googleAppsScriptUrl.trim();
    if (!scriptUrl) {
      showToast('Bitte zuerst Apps Script URL in den Einstellungen eintragen', 'red');
      return 0;
    }
    const res = await triggerGmailSync(scriptUrl, settingsRef.current.googleSyncSecret);
    if (res.emails.length > 0) {
      const existingIds = new Set(dataRef.current.email_posteingang.map((m) => m.mail_id));
      const fresh: EmailEingang[] = res.emails.filter((m) => !existingIds.has(m.mail_id));
      if (fresh.length > 0) {
        const next: ImmoDataState = {
          ...dataRef.current,
          email_posteingang: [...fresh, ...dataRef.current.email_posteingang],
        };
        dataRef.current = next;
        setData(next);
        persistLocal(next);
      }
      showToast(`${res.importedCount} neue Mail(s) aus Gmail (csw / ahornweg) geladen`, 'emerald');
      return res.importedCount;
    }
    showToast('Keine neuen Mails in csw / ahornweg', 'gold');
    return 0;
  }, [persistLocal, showToast]);

  const updateEmailAnalysis = useCallback(
    (mailId: string, patch: { wohnung_id?: string; ki_zusammenfassung?: string }) => {
      const next: ImmoDataState = {
        ...dataRef.current,
        email_posteingang: dataRef.current.email_posteingang.map((m) =>
          m.mail_id === mailId ? { ...m, ...patch } : m
        ),
      };
      dataRef.current = next;
      setData(next);
      persistLocal(next);
      void pushToCloud(next);
    },
    [persistLocal, pushToCloud]
  );

  const adoptEmailEntry = useCallback(
    async (mailId: string, wohnungId: string, kontaktId?: string, intent?: KiIntentResult) => {
      const mail = dataRef.current.email_posteingang.find((m) => m.mail_id === mailId);
      if (!mail) return;

      const createdDocs: Dokument[] = mail.anhaenge.map((att) => ({
        dokument_id: generateId('DOK'),
        zeitstempel: new Date().toISOString(),
        dateiname: att.name,
        typ: 'KORRESPONDENZ',
        wohnung_id: wohnungId,
        kontakt_id: kontaktId,
        belegdatum: mail.datum || todayIso(),
        drive_url: att.driveUrl,
        mime_type: att.mimeType || 'application/octet-stream',
        zusammenfassung: `E-Mail-Anhang (${mail.kanal}): ${mail.betreff}`,
        quelle: 'GOOGLE_DRIVE',
      }));

      const newAkt: Aktivitaet = {
        aktivitaet_id: generateId('AKT'),
        datum: mail.datum || todayIso(),
        kontakt_id: kontaktId,
        wohnung_id: wohnungId,
        betreff: `${mail.betreff} (${mail.absender.split('<')[0].trim()})`,
        status: intent?.understood ? 'ERLEDIGT' : 'OFFEN',
        dokument_id: createdDocs[0]?.dokument_id,
        notiz: mail.ki_zusammenfassung || mail.text_auszug.slice(0, 320),
      };

      // Zuerst Mail als übernommen + Aktivität/Dokumente buchen
      commitMutation(
        {
          quelle: intent?.understood ? 'KI_BEFEHL' : 'MANUELL',
          aktion: `MAIL_${mail.kanal}_UEBERNOMMEN`,
          zusammenfassung: `Mail „${mail.betreff}“ → ${wohnungId} übernommen${
            createdDocs.length > 0 ? ` (+ ${createdDocs.length} Anhang)` : ''
          }`,
        },
        (prev) => ({
          ...prev,
          email_posteingang: prev.email_posteingang.map((m) =>
            m.mail_id === mailId ? { ...m, status: 'UEBERNOMMEN', wohnung_id: wohnungId } : m
          ),
          aktivitaeten: [newAkt, ...prev.aktivitaeten],
          dokumente: [...createdDocs, ...prev.dokumente],
        })
      );

      // Falls noch kein KI-Intent übergeben wurde (z.B. direkt auf „Übernehmen“ geklickt), kurz prüfen ob eine Datenänderung drinsteckt
      let resolvedIntent = intent;
      if (!resolvedIntent) {
        const autoParsed = await parseNaturalCommand(
          `${mail.betreff}: ${mail.text_auszug}`,
          dataRef.current,
          settingsRef.current.geminiApiKey
        );
        if (autoParsed.understood && autoParsed.action !== 'UNKNOWN' && autoParsed.action !== 'ADD_AKTIVITAET') {
          resolvedIntent = autoParsed;
        }
      }

      // Falls KI eine konkrete Bestandsänderung (z.B. Neuer Mieter, NK-Anpassung, Steuerbeleg) erkannt hat -> direkt ausführen!
      if (resolvedIntent && resolvedIntent.understood && resolvedIntent.action !== 'UNKNOWN') {
        const p = resolvedIntent.payload || {};
        switch (resolvedIntent.action) {
          case 'ADD_MIETER': {
            const targetW = String(p.wohnung_id || wohnungId);
            const prevM = dataRef.current.mieter.find((m) => m.wohnung_id === targetW && !m.auszugsdatum);
            await addMieter(
              {
                wohnung_id: targetW,
                name: String(p.name || 'Neuer Mieter'),
                telefon: String(p.telefon || ''),
                email: String(p.email || ''),
                personen_anzahl: Number(p.personen_anzahl || 1),
                einzugsdatum: String(p.einzugsdatum || mail.datum || todayIso()),
                kaltmiete_monat:
                  Number(p.kaltmiete_monat) > 0
                    ? Number(p.kaltmiete_monat)
                    : prevM?.kaltmiete_monat ?? 0,
                nk_vorauszahlung_monat:
                  Number(p.nk_vorauszahlung_monat) > 0
                    ? Number(p.nk_vorauszahlung_monat)
                    : prevM?.nk_vorauszahlung_monat ?? 0,
              },
              null,
              'KI_BEFEHL'
            );
            return;
          }
          case 'UPDATE_NK_VORAUSZAHLUNG': {
            const mId = String(p.mieter_id || '');
            const betrag = Number(p.nk_vorauszahlung_monat);
            if (mId && Number.isFinite(betrag)) {
              updateMieterNkVorauszahlung(
                mId,
                betrag,
                String(p.nk_vorauszahlung_ab || todayIso()),
                'KI_BEFEHL'
              );
              return;
            }
            break;
          }
          case 'ADD_WOHNUNG': {
            addWohnung(
              {
                eigentuemer: String(p.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
                strasse_hausnr: String(p.strasse_hausnr || 'Hauptstr. 1'),
                plz_ort: String(p.plz_ort || dataRef.current.wohnungen[0]?.plz_ort || ''),
                wohnungs_nr: String(
                  p.wohnungs_nr || String(dataRef.current.wohnungen.length + 1).padStart(3, '0')
                ),
                lage: String(p.lage || 'EG'),
                wohnflaeche_qm: Number(p.wohnflaeche_qm || 60),
                baujahr: Number(p.baujahr || 1995),
                me_anteil: Number(p.me_anteil || 100),
                grundsteuer_jahr: Number(p.grundsteuer_jahr || 0),
                breitbandkabel_jahr: 0,
              },
              'KI_BEFEHL'
            );
            return;
          }
          case 'ADD_STEUERBELEG': {
            if (wohnungId === 'EIGENHEIM') {
              const betrag = Number(p.betrag || 0);
              addEigenheimSteuerBeleg(
                {
                  steuerjahr: Number(p.steuerjahr || new Date().getFullYear()),
                  datum: String(p.datum || mail.datum || todayIso()),
                  kategorie: 'HANDWERKER_35A',
                  bezeichnung: String(p.bezeichnung || mail.betreff),
                  gesamt_betrag: betrag,
                  lohnanteil_betrag: betrag,
                  material_betrag: 0,
                  ueberwiesen: true,
                },
                'KI_BEFEHL'
              );
            } else {
              addSteuerBeleg(
                {
                  steuerjahr: Number(p.steuerjahr || new Date().getFullYear()),
                  eigentuemer: String(p.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
                  wohnung_id: String(p.wohnung_id || wohnungId),
                  kategorie: String(p.kategorie || 'Werbungskosten'),
                  bezeichnung: String(p.bezeichnung || mail.betreff),
                  datum: String(p.datum || mail.datum || todayIso()),
                  betrag: Number(p.betrag || 0),
                  abzugsfaehig: p.abzugsfaehig !== false,
                },
                'KI_BEFEHL'
              );
            }
            return;
          }
          case 'ADD_KONTAKT': {
            addKontakt(
              {
                name: String(p.name || mail.absender),
                kategorie: (String(p.kategorie || 'SONSTIGE') as Kontakt['kategorie']),
                telefon: String(p.telefon || ''),
                email: String(p.email || ''),
                kunden_nr: String(p.kunden_nr || ''),
                wohnung_id: String(p.wohnung_id || wohnungId),
              },
              'KI_BEFEHL'
            );
            return;
          }
          case 'UPDATE_ZAEHLER': {
            const z =
              dataRef.current.stromzaehler.find((x) => x.zaehler_id === p.zaehler_id) ||
              dataRef.current.stromzaehler.find((x) => x.wohnung_id === wohnungId);
            if (z) {
              recordZaehlerAblesung(
                z.zaehler_id,
                {
                  datum: String(p.ablesedatum || mail.datum || todayIso()),
                  stand_ht: p.stand_ht !== undefined ? Number(p.stand_ht) : undefined,
                  stand_nt: p.stand_nt !== undefined ? Number(p.stand_nt) : undefined,
                  stand_gesamt: p.stand_gesamt !== undefined ? Number(p.stand_gesamt) : undefined,
                  notiz: `Aus E-Mail: ${mail.betreff}`,
                },
                'KI_BEFEHL'
              );
              return;
            }
            break;
          }
        }
      }

      showToast(`Mail in ${wohnungId} übernommen`, 'emerald');
    },
    [
      addEigenheimSteuerBeleg,
      addKontakt,
      addMieter,
      addSteuerBeleg,
      addWohnung,
      commitMutation,
      recordZaehlerAblesung,
      showToast,
      updateMieterNkVorauszahlung,
    ]
  );

  const dismissEmailEntry = useCallback(
    (mailId: string) => {
      const mail = dataRef.current.email_posteingang.find((m) => m.mail_id === mailId);
      if (!mail) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'MAIL_IGNORIERT',
          zusammenfassung: `Mail „${mail.betreff}“ ausgeblendet`,
        },
        (prev) => ({
          ...prev,
          email_posteingang: prev.email_posteingang.map((m) =>
            m.mail_id === mailId ? { ...m, status: 'IGNORIERT' } : m
          ),
        })
      );
    },
    [commitMutation]
  );

  const executeKiCommand = useCallback(
    async (commandText: string): Promise<{ ok: boolean; message: string }> => {
      const intent = await parseNaturalCommand(commandText, dataRef.current, settingsRef.current.geminiApiKey);
      if (!intent.understood || intent.action === 'UNKNOWN') {
        return { ok: false, message: intent.summary };
      }

      const p = intent.payload;

      switch (intent.action) {
        case 'UPDATE_NK_VORAUSZAHLUNG': {
          const mieterId = String(p.mieter_id || '');
          const betrag = Number(p.nk_vorauszahlung_monat);
          const abDatum = String(p.nk_vorauszahlung_ab || todayIso());
          if (!mieterId || !Number.isFinite(betrag)) {
            return { ok: false, message: 'Mieter oder Betrag konnte nicht eindeutig erkannt werden.' };
          }
          updateMieterNkVorauszahlung(mieterId, betrag, abDatum, 'KI_BEFEHL');
          return { ok: true, message: intent.summary };
        }
        case 'ADD_MIETER': {
          await addMieter(
            {
              wohnung_id: String(p.wohnung_id || dataRef.current.wohnungen[0]?.wohnung_id || 'WHG-005'),
              name: String(p.name || 'Neuer Mieter'),
              telefon: String(p.telefon || ''),
              email: String(p.email || ''),
              personen_anzahl: Number(p.personen_anzahl || 1),
              einzugsdatum: String(p.einzugsdatum || todayIso()),
              kaltmiete_monat: Number(p.kaltmiete_monat || 0),
              nk_vorauszahlung_monat: Number(p.nk_vorauszahlung_monat || 0),
            },
            null,
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        case 'ADD_WOHNUNG': {
          addWohnung(
            {
              eigentuemer: String(p.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
              strasse_hausnr: String(p.strasse_hausnr || 'Hauptstr. 12'),
              plz_ort: String(p.plz_ort || dataRef.current.wohnungen[0]?.plz_ort || ''),
              wohnungs_nr: String(p.wohnungs_nr || String(dataRef.current.wohnungen.length + 1).padStart(3, '0')),
              lage: String(p.lage || 'EG'),
              wohnflaeche_qm: Number(p.wohnflaeche_qm || 60),
              baujahr: Number(p.baujahr || 1995),
              me_anteil: Number(p.me_anteil || 100),
              grundsteuer_jahr: Number(p.grundsteuer_jahr || 0),
              breitbandkabel_jahr: 0,
            },
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        case 'ADD_AKTIVITAET': {
          addAktivitaet(
            {
              datum: String(p.datum || todayIso()),
              kontakt_id: p.kontakt_id ? String(p.kontakt_id) : undefined,
              wohnung_id: String(p.wohnung_id || 'HAUS'),
              betreff: String(p.betreff || commandText),
              status: String(p.status) === 'ERLEDIGT' ? 'ERLEDIGT' : 'OFFEN',
              notiz: p.notiz ? String(p.notiz) : undefined,
            },
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        case 'ADD_STEUERBELEG': {
          addSteuerBeleg(
            {
              steuerjahr: Number(p.steuerjahr || new Date().getFullYear()),
              eigentuemer: String(p.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
              wohnung_id: String(p.wohnung_id || 'HAUS'),
              kategorie: String(p.kategorie || 'Werbungskosten'),
              bezeichnung: String(p.bezeichnung || commandText),
              datum: String(p.datum || todayIso()),
              betrag: Number(p.betrag || 0),
              abzugsfaehig: p.abzugsfaehig !== false,
            },
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        case 'ADD_KONTAKT': {
          addKontakt(
            {
              name: String(p.name || 'Neuer Kontakt'),
              kategorie: (String(p.kategorie || 'SONSTIGE') as Kontakt['kategorie']),
              telefon: String(p.telefon || ''),
              email: String(p.email || ''),
              kunden_nr: String(p.kunden_nr || ''),
              wohnung_id: String(p.wohnung_id || 'HAUS'),
            },
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        case 'UPDATE_ZAEHLER': {
          const z =
            dataRef.current.stromzaehler.find((x) => x.zaehler_id === p.zaehler_id) ||
            dataRef.current.stromzaehler.find((x) => x.zaehlernummer === p.zaehlernummer) ||
            dataRef.current.stromzaehler.find((x) => x.wohnung_id === p.wohnung_id);
          if (!z) return { ok: false, message: 'Passender Stromzähler nicht gefunden.' };
          recordZaehlerAblesung(
            z.zaehler_id,
            {
              datum: String(p.ablesedatum || todayIso()),
              stand_ht: p.stand_ht !== undefined ? Number(p.stand_ht) : undefined,
              stand_nt: p.stand_nt !== undefined ? Number(p.stand_nt) : undefined,
              stand_gesamt: p.stand_gesamt !== undefined ? Number(p.stand_gesamt) : undefined,
              notiz: 'KI-Befehl',
            },
            'KI_BEFEHL'
          );
          return { ok: true, message: intent.summary };
        }
        default:
          return { ok: false, message: intent.summary };
      }
    },
    [
      addAktivitaet,
      addKontakt,
      addMieter,
      addSteuerBeleg,
      addWohnung,
      recordZaehlerAblesung,
      updateMieterNkVorauszahlung,
    ]
  );

  const undoProtokollEntry = useCallback(
    (protokollId: string) => {
      const prev = dataRef.current;
      const entry = prev.ki_protokoll.find((e) => e.protokoll_id === protokollId);
      if (!entry || entry.rueckgaengig_gemacht) return;

      try {
        const restored = JSON.parse(entry.vorher_snapshot) as DataSnapshot;
        const currentSnap = extractSnapshot(prev);

        const undoLog: KiProtokoll = {
          protokoll_id: generateId('LOG'),
          zeitstempel: new Date().toISOString(),
          quelle: 'UNDO',
          aktion: 'UNDO_AUSGEFUEHRT',
          zusammenfassung: `Rückgängig gemacht: ${entry.zusammenfassung}`,
          vorher_snapshot: JSON.stringify(currentSnap),
          nachher_snapshot: JSON.stringify(restored),
          rueckgaengig_gemacht: false,
        };

        const nextState: ImmoDataState = {
          ...restored,
          ki_protokoll: [
            undoLog,
            ...prev.ki_protokoll.map((e) =>
              e.protokoll_id === protokollId ? { ...e, rueckgaengig_gemacht: true } : e
            ),
          ].slice(0, 120),
        };

        dataRef.current = nextState;
        setData(nextState);
        persistLocal(nextState);
        void pushToCloud(nextState);
        showToast('Änderung vollständig rückgängig gemacht', 'gold');
      } catch {
        showToast('Undo fehlgeschlagen (Snapshot beschädigt)', 'red');
      }
    },
    [persistLocal, pushToCloud, showToast]
  );

  const loadDemoData = useCallback(() => {
    dataRef.current = SEED_DATA_STATE;
    setData(SEED_DATA_STATE);
    persistLocal(SEED_DATA_STATE);
    void pushToCloud(SEED_DATA_STATE);
    showToast('Beispielbestand geladen', 'gold');
  }, [persistLocal, pushToCloud, showToast]);

  const resetToEmpty = useCallback(() => {
    dataRef.current = EMPTY_DATA_STATE;
    setData(EMPTY_DATA_STATE);
    persistLocal(EMPTY_DATA_STATE);
    void pushToCloud(EMPTY_DATA_STATE);
    showToast('Lokaler Bestand zurückgesetzt', 'gold');
  }, [persistLocal, pushToCloud, showToast]);

  return (
    <ImmoContext.Provider
      value={{
        data,
        settings,
        syncState,
        syncError,
        lastSyncedAt,
        isOnline,
        toast,
        showToast,
        updateSettings,
        syncNow,
        pullFromSheets,
        addWohnung,
        addMieter,
        updateMieterNkVorauszahlung,
        addKontakt,
        addAktivitaet,
        toggleAktivitaetStatus,
        bookAnalyzedDocument,
        upsertNkAbrechnung,
        addSteuerBeleg,
        addStromzaehler,
        exchangeStromzaehler,
        recordZaehlerAblesung,
        addEigenheimZaehler,
        recordEigenheimAblesung,
        addOelBetankung,
        addEigenheimSteuerBeleg,
        fetchGmailInbox,
        updateEmailAnalysis,
        adoptEmailEntry,
        dismissEmailEntry,
        executeKiCommand,
        undoProtokollEntry,
        loadDemoData,
        resetToEmpty,
      }}
    >
      {children}
    </ImmoContext.Provider>
  );
}

export function useImmo(): ImmoContextValue {
  const ctx = useContext(ImmoContext);
  if (!ctx) throw new Error('useImmo muss innerhalb von ImmoProvider verwendet werden.');
  return ctx;
}
