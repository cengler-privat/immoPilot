import type {
  Aktivitaet,
  Dokument,
  EigenheimSteuerBeleg,
  EigenheimZaehler,
  EmailEingang,
  ImmoDataState,
  KiProtokoll,
  Kontakt,
  Mieter,
  NkAbrechnung,
  SteuerBeleg,
  Stromzaehler,
  Wohnung,
} from '../types/immo';

interface SheetApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  file?: {
    fileId: string;
    fileName: string;
    driveUrl: string;
    folderPath: string;
  };
  error?: string;
  timestamp?: string;
}

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const parsed = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toOptNum(v: unknown): number | undefined {
  if (v === '' || v === null || v === undefined) return undefined;
  const parsed = Number(String(v).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toBool(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').toLowerCase().trim();
  if (s === 'true' || s === '1' || s === 'ja') return true;
  if (s === 'false' || s === '0' || s === 'nein') return false;
  return fallback;
}

function safeJsonParse<T>(v: unknown, fallback: T): T {
  if (typeof v !== 'string' || !v.trim()) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

function serializeStateForSheets(state: ImmoDataState): Record<string, unknown[]> {
  return {
    Wohnungen: state.wohnungen,
    Mieter: state.mieter,
    Kontakte: state.kontakte,
    Aktivitaeten: state.aktivitaeten,
    Dokumente: state.dokumente.map(({ local_blob_id: _omit, ...rest }) => rest),
    Stromzaehler: state.stromzaehler.map(({ historie, ...rest }) => ({
      ...rest,
      historie_json: JSON.stringify(historie ?? []),
    })),
    NK_Abrechnungen: state.nk_abrechnungen.map(({ positionen, ...rest }) => ({
      ...rest,
      positionen_json: JSON.stringify(positionen ?? []),
    })),
    Steuer_Belege: state.steuer_belege,
    Eigenheim_Zaehler: (state.eigenheim_zaehler ?? []).map(({ historie, betankungen, ...rest }) => ({
      ...rest,
      historie_json: JSON.stringify(historie ?? []),
      betankungen_json: JSON.stringify(betankungen ?? []),
    })),
    Eigenheim_Steuer: state.eigenheim_steuer ?? [],
    Email_Posteingang: (state.email_posteingang ?? []).map(({ anhaenge, ...rest }) => ({
      ...rest,
      anhaenge_json: JSON.stringify(anhaenge ?? []),
    })),
    KI_Protokoll: state.ki_protokoll.slice(0, 150),
  };
}

function deserializeSheetsToState(raw: Record<string, Array<Record<string, unknown>>>): ImmoDataState {
  const wohnungen: Wohnung[] = (raw.Wohnungen ?? []).map((r) => ({
    wohnung_id: String(r.wohnung_id ?? ''),
    eigentuemer: String(r.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
    strasse_hausnr: String(r.strasse_hausnr ?? ''),
    plz_ort: String(r.plz_ort ?? ''),
    wohnungs_nr: String(r.wohnungs_nr ?? ''),
    lage: String(r.lage ?? ''),
    wohnflaeche_qm: toNum(r.wohnflaeche_qm),
    baujahr: toNum(r.baujahr, 1990),
    me_anteil: toNum(r.me_anteil),
    grundsteuer_jahr: toNum(r.grundsteuer_jahr),
    breitbandkabel_jahr: toNum(r.breitbandkabel_jahr),
  }));

  const mieter: Mieter[] = (raw.Mieter ?? []).map((r) => ({
    mieter_id: String(r.mieter_id ?? ''),
    wohnung_id: String(r.wohnung_id ?? ''),
    name: String(r.name ?? ''),
    telefon: String(r.telefon ?? ''),
    email: String(r.email ?? ''),
    personen_anzahl: toNum(r.personen_anzahl, 1),
    einzugsdatum: String(r.einzugsdatum ?? ''),
    auszugsdatum: r.auszugsdatum ? String(r.auszugsdatum) : undefined,
    kaltmiete_monat: toNum(r.kaltmiete_monat),
    nk_vorauszahlung_monat: toNum(r.nk_vorauszahlung_monat),
    nk_vorauszahlung_alt_monat: toOptNum(r.nk_vorauszahlung_alt_monat),
    nk_vorauszahlung_ab: r.nk_vorauszahlung_ab ? String(r.nk_vorauszahlung_ab) : undefined,
  }));

  const kontakte: Kontakt[] = (raw.Kontakte ?? []).map((r) => ({
    kontakt_id: String(r.kontakt_id ?? ''),
    name: String(r.name ?? ''),
    kategorie: (String(r.kategorie || 'SONSTIGE') as Kontakt['kategorie']),
    telefon: String(r.telefon ?? ''),
    email: String(r.email ?? ''),
    kunden_nr: String(r.kunden_nr ?? ''),
    wohnung_id: String(r.wohnung_id || 'HAUS'),
  }));

  const aktivitaeten: Aktivitaet[] = (raw.Aktivitaeten ?? []).map((r) => ({
    aktivitaet_id: String(r.aktivitaet_id ?? ''),
    datum: String(r.datum ?? ''),
    kontakt_id: r.kontakt_id ? String(r.kontakt_id) : undefined,
    wohnung_id: String(r.wohnung_id || 'HAUS'),
    betreff: String(r.betreff ?? ''),
    status: String(r.status) === 'ERLEDIGT' ? 'ERLEDIGT' : 'OFFEN',
    dokument_id: r.dokument_id ? String(r.dokument_id) : undefined,
    notiz: r.notiz ? String(r.notiz) : undefined,
  }));

  const dokumente: Dokument[] = (raw.Dokumente ?? []).map((r) => ({
    dokument_id: String(r.dokument_id ?? ''),
    zeitstempel: String(r.zeitstempel ?? ''),
    dateiname: String(r.dateiname ?? ''),
    typ: (String(r.typ || 'SONSTIGES') as Dokument['typ']),
    wohnung_id: String(r.wohnung_id || 'HAUS'),
    mieter_id: r.mieter_id ? String(r.mieter_id) : undefined,
    kontakt_id: r.kontakt_id ? String(r.kontakt_id) : undefined,
    betrag: toOptNum(r.betrag),
    belegdatum: r.belegdatum ? String(r.belegdatum) : undefined,
    drive_url: r.drive_url ? String(r.drive_url) : undefined,
    mime_type: String(r.mime_type || 'application/octet-stream'),
    zusammenfassung: String(r.zusammenfassung ?? ''),
    quelle: (String(r.quelle || 'DATEI') as Dokument['quelle']),
  }));

  const stromzaehler: Stromzaehler[] = (raw.Stromzaehler ?? []).map((r) => ({
    zaehler_id: String(r.zaehler_id ?? ''),
    wohnung_id: String(r.wohnung_id || 'HAUS'),
    zaehlernummer: String(r.zaehlernummer ?? ''),
    typ: String(r.typ) === 'DREHSTROM_ANALOG' ? 'DREHSTROM_ANALOG' : 'DIGITAL_HT_NT',
    status: String(r.status) === 'AUSGEBAUT' ? 'AUSGEBAUT' : 'AKTIV',
    ausbaudatum: r.ausbaudatum ? String(r.ausbaudatum) : undefined,
    ersetzt_durch: r.ersetzt_durch ? String(r.ersetzt_durch) : undefined,
    pin: r.pin ? String(r.pin) : undefined,
    gps_lat: toOptNum(r.gps_lat),
    gps_lng: toOptNum(r.gps_lng),
    gps_adresse: r.gps_adresse ? String(r.gps_adresse) : undefined,
    letzter_stand_ht: toOptNum(r.letzter_stand_ht),
    letzter_stand_nt: toOptNum(r.letzter_stand_nt),
    letzter_stand_gesamt: toOptNum(r.letzter_stand_gesamt),
    ablesedatum: r.ablesedatum ? String(r.ablesedatum) : undefined,
    dokument_id: r.dokument_id ? String(r.dokument_id) : undefined,
    historie: safeJsonParse(r.historie_json, []),
  }));

  const nk_abrechnungen: NkAbrechnung[] = (raw.NK_Abrechnungen ?? []).map((r) => ({
    nk_id: String(r.nk_id ?? ''),
    jahr: toNum(r.jahr, new Date().getFullYear() - 1),
    wohnung_id: String(r.wohnung_id ?? ''),
    mieter_id: String(r.mieter_id ?? ''),
    zeitraum_von: String(r.zeitraum_von ?? ''),
    zeitraum_bis: String(r.zeitraum_bis ?? ''),
    wasser_m3: toNum(r.wasser_m3),
    wasser_betrag: toNum(r.wasser_betrag),
    vorauszahlungen_gesamt: toNum(r.vorauszahlungen_gesamt),
    vorjahr_umlagefaehig_gesamt: toOptNum(r.vorjahr_umlagefaehig_gesamt),
    status: (String(r.status || 'ENTWURF') as NkAbrechnung['status']),
    dokument_id: r.dokument_id ? String(r.dokument_id) : undefined,
    erstellt_am: String(r.erstellt_am ?? ''),
    positionen: safeJsonParse(r.positionen_json, []),
  }));

  const steuer_belege: SteuerBeleg[] = (raw.Steuer_Belege ?? []).map((r) => ({
    beleg_id: String(r.beleg_id ?? ''),
    steuerjahr: toNum(r.steuerjahr, new Date().getFullYear()),
    eigentuemer: String(r.eigentuemer) === 'MUTTER' ? 'MUTTER' : 'ICH',
    wohnung_id: String(r.wohnung_id || 'HAUS'),
    kategorie: String(r.kategorie ?? 'Sonstiges'),
    bezeichnung: String(r.bezeichnung ?? ''),
    datum: String(r.datum ?? ''),
    betrag: toNum(r.betrag),
    abzugsfaehig: toBool(r.abzugsfaehig, true),
    dokument_id: r.dokument_id ? String(r.dokument_id) : undefined,
    notiz: r.notiz ? String(r.notiz) : undefined,
  }));

  const eigenheim_zaehler: EigenheimZaehler[] = (raw.Eigenheim_Zaehler ?? []).map((r) => ({
    id: String(r.id ?? ''),
    kategorie: (String(r.kategorie || 'STROM') as EigenheimZaehler['kategorie']),
    bezeichnung: String(r.bezeichnung ?? ''),
    zaehlernummer: r.zaehlernummer ? String(r.zaehlernummer) : undefined,
    einheit: (String(r.einheit || 'kWh') as EigenheimZaehler['einheit']),
    aktueller_stand: toNum(r.aktueller_stand),
    aktueller_nebenwert: toOptNum(r.aktueller_nebenwert),
    nebenwert_label: r.nebenwert_label ? String(r.nebenwert_label) : undefined,
    kapazitaet_liter: toOptNum(r.kapazitaet_liter),
    pv_kwp: toOptNum(r.pv_kwp),
    ablesedatum: r.ablesedatum ? String(r.ablesedatum) : undefined,
    historie: safeJsonParse(r.historie_json, []),
    betankungen: safeJsonParse(r.betankungen_json, []),
  }));

  const eigenheim_steuer: EigenheimSteuerBeleg[] = (raw.Eigenheim_Steuer ?? []).map((r) => ({
    beleg_id: String(r.beleg_id ?? ''),
    steuerjahr: toNum(r.steuerjahr, new Date().getFullYear()),
    datum: String(r.datum ?? ''),
    kategorie: (String(r.kategorie || 'HANDWERKER_35A') as EigenheimSteuerBeleg['kategorie']),
    bezeichnung: String(r.bezeichnung ?? ''),
    anbieter: r.anbieter ? String(r.anbieter) : undefined,
    gesamt_betrag: toNum(r.gesamt_betrag),
    lohnanteil_betrag: toNum(r.lohnanteil_betrag),
    material_betrag: toNum(r.material_betrag),
    ueberwiesen: toBool(r.ueberwiesen, true),
    dokument_id: r.dokument_id ? String(r.dokument_id) : undefined,
    notiz: r.notiz ? String(r.notiz) : undefined,
  }));

  const email_posteingang: EmailEingang[] = (raw.Email_Posteingang ?? []).map((r) => ({
    mail_id: String(r.mail_id ?? ''),
    thread_id: r.thread_id ? String(r.thread_id) : undefined,
    kanal: String(r.kanal) === 'AHORNWEG' ? 'AHORNWEG' : 'CSW',
    datum: String(r.datum ?? ''),
    absender: String(r.absender ?? ''),
    betreff: String(r.betreff ?? ''),
    text_auszug: String(r.text_auszug ?? ''),
    anhaenge: safeJsonParse(r.anhaenge_json, []),
    status:
      String(r.status) === 'UEBERNOMMEN'
        ? 'UEBERNOMMEN'
        : String(r.status) === 'IGNORIERT'
        ? 'IGNORIERT'
        : 'NEU',
    wohnung_id: String(r.wohnung_id || (String(r.kanal) === 'AHORNWEG' ? 'EIGENHEIM' : 'HAUS')),
    ki_zusammenfassung: r.ki_zusammenfassung ? String(r.ki_zusammenfassung) : undefined,
  }));

  const ki_protokoll: KiProtokoll[] = (raw.KI_Protokoll ?? []).map((r) => ({
    protokoll_id: String(r.protokoll_id ?? ''),
    zeitstempel: String(r.zeitstempel ?? ''),
    quelle: (String(r.quelle || 'MANUELL') as KiProtokoll['quelle']),
    aktion: String(r.aktion ?? ''),
    zusammenfassung: String(r.zusammenfassung ?? ''),
    vorher_snapshot: String(r.vorher_snapshot ?? '{}'),
    nachher_snapshot: String(r.nachher_snapshot ?? '{}'),
    rueckgaengig_gemacht: toBool(r.rueckgaengig_gemacht, false),
  }));

  return {
    wohnungen,
    mieter,
    kontakte,
    aktivitaeten,
    dokumente,
    stromzaehler,
    nk_abrechnungen,
    steuer_belege,
    eigenheim_zaehler,
    eigenheim_steuer,
    email_posteingang,
    ki_protokoll,
  };
}

export async function testAppsScriptConnection(
  scriptUrl: string,
  secret = ''
): Promise<{ ok: boolean; message: string }> {
  if (!scriptUrl.trim()) {
    return { ok: false, message: 'Keine Google Apps Script URL hinterlegt.' };
  }
  try {
    const sep = scriptUrl.includes('?') ? '&' : '?';
    const secretParam = secret.trim() ? `&secret=${encodeURIComponent(secret.trim())}` : '';
    const res = await fetch(`${scriptUrl.trim()}${sep}action=ping${secretParam}`, { method: 'GET' });
    const json = (await res.json()) as SheetApiResponse;
    if (json.ok) {
      return { ok: true, message: 'Verbunden – alle Tabellenblätter bereit.' };
    }
    return { ok: false, message: json.error || 'Unerwartete Antwort vom Script.' };
  } catch (err) {
    return { ok: false, message: `Verbindungsfehler: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function fetchAllFromSheets(scriptUrl: string, secret = ''): Promise<ImmoDataState | null> {
  if (!scriptUrl.trim()) return null;
  const sep = scriptUrl.includes('?') ? '&' : '?';
  const secretParam = secret.trim() ? `&secret=${encodeURIComponent(secret.trim())}` : '';
  const res = await fetch(`${scriptUrl.trim()}${sep}action=readAll${secretParam}`, { method: 'GET' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as SheetApiResponse<Record<string, Array<Record<string, unknown>>>>;
  if (!json.ok || !json.data) {
    throw new Error(json.error || 'Lesefehler beim Google Sheet');
  }
  const parsed = deserializeSheetsToState(json.data);
  const hasAnyRow =
    parsed.wohnungen.length > 0 ||
    parsed.mieter.length > 0 ||
    parsed.dokumente.length > 0 ||
    parsed.kontakte.length > 0 ||
    parsed.eigenheim_zaehler.length > 0;
  return hasAnyRow ? parsed : null;
}

export async function syncAllToSheets(
  scriptUrl: string,
  state: ImmoDataState,
  secret = ''
): Promise<boolean> {
  if (!scriptUrl.trim()) return false;
  // text/plain vermeidet CORS-Preflight-Probleme bei Google Apps Script Web-Apps
  const res = await fetch(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'syncAll',
      secret: secret.trim(),
      data: serializeStateForSheets(state),
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as SheetApiResponse;
  if (!json.ok) throw new Error(json.error || 'Sync fehlgeschlagen');
  return true;
}

export interface DriveUploadParams {
  scriptUrl: string;
  secret?: string;
  base64Data: string;
  mimeType: string;
  originalName: string;
  wohnungId: string;
  docType: string;
  belegdatum?: string;
}

export async function uploadFileToDrive(
  params: DriveUploadParams
): Promise<{ driveUrl: string; fileName: string; folderPath: string } | null> {
  if (!params.scriptUrl.trim()) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(params.scriptUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'uploadFile',
        secret: (params.secret || '').trim(),
        base64Data: params.base64Data,
        mimeType: params.mimeType,
        originalName: params.originalName,
        wohnungId: params.wohnungId,
        docType: params.docType,
        belegdatum: params.belegdatum,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Drive-Upload HTTP ${res.status}`);
    const json = (await res.json()) as SheetApiResponse;
    if (!json.ok || !json.file) {
      throw new Error(json.error || 'Drive-Upload fehlgeschlagen');
    }
    return {
      driveUrl: json.file.driveUrl,
      fileName: json.file.fileName,
      folderPath: json.file.folderPath,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function triggerGmailSync(
  scriptUrl: string,
  secret = ''
): Promise<{ importedCount: number; emails: EmailEingang[] }> {
  if (!scriptUrl.trim()) {
    throw new Error('Keine Google Apps Script URL hinterlegt.');
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(scriptUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'syncEmails', secret: secret.trim() }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Gmail-Sync HTTP ${res.status}`);
    const text = await res.text();
    let json: {
      ok: boolean;
      importedCount?: number;
      emails?: EmailEingang[];
      error?: string;
    };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(
        'Apps Script braucht Gmail-Freigabe: Bitte im Apps Script Editor einmal oben „syncGmailInboxTrigger“ ausführen & Berechtigung zulassen.'
      );
    }
    if (!json.ok) {
      throw new Error(json.error || 'Gmail-Abruf fehlgeschlagen');
    }
    return {
      importedCount: json.importedCount ?? 0,
      emails: json.emails ?? [],
    };
  } finally {
    window.clearTimeout(timer);
  }
}
