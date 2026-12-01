import type { EigentuemerProfil, Mieter, Wohnung } from '../types/immo';

export function getEigentuemerLabel(
  eigentuemerId: string,
  list?: EigentuemerProfil[]
): string {
  const found = (list || []).find(
    (e) => e.eigentuemer_id === eigentuemerId || e.kuerzel === eigentuemerId
  );
  return found?.kuerzel || found?.name || eigentuemerId;
}

export function formatEur(value: number | undefined | null): string {
  const num = Number.isFinite(value) ? Number(value) : 0;
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDateDe(isoDate?: string): string {
  if (!isoDate) return '–';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatDateTimeDe(iso?: string): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${ts}${rand}`;
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function isMieterAktiv(mieter: Mieter, refDateIso = todayIso()): boolean {
  if (!mieter.auszugsdatum) return true;
  return mieter.auszugsdatum >= refDateIso;
}

export function getWohnungLabel(wohnungId: string, wohnungen: Wohnung[]): string {
  if (wohnungId === 'HAUS') return 'Gesamthaus (HAUS)';
  if (wohnungId === 'EIGENHEIM') return 'Eigenheim (Privat)';
  const w = wohnungen.find((x) => x.wohnung_id === wohnungId);
  if (!w) return wohnungId;
  return `Whg ${w.wohnungs_nr} · ${w.lage}`;
}

/**
 * Berechnet die genaue Anzahl Tage (inklusiv) zwischen zwei ISO-Daten.
 */
export function daysBetweenInclusive(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

/**
 * Ermittelt den gültigen Mietzeitraum innerhalb eines Abrechnungsjahres.
 */
export function getZeitraumInJahr(mieter: Mieter, jahr: number): { von: string; bis: string; tage: number; anteil: number } {
  const yearStart = `${jahr}-01-01`;
  const yearEnd = `${jahr}-12-31`;
  const von = mieter.einzugsdatum && mieter.einzugsdatum > yearStart ? mieter.einzugsdatum : yearStart;
  const bis = mieter.auszugsdatum && mieter.auszugsdatum < yearEnd ? mieter.auszugsdatum : yearEnd;

  if (von > yearEnd || bis < yearStart || von > bis) {
    return { von: yearStart, bis: yearEnd, tage: 0, anteil: 0 };
  }
  const tage = daysBetweenInclusive(von, bis);
  const total = daysInYear(jahr);
  return { von, bis, tage, anteil: tage / total };
}

function resolveHistoricNumber(
  currentValue: number,
  changes: Array<{ gueltig_ab: string; alt?: number; neu?: number }>,
  atDateIso: string
): number {
  const relevant = changes
    .filter((c) => c.gueltig_ab && (c.alt !== undefined || c.neu !== undefined))
    .sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab));
  if (relevant.length === 0) return currentValue;
  if (atDateIso < relevant[0].gueltig_ab) {
    return relevant[0].alt ?? currentValue;
  }
  let val = relevant[0].neu ?? currentValue;
  for (const c of relevant) {
    if (c.gueltig_ab <= atDateIso && c.neu !== undefined) {
      val = c.neu;
    }
  }
  return val;
}

/**
 * Berechnet die geleisteten NK-Vorauszahlungen eines Mieters in einem Jahr
 * inklusive beliebig vieler unterjähriger Anpassungen (aenderungen[] + Legacy-Felder)
 * und zeitanteiliger Monate bei Ein-/Auszug.
 */
export function calcVorauszahlungenFuerJahr(mieter: Mieter, jahr: number): number {
  const nkChanges = (mieter.aenderungen || [])
    .filter((a) => a.nk_alt !== undefined || a.nk_neu !== undefined)
    .map((a) => ({ gueltig_ab: a.gueltig_ab, alt: a.nk_alt, neu: a.nk_neu }));

  let sum = 0;
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const monthStart = `${jahr}-${mm}-01`;
    const lastDay = new Date(Date.UTC(jahr, m, 0)).getUTCDate();
    const monthEnd = `${jahr}-${mm}-${String(lastDay).padStart(2, '0')}`;

    const effStart = mieter.einzugsdatum > monthStart ? mieter.einzugsdatum : monthStart;
    const effEnd = mieter.auszugsdatum && mieter.auszugsdatum < monthEnd ? mieter.auszugsdatum : monthEnd;
    if (effStart > monthEnd || effEnd < monthStart || effStart > effEnd) continue;

    const activeDays = daysBetweenInclusive(effStart, effEnd);
    const ratio = activeDays / lastDay;

    let monthlyRate = mieter.nk_vorauszahlung_monat;
    if (nkChanges.length > 0) {
      monthlyRate = resolveHistoricNumber(mieter.nk_vorauszahlung_monat, nkChanges, monthStart);
    } else if (
      mieter.nk_vorauszahlung_ab &&
      mieter.nk_vorauszahlung_alt_monat !== undefined &&
      monthStart < mieter.nk_vorauszahlung_ab
    ) {
      monthlyRate = mieter.nk_vorauszahlung_alt_monat;
    }
    sum += monthlyRate * ratio;
  }
  return Math.round(sum * 100) / 100;
}

/**
 * Berechnet Mieteinnahmen (Kalt + NK) für ein Steuerjahr (Anlage V)
 * inklusive unterjähriger Kaltmieten-Anpassungen aus aenderungen[].
 */
export function calcMieteinnahmenFuerJahr(mieter: Mieter, jahr: number): { kalt: number; nk: number; gesamt: number } {
  const kaltChanges = (mieter.aenderungen || [])
    .filter((a) => a.kaltmiete_alt !== undefined || a.kaltmiete_neu !== undefined)
    .map((a) => ({ gueltig_ab: a.gueltig_ab, alt: a.kaltmiete_alt, neu: a.kaltmiete_neu }));

  let kalt = 0;
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const monthStart = `${jahr}-${mm}-01`;
    const lastDay = new Date(Date.UTC(jahr, m, 0)).getUTCDate();
    const monthEnd = `${jahr}-${mm}-${String(lastDay).padStart(2, '0')}`;

    const effStart = mieter.einzugsdatum > monthStart ? mieter.einzugsdatum : monthStart;
    const effEnd = mieter.auszugsdatum && mieter.auszugsdatum < monthEnd ? mieter.auszugsdatum : monthEnd;
    if (effStart > monthEnd || effEnd < monthStart || effStart > effEnd) continue;

    const ratio = daysBetweenInclusive(effStart, effEnd) / lastDay;
    const monthlyKalt = resolveHistoricNumber(mieter.kaltmiete_monat, kaltChanges, monthStart);
    kalt += monthlyKalt * ratio;
  }
  const nk = calcVorauszahlungenFuerJahr(mieter, jahr);
  const kaltRounded = Math.round(kalt * 100) / 100;
  return {
    kalt: kaltRounded,
    nk,
    gesamt: Math.round((kaltRounded + nk) * 100) / 100,
  };
}

/**
 * Ermittelt für die NK-Abrechnung (z.B. Müll nach Personenzahl),
 * ob sich die Personenzahl im Abrechnungsjahr geändert hat und liefert den zeitanteiligen Durchschnitt.
 */
export function getPersonenInfoFuerJahr(
  mieter: Mieter,
  jahr: number
): { hasChange: boolean; avgPersonen: number; summary: string } {
  const persChanges = (mieter.aenderungen || [])
    .filter((a) => a.personen_alt !== undefined || a.personen_neu !== undefined)
    .map((a) => ({ gueltig_ab: a.gueltig_ab, alt: a.personen_alt, neu: a.personen_neu }));

  if (persChanges.length === 0) {
    return {
      hasChange: false,
      avgPersonen: mieter.personen_anzahl,
      summary: `${mieter.personen_anzahl} Pers.`,
    };
  }

  let weightedSum = 0;
  let totalMonths = 0;
  const distinct = new Set<number>();
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const monthStart = `${jahr}-${mm}-01`;
    const lastDay = new Date(Date.UTC(jahr, m, 0)).getUTCDate();
    const monthEnd = `${jahr}-${mm}-${String(lastDay).padStart(2, '0')}`;
    const effStart = mieter.einzugsdatum > monthStart ? mieter.einzugsdatum : monthStart;
    const effEnd = mieter.auszugsdatum && mieter.auszugsdatum < monthEnd ? mieter.auszugsdatum : monthEnd;
    if (effStart > monthEnd || effEnd < monthStart || effStart > effEnd) continue;
    const ratio = daysBetweenInclusive(effStart, effEnd) / lastDay;
    const p = resolveHistoricNumber(mieter.personen_anzahl, persChanges, monthStart);
    distinct.add(p);
    weightedSum += p * ratio;
    totalMonths += ratio;
  }

  const avg = totalMonths > 0 ? Math.round((weightedSum / totalMonths) * 100) / 100 : mieter.personen_anzahl;
  const yearChanges = persChanges.filter((c) => c.gueltig_ab.startsWith(`${jahr}-`));
  const hasChange = distinct.size > 1 || yearChanges.length > 0;
  const details = yearChanges
    .map((c) => `ab ${formatDateDe(c.gueltig_ab)}: ${c.alt ?? '?'} → ${c.neu ?? '?'} Pers.`)
    .join(' · ');

  return {
    hasChange,
    avgPersonen: avg,
    summary: hasChange
      ? `Personenzahl geändert (${details || 'unterjährig'}) · Ø ${avg.toLocaleString('de-DE')} Pers. (Müll-Verteilung prüfen)`
      : `${avg} Pers.`,
  };
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean>>): void {
  const escapeCell = (v: string | number | boolean) => {
    const str = String(v ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };
  const lines = [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
