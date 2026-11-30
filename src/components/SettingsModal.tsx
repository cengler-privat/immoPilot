import React, { useState } from 'react';
import {
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  CloudDownload,
  CloudUpload,
  Copy,
  Database,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Server,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import appsScriptSource from '../../docs/google-apps-script.gs?raw';
import { testAppsScriptConnection } from '../services/googleSync';
import { useImmo } from '../store/useImmoStore';
import { AiDebugPanel } from './AiDebugPanel';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const {
    data,
    settings,
    updateSettings,
    syncNow,
    pullFromSheets,
    syncState,
    syncError,
    loadDemoData,
    resetToEmpty,
    toggleKiRegel,
    deleteKiRegel,
    showToast,
  } = useImmo();

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [importString, setImportString] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);
  const [debugLogsOpen, setDebugLogsOpen] = useState(false);

  if (!open) return null;

  const handleCopyConfig = async () => {
    try {
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(settings))));
      const payload = `IMMOPILOT_CFG:${encoded}`;
      await navigator.clipboard.writeText(payload);
      showToast('Konfiguration kopiert – am anderen Gerät einfügen', 'emerald');
    } catch {
      showToast('Kopieren fehlgeschlagen', 'red');
    }
  };

  const handleImportConfig = (rawText: string) => {
    const cleaned = rawText.trim();
    if (!cleaned) return;
    try {
      const jsonStr = cleaned.startsWith('IMMOPILOT_CFG:')
        ? decodeURIComponent(escape(atob(cleaned.slice('IMMOPILOT_CFG:'.length))))
        : cleaned;
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      updateSettings({
        workerUrl: typeof parsed.workerUrl === 'string' ? parsed.workerUrl : settings.workerUrl,
        workerAccessToken:
          typeof parsed.workerAccessToken === 'string'
            ? parsed.workerAccessToken
            : settings.workerAccessToken,
        useWorkerProxyForSheets:
          typeof parsed.useWorkerProxyForSheets === 'boolean'
            ? parsed.useWorkerProxyForSheets
            : settings.useWorkerProxyForSheets,
        geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : settings.geminiApiKey,
        googleAppsScriptUrl:
          typeof parsed.googleAppsScriptUrl === 'string'
            ? parsed.googleAppsScriptUrl
            : settings.googleAppsScriptUrl,
        googleSyncSecret:
          typeof parsed.googleSyncSecret === 'string'
            ? parsed.googleSyncSecret
            : settings.googleSyncSecret,
        googleClientId:
          typeof parsed.googleClientId === 'string' ? parsed.googleClientId : settings.googleClientId,
        googlePickerApiKey:
          typeof parsed.googlePickerApiKey === 'string'
            ? parsed.googlePickerApiKey
            : settings.googlePickerApiKey,
        spreadsheetUrl:
          typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : settings.spreadsheetUrl,
        driveFolderUrl:
          typeof parsed.driveFolderUrl === 'string' ? parsed.driveFolderUrl : settings.driveFolderUrl,
        vermieterName:
          typeof parsed.vermieterName === 'string' ? parsed.vermieterName : settings.vermieterName,
        vermieterAdresse:
          typeof parsed.vermieterAdresse === 'string'
            ? parsed.vermieterAdresse
            : settings.vermieterAdresse,
        vermieterIban:
          typeof parsed.vermieterIban === 'string' ? parsed.vermieterIban : settings.vermieterIban,
      });
      setImportString('');
      setShowImportBox(false);
      showToast('Alle Keys & Einstellungen übernommen!', 'emerald');
    } catch {
      showToast('Ungültiges Konfigurations-Format', 'red');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testAppsScriptConnection(
      settings.googleAppsScriptUrl,
      settings.googleSyncSecret,
      {
        workerUrl: settings.workerUrl,
        workerAccessToken: settings.workerAccessToken,
        useWorkerProxyForSheets: settings.useWorkerProxyForSheets,
      }
    );
    if (res.ok && (res.spreadsheetUrl || res.driveFolderUrl)) {
      updateSettings({
        spreadsheetUrl: res.spreadsheetUrl || settings.spreadsheetUrl,
        driveFolderUrl: res.driveFolderUrl || settings.driveFolderUrl,
      });
    }
    setTestResult(res);
    setTesting(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#262E42] bg-[#141925]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#262E42] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#FACC15]" />
            <h2 className="text-sm font-semibold text-white">Einstellungen &amp; Google Sync</h2>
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
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* Cloudflare Worker KI-Proxy */}
          <section className="space-y-2.5 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Server className="h-3.5 w-3.5 text-[#FACC15]" />
                Cloudflare Worker KI-Proxy (empfohlen)
              </span>
              <span className="text-[10px] text-slate-400">
                {settings.workerUrl ? 'Aktiv' : 'Optional'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="url"
                value={settings.workerUrl}
                onChange={(e) => updateSettings({ workerUrl: e.target.value })}
                placeholder="https://immopilot-api.englers.win"
                className="rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
              />
              <input
                type="password"
                value={settings.workerAccessToken}
                onChange={(e) => updateSettings({ workerAccessToken: e.target.value })}
                placeholder="Zugangs-Token (APP_ACCESS_TOKENS)"
                className="rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
              />
            </div>
            {settings.workerUrl.trim() && (
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={settings.useWorkerProxyForSheets}
                  onChange={(e) => updateSettings({ useWorkerProxyForSheets: e.target.checked })}
                  className="accent-[#EAB308]"
                />
                Google Sheets/Drive Uploads über Worker-Relay (/api/proxy-sheets) leiten
              </label>
            )}

            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={settings.showDebugLogButton}
                onChange={(e) => updateSettings({ showDebugLogButton: e.target.checked })}
                className="accent-[#EAB308]"
              />
              Debug-Button (🐞 Log) im KI-Hub anzeigen
            </label>

            {/* Aufklappbares KI-Diagnose-Protokoll (letzte 30 Aufrufe) */}
            <div className="border-t border-[#262E42] pt-2.5">
              <button
                type="button"
                onClick={() => setDebugLogsOpen((v) => !v)}
                className="flex w-full items-center justify-between text-left text-[11px] font-semibold text-[#FACC15] hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Bug className="h-3.5 w-3.5" />
                  KI-Diagnose-Protokoll (letzte 30 Aufrufe)
                </span>
                {debugLogsOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
              {debugLogsOpen && (
                <div className="mt-2.5">
                  <AiDebugPanel compact />
                </div>
              )}
            </div>
          </section>

          {/* Google Sheets & Drive via Apps Script */}
          <section className="space-y-2.5 rounded-xl border border-[#262E42] bg-[#0E121B] p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Database className="h-3.5 w-3.5 text-[#EAB308]" />
                Google Sheets + Drive (Apps Script)
              </span>
              <span className="text-[11px] text-slate-400">Status: {syncState}</span>
            </div>
            <input
              type="url"
              value={settings.googleAppsScriptUrl}
              onChange={(e) => updateSettings({ googleAppsScriptUrl: e.target.value })}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
            />
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Sync-Secret (API_SECRET in Code.gs · optional, empfohlen)
              </label>
              <input
                type="password"
                value={settings.googleSyncSecret}
                onChange={(e) => updateSettings({ googleSyncSecret: e.target.value })}
                placeholder="Dein geheimes Sync-Passwort"
                className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={testing || !settings.googleAppsScriptUrl.trim()}
                onClick={() => void handleTest()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/50 disabled:opacity-40"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-[#EAB308]" />}
                Testen
              </button>
              <button
                type="button"
                disabled={!settings.googleAppsScriptUrl.trim()}
                onClick={() => void syncNow().then(() => showToast('In Google Sheet gespeichert', 'emerald'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/50 disabled:opacity-40"
              >
                <CloudUpload className="h-3.5 w-3.5 text-emerald-400" />
                In Sheet schreiben
              </button>
              <button
                type="button"
                disabled={!settings.googleAppsScriptUrl.trim()}
                onClick={() => void pullFromSheets().then(() => showToast('Aus Google Sheet geladen', 'emerald'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/50 disabled:opacity-40"
              >
                <CloudDownload className="h-3.5 w-3.5 text-sky-400" />
                Aus Sheet laden
              </button>
            </div>
            {testResult && (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                  testResult.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                }`}
              >
                {testResult.message}
              </div>
            )}
            {syncError && (
              <div className="rounded-lg bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-300">
                {syncError}
              </div>
            )}

            {/* 1-Klick-Kontroll-Links (DB-Sheet & Drive-Archiv) + Apps Script Onboarding */}
            <div className="space-y-2.5 border-t border-[#262E42] pt-2.5">
              <div className="flex flex-wrap gap-2">
                {settings.spreadsheetUrl.trim() ? (
                  <a
                    href={settings.spreadsheetUrl.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    DB-Sheet öffnen
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={testing || !settings.googleAppsScriptUrl.trim()}
                    onClick={() => void handleTest()}
                    title="Klicke zum automatischen Abrufen vom Apps Script oder trage den Link unten ein"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300/80 hover:bg-emerald-500/15 disabled:opacity-40"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    DB-Sheet Link ermitteln
                  </button>
                )}

                {settings.driveFolderUrl.trim() ? (
                  <a
                    href={settings.driveFolderUrl.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAB308]/40 bg-[#EAB308]/15 px-2.5 py-1.5 text-[11px] font-medium text-[#FACC15] hover:bg-[#EAB308]/25"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Drive-Archiv öffnen
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={testing || !settings.googleAppsScriptUrl.trim()}
                    onClick={() => void handleTest()}
                    title="Klicke zum automatischen Abrufen vom Apps Script oder trage den Link unten ein"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#EAB308]/40 bg-[#EAB308]/5 px-2.5 py-1.5 text-[11px] font-medium text-[#FACC15]/80 hover:bg-[#EAB308]/15 disabled:opacity-40"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Drive-Archiv Link ermitteln
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(appsScriptSource);
                      showToast('Apps-Script-Code (Code.gs) kopiert', 'emerald');
                    } catch {
                      showToast('Kopieren fehlgeschlagen', 'red');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/50"
                >
                  <Copy className="h-3.5 w-3.5 text-[#EAB308]" />
                  Apps-Script-Code kopieren
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    DB-Sheet URL (auto oder manuell)
                  </label>
                  <input
                    type="url"
                    value={settings.spreadsheetUrl}
                    onChange={(e) => updateSettings({ spreadsheetUrl: e.target.value })}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-600 focus:border-[#EAB308] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">
                    Drive-Archiv-Ordner URL (auto oder manuell)
                  </label>
                  <input
                    type="url"
                    value={settings.driveFolderUrl}
                    onChange={(e) => updateSettings({ driveFolderUrl: e.target.value })}
                    placeholder="https://drive.google.com/drive/folders/..."
                    className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-600 focus:border-[#EAB308] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Selbstlernende KI-Regeln (KI_Regeln) */}
          {(data.ki_regeln || []).length > 0 && (
            <section className="space-y-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5 text-[#FACC15]" />
                Gespeicherte KI-Regeln ({(data.ki_regeln || []).length})
              </div>
              <div className="space-y-1.5">
                {(data.ki_regeln || []).map((r) => (
                  <div
                    key={r.regel_id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px]"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={r.aktiv}
                        onChange={() => toggleKiRegel(r.regel_id)}
                        className="accent-[#EAB308]"
                      />
                      <span className={r.aktiv ? 'text-slate-200' : 'text-slate-500 line-through'}>
                        {r.regel_text}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => deleteKiRegel(r.regel_id)}
                      className="text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Gemini & Google Picker API Keys */}
          <section className="space-y-3 rounded-xl border border-[#262E42] bg-[#0E121B] p-3.5">
            <div className="font-semibold text-white">KI &amp; Google Picker API Keys (lokal gespeichert)</div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Gemini API Key (VITE_GEMINI_API_KEY)</label>
              <input
                type="password"
                value={settings.geminiApiKey}
                onChange={(e) => updateSettings({ geminiApiKey: e.target.value })}
                placeholder="AIza..."
                className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Google Client-ID (Fotos &amp; Drive)</label>
                <input
                  type="text"
                  value={settings.googleClientId}
                  onChange={(e) => updateSettings({ googleClientId: e.target.value })}
                  placeholder="...apps.googleusercontent.com"
                  className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Google Picker API Key</label>
                <input
                  type="password"
                  value={settings.googlePickerApiKey}
                  onChange={(e) => updateSettings({ googlePickerApiKey: e.target.value })}
                  placeholder="AIza..."
                  className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Briefkopf für NK-Druckansicht */}
          <section className="space-y-2.5 rounded-xl border border-[#262E42] bg-[#0E121B] p-3.5">
            <div className="font-semibold text-white">Vermieter-Daten (für NK-Briefdruck)</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={settings.vermieterName}
                onChange={(e) => updateSettings({ vermieterName: e.target.value })}
                placeholder="Name Vermieter"
                className="rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white focus:border-[#EAB308] focus:outline-none"
              />
              <input
                type="text"
                value={settings.vermieterIban}
                onChange={(e) => updateSettings({ vermieterIban: e.target.value })}
                placeholder="IBAN für Nachzahlungen"
                className="tabular-nums rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white focus:border-[#EAB308] focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={settings.vermieterAdresse}
              onChange={(e) => updateSettings({ vermieterAdresse: e.target.value })}
              placeholder="Anschrift Vermieter"
              className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white focus:border-[#EAB308] focus:outline-none"
            />
          </section>

          {/* Geräte-Übertragung (Config kopieren / einfügen) */}
          <section className="space-y-2.5 rounded-xl border border-[#EAB308]/30 bg-[#0E121B] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white">Auf anderes Gerät übertragen</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyConfig()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-3 py-1.5 text-[11px] font-medium text-[#FACC15] hover:border-[#EAB308]/60"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Config kopieren
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const clip = await navigator.clipboard.readText();
                      if (clip.trim().startsWith('IMMOPILOT_CFG:')) {
                        handleImportConfig(clip);
                        return;
                      }
                    } catch {
                      // Browser fragt ggf. nicht nach Clipboard-Read -> Textfeld anzeigen
                    }
                    setShowImportBox((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAB308] px-3 py-1.5 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Config einfügen
                </button>
              </div>
            </div>
            {showImportBox && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={importString}
                  onChange={(e) => setImportString(e.target.value)}
                  placeholder="IMMOPILOT_CFG:... hier einfügen"
                  className="flex-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-xs text-white focus:border-[#EAB308] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleImportConfig(importString)}
                  className="rounded-xl bg-[#EAB308] px-3 py-1.5 text-[11px] font-semibold text-[#090B10]"
                >
                  Import
                </button>
              </div>
            )}
          </section>

          {/* Datenbestand zurücksetzen / Demo */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3.5">
            <span className="text-[11px] text-slate-400">Lokaler Offline-Cache</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={loadDemoData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#262E42] bg-[#141925] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-[#EAB308]/50"
              >
                <RotateCcw className="h-3 w-3 text-[#EAB308]" />
                Demo-Daten
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Wirklich alle lokalen Einträge leeren?')) {
                    resetToEmpty();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3 w-3" />
                Leeren
              </button>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#262E42] px-4 py-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <RefreshCw className="h-3 w-3" /> Keys werden nur lokal in deinem Browser gespeichert
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#EAB308] px-4 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
}
