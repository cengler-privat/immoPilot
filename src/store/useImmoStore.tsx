import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { DEFAULT_EIGENTUEMER, EMPTY_DATA_STATE, SEED_DATA_STATE } from '../data/seedData';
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
  EigentuemerProfil,
  EmailEingang,
  Frist,
  ImmoDataState,
  KiIntentResult,
  KiProtokoll,
  KiRegel,
  Kontakt,
  Mieter,
  MieterAenderung,
  NkAbrechnung,
  OelBetankung,
  ProtokollQuelle,
  SteuerBeleg,
  Stromzaehler,
  UploadedSourceFile,
  Wohnung,
} from '../types/immo';
import { calcVorauszahlungenFuerJahr, generateId, getZeitraumInJahr, isMieterAktiv, todayIso } from '../utils/format';
import { mergeImmoStates } from '../utils/stateMerge';

const STORAGE_DATA_KEY = 'immopilot_data_v1';
const STORAGE_SETTINGS_KEY = 'immopilot_settings_v1';
const STORAGE_PENDING_SYNC_KEY = 'immopilot_pending_sync_v1';

type DataSnapshot = Omit<ImmoDataState, 'ki_protokoll'>;

function extractSnapshot(state: ImmoDataState): DataSnapshot {
  return {
    eigentuemer: state.eigentuemer ?? DEFAULT_EIGENTUEMER,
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
    ki_regeln: state.ki_regeln,
    fristen: state.fristen,
  };
}

function defaultSettings(): AppSettings {
  const env = import.meta.env;
  return {
    workerUrl: env.VITE_WORKER_URL || '',
    workerAccessToken: '',
    useWorkerProxyForSheets: false,
    showDebugLogButton: false,
    geminiApiKey: env.VITE_GEMINI_API_KEY || '',
    googleAppsScriptUrl: env.VITE_GOOGLE_APPS_SCRIPT_URL || '',
    googleSyncSecret: '',
    googleClientId: env.VITE_GOOGLE_CLIENT_ID || '',
    googlePickerApiKey: env.VITE_GOOGLE_PICKER_API_KEY || '',
    spreadsheetUrl: '',
    driveFolderUrl: '',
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
      workerUrl: parsed.workerUrl || defaults.workerUrl,
      workerAccessToken: parsed.workerAccessToken || defaults.workerAccessToken,
      useWorkerProxyForSheets: Boolean(parsed.useWorkerProxyForSheets),
      showDebugLogButton: Boolean(parsed.showDebugLogButton),
      geminiApiKey: parsed.geminiApiKey || defaults.geminiApiKey,
      googleAppsScriptUrl: parsed.googleAppsScriptUrl || defaults.googleAppsScriptUrl,
      googleSyncSecret: parsed.googleSyncSecret || defaults.googleSyncSecret,
      googleClientId: parsed.googleClientId || defaults.googleClientId,
      googlePickerApiKey: parsed.googlePickerApiKey || defaults.googlePickerApiKey,
      spreadsheetUrl: parsed.spreadsheetUrl || defaults.spreadsheetUrl,
      driveFolderUrl: parsed.driveFolderUrl || defaults.driveFolderUrl,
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
      eigentuemer:
        Array.isArray(parsed.eigentuemer) && parsed.eigentuemer.length > 0
          ? parsed.eigentuemer
          : DEFAULT_EIGENTUEMER,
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
      ki_regeln: parsed.ki_regeln ?? SEED_DATA_STATE.ki_regeln,
      fristen: parsed.fristen ?? SEED_DATA_STATE.fristen,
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
  addEigentuemer: (e: Omit<EigentuemerProfil, 'eigentuemer_id'>) => EigentuemerProfil;
  updateEigentuemer: (eigentuemerId: string, patch: Partial<EigentuemerProfil>) => void;
  deleteEigentuemer: (eigentuemerId: string) => void;
  addWohnung: (w: Omit<Wohnung, 'wohnung_id'>, quelle?: ProtokollQuelle) => Wohnung;
  updateWohnung: (wohnungId: string, patch: Partial<Wohnung>) => void;
  deleteWohnung: (wohnungId: string) => void;
  addMieter: (
    m: Omit<Mieter, 'mieter_id'>,
    contractFile?: UploadedSourceFile | null,
    quelle?: ProtokollQuelle
  ) => Promise<Mieter>;
  updateMieter: (
    mieterId: string,
    patch: Partial<Mieter>,
    changeMeta?: { gueltig_ab?: string; notiz?: string; createVorgang?: boolean }
  ) => void;
  deleteMieter: (mieterId: string) => void;
  deleteMieterAenderung: (mieterId: string, aenderungId: string) => void;
  updateMieterNkVorauszahlung: (
    mieterId: string,
    neuerBetrag: number,
    abDatum: string,
    quelle?: ProtokollQuelle
  ) => void;
  addKontakt: (k: Omit<Kontakt, 'kontakt_id'>, quelle?: ProtokollQuelle) => Kontakt;
  updateKontakt: (kontaktId: string, patch: Partial<Kontakt>) => void;
  deleteKontakt: (kontaktId: string) => void;
  addAktivitaet: (a: Omit<Aktivitaet, 'aktivitaet_id'>, quelle?: ProtokollQuelle) => Aktivitaet;
  updateAktivitaet: (aktivitaetId: string, patch: Partial<Aktivitaet>) => void;
  deleteAktivitaet: (aktivitaetId: string) => void;
  toggleAktivitaetStatus: (aktivitaetId: string) => void;
  bookAnalyzedDocument: (input: BookDocumentInput) => Promise<Dokument>;
  updateDokument: (dokumentId: string, patch: Partial<Dokument>) => void;
  deleteDokument: (dokumentId: string) => void;
  upsertNkAbrechnung: (nk: NkAbrechnung, quelle?: ProtokollQuelle) => void;
  deleteNkAbrechnung: (nkId: string) => void;
  finalizeNkAbrechnung: (nk: NkAbrechnung, pdfBase64: string, pdfDataUrl: string, fileName: string) => Promise<void>;
  addSteuerBeleg: (b: Omit<SteuerBeleg, 'beleg_id'>, quelle?: ProtokollQuelle) => SteuerBeleg;
  updateSteuerBeleg: (belegId: string, patch: Partial<SteuerBeleg>) => void;
  deleteSteuerBeleg: (belegId: string) => void;
  addStromzaehler: (z: Omit<Stromzaehler, 'zaehler_id' | 'historie'>, quelle?: ProtokollQuelle) => Stromzaehler;
  updateStromzaehler: (zaehlerId: string, patch: Partial<Stromzaehler>) => void;
  deleteStromzaehler: (zaehlerId: string) => void;
  deleteZaehlerAblesung: (zaehlerId: string, datum: string, standWert?: number) => void;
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
  updateEigenheimZaehler: (zaehlerId: string, patch: Partial<EigenheimZaehler>) => void;
  deleteEigenheimZaehler: (zaehlerId: string) => void;
  deleteEigenheimAblesung: (zaehlerId: string, datum: string, wert: number) => void;
  recordEigenheimAblesung: (
    zaehlerId: string,
    reading: { datum: string; wert: number; wert_neben?: number; notiz?: string; dokument_id?: string }
  ) => void;
  addOelBetankung: (zaehlerId: string, betankung: Omit<OelBetankung, 'id'>) => void;
  addOelKalibrierung: (
    zaehlerId: string,
    input: {
      datum: string;
      skala_cm: number;
      liter: number;
      getankt_liter?: number;
      preis_pro_liter?: number;
      lieferant?: string;
      lieferscheinFile?: UploadedSourceFile | null;
      notiz?: string;
    }
  ) => Promise<void>;
  addEigenheimSteuerBeleg: (b: Omit<EigenheimSteuerBeleg, 'beleg_id'>, quelle?: ProtokollQuelle) => EigenheimSteuerBeleg;
  updateEigenheimSteuerBeleg: (belegId: string, patch: Partial<EigenheimSteuerBeleg>) => void;
  deleteEigenheimSteuerBeleg: (belegId: string) => void;
  addKiRegel: (regelText: string) => void;
  toggleKiRegel: (regelId: string) => void;
  deleteKiRegel: (regelId: string) => void;
  addFrist: (f: Omit<Frist, 'frist_id'>) => void;
  toggleFristErledigt: (fristId: string) => void;
  deleteFrist: (fristId: string) => void;
  fetchGmailInbox: () => Promise<number>;
  updateEmailAnalysis: (mailId: string, patch: { wohnung_id?: string; ki_zusammenfassung?: string }) => void;
  adoptEmailEntry: (
    mailId: string,
    wohnungId: string,
    kontaktId?: string,
    intent?: KiIntentResult
  ) => Promise<void>;
  dismissEmailEntry: (mailId: string) => void;
  executeKiCommand: (
    commandText: string,
    isVoice?: boolean
  ) => Promise<{ ok: boolean; message: string }>;
  undoProtokollEntry: (protokollId: string) => void;
  deleteProtokollEntry: (protokollId: string) => void;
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

  const getProxyConfig = useCallback(
    () => ({
      workerUrl: settingsRef.current.workerUrl,
      workerAccessToken: settingsRef.current.workerAccessToken,
      useWorkerProxyForSheets: settingsRef.current.useWorkerProxyForSheets,
    }),
    []
  );

  const saveMetaUrlsIfChanged = useCallback((meta: { spreadsheetUrl?: string; driveFolderUrl?: string }) => {
    const patch: Partial<AppSettings> = {};
    if (meta.spreadsheetUrl && meta.spreadsheetUrl !== settingsRef.current.spreadsheetUrl) {
      patch.spreadsheetUrl = meta.spreadsheetUrl;
    }
    if (meta.driveFolderUrl && meta.driveFolderUrl !== settingsRef.current.driveFolderUrl) {
      patch.driveFolderUrl = meta.driveFolderUrl;
    }
    if (Object.keys(patch).length > 0) {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
        settingsRef.current = next;
        return next;
      });
    }
  }, []);

  const lastRemoteRef = useRef<ImmoDataState | null>(null);
  const syncInFlightRef = useRef(false);
  const queuedPushRef = useRef<ImmoDataState | null>(null);
  const lastSyncAtRef = useRef(0);

  const pushToCloud = useCallback(
    async (snapshot: ImmoDataState) => {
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
      // Serialisiere parallele Pushes sauber über eine 1-Slot-Queue
      if (syncInFlightRef.current) {
        queuedPushRef.current = snapshot;
        return;
      }
      syncInFlightRef.current = true;
      setSyncState('SYNCING');
      setSyncError(null);
      try {
        let stateToPush = snapshot;
        const hadPendingOffline = localStorage.getItem(STORAGE_PENDING_SYNC_KEY) === '1';
        const needsPrePull =
          hadPendingOffline ||
          !lastRemoteRef.current ||
          Date.now() - lastSyncAtRef.current > 45000;

        // 3-Wege-ID-Merge vor dem Schreiben (bei >45s Pause oder Offline-Rückkehr):
        // spart bei schnellen Folge-Änderungen den doppelten Apps-Script-Roundtrip!
        if (needsPrePull) {
          try {
            const { data: remote, meta: pullMeta } = await fetchAllFromSheets(
              scriptUrl,
              settingsRef.current.googleSyncSecret,
              getProxyConfig()
            );
            saveMetaUrlsIfChanged(pullMeta);
            if (remote) {
              stateToPush = mergeImmoStates(lastRemoteRef.current, snapshot, remote);
              if (stateToPush !== snapshot) {
                dataRef.current = stateToPush;
                setData(stateToPush);
                persistLocal(stateToPush);
              }
            }
          } catch {
            // Falls Remote-Abruf vor Push scheitert (z.B. leeres Erst-Sheet), direkt lokalen Stand schreiben
          }
        }

        const meta = await syncAllToSheets(
          scriptUrl,
          stateToPush,
          settingsRef.current.googleSyncSecret,
          getProxyConfig()
        );
        saveMetaUrlsIfChanged(meta);
        lastRemoteRef.current = stateToPush;
        lastSyncAtRef.current = Date.now();
        localStorage.removeItem(STORAGE_PENDING_SYNC_KEY);
        setSyncState('SYNCED');
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        localStorage.setItem(STORAGE_PENDING_SYNC_KEY, '1');
        setSyncState('ERROR');
        setSyncError(err instanceof Error ? err.message : 'Sync-Fehler');
      } finally {
        syncInFlightRef.current = false;
        if (queuedPushRef.current) {
          const nextQueued = queuedPushRef.current;
          queuedPushRef.current = null;
          void pushToCloud(nextQueued);
        }
      }
    },
    [getProxyConfig, persistLocal, saveMetaUrlsIfChanged]
  );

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
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncState('SYNCING');
    setSyncError(null);
    try {
      const { data: remote, meta } = await fetchAllFromSheets(
        scriptUrl,
        settingsRef.current.googleSyncSecret,
        getProxyConfig()
      );
      saveMetaUrlsIfChanged(meta);
      if (remote) {
        lastRemoteRef.current = remote;
        dataRef.current = remote;
        setData(remote);
        persistLocal(remote);
      }
      lastSyncAtRef.current = Date.now();
      setSyncState('SYNCED');
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setSyncState('ERROR');
      setSyncError(err instanceof Error ? err.message : 'Abruf fehlgeschlagen');
    } finally {
      syncInFlightRef.current = false;
    }
  }, [getProxyConfig, persistLocal, saveMetaUrlsIfChanged]);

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

  // Auto-Sync bei App-/Tab-Wechsel (Handy <-> Mac): zieht leise den neuesten Stand nach (max. alle 15s)
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      if (!settingsRef.current.googleAppsScriptUrl.trim() || !navigator.onLine) return;
      if (syncInFlightRef.current) return;
      if (Date.now() - lastSyncAtRef.current < 15000) return;

      const hasPending = localStorage.getItem(STORAGE_PENDING_SYNC_KEY) === '1';
      if (hasPending) {
        void pushToCloud(dataRef.current);
      } else {
        void pullFromSheets();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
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

  const updateWohnung = useCallback(
    (wohnungId: string, patch: Partial<Wohnung>) => {
      const existing = dataRef.current.wohnungen.find((w) => w.wohnung_id === wohnungId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'WOHNUNG_AKTUALISIERT',
          zusammenfassung: `Objekt ${existing.wohnungs_nr} (${existing.lage}) aktualisiert`,
        },
        (prev) => ({
          ...prev,
          wohnungen: prev.wohnungen.map((w) =>
            w.wohnung_id === wohnungId ? { ...w, ...patch } : w
          ),
        })
      );
      showToast(`Objekt ${existing.wohnungs_nr} gespeichert`, 'emerald');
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

            // Zähler- & Füllstandsfoto (Strom kWh, Wasser m³, Ölstand 0–170 -> Liter)
            if (
              (analysis.typ === 'STROMZAEHLER' ||
                analysis.typ === 'WASSERZAEHLER' ||
                analysis.typ === 'OELSTAND') &&
              analysis.zaehler_daten
            ) {
              const zd = analysis.zaehler_daten;
              const kat =
                zd.kategorie ||
                (analysis.typ === 'OELSTAND'
                  ? 'OELTANK'
                  : analysis.typ === 'WASSERZAEHLER' || zd.typ === 'WASSERZAEHLER'
                    ? 'WASSER'
                    : 'STROM');
              const ableseDatum = analysis.belegdatum || todayIso();

              if (kat === 'OELTANK') {
                const oelTarget = prev.eigenheim_zaehler.find((z) => z.kategorie === 'OELTANK');
                const cap = oelTarget?.kapazitaet_liter || 7000;
                const maxSkala = oelTarget?.skala_max_cm || 170;
                const skala = zd.skala_wert;
                const liter =
                  zd.stand_gesamt !== undefined
                    ? Math.round(zd.stand_gesamt)
                    : skala !== undefined
                      ? Math.round((Math.max(0, Math.min(maxSkala, skala)) / maxSkala) * cap)
                      : undefined;
                if (liter !== undefined) {
                  const note =
                    skala !== undefined
                      ? `KI-Foto-Scan (Skala ${skala}/${maxSkala} → ${liter} L)`
                      : `KI-Foto-Scan (${liter} L)`;
                  if (oelTarget) {
                    nextEigenheimZaehler = prev.eigenheim_zaehler.map((z) =>
                      z.id === oelTarget.id
                        ? {
                            ...z,
                            skala_max_cm: z.skala_max_cm || 170,
                            kapazitaet_liter: z.kapazitaet_liter || 7000,
                            aktueller_stand: liter,
                            aktueller_skala_cm: skala ?? z.aktueller_skala_cm,
                            ablesedatum: ableseDatum,
                            historie: [
                              ...z.historie,
                              {
                                datum: ableseDatum,
                                wert: liter,
                                dokument_id: docId,
                                notiz: note,
                              },
                            ],
                          }
                        : z
                    );
                  } else {
                    nextEigenheimZaehler = [
                      ...prev.eigenheim_zaehler,
                      {
                        id: generateId('EIZ'),
                        kategorie: 'OELTANK',
                        bezeichnung: 'Heizöltank (7.000 L)',
                        einheit: 'L',
                        aktueller_stand: liter,
                        kapazitaet_liter: 7000,
                        skala_max_cm: 170,
                        aktueller_skala_cm: skala,
                        ablesedatum: ableseDatum,
                        historie: [
                          {
                            datum: ableseDatum,
                            wert: liter,
                            dokument_id: docId,
                            notiz: note,
                          },
                        ],
                      },
                    ];
                  }
                }
              } else if (wohnungId === 'EIGENHEIM') {
                const targetKat = kat === 'WASSER' ? 'WASSER' : 'STROM';
                const target = prev.eigenheim_zaehler.find((z) => z.kategorie === targetKat);
                const mainVal =
                  targetKat === 'WASSER'
                    ? zd.stand_gesamt ?? zd.stand_ht
                    : zd.stand_ht ?? zd.stand_gesamt ?? zd.stand_nt;
                if (mainVal !== undefined) {
                  if (target) {
                    nextEigenheimZaehler = prev.eigenheim_zaehler.map((z) =>
                      z.id === target.id
                        ? {
                            ...z,
                            zaehlernummer: zd.zaehlernummer || z.zaehlernummer,
                            aktueller_stand: mainVal,
                            aktueller_nebenwert:
                              targetKat === 'STROM' ? zd.stand_nt ?? z.aktueller_nebenwert : z.aktueller_nebenwert,
                            ablesedatum: ableseDatum,
                            historie: [
                              ...z.historie,
                              {
                                datum: ableseDatum,
                                wert: mainVal,
                                wert_neben: targetKat === 'STROM' ? zd.stand_nt : undefined,
                                dokument_id: docId,
                                notiz: `KI-Foto-Scan (${targetKat === 'WASSER' ? 'Wasser' : 'Strom'} Eigenheim)`,
                              },
                            ],
                          }
                        : z
                    );
                  } else {
                    nextEigenheimZaehler = [
                      ...prev.eigenheim_zaehler,
                      {
                        id: generateId('EIZ'),
                        kategorie: targetKat,
                        bezeichnung: targetKat === 'WASSER' ? 'Wasserzähler Eigenheim' : 'Stromzähler Eigenheim',
                        zaehlernummer: zd.zaehlernummer,
                        einheit: targetKat === 'WASSER' ? 'm³' : 'kWh',
                        aktueller_stand: mainVal,
                        aktueller_nebenwert: targetKat === 'STROM' ? zd.stand_nt : undefined,
                        ablesedatum: ableseDatum,
                        historie: [
                          {
                            datum: ableseDatum,
                            wert: mainVal,
                            wert_neben: targetKat === 'STROM' ? zd.stand_nt : undefined,
                            dokument_id: docId,
                            notiz: 'KI-Foto-Scan (Eigenheim)',
                          },
                        ],
                      },
                    ];
                  }
                }
              } else if (exchangeZaehlerId) {
                const isWater = kat === 'WASSER';
                const newMeterId = generateId('ZHL');
                const newMeter: Stromzaehler = {
                  zaehler_id: newMeterId,
                  wohnung_id: wohnungId,
                  zaehlernummer: zd.zaehlernummer || `Z-${Date.now().toString().slice(-6)}`,
                  typ: isWater
                    ? 'WASSERZAEHLER'
                    : zd.typ || (zd.stand_ht !== undefined || zd.stand_nt !== undefined ? 'DIGITAL_HT_NT' : 'DREHSTROM_ANALOG'),
                  einheit: isWater ? 'm³' : 'kWh',
                  status: 'AKTIV',
                  letzter_stand_ht: isWater ? undefined : zd.stand_ht,
                  letzter_stand_nt: isWater ? undefined : zd.stand_nt,
                  letzter_stand_gesamt: zd.stand_gesamt,
                  ablesedatum: ableseDatum,
                  dokument_id: docId,
                  historie: [
                    {
                      datum: ableseDatum,
                      stand_ht: isWater ? undefined : zd.stand_ht,
                      stand_nt: isWater ? undefined : zd.stand_nt,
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
                          ausbaudatum: ableseDatum,
                          ersetzt_durch: newMeter.zaehlernummer,
                        }
                      : z
                  ),
                ];
              } else {
                const isWater = kat === 'WASSER';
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
                          einheit: isWater ? 'm³' : z.einheit || 'kWh',
                          letzter_stand_ht: isWater ? z.letzter_stand_ht : zd.stand_ht ?? z.letzter_stand_ht,
                          letzter_stand_nt: isWater ? z.letzter_stand_nt : zd.stand_nt ?? z.letzter_stand_nt,
                          letzter_stand_gesamt: zd.stand_gesamt ?? z.letzter_stand_gesamt,
                          ablesedatum: ableseDatum,
                          dokument_id: docId,
                          historie: [
                            ...z.historie,
                            {
                              datum: ableseDatum,
                              stand_ht: isWater ? undefined : zd.stand_ht,
                              stand_nt: isWater ? undefined : zd.stand_nt,
                              stand_gesamt: zd.stand_gesamt,
                              dokument_id: docId,
                              notiz: isWater ? 'KI-Wasserzähler-Scan' : 'KI-Zählerfoto-Scan',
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
                    typ: isWater
                      ? 'WASSERZAEHLER'
                      : zd.typ || (zd.stand_ht !== undefined || zd.stand_nt !== undefined ? 'DIGITAL_HT_NT' : 'DREHSTROM_ANALOG'),
                    einheit: isWater ? 'm³' : 'kWh',
                    status: 'AKTIV',
                    letzter_stand_ht: isWater ? undefined : zd.stand_ht,
                    letzter_stand_nt: isWater ? undefined : zd.stand_nt,
                    letzter_stand_gesamt: zd.stand_gesamt,
                    ablesedatum: ableseDatum,
                    dokument_id: docId,
                    historie: [
                      {
                        datum: ableseDatum,
                        stand_ht: isWater ? undefined : zd.stand_ht,
                        stand_nt: isWater ? undefined : zd.stand_nt,
                        stand_gesamt: zd.stand_gesamt,
                        dokument_id: docId,
                        notiz: isWater ? 'Erstanlage Wasserzähler (KI-Scan)' : 'Erstanlage per KI-Foto-Scan',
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

  const finalizeNkAbrechnung = useCallback(
    async (nk: NkAbrechnung, pdfBase64: string, pdfDataUrl: string, fileName: string) => {
      const docId = generateId('DOK');
      const blobId = `blob_${docId}`;
      await saveLocalBlob(blobId, pdfDataUrl);

      let driveUrl: string | undefined;
      if (settingsRef.current.googleAppsScriptUrl.trim() && navigator.onLine) {
        try {
          const uploaded = await uploadFileToDrive({
            scriptUrl: settingsRef.current.googleAppsScriptUrl,
            secret: settingsRef.current.googleSyncSecret,
            proxy: getProxyConfig(),
            base64Data: pdfBase64,
            mimeType: 'application/pdf',
            originalName: fileName,
            wohnungId: nk.wohnung_id,
            docType: 'NK_ABRECHNUNG_FINAL',
            belegdatum: todayIso(),
          });
          if (uploaded) driveUrl = uploaded.driveUrl;
        } catch {
          // Offline-Fallback: PDF bleibt im IndexedDB-Cache
        }
      }

      const nextVersion = (nk.version || 0) + 1;
      const archivedNk: NkAbrechnung = {
        ...nk,
        status: 'ARCHIVIERT',
        version: nextVersion,
        archiviert_pdf_url: driveUrl || nk.archiviert_pdf_url,
        dokument_id: docId,
      };

      const archivedDoc: Dokument = {
        dokument_id: docId,
        zeitstempel: new Date().toISOString(),
        dateiname: fileName,
        typ: 'NK_ABRECHNUNG_FINAL',
        wohnung_id: nk.wohnung_id,
        mieter_id: nk.mieter_id,
        belegdatum: todayIso(),
        drive_url: driveUrl,
        local_blob_id: blobId,
        mime_type: 'application/pdf',
        zusammenfassung: `Revisionssichere NK-Abrechnung ${nk.jahr} (v${nextVersion})`,
        quelle: 'DATEI',
      };

      const exists = dataRef.current.nk_abrechnungen.some((x) => x.nk_id === nk.nk_id);
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'NK_ARCHIVIERT',
          zusammenfassung: `NK ${nk.jahr} (${nk.wohnung_id}) als v${nextVersion} finalisiert & als PDF archiviert`,
        },
        (prev) => ({
          ...prev,
          nk_abrechnungen: exists
            ? prev.nk_abrechnungen.map((x) => (x.nk_id === nk.nk_id ? archivedNk : x))
            : [archivedNk, ...prev.nk_abrechnungen],
          dokumente: [archivedDoc, ...prev.dokumente],
        })
      );
      showToast(`NK ${nk.jahr} (v${nextVersion}) als PDF archiviert`, 'emerald');
    },
    [commitMutation, getProxyConfig, showToast]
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

  const updateStromzaehler = useCallback(
    (zaehlerId: string, patch: Partial<Stromzaehler>) => {
      const target = dataRef.current.stromzaehler.find((z) => z.zaehler_id === zaehlerId);
      if (!target) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'ZAEHLER_AKTUALISIERT',
          zusammenfassung: `Zähler ${target.zaehlernummer} aktualisiert (z. B. Referenzbild/Wert)`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: prev.stromzaehler.map((z) =>
            z.zaehler_id === zaehlerId ? { ...z, ...patch } : z
          ),
        })
      );
      showToast(`Zähler ${target.zaehlernummer} aktualisiert`, 'emerald');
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

  const addOelKalibrierung = useCallback(
    async (
      zaehlerId: string,
      input: {
        datum: string;
        skala_cm: number;
        liter: number;
        getankt_liter?: number;
        preis_pro_liter?: number;
        lieferant?: string;
        lieferscheinFile?: UploadedSourceFile | null;
        notiz?: string;
      }
    ) => {
      const target = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!target) return;

      let createdDoc: Dokument | null = null;
      if (input.lieferscheinFile) {
        const docId = generateId('DOK');
        const blobId = `blob_${docId}`;
        await saveLocalBlob(blobId, input.lieferscheinFile.dataUrl);
        let driveUrl = input.lieferscheinFile.driveUrl;
        if (settingsRef.current.googleAppsScriptUrl.trim() && navigator.onLine) {
          try {
            const up = await uploadFileToDrive({
              scriptUrl: settingsRef.current.googleAppsScriptUrl,
              secret: settingsRef.current.googleSyncSecret,
              proxy: getProxyConfig(),
              base64Data: input.lieferscheinFile.base64,
              mimeType: input.lieferscheinFile.mimeType,
              originalName: input.lieferscheinFile.name,
              wohnungId: 'EIGENHEIM',
              docType: 'STEUERBELEG',
              belegdatum: input.datum,
            });
            if (up) driveUrl = up.driveUrl;
          } catch {
            // offline fallback
          }
        }
        createdDoc = {
          dokument_id: docId,
          zeitstempel: new Date().toISOString(),
          dateiname: input.lieferscheinFile.name,
          typ: 'STEUERBELEG',
          wohnung_id: 'EIGENHEIM',
          belegdatum: input.datum,
          betrag:
            input.getankt_liter && input.preis_pro_liter
              ? Math.round(input.getankt_liter * input.preis_pro_liter * 100) / 100
              : undefined,
          drive_url: driveUrl,
          local_blob_id: blobId,
          mime_type: input.lieferscheinFile.mimeType,
          zusammenfassung: `Öl-Lieferschein & Tank-Kalibrierung (${input.skala_cm} cm → ${input.liter} L)`,
          quelle: input.lieferscheinFile.quelle,
        };
      }

      const kalPoint = {
        id: generateId('KAL'),
        datum: input.datum,
        skala_cm: input.skala_cm,
        liter: input.liter,
        notiz: input.notiz || (input.getankt_liter ? `Nach Betankung (+${input.getankt_liter} L)` : 'Kalibrierpunkt'),
      };

      const betankungEntry: OelBetankung | null =
        input.getankt_liter && input.getankt_liter > 0
          ? {
              id: generateId('OEL'),
              datum: input.datum,
              liter: input.getankt_liter,
              preis_pro_liter: input.preis_pro_liter || 0,
              gesamt_betrag:
                Math.round(input.getankt_liter * (input.preis_pro_liter || 0) * 100) / 100,
              lieferant: input.lieferant || 'Heizöl-Lieferant',
              fuellstand_nachher_liter: input.liter,
              dokument_id: createdDoc?.dokument_id,
            }
          : null;

      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'OELTANK_KALIBRIERT',
          zusammenfassung: `Öltank kalibriert: ${input.skala_cm} cm → ${input.liter} L${
            betankungEntry ? ` (+${betankungEntry.liter} L getankt)` : ''
          }`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.map((z) =>
            z.id === zaehlerId
              ? {
                  ...z,
                  aktueller_stand: input.liter,
                  aktueller_skala_cm: input.skala_cm,
                  ablesedatum: input.datum,
                  kalibrierpunkte: [...(z.kalibrierpunkte ?? []), kalPoint].sort(
                    (a, b) => a.skala_cm - b.skala_cm
                  ),
                  betankungen: betankungEntry
                    ? [betankungEntry, ...(z.betankungen ?? [])]
                    : z.betankungen,
                  historie: [
                    ...z.historie,
                    {
                      datum: input.datum,
                      wert: input.liter,
                      notiz: `Kalibrierung ${input.skala_cm} cm → ${input.liter} L`,
                      dokument_id: createdDoc?.dokument_id,
                    },
                  ],
                }
              : z
          ),
          dokumente: createdDoc ? [createdDoc, ...prev.dokumente] : prev.dokumente,
        })
      );
      showToast(`Öltank-Kennlinie kalibriert (${input.skala_cm} cm → ${input.liter} L)`, 'emerald');
    },
    [commitMutation, getProxyConfig, showToast]
  );

  const addKiRegel = useCallback(
    (regelText: string) => {
      const clean = regelText.trim();
      if (!clean) return;
      const created: KiRegel = {
        regel_id: generateId('RGL'),
        regel_text: clean,
        aktiv: true,
        erstellt_am: todayIso(),
      };
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'KI_REGEL_ANGELEGT',
          zusammenfassung: `Neue KI-Regel gemerkt: „${clean.slice(0, 70)}“`,
        },
        (prev) => ({
          ...prev,
          ki_regeln: [created, ...(prev.ki_regeln || [])],
        })
      );
      showToast('KI-Regel für künftige Belege gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const toggleKiRegel = useCallback(
    (regelId: string) => {
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'KI_REGEL_TOGGLE',
          zusammenfassung: 'KI-Regel aktiviert/deaktiviert',
        },
        (prev) => ({
          ...prev,
          ki_regeln: (prev.ki_regeln || []).map((r) =>
            r.regel_id === regelId ? { ...r, aktiv: !r.aktiv } : r
          ),
        })
      );
    },
    [commitMutation]
  );

  const deleteKiRegel = useCallback(
    (regelId: string) => {
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'KI_REGEL_GELOESCHT',
          zusammenfassung: 'KI-Regel entfernt',
        },
        (prev) => ({
          ...prev,
          ki_regeln: (prev.ki_regeln || []).filter((r) => r.regel_id !== regelId),
        })
      );
    },
    [commitMutation]
  );

  const addFrist = useCallback(
    (f: Omit<Frist, 'frist_id'>) => {
      const created: Frist = { ...f, frist_id: generateId('FRS') };
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'FRIST_ANGELEGT',
          zusammenfassung: `Frist „${created.titel}“ (${created.faellig_am}) angelegt`,
        },
        (prev) => ({
          ...prev,
          fristen: [...(prev.fristen || []), created].sort((a, b) =>
            a.faellig_am.localeCompare(b.faellig_am)
          ),
        })
      );
      showToast('Frist gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const toggleFristErledigt = useCallback(
    (fristId: string) => {
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'FRIST_STATUS',
          zusammenfassung: 'Frist-Status aktualisiert',
        },
        (prev) => ({
          ...prev,
          fristen: (prev.fristen || []).map((f) =>
            f.frist_id === fristId ? { ...f, erledigt: !f.erledigt } : f
          ),
        })
      );
    },
    [commitMutation]
  );

  const deleteFrist = useCallback(
    (fristId: string) => {
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'FRIST_GELOESCHT',
          zusammenfassung: 'Frist gelöscht',
        },
        (prev) => ({
          ...prev,
          fristen: (prev.fristen || []).filter((f) => f.frist_id !== fristId),
        })
      );
    },
    [commitMutation]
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
          settingsRef.current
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
    async (commandText: string, isVoice = false): Promise<{ ok: boolean; message: string }> => {
      const intent = await parseNaturalCommand(
        commandText,
        dataRef.current,
        settingsRef.current,
        isVoice ? 'SPRACHBEFEHL' : 'TEXTBEFEHL'
      );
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

  const deleteProtokollEntry = useCallback(
    (protokollId: string) => {
      const prev = dataRef.current;
      const target = prev.ki_protokoll.find((e) => e.protokoll_id === protokollId);
      if (!target || !target.rueckgaengig_gemacht) return;
      const next: ImmoDataState = {
        ...prev,
        ki_protokoll: prev.ki_protokoll.filter((e) => e.protokoll_id !== protokollId),
      };
      dataRef.current = next;
      setData(next);
      persistLocal(next);
      void pushToCloud(next);
      showToast('Rückgängig gemachten Eintrag gelöscht', 'gold');
    },
    [persistLocal, pushToCloud, showToast]
  );

  const deleteWohnung = useCallback(
    (wohnungId: string) => {
      const existing = dataRef.current.wohnungen.find((w) => w.wohnung_id === wohnungId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'WOHNUNG_GELOESCHT',
          zusammenfassung: `Objekt ${existing.wohnungs_nr} (${existing.lage}) gelöscht`,
        },
        (prev) => ({
          ...prev,
          wohnungen: prev.wohnungen.filter((w) => w.wohnung_id !== wohnungId),
        })
      );
      showToast(`Objekt ${existing.wohnungs_nr} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const updateMieter = useCallback(
    (
      mieterId: string,
      patch: Partial<Mieter>,
      changeMeta?: { gueltig_ab?: string; notiz?: string; createVorgang?: boolean }
    ) => {
      const existing = dataRef.current.mieter.find((m) => m.mieter_id === mieterId);
      if (!existing) return;

      const gueltigAb = changeMeta?.gueltig_ab?.trim() || todayIso();
      const notiz = changeMeta?.notiz?.trim() || undefined;
      const nowIso = new Date().toISOString();
      const newEntries: MieterAenderung[] = [];
      const summaryParts: string[] = [];

      const kaltChanged =
        patch.kaltmiete_monat !== undefined && patch.kaltmiete_monat !== existing.kaltmiete_monat;
      const nkChanged =
        patch.nk_vorauszahlung_monat !== undefined &&
        patch.nk_vorauszahlung_monat !== existing.nk_vorauszahlung_monat;
      if (kaltChanged || nkChanged) {
        newEntries.push({
          id: generateId('MAE'),
          gueltig_ab: gueltigAb,
          typ: 'MIETE',
          ...(kaltChanged
            ? { kaltmiete_alt: existing.kaltmiete_monat, kaltmiete_neu: patch.kaltmiete_monat }
            : {}),
          ...(nkChanged
            ? { nk_alt: existing.nk_vorauszahlung_monat, nk_neu: patch.nk_vorauszahlung_monat }
            : {}),
          notiz,
          erstellt_am: nowIso,
        });
        if (kaltChanged) {
          summaryParts.push(`Kaltmiete ${existing.kaltmiete_monat} → ${patch.kaltmiete_monat} €`);
        }
        if (nkChanged) {
          summaryParts.push(`NK ${existing.nk_vorauszahlung_monat} → ${patch.nk_vorauszahlung_monat} €`);
        }
      }

      const persChanged =
        patch.personen_anzahl !== undefined && patch.personen_anzahl !== existing.personen_anzahl;
      if (persChanged) {
        newEntries.push({
          id: generateId('MAE'),
          gueltig_ab: gueltigAb,
          typ: 'PERSONEN',
          personen_alt: existing.personen_anzahl,
          personen_neu: patch.personen_anzahl,
          notiz,
          erstellt_am: nowIso,
        });
        summaryParts.push(`Personen ${existing.personen_anzahl} → ${patch.personen_anzahl}`);
      }

      const telChanged = patch.telefon !== undefined && patch.telefon.trim() !== (existing.telefon || '').trim();
      const mailChanged = patch.email !== undefined && patch.email.trim() !== (existing.email || '').trim();
      if (telChanged || mailChanged) {
        const altStr = [existing.telefon, existing.email].filter(Boolean).join(' · ') || '–';
        const neuStr = [
          patch.telefon !== undefined ? patch.telefon.trim() : existing.telefon,
          patch.email !== undefined ? patch.email.trim() : existing.email,
        ]
          .filter(Boolean)
          .join(' · ') || '–';
        newEntries.push({
          id: generateId('MAE'),
          gueltig_ab: gueltigAb,
          typ: 'KONTAKT',
          kontakt_alt: altStr,
          kontakt_neu: neuStr,
          notiz,
          erstellt_am: nowIso,
        });
        summaryParts.push('Kontaktdaten geändert');
      }

      const mergedAenderungen =
        newEntries.length > 0
          ? [...newEntries, ...(existing.aenderungen || [])]
          : existing.aenderungen;

      const nkLegacyPatch = nkChanged
        ? {
            nk_vorauszahlung_alt_monat: existing.nk_vorauszahlung_monat,
            nk_vorauszahlung_ab: gueltigAb,
          }
        : {};

      const linkedVorgang: Aktivitaet | null =
        changeMeta?.createVorgang && summaryParts.length > 0
          ? {
              aktivitaet_id: generateId('AKT'),
              datum: gueltigAb,
              wohnung_id: patch.wohnung_id || existing.wohnung_id,
              mieter_id: existing.mieter_id,
              betreff: `${notiz || 'Mieter-Änderung'} (${patch.name || existing.name}): ${summaryParts.join(', ')}`,
              status: 'OFFEN',
              notiz: `Gültig ab ${gueltigAb}`,
            }
          : null;

      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'MIETER_AKTUALISIERT',
          zusammenfassung:
            summaryParts.length > 0
              ? `Mieter ${patch.name || existing.name} (ab ${gueltigAb}): ${summaryParts.join(', ')}`
              : `Mieter ${patch.name || existing.name} aktualisiert`,
        },
        (prev) => ({
          ...prev,
          mieter: prev.mieter.map((m) =>
            m.mieter_id === mieterId
              ? { ...m, ...patch, ...nkLegacyPatch, aenderungen: mergedAenderungen }
              : m
          ),
          aktivitaeten: linkedVorgang ? [linkedVorgang, ...prev.aktivitaeten] : prev.aktivitaeten,
        })
      );
      showToast(
        newEntries.length > 0
          ? `Mieter gespeichert (${newEntries.length} Änderung${newEntries.length > 1 ? 'en' : ''} protokolliert)`
          : `Mieter ${patch.name || existing.name} gespeichert`,
        'emerald'
      );
    },
    [commitMutation, showToast]
  );

  const deleteMieterAenderung = useCallback(
    (mieterId: string, aenderungId: string) => {
      const existing = dataRef.current.mieter.find((m) => m.mieter_id === mieterId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'MIETER_AENDERUNG_GELOESCHT',
          zusammenfassung: `Historien-Eintrag bei Mieter ${existing.name} gelöscht`,
        },
        (prev) => ({
          ...prev,
          mieter: prev.mieter.map((m) =>
            m.mieter_id === mieterId
              ? { ...m, aenderungen: (m.aenderungen || []).filter((a) => a.id !== aenderungId) }
              : m
          ),
        })
      );
      showToast('Historien-Eintrag gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const deleteMieter = useCallback(
    (mieterId: string) => {
      const existing = dataRef.current.mieter.find((m) => m.mieter_id === mieterId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'MIETER_GELOESCHT',
          zusammenfassung: `Mieter ${existing.name} gelöscht`,
        },
        (prev) => ({
          ...prev,
          mieter: prev.mieter.filter((m) => m.mieter_id !== mieterId),
        })
      );
      showToast(`Mieter ${existing.name} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const updateKontakt = useCallback(
    (kontaktId: string, patch: Partial<Kontakt>) => {
      const existing = dataRef.current.kontakte.find((k) => k.kontakt_id === kontaktId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'KONTAKT_AKTUALISIERT',
          zusammenfassung: `Kontakt ${patch.name || existing.name} aktualisiert`,
        },
        (prev) => ({
          ...prev,
          kontakte: prev.kontakte.map((k) => (k.kontakt_id === kontaktId ? { ...k, ...patch } : k)),
        })
      );
      showToast(`Kontakt ${patch.name || existing.name} gespeichert`, 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteKontakt = useCallback(
    (kontaktId: string) => {
      const existing = dataRef.current.kontakte.find((k) => k.kontakt_id === kontaktId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'KONTAKT_GELOESCHT',
          zusammenfassung: `Kontakt ${existing.name} gelöscht`,
        },
        (prev) => ({
          ...prev,
          kontakte: prev.kontakte.filter((k) => k.kontakt_id !== kontaktId),
        })
      );
      showToast(`Kontakt ${existing.name} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const updateAktivitaet = useCallback(
    (aktivitaetId: string, patch: Partial<Aktivitaet>) => {
      const existing = dataRef.current.aktivitaeten.find((a) => a.aktivitaet_id === aktivitaetId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'AKTIVITAET_AKTUALISIERT',
          zusammenfassung: `Vorgang „${patch.betreff || existing.betreff}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          aktivitaeten: prev.aktivitaeten.map((a) =>
            a.aktivitaet_id === aktivitaetId ? { ...a, ...patch } : a
          ),
        })
      );
      showToast('Vorgang gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteAktivitaet = useCallback(
    (aktivitaetId: string) => {
      const existing = dataRef.current.aktivitaeten.find((a) => a.aktivitaet_id === aktivitaetId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'AKTIVITAET_GELOESCHT',
          zusammenfassung: `Vorgang „${existing.betreff}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          aktivitaeten: prev.aktivitaeten.filter((a) => a.aktivitaet_id !== aktivitaetId),
        })
      );
      showToast('Vorgang gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const updateDokument = useCallback(
    (dokumentId: string, patch: Partial<Dokument>) => {
      const existing = dataRef.current.dokumente.find((d) => d.dokument_id === dokumentId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'DOKUMENT_AKTUALISIERT',
          zusammenfassung: `Beleg „${patch.dateiname || existing.dateiname}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          dokumente: prev.dokumente.map((d) =>
            d.dokument_id === dokumentId ? { ...d, ...patch } : d
          ),
        })
      );
      showToast('Beleg aktualisiert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteDokument = useCallback(
    (dokumentId: string) => {
      const existing = dataRef.current.dokumente.find((d) => d.dokument_id === dokumentId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'DOKUMENT_GELOESCHT',
          zusammenfassung: `Beleg „${existing.dateiname}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          dokumente: prev.dokumente.filter((d) => d.dokument_id !== dokumentId),
        })
      );
      showToast('Beleg gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const deleteNkAbrechnung = useCallback(
    (nkId: string) => {
      const existing = dataRef.current.nk_abrechnungen.find((n) => n.nk_id === nkId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'NK_GELOESCHT',
          zusammenfassung: `NK-Abrechnung ${existing.jahr} (${existing.wohnung_id}) gelöscht`,
        },
        (prev) => ({
          ...prev,
          nk_abrechnungen: prev.nk_abrechnungen.filter((n) => n.nk_id !== nkId),
        })
      );
      showToast(`NK-Abrechnung ${existing.jahr} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const updateSteuerBeleg = useCallback(
    (belegId: string, patch: Partial<SteuerBeleg>) => {
      const existing = dataRef.current.steuer_belege.find((b) => b.beleg_id === belegId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'STEUERBELEG_AKTUALISIERT',
          zusammenfassung: `Steuerbeleg „${patch.bezeichnung || existing.bezeichnung}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          steuer_belege: prev.steuer_belege.map((b) =>
            b.beleg_id === belegId ? { ...b, ...patch } : b
          ),
        })
      );
      showToast('Steuerbeleg gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteSteuerBeleg = useCallback(
    (belegId: string) => {
      const existing = dataRef.current.steuer_belege.find((b) => b.beleg_id === belegId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'STEUERBELEG_GELOESCHT',
          zusammenfassung: `Steuerbeleg „${existing.bezeichnung}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          steuer_belege: prev.steuer_belege.filter((b) => b.beleg_id !== belegId),
        })
      );
      showToast('Steuerbeleg gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const deleteStromzaehler = useCallback(
    (zaehlerId: string) => {
      const existing = dataRef.current.stromzaehler.find((z) => z.zaehler_id === zaehlerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'ZAEHLER_GELOESCHT',
          zusammenfassung: `Zähler ${existing.zaehlernummer} gelöscht`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: prev.stromzaehler.filter((z) => z.zaehler_id !== zaehlerId),
        })
      );
      showToast(`Zähler ${existing.zaehlernummer} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const deleteZaehlerAblesung = useCallback(
    (zaehlerId: string, datum: string, standWert?: number) => {
      const existing = dataRef.current.stromzaehler.find((z) => z.zaehler_id === zaehlerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'ABLESUNG_GELOESCHT',
          zusammenfassung: `Ablesung vom ${datum} bei Zähler ${existing.zaehlernummer} gelöscht`,
        },
        (prev) => ({
          ...prev,
          stromzaehler: prev.stromzaehler.map((z) => {
            if (z.zaehler_id !== zaehlerId) return z;
            let removed = false;
            const nextHist = z.historie.filter((h) => {
              if (
                !removed &&
                h.datum === datum &&
                (standWert === undefined ||
                  h.stand_gesamt === standWert ||
                  h.stand_ht === standWert)
              ) {
                removed = true;
                return false;
              }
              return true;
            });
            const latest = [...nextHist].sort((a, b) => b.datum.localeCompare(a.datum))[0];
            return {
              ...z,
              historie: nextHist,
              letzter_stand_ht: latest ? latest.stand_ht : z.letzter_stand_ht,
              letzter_stand_nt: latest ? latest.stand_nt : z.letzter_stand_nt,
              letzter_stand_gesamt: latest ? latest.stand_gesamt : z.letzter_stand_gesamt,
              ablesedatum: latest ? latest.datum : z.ablesedatum,
            };
          }),
        })
      );
      showToast('Ablesung gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const updateEigenheimZaehler = useCallback(
    (zaehlerId: string, patch: Partial<EigenheimZaehler>) => {
      const existing = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_ZAEHLER_AKTUALISIERT',
          zusammenfassung: `Eigenheim-Zähler „${patch.bezeichnung || existing.bezeichnung}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.map((z) =>
            z.id === zaehlerId ? { ...z, ...patch } : z
          ),
        })
      );
      showToast('Zähler gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteEigenheimZaehler = useCallback(
    (zaehlerId: string) => {
      const existing = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_ZAEHLER_GELOESCHT',
          zusammenfassung: `Eigenheim-Zähler „${existing.bezeichnung}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.filter((z) => z.id !== zaehlerId),
        })
      );
      showToast(`Zähler „${existing.bezeichnung}“ gelöscht`, 'gold');
    },
    [commitMutation, showToast]
  );

  const deleteEigenheimAblesung = useCallback(
    (zaehlerId: string, datum: string, wert: number) => {
      const existing = dataRef.current.eigenheim_zaehler.find((z) => z.id === zaehlerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_ABLESUNG_GELOESCHT',
          zusammenfassung: `Ablesung (${wert} ${existing.einheit} am ${datum}) bei ${existing.bezeichnung} gelöscht`,
        },
        (prev) => ({
          ...prev,
          eigenheim_zaehler: prev.eigenheim_zaehler.map((z) => {
            if (z.id !== zaehlerId) return z;
            let removed = false;
            const nextHist = z.historie.filter((h) => {
              if (!removed && h.datum === datum && h.wert === wert) {
                removed = true;
                return false;
              }
              return true;
            });
            const latest = [...nextHist].sort((a, b) => b.datum.localeCompare(a.datum))[0];
            return {
              ...z,
              historie: nextHist,
              aktueller_stand: latest ? latest.wert : z.aktueller_stand,
              aktueller_nebenwert: latest ? latest.wert_neben : z.aktueller_nebenwert,
              ablesedatum: latest ? latest.datum : z.ablesedatum,
            };
          }),
        })
      );
      showToast('Ablesung gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const updateEigenheimSteuerBeleg = useCallback(
    (belegId: string, patch: Partial<EigenheimSteuerBeleg>) => {
      const existing = dataRef.current.eigenheim_steuer.find((b) => b.beleg_id === belegId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_STEUER_AKTUALISIERT',
          zusammenfassung: `Eigenheim-Beleg „${patch.bezeichnung || existing.bezeichnung}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          eigenheim_steuer: prev.eigenheim_steuer.map((b) =>
            b.beleg_id === belegId ? { ...b, ...patch } : b
          ),
        })
      );
      showToast('Eigenheim-Beleg gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteEigenheimSteuerBeleg = useCallback(
    (belegId: string) => {
      const existing = dataRef.current.eigenheim_steuer.find((b) => b.beleg_id === belegId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENHEIM_STEUER_GELOESCHT',
          zusammenfassung: `Eigenheim-Beleg „${existing.bezeichnung}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          eigenheim_steuer: prev.eigenheim_steuer.filter((b) => b.beleg_id !== belegId),
        })
      );
      showToast('Eigenheim-Beleg gelöscht', 'gold');
    },
    [commitMutation, showToast]
  );

  const addEigentuemer = useCallback(
    (e: Omit<EigentuemerProfil, 'eigentuemer_id'>): EigentuemerProfil => {
      const kuerzel = (e.kuerzel || e.name || 'EIG')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9ÄÖÜ_-]/g, '')
        .slice(0, 14) || 'EIG';
      const exists = (dataRef.current.eigentuemer || []).some((x) => x.eigentuemer_id === kuerzel);
      const id = exists ? `${kuerzel}-${Date.now().toString(36).slice(-2).toUpperCase()}` : kuerzel;
      const created: EigentuemerProfil = {
        ...e,
        eigentuemer_id: id,
        kuerzel: e.kuerzel.trim() || kuerzel,
      };
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENTUEMER_ANGELEGT',
          zusammenfassung: `Eigentümer „${created.name || created.kuerzel}“ angelegt`,
        },
        (prev) => ({
          ...prev,
          eigentuemer: [...(prev.eigentuemer || DEFAULT_EIGENTUEMER), created],
        })
      );
      showToast(`Eigentümer ${created.name || created.kuerzel} angelegt`, 'emerald');
      return created;
    },
    [commitMutation, showToast]
  );

  const updateEigentuemer = useCallback(
    (eigentuemerId: string, patch: Partial<EigentuemerProfil>) => {
      const list = dataRef.current.eigentuemer || DEFAULT_EIGENTUEMER;
      const existing = list.find((x) => x.eigentuemer_id === eigentuemerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENTUEMER_AKTUALISIERT',
          zusammenfassung: `Eigentümer „${patch.name || existing.name || existing.kuerzel}“ aktualisiert`,
        },
        (prev) => ({
          ...prev,
          eigentuemer: (prev.eigentuemer || DEFAULT_EIGENTUEMER).map((x) =>
            x.eigentuemer_id === eigentuemerId ? { ...x, ...patch } : x
          ),
        })
      );
      showToast('Eigentümer gespeichert', 'emerald');
    },
    [commitMutation, showToast]
  );

  const deleteEigentuemer = useCallback(
    (eigentuemerId: string) => {
      const list = dataRef.current.eigentuemer || DEFAULT_EIGENTUEMER;
      const existing = list.find((x) => x.eigentuemer_id === eigentuemerId);
      if (!existing) return;
      commitMutation(
        {
          quelle: 'MANUELL',
          aktion: 'EIGENTUEMER_GELOESCHT',
          zusammenfassung: `Eigentümer „${existing.name || existing.kuerzel}“ gelöscht`,
        },
        (prev) => ({
          ...prev,
          eigentuemer: (prev.eigentuemer || DEFAULT_EIGENTUEMER).filter(
            (x) => x.eigentuemer_id !== eigentuemerId
          ),
        })
      );
      showToast(`Eigentümer ${existing.name || existing.kuerzel} gelöscht`, 'gold');
    },
    [commitMutation, showToast]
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
        updateMieterNkVorauszahlung,
        addKontakt,
        updateKontakt,
        deleteKontakt,
        addAktivitaet,
        updateAktivitaet,
        deleteAktivitaet,
        toggleAktivitaetStatus,
        bookAnalyzedDocument,
        updateDokument,
        deleteDokument,
        upsertNkAbrechnung,
        deleteNkAbrechnung,
        finalizeNkAbrechnung,
        addSteuerBeleg,
        updateSteuerBeleg,
        deleteSteuerBeleg,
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
        addKiRegel,
        toggleKiRegel,
        deleteKiRegel,
        addFrist,
        toggleFristErledigt,
        deleteFrist,
        fetchGmailInbox,
        updateEmailAnalysis,
        adoptEmailEntry,
        dismissEmailEntry,
        executeKiCommand,
        undoProtokollEntry,
        deleteProtokollEntry,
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
