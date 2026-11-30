import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Plus, Trash2, X } from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { FristKategorie } from '../types/immo';
import { formatDateDe, getWohnungLabel, todayIso } from '../utils/format';

interface FristenDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function FristenDrawer({ open, onClose }: FristenDrawerProps) {
  const { data, addFrist, toggleFristErledigt, deleteFrist } = useImmo();
  const [titel, setTitel] = useState('');
  const [faelligAm, setFaelligAm] = useState(todayIso());
  const [wohnungId, setWohnungId] = useState('HAUS');
  const [kategorie, setKategorie] = useState<FristKategorie>('WARTUNG');
  const [notiz, setNotiz] = useState('');

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titel.trim()) return;
    addFrist({
      titel: titel.trim(),
      faellig_am: faelligAm,
      wohnung_id: wohnungId,
      kategorie,
      erledigt: false,
      notiz: notiz.trim() || undefined,
    });
    setTitel('');
    setNotiz('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#262E42] bg-[#141925]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#262E42] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#FACC15]" />
            <h2 className="text-sm font-semibold text-white">Fristen &amp; Wartungen</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Kompaktes Hinzufügen */}
          <form onSubmit={handleAdd} className="space-y-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
            <div className="font-semibold text-white">Neue Frist / Wartung</div>
            <input
              required
              value={titel}
              onChange={(e) => setTitel(e.target.value)}
              placeholder="z.B. Rauchmelder-Prüfung, Heizungswartung, Eichfrist"
              className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={faelligAm}
                onChange={(e) => setFaelligAm(e.target.value)}
                className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-3 py-1.5 text-white"
              />
              <select
                value={kategorie}
                onChange={(e) => setKategorie(e.target.value as FristKategorie)}
                className="w-full rounded-xl border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
              >
                <option value="WARTUNG">Wartung</option>
                <option value="RAUCHMELDER">Rauchmelder</option>
                <option value="EICHFRIST">Zähler-Eichfrist</option>
                <option value="NK_FRIST">NK-Frist</option>
                <option value="SONSTIGES">Sonstiges</option>
              </select>
            </div>
            <div className="flex gap-2">
              <select
                value={wohnungId}
                onChange={(e) => setWohnungId(e.target.value)}
                className="flex-1 rounded-xl border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
              >
                <option value="HAUS">Gesamthaus (HAUS)</option>
                <option value="EIGENHEIM">Eigenheim</option>
                {data.wohnungen.map((w) => (
                  <option key={w.wohnung_id} value={w.wohnung_id}>
                    Whg {w.wohnungs_nr}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-[#EAB308] px-3 py-1.5 font-semibold text-[#090B10] hover:bg-[#FACC15]"
              >
                <Plus className="h-3.5 w-3.5" /> Hinzufügen
              </button>
            </div>
          </form>

          {/* Liste */}
          <div className="space-y-2">
            {(data.fristen || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-6 text-center text-slate-500">
                Keine Fristen erfasst.
              </div>
            ) : (
              (data.fristen || []).map((f) => (
                <div
                  key={f.frist_id}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3 ${
                    f.erledigt
                      ? 'border-[#262E42]/50 bg-[#0E121B]/50 opacity-60'
                      : 'border-[#262E42] bg-[#0E121B]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white">{f.titel}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="tabular-nums font-semibold text-[#FACC15]">
                        Fällig: {formatDateDe(f.faellig_am)}
                      </span>
                      <span className="rounded bg-[#141925] px-1.5 py-0.5">{f.kategorie}</span>
                      <span>· {getWohnungLabel(f.wohnung_id, data.wohnungen)}</span>
                    </div>
                    {f.notiz && <p className="mt-1 text-[11px] text-slate-500">{f.notiz}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleFristErledigt(f.frist_id)}
                      className={`rounded-lg p-1.5 ${
                        f.erledigt
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-red-500/15 text-red-400'
                      }`}
                      title={f.erledigt ? 'Wieder öffnen' : 'Als erledigt markieren'}
                    >
                      {f.erledigt ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteFrist(f.frist_id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
