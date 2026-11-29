import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  CloudDownload,
  CloudUpload,
  Copy,
  Database,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { testAppsScriptConnection } from '../services/googleSync';
import { useImmo } from '../store/useImmoStore';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const {
    settings,
    updateSettings,
    syncNow,
    pullFromSheets,
    syncState,
    syncError,
    loadDemoData,
    resetToEmpty,
    showToast,
  } = useImmo();

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [importString, setImportString] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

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
      settings.googleSyncSecret
    );
    setTestResult(res);
    setTesting(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      onClick={onClose}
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
          </section>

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
