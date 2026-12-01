import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bug,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Mail,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AiDebugPanel } from '../components/AiDebugPanel';
import { BankAbgleichCard } from '../components/BankAbgleichCard';
import { FristenDrawer } from '../components/FristenDrawer';
import { SpeechInputButton } from '../components/SpeechInputButton';
import { UploadPlusMenu } from '../components/UploadPlusMenu';
import { ZuordnungsKarte } from '../components/ZuordnungsKarte';
import {
  analyzeBankStatement,
  analyzeEmailEntry,
  analyzeUploadedDocument,
  type EmailKiAnalysis,
} from '../services/geminiService';
import { fileToUploadedSource } from '../services/googlePicker';
import { useImmo } from '../store/useImmoStore';
import type { BankAbgleichResult, DocumentAnalysisResult, UploadedSourceFile } from '../types/immo';
import { formatDateDe, formatDateTimeDe, formatEur, isMieterAktiv, todayIso } from '../utils/format';

interface KiHubViewProps {
  onOpenSettings: () => void;
  onNavigate: (tab: 'hub' | 'objekte' | 'nk' | 'zaehler') => void;
}

const EXAMPLE_COMMANDS = [
  'Familie Bastürk ändert die NK-Vorauszahlung ab 01.01.2027 auf 210 €',
  'Neuer Mieter Weber in Whg 005 ab 01.04.27, 2 Personen, Kaltmiete 720 €, NK 195 €',
  'Neue Wohnung EG rechts, Hauptstr. 12, 75 qm, Mutter',
  'Aktivität: Mit HV Schaeffner wegen Dach/Treppenhaus (Haus) telefoniert',
  'Steuerbeleg: Schornsteinfeger 85 € für Whg 005',
];

export function KiHubView({ onOpenSettings, onNavigate }: KiHubViewProps) {
  const {
    data,
    settings,
    executeKiCommand,
    bookAnalyzedDocument,
    undoProtokollEntry,
    deleteProtokollEntry,
    fetchGmailInbox,
    updateEmailAnalysis,
    adoptEmailEntry,
    dismissEmailEntry,
    showToast,
  } = useImmo();
  const [command, setCommand] = useState('');
  const [usedVoice, setUsedVoice] = useState(false);
  const [runningCmd, setRunningCmd] = useState(false);
  const [cmdFeedback, setCmdFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [analyzingFile, setAnalyzingFile] = useState(false);
  const [isDraggingHub, setIsDraggingHub] = useState(false);
  const [fristenOpen, setFristenOpen] = useState(false);
  const [debugPopoverOpen, setDebugPopoverOpen] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [protokollOpen, setProtokollOpen] = useState(false);
  const [bankAbgleich, setBankAbgleich] = useState<BankAbgleichResult | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{
    file: UploadedSourceFile;
    analysis: DocumentAnalysisResult;
  } | null>(null);

  // E-Mail Posteingang (csw & ahornweg)
  const [syncingMails, setSyncingMails] = useState(false);
  const [mailFilter, setMailFilter] = useState<'ALLE' | 'CSW' | 'AHORNWEG'>('ALLE');
  const [mailTargetMap, setMailTargetMap] = useState<Record<string, string>>({});
  const [mailKiLoadingId, setMailKiLoadingId] = useState<string | null>(null);
  const [mailKiMetaMap, setMailKiMetaMap] = useState<Record<string, EmailKiAnalysis>>({});

  const inputRef = useRef<HTMLInputElement>(null);

  // Tastatur-Shortcut ⌘K / Ctrl+K am MacBook
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRunCommand = async (textOverride?: string) => {
    const cmd = (textOverride ?? command).trim();
    if (!cmd || runningCmd) return;
    setRunningCmd(true);
    setCmdFeedback(null);
    try {
      const res = await executeKiCommand(cmd, usedVoice);
      setCmdFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setCommand('');
        setUsedVoice(false);
      }
    } finally {
      setRunningCmd(false);
    }
  };

  const handleFileSelected = async (file: UploadedSourceFile) => {
    setAnalyzingFile(true);
    setPendingUpload(null);
    setBankAbgleich(null);
    try {
      // Kontoauszugs-Abgleich-Light automatisch bei Bank-CSV oder Kontoauszug-PDF
      const isBankDoc =
        /\.csv$/i.test(file.name) ||
        /(kontoauszug|umsatz|umsaetze|bank|giro)/i.test(file.name);
      if (isBankDoc) {
        const abgleich = await analyzeBankStatement(file, data, settings);
        setBankAbgleich(abgleich);
        return;
      }

      const analysis = await analyzeUploadedDocument(file, data, settings);
      if (analysis.typ === 'KONTOAUSZUG') {
        const abgleich = await analyzeBankStatement(file, data, settings);
        setBankAbgleich(abgleich);
        return;
      }
      if (analysis.needsConfirmation) {
        // Human-in-the-Loop: Verbuchung pausiert -> Zuordnungs-Karte öffnen
        setPendingUpload({ file, analysis });
      } else {
        await bookAnalyzedDocument({ file, analysis, createLinkedRecords: true });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Analyse fehlgeschlagen', 'red');
    } finally {
      setAnalyzingFile(false);
    }
  };

  const handleHubDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingHub(false);
    const f = e.dataTransfer.files?.[0];
    if (!f || analyzingFile) return;
    const uploaded = await fileToUploadedSource(f, 'DATEI');
    await handleFileSelected(uploaded);
  };

  // Fristen innerhalb der nächsten 30 Tage (erscheint nur bei Bedarf!)
  const dueFristenCount = useMemo(() => {
    const now = new Date(`${todayIso()}T00:00:00Z`).getTime();
    const in30Days = now + 30 * 86400000;
    return (data.fristen || []).filter((f) => {
      if (f.erledigt) return false;
      const t = new Date(`${f.faellig_am}T00:00:00Z`).getTime();
      return !Number.isNaN(t) && t <= in30Days;
    }).length;
  }, [data.fristen]);

  const activeMieterCount = data.mieter.filter((m) => isMieterAktiv(m)).length;
  const openTasksCount = data.aktivitaeten.filter((a) => a.status === 'OFFEN').length;
  const newEmails = data.email_posteingang.filter(
    (m) => m.status === 'NEU' && (mailFilter === 'ALLE' || m.kanal === mailFilter)
  );
  const totalNewEmails = data.email_posteingang.filter((m) => m.status === 'NEU').length;

  const handleSyncMails = async () => {
    setSyncingMails(true);
    try {
      await fetchGmailInbox();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mail-Abruf fehlgeschlagen', 'red');
    } finally {
      setSyncingMails(false);
    }
  };

  const handleAnalyzeSingleMail = async (mailId: string) => {
    const mail = data.email_posteingang.find((x) => x.mail_id === mailId);
    if (!mail) return;
    setMailKiLoadingId(mailId);
    try {
      const res = await analyzeEmailEntry(mail, data, settings);
      setMailKiMetaMap((prev) => ({ ...prev, [mailId]: res }));
      setMailTargetMap((prev) => ({ ...prev, [mailId]: res.wohnung_id }));
      updateEmailAnalysis(mailId, {
        wohnung_id: res.wohnung_id,
        ki_zusammenfassung: res.zusammenfassung,
      });
      showToast('KI-Analyse für E-Mail abgeschlossen', 'emerald');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'KI-Analyse fehlgeschlagen', 'red');
    } finally {
      setMailKiLoadingId(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!analyzingFile) setIsDraggingHub(true);
      }}
      onDragLeave={() => setIsDraggingHub(false)}
      onDrop={(e) => void handleHubDrop(e)}
      className={`space-y-5 rounded-3xl transition ${
        isDraggingHub ? 'ring-2 ring-[#FACC15]/70 ring-offset-4 ring-offset-[#090B10]' : ''
      }`}
    >
      {/* Dezenter Fristen-Pill: erscheint NUR wenn innerhalb 30 Tagen eine Frist ansteht */}
      {dueFristenCount > 0 && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setFristenOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#EAB308]/45 bg-[#EAB308]/10 px-3 py-1 text-[11px] font-semibold text-[#FACC15] transition hover:bg-[#EAB308]/20"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>
              {dueFristenCount} {dueFristenCount === 1 ? 'Frist fällig' : 'Fristen fällig'}
            </span>
          </button>
        </div>
      )}

      {/* Kompakte KPI-Leiste */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('objekte')}
          className="group rounded-2xl border border-[#262E42] bg-[#141925] p-3.5 text-left transition hover:border-[#EAB308]/50"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Wohnungen</span>
            <Building2 className="h-3.5 w-3.5 text-[#EAB308]" />
          </div>
          <div className="tabular-nums mt-1.5 flex items-baseline justify-between">
            <span className="text-xl font-bold text-white">{data.wohnungen.length}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-600 group-hover:text-[#FACC15]" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('objekte')}
          className="group rounded-2xl border border-[#262E42] bg-[#141925] p-3.5 text-left transition hover:border-[#EAB308]/50"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Aktive Mieter</span>
            <Users className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="tabular-nums mt-1.5 flex items-baseline justify-between">
            <span className="text-xl font-bold text-white">{activeMieterCount}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-600 group-hover:text-[#FACC15]" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('objekte')}
          className="group rounded-2xl border border-[#262E42] bg-[#141925] p-3.5 text-left transition hover:border-[#EAB308]/50"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Offene Vorgänge</span>
            <Clock className={`h-3.5 w-3.5 ${openTasksCount > 0 ? 'text-red-400' : 'text-emerald-400'}`} />
          </div>
          <div className="tabular-nums mt-1.5 flex items-baseline justify-between">
            <span
              className={`text-xl font-bold ${openTasksCount > 0 ? 'text-red-400' : 'text-emerald-400'}`}
            >
              {openTasksCount}
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-600 group-hover:text-[#FACC15]" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('nk')}
          className="group rounded-2xl border border-[#262E42] bg-[#141925] p-3.5 text-left transition hover:border-[#EAB308]/50"
        >
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Archiv-Belege</span>
            <FileText className="h-3.5 w-3.5 text-[#EAB308]" />
          </div>
          <div className="tabular-nums mt-1.5 flex items-baseline justify-between">
            <span className="text-xl font-bold text-white">{data.dokumente.length}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-600 group-hover:text-[#FACC15]" />
          </div>
        </button>
      </div>

      {/* Zentrale KI-Befehlszeile mit + Upload-Menü (4 Kacheln) & 🎤 Spracheingabe */}
      <section className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#FACC15]" />
            <h2 className="text-sm font-semibold text-white">KI-Anweisung &amp; Beleg-Scan</h2>
          </div>
          <div className="flex items-center gap-2">
            {settings.showDebugLogButton && (
              <button
                type="button"
                onClick={() => setDebugPopoverOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#EAB308]/40 bg-[#EAB308]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FACC15] hover:bg-[#EAB308]/20"
              >
                <Bug className="h-3 w-3" /> Log
              </button>
            )}
            <button
              type="button"
              onClick={() => setFristenOpen(true)}
              className="text-[11px] text-slate-500 hover:text-[#FACC15]"
            >
              Fristen
            </button>
            <span className="hidden rounded border border-[#262E42] bg-[#0E121B] px-1.5 py-0.5 text-[10px] text-slate-400 md:inline">
              ⌘K · Drag &amp; Drop
            </span>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunCommand();
          }}
          className="flex items-center gap-2"
        >
          <UploadPlusMenu
            onFileSelected={(f) => void handleFileSelected(f)}
            onOpenSettings={onOpenSettings}
            disabled={analyzingFile}
          />
          <input
            ref={inputRef}
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="Befehl eingeben, diktieren oder Beleg per + / Drag & Drop…"
            className="min-w-0 flex-1 rounded-xl border border-[#262E42] bg-[#0E121B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
          />
          <SpeechInputButton
            onTranscript={(txt) => {
              setCommand(txt);
              setUsedVoice(true);
            }}
            disabled={runningCmd}
          />
          <button
            type="submit"
            disabled={runningCmd || !command.trim()}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#EAB308] px-3.5 text-xs font-semibold text-[#090B10] transition hover:bg-[#FACC15] active:scale-[0.98] disabled:opacity-40"
          >
            {runningCmd ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span className="hidden sm:inline">Ausführen</span>
          </button>
        </form>

        {/* Schnelle Beispiel-Chips (standardmäßig eingeklappt) */}
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setExamplesOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-400 transition hover:text-[#FACC15]"
          >
            {examplesOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Beispiele für KI-Anweisungen</span>
          </button>
          {examplesOpen && (
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
              {EXAMPLE_COMMANDS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setCommand(ex)}
                  className="shrink-0 rounded-full border border-[#262E42] bg-[#0E121B] px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-[#EAB308]/50 hover:text-slate-200"
                >
                  {ex}
                </button>
              ))}
            </div>
          )}
        </div>

        {cmdFeedback && (
          <div
            className={`mt-3 rounded-xl px-3 py-2 text-xs ${
              cmdFeedback.ok
                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border border-red-500/30 bg-red-500/10 text-red-300'
            }`}
          >
            {cmdFeedback.text}
          </div>
        )}

        {debugPopoverOpen && settings.showDebugLogButton && (
          <div className="mt-3 rounded-xl border border-[#EAB308]/35 bg-[#0E121B] p-3">
            <AiDebugPanel compact />
          </div>
        )}
      </section>

      {/* On-Demand Analyse-, Zuordnungs- & Kontoauszugs-Karten */}
      {(analyzingFile || pendingUpload || bankAbgleich) && (
        <section className="space-y-3">
          {analyzingFile && (
            <div className="flex items-center gap-3 rounded-2xl border border-[#EAB308]/40 bg-[#141925] p-4 text-xs text-slate-200">
              <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
              <span>KI analysiert Dokument &amp; prüft Objekt-/Mieterzuordnung…</span>
            </div>
          )}

          {bankAbgleich && (
            <BankAbgleichCard result={bankAbgleich} onClose={() => setBankAbgleich(null)} />
          )}

          {pendingUpload && (
            <ZuordnungsKarte
              file={pendingUpload.file}
              initialAnalysis={pendingUpload.analysis}
              onConfirm={async (finalAnalysis, exchangeZaehlerId) => {
                await bookAnalyzedDocument({
                  file: pendingUpload.file,
                  analysis: finalAnalysis,
                  createLinkedRecords: true,
                  exchangeZaehlerId,
                });
                setPendingUpload(null);
              }}
              onCancel={() => setPendingUpload(null)}
            />
          )}
        </section>
      )}

      {/* E-Mail-Posteingang (Gmail Labels: csw & ahornweg -> ImmoPilot/Archiviert) */}
      <section className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#EAB308]" />
            <h2 className="text-sm font-semibold text-white">E-Mail-Posteingang</h2>
            {totalNewEmails > 0 && (
              <span className="tabular-nums rounded-full bg-[#EAB308]/20 px-2 py-0.5 text-[10px] font-semibold text-[#FACC15]">
                {totalNewEmails} neu
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-[#262E42] bg-[#0E121B] p-0.5 text-[10px]">
              {(['ALLE', 'CSW', 'AHORNWEG'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setMailFilter(f)}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    mailFilter === f
                      ? 'bg-[#EAB308] text-[#090B10]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {f === 'ALLE' ? 'Alle' : f === 'CSW' ? 'csw' : 'ahornweg'}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={syncingMails}
              onClick={() => void handleSyncMails()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#262E42] bg-[#0E121B] px-3 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] disabled:opacity-50"
            >
              {syncingMails ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-[#EAB308]" />
              )}
              Mails abrufen
            </button>
          </div>
        </div>

        {newEmails.length > 0 && (
          <div className="mt-3 space-y-2">
            {newEmails.map((m) => {
              const selectedObj =
                mailTargetMap[m.mail_id] ||
                m.wohnung_id ||
                (m.kanal === 'AHORNWEG' ? 'EIGENHEIM' : 'HAUS');
              return (
                <div
                  key={m.mail_id}
                  className="rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            m.kanal === 'AHORNWEG'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-[#EAB308]/15 text-[#FACC15]'
                          }`}
                        >
                          {m.kanal === 'AHORNWEG' ? '🏡 ahornweg' : '🏢 csw'}
                        </span>
                        <span className="tabular-nums text-[10px] text-slate-500">
                          {formatDateDe(m.datum)}
                        </span>
                        <span className="truncate text-[11px] text-slate-400">{m.absender}</span>
                      </div>
                      <div className="mt-1 font-semibold text-white">{m.betreff}</div>
                      {(m.ki_zusammenfassung || mailKiMetaMap[m.mail_id]) && (
                        <div className="mt-1.5 rounded-lg border border-[#EAB308]/35 bg-[#EAB308]/10 px-2.5 py-1.5 text-[11px] text-slate-100">
                          <span className="font-semibold text-[#FACC15]">✦ KI: </span>
                          {m.ki_zusammenfassung || mailKiMetaMap[m.mail_id]?.zusammenfassung}
                          {mailKiMetaMap[m.mail_id]?.betrag !== undefined && (
                            <span className="tabular-nums ml-1.5 font-semibold text-[#FACC15]">
                              ({formatEur(mailKiMetaMap[m.mail_id].betrag)})
                            </span>
                          )}
                          {mailKiMetaMap[m.mail_id]?.aktion_vorschlag && (
                            <span className="ml-1.5 text-emerald-300">
                              · {mailKiMetaMap[m.mail_id].aktion_vorschlag}
                            </span>
                          )}
                          {mailKiMetaMap[m.mail_id]?.intent?.understood && (
                            <div className="mt-1 font-semibold text-emerald-300">
                              ⚡ Änderung bereit: {mailKiMetaMap[m.mail_id].intent?.summary} (wird beim Klick auf „Übernehmen“ ausgeführt)
                            </div>
                          )}
                        </div>
                      )}
                      {m.text_auszug && !m.ki_zusammenfassung && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                          {m.text_auszug}
                        </p>
                      )}
                      {m.anhaenge.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.anhaenge.map((att, idx) => (
                            <a
                              key={idx}
                              href={att.driveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1 text-[10px] text-slate-300 hover:border-[#EAB308]/50 hover:text-[#FACC15]"
                            >
                              <Paperclip className="h-3 w-3 text-[#EAB308]" />
                              <span className="max-w-[160px] truncate">{att.name}</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={mailKiLoadingId === m.mail_id}
                        onClick={() => void handleAnalyzeSingleMail(m.mail_id)}
                        title="E-Mail mit Gemini KI zusammenfassen & Objekt/Kontakt erkennen"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EAB308]/45 bg-[#EAB308]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#FACC15] transition hover:bg-[#EAB308]/20 disabled:opacity-50"
                      >
                        {mailKiLoadingId === m.mail_id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        KI
                      </button>
                      <select
                        value={selectedObj}
                        onChange={(e) =>
                          setMailTargetMap((prev) => ({ ...prev, [m.mail_id]: e.target.value }))
                        }
                        className="rounded-lg border border-[#262E42] bg-[#141925] px-2 py-1.5 text-[11px] text-white"
                      >
                        <option value="HAUS">HAUS</option>
                        <option value="EIGENHEIM">Eigenheim</option>
                        {data.wohnungen.map((w) => (
                          <option key={w.wohnung_id} value={w.wohnung_id}>
                            Whg {w.wohnungs_nr}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          void adoptEmailEntry(
                            m.mail_id,
                            selectedObj,
                            mailKiMetaMap[m.mail_id]?.kontakt_id,
                            mailKiMetaMap[m.mail_id]?.intent
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#EAB308] px-2.5 py-1.5 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15]"
                      >
                        <Check className="h-3 w-3" />{' '}
                        {mailKiMetaMap[m.mail_id]?.intent?.understood
                          ? 'Änderung ausführen'
                          : 'Übernehmen'}
                      </button>
                      <button
                        type="button"
                        title="Ignorieren"
                        onClick={() => dismissEmailEntry(m.mail_id)}
                        className="rounded-lg border border-[#262E42] p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Lückenloses Änderungsprotokoll (KI_Protokoll) – standardmäßig eingeklappt */}
      <section className="rounded-2xl border border-[#262E42] bg-[#141925] p-4">
        <button
          type="button"
          onClick={() => setProtokollOpen((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            {protokollOpen ? (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-400" />
            )}
            <History className="h-4 w-4 text-[#EAB308]" />
            <h2 className="text-sm font-semibold text-white">Änderungsprotokoll</h2>
            <span className="tabular-nums rounded-full bg-[#0E121B] px-2 py-0.5 text-[10px] text-slate-400">
              {data.ki_protokoll.length}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            {protokollOpen ? 'Einklappen' : '1-Klick Undo · Anzeigen'}
          </span>
        </button>

        {protokollOpen && (
          <div className="mt-3">
            {data.ki_protokoll.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-6 text-center text-xs text-slate-500">
                Jede KI-Anweisung, jeder Beleg-Upload und jede manuelle Änderung erscheint hier mit{' '}
                <span className="text-[#FACC15]">↩ Undo</span>.
              </div>
            ) : (
              <div className="space-y-2">
                {data.ki_protokoll.slice(0, 15).map((entry) => (
                  <div
                    key={entry.protokoll_id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                      entry.rueckgaengig_gemacht
                        ? 'border-[#262E42]/50 bg-[#0E121B]/50 opacity-55'
                        : 'border-[#262E42] bg-[#0E121B]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            entry.quelle === 'KI_BEFEHL'
                              ? 'bg-[#EAB308]/15 text-[#FACC15]'
                              : entry.quelle === 'KI_UPLOAD'
                              ? 'bg-sky-500/15 text-sky-300'
                              : entry.quelle === 'UNDO'
                              ? 'bg-purple-500/15 text-purple-300'
                              : 'bg-slate-700/50 text-slate-300'
                          }`}
                        >
                          {entry.quelle}
                        </span>
                        <span className="tabular-nums text-[10px] text-slate-500">
                          {formatDateTimeDe(entry.zeitstempel)}
                        </span>
                        {entry.rueckgaengig_gemacht && (
                          <span className="text-[10px] text-slate-500">· rückgängig</span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-200">{entry.zusammenfassung}</div>
                    </div>

                    {!entry.rueckgaengig_gemacht && entry.quelle !== 'UNDO' && (
                      <button
                        type="button"
                        onClick={() => undoProtokollEntry(entry.protokoll_id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-[#EAB308]/60 hover:text-[#FACC15]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Undo
                      </button>
                    )}

                    {entry.rueckgaengig_gemacht && (
                      <button
                        type="button"
                        onClick={() => deleteProtokollEntry(entry.protokoll_id)}
                        title="Rückgängig gemachten Eintrag endgültig aus Historie entfernen"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-red-500/50 hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                        Löschen
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <FristenDrawer open={fristenOpen} onClose={() => setFristenOpen(false)} />
    </div>
  );
}
