import React, { useState } from 'react';
import { AlertTriangle, Check, Landmark, X } from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { BankAbgleichResult, BankBuchung } from '../types/immo';
import { formatDateDe, formatEur, getWohnungLabel } from '../utils/format';

interface BankAbgleichCardProps {
  result: BankAbgleichResult;
  onClose: () => void;
}

/**
 * Kontoauszugs-Abgleich-Light:
 * Öffnet sich automatisch, wenn im KI-Hub eine Bank-CSV oder Kontoauszug-PDF hochgeladen wird.
 */
export function BankAbgleichCard({ result, onClose }: BankAbgleichCardProps) {
  const { data, addSteuerBeleg, addAktivitaet, showToast } = useImmo();
  const [bookedIds, setBookedIds] = useState<Record<string, boolean>>({});

  const handleBook = (b: BankBuchung) => {
    const whgId = b.wohnung_id || 'HAUS';
    const whg = data.wohnungen.find((w) => w.wohnung_id === whgId);
    if (b.betrag < 0 && (b.typ === 'HANDWERKER' || b.typ === 'HAUSGELD')) {
      addSteuerBeleg(
        {
          steuerjahr: Number(b.datum.slice(0, 4)) || new Date().getFullYear(),
          eigentuemer: whg?.eigentuemer || 'ICH',
          wohnung_id: whgId,
          kategorie: b.typ === 'HAUSGELD' ? 'Hausgeld / Verwaltung' : 'Erhaltungsaufwand',
          bezeichnung: `${b.gegenpartei}: ${b.verwendungszweck}`,
          datum: b.datum,
          betrag: Math.abs(b.betrag),
          abzugsfaehig: true,
        },
        'KI_UPLOAD'
      );
    } else {
      addAktivitaet(
        {
          datum: b.datum,
          wohnung_id: whgId,
          betreff: `Kontoabgleich: ${b.gegenpartei} (${formatEur(b.betrag)})`,
          status: b.status === 'ABWEICHUNG' ? 'OFFEN' : 'ERLEDIGT',
          notiz: b.verwendungszweck,
        },
        'KI_UPLOAD'
      );
    }
    setBookedIds((prev) => ({ ...prev, [b.id]: true }));
    showToast(`Buchung „${b.gegenpartei}“ verbucht`, 'emerald');
  };

  return (
    <div className="rounded-2xl border border-[#EAB308]/50 bg-[#141925] p-4 text-xs shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EAB308]/15 text-[#FACC15]">
            <Landmark className="h-4 w-4" />
          </span>
          <div>
            <div className="font-semibold text-white">
              Kontoauszugs-Abgleich · {result.dateiname}
            </div>
            <div className="text-[11px] text-slate-400">
              {result.buchungen.length} relevante Buchungen erkannt
              {result.zeitraum ? ` · ${result.zeitraum}` : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-[#262E42] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {result.buchungen.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#262E42] bg-[#0E121B] py-5 text-center text-slate-400">
          Keine Miet-, Hausgeld- oder Handwerkerbuchungen im Auszug erkannt.
        </div>
      ) : (
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {result.buchungen.map((b) => {
            const booked = Boolean(bookedIds[b.id]);
            return (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#262E42] bg-[#0E121B] p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-white">{b.gegenpartei}</span>
                    <span className="rounded bg-[#141925] px-1.5 py-0.5 text-[10px] text-[#FACC15]">
                      {b.typ}
                    </span>
                    {b.status === 'MATCH' && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        Soll/Ist OK
                      </span>
                    )}
                    {b.status === 'ABWEICHUNG' && (
                      <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300">
                        <AlertTriangle className="h-2.5 w-2.5" /> Soll: {formatEur(b.soll_betrag)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">
                    {formatDateDe(b.datum)} · {getWohnungLabel(b.wohnung_id || 'HAUS', data.wohnungen)} ·{' '}
                    {b.verwendungszweck}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`tabular-nums font-semibold ${
                      b.betrag >= 0 ? 'text-emerald-400' : 'text-slate-200'
                    }`}
                  >
                    {b.betrag >= 0 ? '+' : ''}
                    {formatEur(b.betrag)}
                  </span>
                  <button
                    type="button"
                    disabled={booked}
                    onClick={() => handleBook(b)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-semibold ${
                      booked
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-[#EAB308] text-[#090B10] hover:bg-[#FACC15]'
                    }`}
                  >
                    <Check className="h-3 w-3" /> {booked ? 'Verbucht' : 'Buchen'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
