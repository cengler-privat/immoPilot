import { jsPDF } from 'jspdf';
import type { AppSettings, Mieter, NkAbrechnung, Stromzaehler, Wohnung } from '../types/immo';
import { daysBetweenInclusive, daysInYear, formatDateDe, formatEur, todayIso } from './format';

export interface GeneratedPdfResult {
  base64: string;
  dataUrl: string;
  fileName: string;
}

function finalizeJsPdf(doc: jsPDF, fileName: string): GeneratedPdfResult {
  const dataUrl = doc.output('datauristring');
  const idx = dataUrl.indexOf(',');
  const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return { base64, dataUrl, fileName };
}

/**
 * Erzeugt exakt die versandfertige Mieter-Nebenkostenabrechnung als 1:1-PDF
 * (strikt ohne nicht-umlagefähige Eigentümerkosten & ohne interne Stromzähler).
 */
export function generateNkPdf(
  abrechnung: NkAbrechnung,
  wohnung: Wohnung,
  mieter: Mieter,
  settings: AppSettings
): GeneratedPdfResult {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const nextVersion = (abrechnung.version || 0) + 1;
  const fileName = `NK_${abrechnung.jahr}_${wohnung.wohnung_id}_v${nextVersion}.pdf`;

  const tageJahr = daysInYear(abrechnung.jahr);
  const tageMieter = daysBetweenInclusive(abrechnung.zeitraum_von, abrechnung.zeitraum_bis);
  const faktor = tageJahr > 0 ? Math.min(1, tageMieter / tageJahr) : 1;

  const umlage = abrechnung.positionen.filter((p) => p.umlagefaehig);
  const wasserAnteilig = Math.round(abrechnung.wasser_betrag * faktor * 100) / 100;
  const summePos = umlage.reduce((s, p) => s + p.betrag, 0);
  const gesamtUmlage = Math.round((summePos * faktor + wasserAnteilig) * 100) / 100;
  const saldo = Math.round((abrechnung.vorauszahlungen_gesamt - gesamtUmlage) * 100) / 100;
  const istGuthaben = saldo >= 0;

  let y = 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(settings.vermieterName, 18, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80);
  doc.text(settings.vermieterAdresse, 18, y + 5);
  doc.text(`Datum: ${formatDateDe(todayIso())}`, 192, y, { align: 'right' });
  doc.text(`Objekt: ${wohnung.strasse_hausnr}, Whg ${wohnung.wohnungs_nr}`, 192, y + 5, {
    align: 'right',
  });

  y += 18;
  doc.setTextColor(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(mieter.name, 18, y);
  doc.setFont('helvetica', 'normal');
  doc.text(wohnung.strasse_hausnr, 18, y + 5);
  doc.text(wohnung.plz_ort, 18, y + 10);

  y += 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`Betriebskostenabrechnung ${abrechnung.jahr}`, 18, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(70);
  doc.text(
    `Zeitraum: ${formatDateDe(abrechnung.zeitraum_von)} - ${formatDateDe(
      abrechnung.zeitraum_bis
    )} (${tageMieter}/${tageJahr} Tage) | ${mieter.personen_anzahl} Pers. | ${
      wohnung.wohnflaeche_qm
    } qm`,
    18,
    y
  );

  y += 10;
  doc.setTextColor(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Umlagefähige Betriebskosten (BetrKV)', 18, y);
  doc.text('Jahresbetrag', 150, y, { align: 'right' });
  doc.text('Ihr Anteil', 192, y, { align: 'right' });
  doc.line(18, y + 2, 192, y + 2);
  y += 7;

  doc.setFont('helvetica', 'normal');
  if (abrechnung.wasser_betrag > 0 || abrechnung.wasser_m3 > 0) {
    doc.text(`Kaltwasser & Abwasser (${abrechnung.wasser_m3} m3)`, 18, y);
    doc.text(formatEur(abrechnung.wasser_betrag), 150, y, { align: 'right' });
    doc.text(formatEur(wasserAnteilig), 192, y, { align: 'right' });
    y += 6;
  }

  umlage.forEach((p) => {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    const anteil = Math.round(p.betrag * faktor * 100) / 100;
    doc.text(p.bezeichnung.slice(0, 62), 18, y);
    doc.text(formatEur(p.betrag), 150, y, { align: 'right' });
    doc.text(formatEur(anteil), 192, y, { align: 'right' });
    y += 6;
  });

  y += 4;
  doc.line(18, y, 192, y);
  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.text('Summe umlagefähige Betriebskosten', 18, y);
  doc.text(formatEur(gesamtUmlage), 192, y, { align: 'right' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.text('Abzüglich geleistete Vorauszahlungen', 18, y);
  doc.text(`- ${formatEur(abrechnung.vorauszahlungen_gesamt)}`, 192, y, { align: 'right' });
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(istGuthaben ? 'Ihr Guthaben' : 'Ihre Nachzahlung', 18, y);
  doc.text(formatEur(Math.abs(saldo)), 192, y, { align: 'right' });

  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(60);
  const zahlText = istGuthaben
    ? `Das Guthaben von ${formatEur(Math.abs(saldo))} wird innerhalb von 14 Tagen erstattet bzw. verrechnet.`
    : `Bitte überweisen Sie ${formatEur(Math.abs(saldo))} binnen 30 Tagen an ${settings.vermieterName}, IBAN: ${settings.vermieterIban} (Verwendungszweck: NK ${abrechnung.jahr} Whg ${wohnung.wohnungs_nr}).`;
  const wrapped = doc.splitTextToSize(zahlText, 174);
  doc.text(wrapped, 18, y);
  y += wrapped.length * 5 + 8;
  doc.text('Einwendungen gemäß § 556 Abs. 3 BGB sind bis zum Ablauf des 12. Monats nach Zugang möglich.', 18, y);
  y += 12;
  doc.setTextColor(20);
  doc.text(`Mit freundlichen Grüßen\n${settings.vermieterName}`, 18, y);

  return finalizeJsPdf(doc, fileName);
}

/**
 * 1-Klick-Vorlage: Wohnungsgeberbestätigung nach § 19 BMG
 */
export function downloadWohnungsgeberPdf(wohnung: Wohnung, mieter: Mieter, settings: AppSettings): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Wohnungsgeberbestätigung nach § 19 BMG', 18, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  let y = 40;
  const rows: Array<[string, string]> = [
    ['Wohnungsgeber (Vermieter):', `${settings.vermieterName}, ${settings.vermieterAdresse}`],
    ['Art des Vorgangs:', 'Einzug'],
    ['Einzugsdatum:', formatDateDe(mieter.einzugsdatum)],
    ['Anschrift der Wohnung:', `${wohnung.strasse_hausnr}, ${wohnung.plz_ort}`],
    ['Wohnung / Lage:', `Whg ${wohnung.wohnungs_nr} (${wohnung.lage}, ${wohnung.wohnflaeche_qm} m²)`],
    ['Einziehende Person(en):', `${mieter.name} (${mieter.personen_anzahl} Person(en))`],
  ];

  rows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, 18, y);
    doc.setFont('helvetica', 'normal');
    doc.text(val, 72, y);
    y += 10;
  });

  y += 12;
  doc.text(
    'Hiermit wird bestätigt, dass die oben genannte(n) Person(en) die bezeichnete Wohnung zum angegebenen Datum bezogen hat/haben.',
    18,
    y,
    { maxWidth: 174 }
  );

  y += 30;
  doc.text(`Ort, Datum: ________________________, ${formatDateDe(todayIso())}`, 18, y);
  y += 18;
  doc.line(18, y, 95, y);
  doc.setFontSize(9);
  doc.text(`Unterschrift Wohnungsgeber (${settings.vermieterName})`, 18, y + 5);

  doc.save(`Wohnungsgeberbestaetigung_${wohnung.wohnungs_nr}_${mieter.name.replace(/\s+/g, '_')}.pdf`);
}

/**
 * 1-Klick-Vorlage: Wohnungsübergabeprotokoll inkl. aktueller Zählerstände
 */
export function downloadUebergabePdf(
  wohnung: Wohnung,
  mieter: Mieter | undefined,
  meters: Stromzaehler[],
  settings: AppSettings
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Wohnungsübergabeprotokoll', 18, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Datum: ${formatDateDe(todayIso())}`, 192, 22, { align: 'right' });
  doc.text(`Objekt: ${wohnung.strasse_hausnr}, ${wohnung.plz_ort} · Whg ${wohnung.wohnungs_nr} (${wohnung.lage})`, 18, 34);
  doc.text(`Vermieter: ${settings.vermieterName}`, 18, 41);
  doc.text(`Mieter: ${mieter ? mieter.name : '___________________________'}`, 18, 48);

  let y = 62;
  doc.setFont('helvetica', 'bold');
  doc.text('1. Aktuelle Zählerstände', 18, y);
  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (meters.length === 0) {
    doc.text('Stromzähler Nr.: ___________________   Stand: _______________ kWh', 18, y);
    y += 7;
  } else {
    meters.forEach((m) => {
      const stand =
        m.typ === 'DIGITAL_HT_NT'
          ? `HT (1.8.1): ${m.letzter_stand_ht ?? '___'} kWh | NT (1.8.2): ${m.letzter_stand_nt ?? '___'} kWh`
          : `Stand: ${m.letzter_stand_gesamt ?? '___'} kWh`;
      doc.text(`Zähler ${m.zaehlernummer}: ${stand} (Stand ${formatDateDe(m.ablesedatum)})`, 18, y);
      y += 7;
    });
  }
  doc.text('Wasser / Heizung (Messdienst): ___________________   Bemerkung: _______________', 18, y);

  y += 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. Schlüsselübergabe', 18, y);
  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('[ ] Haustür (___ Stk.)   [ ] Wohnungstür (___ Stk.)   [ ] Briefkasten (___ Stk.)   [ ] Keller (___ Stk.)', 18, y);

  y += 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. Zustand der Räume / Mängel', 18, y);
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  ['Flur / Eingang', 'Wohnzimmer', 'Schlafzimmer', 'Küche', 'Bad / WC', 'Balkon / Keller'].forEach(
    (room) => {
      doc.text(`${room}: ______________________________________________________________`, 18, y);
      y += 9;
    }
  );

  y += 18;
  doc.line(18, y, 88, y);
  doc.line(115, y, 185, y);
  doc.text(`Vermieter (${settings.vermieterName})`, 18, y + 5);
  doc.text(`Mieter (${mieter?.name || ''})`, 115, y + 5);

  doc.save(`Uebergabeprotokoll_Whg_${wohnung.wohnungs_nr}.pdf`);
}

/**
 * 1-Klick-Vorlage: Mietanpassungs-Schreiben (§ 558 BGB)
 */
export function downloadMietanpassungPdf(
  wohnung: Wohnung,
  mieter: Mieter,
  neueKaltmiete: number,
  abDatum: string,
  settings: AppSettings
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(settings.vermieterName, 18, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(settings.vermieterAdresse, 18, 25);
  doc.text(`Datum: ${formatDateDe(todayIso())}`, 192, 20, { align: 'right' });

  doc.setFontSize(10);
  doc.text(`${mieter.name}\n${wohnung.strasse_hausnr}\n${wohnung.plz_ort}`, 18, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Anpassung der Grundmiete – Whg ${wohnung.wohnungs_nr} (${wohnung.lage})`, 18, 66);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const diff = Math.round((neueKaltmiete - mieter.kaltmiete_monat) * 100) / 100;
  const text = `Sehr geehrte(r) ${mieter.name},\n\nhiermit bitten wir gemäß § 558 BGB um Zustimmung zur Anpassung der monatlichen Nettokaltmiete für die Wohnung ${wohnung.strasse_hausnr}, Whg ${wohnung.wohnungs_nr} (${wohnung.wohnflaeche_qm} m²).\n\nBisherige Kaltmiete: ${formatEur(
    mieter.kaltmiete_monat
  )}\nNeue Kaltmiete ab ${formatDateDe(abDatum)}: ${formatEur(neueKaltmiete)} (${
    diff >= 0 ? '+' : ''
  }${formatEur(diff)})\nNebenkostenvorauszahlung (unverändert): ${formatEur(
    mieter.nk_vorauszahlung_monat
  )}\nNeue Gesamtmiete: ${formatEur(
    neueKaltmiete + mieter.nk_vorauszahlung_monat
  )}\n\nBitte senden Sie uns Ihre schriftliche Zustimmung bis zum Ablauf des übernächsten Monats zurück.\n\nMit freundlichen Grüßen\n${settings.vermieterName}`;

  const lines = doc.splitTextToSize(text, 174);
  doc.text(lines, 18, 78);
  doc.save(`Mietanpassung_Whg_${wohnung.wohnungs_nr}_${mieter.name.replace(/\s+/g, '_')}.pdf`);
}
