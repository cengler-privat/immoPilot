import React, { useState } from 'react';
import { FileDown, FileText, X } from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { Mieter, Wohnung } from '../types/immo';
import {
  downloadMietanpassungPdf,
  downloadUebergabePdf,
  downloadWohnungsgeberPdf,
} from '../utils/pdfGenerator';
import { todayIso } from '../utils/format';

interface VorlagenModalProps {
  wohnung: Wohnung | null;
  mieter: Mieter | undefined;
  onClose: () => void;
}

export function VorlagenModal({ wohnung, mieter, onClose }: VorlagenModalProps) {
  const { data, settings, showToast } = useImmo();
  const [neueKalt, setNeueKalt] = useState(
    mieter ? String(Math.round(mieter.kaltmiete_monat * 1.1)) : ''
  );
  const [abDatum, setAbDatum] = useState(todayIso());

  if (!wohnung) return null;

  const meters = data.stromzaehler.filter(
    (z) => z.wohnung_id === wohnung.wohnung_id && z.status !== 'AUSGEBAUT'
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md space-y-3 rounded-2xl border border-[#262E42] bg-[#141925] p-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#FACC15]" />
            <h3 className="text-sm font-semibold text-white">
              Vorlagen · Whg {wohnung.wohnungs_nr} ({wohnung.lage})
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {/* 1. Wohnungsgeberbestätigung */}
          <button
            type="button"
            disabled={!mieter}
            onClick={() => {
              if (!mieter) return;
              downloadWohnungsgeberPdf(wohnung, mieter, settings);
              showToast('Wohnungsgeberbestätigung als PDF geladen', 'emerald');
            }}
            className="flex w-full items-center justify-between rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-left transition hover:border-[#EAB308]/60 disabled:opacity-40"
          >
            <div>
              <div className="font-semibold text-white">Wohnungsgeberbestätigung (§ 19 BMG)</div>
              <div className="text-[11px] text-slate-400">
                {mieter ? `Vorausgefüllt für ${mieter.name}` : 'Aktiver Mieter erforderlich'}
              </div>
            </div>
            <FileDown className="h-4 w-4 shrink-0 text-[#EAB308]" />
          </button>

          {/* 2. Übergabeprotokoll inkl. aktueller Zählerstände */}
          <button
            type="button"
            onClick={() => {
              downloadUebergabePdf(wohnung, mieter, meters, settings);
              showToast('Übergabeprotokoll inkl. Zählerstände geladen', 'emerald');
            }}
            className="flex w-full items-center justify-between rounded-xl border border-[#262E42] bg-[#0E121B] p-3 text-left transition hover:border-[#EAB308]/60"
          >
            <div>
              <div className="font-semibold text-white">Übergabeprotokoll</div>
              <div className="text-[11px] text-slate-400">
                Inkl. {meters.length} aktueller Zählerstand-Einträge &amp; Schlüsselcheck
              </div>
            </div>
            <FileDown className="h-4 w-4 shrink-0 text-[#EAB308]" />
          </button>

          {/* 3. Mietanpassung */}
          <div className="space-y-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-3">
            <div className="font-semibold text-white">Mietanpassungs-Schreiben (§ 558 BGB)</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                inputMode="decimal"
                value={neueKalt}
                onChange={(e) => setNeueKalt(e.target.value)}
                placeholder="Neue Kaltmiete €"
                className="tabular-nums rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
              />
              <input
                type="date"
                value={abDatum}
                onChange={(e) => setAbDatum(e.target.value)}
                className="rounded-lg border border-[#262E42] bg-[#141925] px-2.5 py-1.5 text-white"
              />
            </div>
            <button
              type="button"
              disabled={!mieter}
              onClick={() => {
                if (!mieter) return;
                downloadMietanpassungPdf(
                  wohnung,
                  mieter,
                  Number(neueKalt.replace(',', '.')) || mieter.kaltmiete_monat,
                  abDatum,
                  settings
                );
                showToast('Mietanpassungs-Schreiben als PDF geladen', 'emerald');
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EAB308] px-3 py-1.5 font-semibold text-[#090B10] hover:bg-[#FACC15] disabled:opacity-40"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF erstellen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
