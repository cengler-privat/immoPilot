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

/**
 * Berechnet die geleisteten NK-Vorauszahlungen eines Mieters in einem Jahr
 * inklusive unterjähriger Anpassung (nk_vorauszahlung_alt_monat / nk_vorauszahlung_ab)
 * und zeitanteiliger Monate bei Ein-/Auszug.
 */
export function calcVorauszahlungenFuerJahr(mieter: Mieter, jahr: number): number {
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
    if (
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
 * Berechnet Mieteinnahmen (Kalt + NK) für ein Steuerjahr (Anlage V).
 */
export function calcMieteinnahmenFuerJahr(mieter: Mieter, jahr: number): { kalt: number; nk: number; gesamt: number } {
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
    kalt += mieter.kaltmiete_monat * ratio;
  }
  const nk = calcVorauszahlungenFuerJahr(mieter, jahr);
  const kaltRounded = Math.round(kalt * 100) / 100;
  return {
    kalt: kaltRounded,
    nk,
    gesamt: Math.round((kaltRounded + nk) * 100) / 100,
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
