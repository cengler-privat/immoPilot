import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Cloud,
  CloudOff,
  FileSpreadsheet,
  Loader2,
  Settings,
  Sparkles,
  WifiOff,
  Zap,
} from 'lucide-react';
import { FristenDrawer } from './components/FristenDrawer';
import { KiHelperDrawer } from './components/KiHelperDrawer';
import { SettingsModal } from './components/SettingsModal';
import { ImmoProvider, useImmo } from './store/useImmoStore';
import { todayIso } from './utils/format';
import { KiHubView } from './views/KiHubView';
import { NkSteuerView } from './views/NkSteuerView';
import { ObjekteView } from './views/ObjekteView';
import { ZaehlerView } from './views/ZaehlerView';

type TabId = 'hub' | 'objekte' | 'nk' | 'zaehler';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'hub', label: 'KI-Hub', shortLabel: 'KI-Hub', icon: Sparkles },
  { id: 'objekte', label: 'Objekte & Kontakte', shortLabel: 'Objekte', icon: Building2 },
  { id: 'nk', label: 'NK & Steuer', shortLabel: 'NK & Steuer', icon: FileSpreadsheet },
  { id: 'zaehler', label: 'Eigenheim & Zähler', shortLabel: 'Heim/Zähler', icon: Zap },
];

function formatShortTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yy} ${hh}:${min}`;
}

function AppShell() {
  const { data, syncState, lastSyncedAt, isOnline, toast, syncNow } = useImmo();
  const [activeTab, setActiveTab] = useState<TabId>('hub');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fristenOpen, setFristenOpen] = useState(false);

  const dueFristenCount = useMemo(() => {
    const now = new Date(`${todayIso()}T00:00:00Z`).getTime();
    const in30Days = now + 30 * 86400000;
    return (data.fristen || []).filter((f) => {
      if (f.erledigt) return false;
      const t = new Date(`${f.faellig_am}T00:00:00Z`).getTime();
      return !Number.isNaN(t) && t <= in30Days;
    }).length;
  }, [data.fristen]);

  const openFristenCount = useMemo(
    () => (data.fristen || []).filter((f) => !f.erledigt).length,
    [data.fristen]
  );

  const lastChangeLabel = formatShortTimestamp(
    data.ki_protokoll[0]?.zeitstempel || lastSyncedAt
  );

  const renderSyncBadge = () => {
    if (!isOnline || syncState === 'OFFLINE_QUEUED') {
      return (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300"
        >
          <WifiOff className="h-3 w-3" />
          <span>Offline-Cache</span>
        </button>
      );
    }
    if (syncState === 'SYNCING') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAB308]/35 bg-[#EAB308]/10 px-2.5 py-1 text-[11px] font-medium text-[#FACC15]">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Sync…</span>
        </span>
      );
    }
    if (syncState === 'SYNCED') {
      return (
        <button
          type="button"
          onClick={() => void syncNow()}
          title="Jetzt mit Google Sheets synchronisieren"
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
        >
          <Cloud className="h-3 w-3 shrink-0" />
          <span className="tabular-nums whitespace-nowrap">
            Sheets Sync{lastChangeLabel ? ` · ${lastChangeLabel}` : ''}
          </span>
        </button>
      );
    }
    if (syncState === 'ERROR') {
      return (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300"
        >
          <CloudOff className="h-3 w-3" />
          <span>Sync-Fehler</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:border-[#EAB308]/50 hover:text-slate-200"
      >
        <Cloud className="h-3 w-3" />
        <span>Lokal</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#090B10] text-slate-100 md:flex">
      {/* Desktop / MacBook Sidebar */}
      <aside className="no-print hidden md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-r md:border-[#262E42] md:bg-[#0E121B]">
        <div className="flex items-center gap-2.5 border-b border-[#262E42] px-5 py-4">
          <img
            src="/immoPilot/icons/icon.svg"
            alt="ImmoPilot"
            className="h-8 w-8 rounded-lg"
          />
          <div className="text-sm font-bold tracking-tight text-white">
            Immo<span className="text-[#FACC15]">Pilot</span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <React.Fragment key={item.id}>
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#EAB308]/15 text-[#FACC15] ring-1 ring-[#EAB308]/35'
                      : 'text-slate-400 hover:bg-[#141925] hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
                {item.id === 'hub' && (
                  <button
                    type="button"
                    onClick={() => setFristenOpen(true)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                      fristenOpen
                        ? 'bg-[#EAB308]/15 text-[#FACC15] ring-1 ring-[#EAB308]/35'
                        : 'text-slate-400 hover:bg-[#141925] hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <CalendarClock className="h-4 w-4" />
                      <span>Fristen</span>
                    </span>
                    {dueFristenCount > 0 ? (
                      <span className="tabular-nums rounded-full bg-[#EAB308] px-1.5 py-0.5 text-[10px] font-bold text-[#090B10]">
                        {dueFristenCount}
                      </span>
                    ) : openFristenCount > 0 ? (
                      <span className="tabular-nums rounded-full bg-[#141925] px-1.5 py-0.5 text-[10px] text-slate-400">
                        {openFristenCount}
                      </span>
                    ) : null}
                  </button>
                )}
                {(item.id === 'hub' || item.id === 'nk') && (
                  <hr className="my-2 border-[#262E42]" />
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <div className="space-y-2.5 border-t border-[#262E42] p-3">
          <div className="flex items-center justify-between px-1">{renderSyncBadge()}</div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-[#EAB308]/50 hover:text-white"
          >
            <Settings className="h-4 w-4 text-[#EAB308]" />
            <span>Einstellungen &amp; Keys</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-screen flex-1 flex-col">
        {/* Mobile / Android Top Bar */}
        <header className="no-print sticky top-0 z-20 flex items-center justify-between border-b border-[#262E42] bg-[#090B10]/90 px-4 py-3 backdrop-blur md:hidden">
          <div className="flex items-center gap-2">
            <img src="/immoPilot/icons/icon.svg" alt="ImmoPilot" className="h-7 w-7 rounded-lg" />
            <span className="text-sm font-bold tracking-tight text-white">
              Immo<span className="text-[#FACC15]">Pilot</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {renderSyncBadge()}
            <button
              type="button"
              onClick={() => setFristenOpen(true)}
              aria-label="Fristen"
              className="relative rounded-xl border border-[#262E42] bg-[#141925] p-2 text-slate-300 hover:text-[#FACC15]"
            >
              <CalendarClock className="h-4 w-4" />
              {dueFristenCount > 0 && (
                <span className="tabular-nums absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EAB308] px-1 text-[9px] font-bold text-[#090B10]">
                  {dueFristenCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Einstellungen"
              className="rounded-xl border border-[#262E42] bg-[#141925] p-2 text-slate-300 hover:text-[#FACC15]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Workspace Content */}
        <main className="mx-auto w-full max-w-5xl flex-1 px-3.5 pt-4 pb-28 sm:px-6 md:py-7 md:pb-12">
          {activeTab === 'hub' && (
            <KiHubView
              onOpenSettings={() => setSettingsOpen(true)}
              onNavigate={(t) => setActiveTab(t)}
            />
          )}
          {activeTab === 'objekte' && (
            <ObjekteView onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {activeTab === 'nk' && (
            <NkSteuerView onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {activeTab === 'zaehler' && (
            <ZaehlerView onOpenSettings={() => setSettingsOpen(true)} />
          )}
        </main>
      </div>

      {/* Android / Mobile Einhand-Bottom-Navigation (4 Tabs) */}
      <nav className="no-print safe-pb fixed inset-x-0 bottom-0 z-20 border-t border-[#262E42] bg-[#0E121B]/95 backdrop-blur md:hidden">
        <div className="grid grid-cols-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium transition ${
                  active ? 'text-[#FACC15]' : 'text-slate-400'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-[#FACC15]' : 'text-slate-400'}`} />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast-Feedback */}
      {toast && (
        <div
          className={`no-print fixed top-4 right-4 z-50 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur ${
            toast.tone === 'emerald'
              ? 'border-emerald-500/40 bg-[#141925]/95 text-emerald-300'
              : toast.tone === 'red'
              ? 'border-red-500/40 bg-[#141925]/95 text-red-300'
              : 'border-[#EAB308]/40 bg-[#141925]/95 text-[#FACC15]'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Schwebender ✦ KI-Helfer */}
      <KiHelperDrawer />

      {/* Einstellungen & API-Keys */}
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <FristenDrawer open={fristenOpen} onClose={() => setFristenOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ImmoProvider>
      <AppShell />
    </ImmoProvider>
  );
}
