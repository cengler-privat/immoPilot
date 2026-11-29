import React from 'react';
import { Printer, X } from 'lucide-react';
import { useImmo } from '../store/useImmoStore';
import type { Mieter, NkAbrechnung, Wohnung } from '../types/immo';
import { daysBetweenInclusive, daysInYear, formatDateDe, formatEur, todayIso } from '../utils/format';

interface NkPrintLetterProps {
  abrechnung: NkAbrechnung;
  wohnung: Wohnung;
  mieter: Mieter;
  onClose: () => void;
}

/**
 * Helle Druck-/Briefansicht (#FFFFFF mit dunkler Schrift) ausschließlich für die
 * exportierbare / druckbare Mieter-Nebenkostenabrechnung.
 * Enthält STRIKT nur umlagefähige Betriebskosten (BetrKV) + Wasser (m³ / €) –
 * NIEMALS nicht-umlagefähige Eigentümerkosten oder interne Stromzähler.
 */
export function NkPrintLetter({ abrechnung, wohnung, mieter, onClose }: NkPrintLetterProps) {
  const { settings } = useImmo();

  const tageJahr = daysInYear(abrechnung.jahr);
  const tageMieter = daysBetweenInclusive(abrechnung.zeitraum_von, abrechnung.zeitraum_bis);
  const zeitFaktor = tageJahr > 0 ? Math.min(1, tageMieter / tageJahr) : 1;

  // Strikt nur umlagefähige Positionen (BetrKV)
  const umlagefaehigePositionen = abrechnung.positionen.filter((p) => p.umlagefaehig);
  const summePositionenJahr = umlagefaehigePositionen.reduce((s, p) => s + p.betrag, 0);
  const wasserAnteilig = Math.round(abrechnung.wasser_betrag * zeitFaktor * 100) / 100;
  const gesamtUmlagefaehig =
    Math.round((summePositionenJahr * zeitFaktor + wasserAnteilig) * 100) / 100;
  const saldo = Math.round((abrechnung.vorauszahlungen_gesamt - gesamtUmlagefaehig) * 100) / 100;
  // Positiv = Guthaben des Mieters, Negativ = Nachzahlung des Mieters
  const istGuthaben = saldo >= 0;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 p-3 sm:p-6">
      {/* Aktionsleiste (wird beim Drucken ausgeblendet) */}
      <div className="no-print mx-auto mb-3 flex max-w-[210mm] items-center justify-between rounded-2xl border border-[#262E42] bg-[#141925] px-4 py-3">
        <div>
          <div className="text-sm font-semibold text-white">
            Brief- &amp; Druckvorschau · NK {abrechnung.jahr}
          </div>
          <div className="text-xs text-slate-400">
            Strikt ohne nicht-umlagefähige Eigentümerkosten &amp; ohne interne Stromzähler
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAB308] px-4 py-2 text-xs font-semibold text-[#090B10] hover:bg-[#FACC15]"
          >
            <Printer className="h-4 w-4" />
            Drucken / PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#262E42] p-2 text-slate-300 hover:bg-[#262E42]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Helles DIN-A4-Briefblatt */}
      <div className="print-only-sheet mx-auto max-w-[210mm] rounded-xl bg-white p-8 text-[#0F172A] shadow-2xl sm:p-12">
        {/* Absender & Datum */}
        <div className="mb-8 flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Vermieter</div>
            <div className="text-base font-bold text-slate-900">{settings.vermieterName}</div>
            <div className="text-xs text-slate-600">{settings.vermieterAdresse}</div>
          </div>
          <div className="text-left text-xs text-slate-600 sm:text-right">
            <div>Datum: {formatDateDe(todayIso())}</div>
            <div>
              Objekt: {wohnung.strasse_hausnr}, {wohnung.plz_ort}
            </div>
            <div>
              Einheit: Whg {wohnung.wohnungs_nr} ({wohnung.lage}, {wohnung.wohnflaeche_qm} m²)
            </div>
          </div>
        </div>

        {/* Empfänger */}
        <div className="mb-8 text-sm">
          <div className="font-semibold text-slate-900">{mieter.name}</div>
          <div className="text-slate-700">{wohnung.strasse_hausnr}</div>
          <div className="text-slate-700">{wohnung.plz_ort}</div>
        </div>

        {/* Betreff */}
        <h1 className="mb-2 text-xl font-bold tracking-tight text-slate-900">
          Betriebskostenabrechnung {abrechnung.jahr}
        </h1>
        <p className="mb-6 text-xs leading-relaxed text-slate-600">
          Abrechnungszeitraum:{' '}
          <strong className="text-slate-900">
            {formatDateDe(abrechnung.zeitraum_von)} – {formatDateDe(abrechnung.zeitraum_bis)}
          </strong>{' '}
          ({tageMieter} von {tageJahr} Tagen
          {zeitFaktor < 0.999 ? ` · zeitanteilig ${(zeitFaktor * 100).toFixed(1)} %` : ' · Volljahr'}) ·{' '}
          {mieter.personen_anzahl} {mieter.personen_anzahl === 1 ? 'Person' : 'Personen'} ·{' '}
          {wohnung.wohnflaeche_qm} m²
        </p>

        {/* Positionstabelle */}
        <table className="mb-6 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-900 text-left text-[11px] uppercase tracking-wider text-slate-600">
              <th className="py-2 pr-3">Umlagefähige Betriebskosten (BetrKV)</th>
              <th className="py-2 pr-3 text-right">Jahresbetrag</th>
              <th className="py-2 text-right">Ihr Anteil</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {/* Wasserverbrauch ohne Zählerstand-Zwang */}
            {(abrechnung.wasser_betrag > 0 || abrechnung.wasser_m3 > 0) && (
              <tr>
                <td className="py-2.5 pr-3">
                  <div className="font-medium text-slate-900">
                    Kaltwasser &amp; Abwasser (Messdienstleister)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Verbrauch: {abrechnung.wasser_m3.toLocaleString('de-DE')} m³
                  </div>
                </td>
                <td className="tabular-nums py-2.5 pr-3 text-right text-slate-600">
                  {formatEur(abrechnung.wasser_betrag)}
                </td>
                <td className="tabular-nums py-2.5 text-right font-medium text-slate-900">
                  {formatEur(wasserAnteilig)}
                </td>
              </tr>
            )}

            {umlagefaehigePositionen.map((pos) => {
              const anteilig = Math.round(pos.betrag * zeitFaktor * 100) / 100;
              return (
                <tr key={pos.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-slate-900">{pos.bezeichnung}</div>
                    {pos.betrkv_kategorie && (
                      <div className="text-[11px] text-slate-500">{pos.betrkv_kategorie}</div>
                    )}
                  </td>
                  <td className="tabular-nums py-2.5 pr-3 text-right text-slate-600">
                    {formatEur(pos.betrag)}
                  </td>
                  <td className="tabular-nums py-2.5 text-right font-medium text-slate-900">
                    {formatEur(anteilig)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Zusammenfassung & Saldo */}
        <div className="mb-8 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
          <div className="flex justify-between py-1 text-slate-700">
            <span>Summe umlagefähige Betriebskosten</span>
            <span className="tabular-nums font-semibold text-slate-900">
              {formatEur(gesamtUmlagefaehig)}
            </span>
          </div>
          <div className="flex justify-between py-1 text-slate-700">
            <span>Abzüglich geleistete Nebenkosten-Vorauszahlungen</span>
            <span className="tabular-nums font-semibold text-slate-900">
              - {formatEur(abrechnung.vorauszahlungen_gesamt)}
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between border-t border-slate-300 pt-2.5 text-sm font-bold">
            <span>{istGuthaben ? 'Ihr Guthaben' : 'Ihre Nachzahlung'}</span>
            <span
              className={`tabular-nums text-base ${
                istGuthaben ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatEur(Math.abs(saldo))}
            </span>
          </div>
        </div>

        {/* Zahlungs- & Rechtshinweis */}
        <div className="space-y-3 text-xs leading-relaxed text-slate-700">
          {istGuthaben ? (
            <p>
              Das Guthaben in Höhe von <strong>{formatEur(Math.abs(saldo))}</strong> wird innerhalb
              von 14 Tagen auf Ihre bekannte Bankverbindung erstattet bzw. mit der nächsten
              Mietzahlung verrechnet.
            </p>
          ) : (
            <p>
              Bitte überweisen Sie den Nachzahlungsbetrag von{' '}
              <strong>{formatEur(Math.abs(saldo))}</strong> innerhalb von 30 Tagen unter Angabe des
              Verwendungszwecks <em>„NK {abrechnung.jahr} Whg {wohnung.wohnungs_nr}“</em> auf
              folgende Bankverbindung:
              <br />
              <strong>{settings.vermieterName}</strong> · IBAN:{' '}
              <strong className="tabular-nums">{settings.vermieterIban}</strong>
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            Belegeinsicht ist nach vorheriger Terminabsprache jederzeit möglich. Einwendungen gegen
            diese Abrechnung können gemäß § 556 Abs. 3 BGB bis zum Ablauf des zwölften Monats nach
            Zugang geltend gemacht werden.
          </p>
          <p className="pt-4 text-slate-900">
            Mit freundlichen Grüßen
            <br />
            <strong>{settings.vermieterName}</strong>
          </p>
        </div>
      </div>
    </div>
  );
}
