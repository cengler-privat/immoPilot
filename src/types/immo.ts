export type Eigentuemer = string; // z.B. 'ICH', 'MUTTER' oder beliebige eigentuemer_id

export interface EigentuemerProfil {
  eigentuemer_id: string;
  kuerzel: string; // Kurzname für Badges & Filter (z.B. 'ICH', 'MUTTER')
  name: string;
  email: string;
  telefon: string;
  mobile: string;
  adresse: string;
  iban: string;
}

export type ObjektTyp = 'MIETE' | 'EIGEN' | 'FERIEN';

export type ObjektZuordnung = 'HAUS' | 'EIGENHEIM' | string; // 'HAUS', 'EIGENHEIM' oder konkrete wohnung_id

export interface Wohnung {
  wohnung_id: string;
  objekt_typ?: ObjektTyp; // Default: 'MIETE'
  eigentuemer: Eigentuemer;
  strasse_hausnr: string;
  plz_ort: string;
  wohnungs_nr: string;
  lage: string;
  wohnflaeche_qm: number;
  baujahr: number;
  me_anteil: number; // Miteigentumsanteil z.B. 112.5 (/1000)
  grundsteuer_jahr: number;
  breitbandkabel_jahr: number;
  kaufpreis_inkl_nk?: number; // Für EÜR & Rendite
  eigenkapital?: number;
  titelbild_url?: string;
  titelbild_blob_id?: string;
  icon_badge?: string; // z.B. '🏢', '🏡', '🌴'
}

export type MieterAenderungTyp = 'MIETE' | 'PERSONEN' | 'KONTAKT' | 'SONSTIGES';

export interface MieterAenderung {
  id: string;
  gueltig_ab: string; // YYYY-MM-DD
  typ: MieterAenderungTyp;
  kaltmiete_alt?: number;
  kaltmiete_neu?: number;
  nk_alt?: number;
  nk_neu?: number;
  personen_alt?: number;
  personen_neu?: number;
  kontakt_alt?: string;
  kontakt_neu?: string;
  notiz?: string;
  erstellt_am: string; // ISO
}

export interface Mieter {
  mieter_id: string;
  wohnung_id: string;
  name: string;
  telefon: string;
  email: string;
  personen_anzahl: number;
  einzugsdatum: string; // YYYY-MM-DD
  auszugsdatum?: string; // YYYY-MM-DD (wenn gesetzt -> historisch / Auszug geplant)
  kaltmiete_monat: number;
  nk_vorauszahlung_monat: number;
  nk_vorauszahlung_alt_monat?: number;
  nk_vorauszahlung_ab?: string; // YYYY-MM-DD
  aenderungen?: MieterAenderung[];
}

export type KontaktKategorie =
  | 'HAUSVERWALTUNG'
  | 'HANDWERKER'
  | 'MESSDIENST'
  | 'VERSORGER'
  | 'SONSTIGE';

export interface Kontakt {
  kontakt_id: string;
  name: string;
  kategorie: KontaktKategorie;
  telefon: string;
  email: string;
  kunden_nr: string;
  wohnung_id: ObjektZuordnung;
}

export type AktivitaetStatus = 'OFFEN' | 'ERLEDIGT';

export interface Aktivitaet {
  aktivitaet_id: string;
  datum: string; // YYYY-MM-DD
  kontakt_id?: string;
  mieter_id?: string;
  wohnung_id: ObjektZuordnung;
  betreff: string;
  status: AktivitaetStatus;
  dokument_id?: string;
  notiz?: string;
}

export type DokumentTyp =
  | 'HV_ABRECHNUNG'
  | 'NK_ABRECHNUNG_FINAL'
  | 'MIETVERTRAG'
  | 'HANDWERKER'
  | 'STEUERBELEG'
  | 'STROMZAEHLER'
  | 'WASSERZAEHLER'
  | 'OELSTAND'
  | 'KONTOAUSZUG'
  | 'KORRESPONDENZ'
  | 'SONSTIGES';

export type UploadQuelle = 'KAMERA' | 'DATEI' | 'GOOGLE_FOTOS' | 'GOOGLE_DRIVE';

export interface Dokument {
  dokument_id: string;
  zeitstempel: string; // ISO
  dateiname: string;
  typ: DokumentTyp;
  wohnung_id: ObjektZuordnung;
  mieter_id?: string;
  kontakt_id?: string;
  betrag?: number;
  belegdatum?: string; // YYYY-MM-DD
  drive_url?: string;
  local_blob_id?: string;
  mime_type: string;
  zusammenfassung: string;
  quelle: UploadQuelle;
}

export type StromzaehlerTyp = 'DIGITAL_HT_NT' | 'DREHSTROM_ANALOG' | 'WASSERZAEHLER';

export type ZaehlerFotoKategorie = 'STROM' | 'WASSER' | 'OELTANK';

export interface ZaehlerAblesung {
  datum: string;
  stand_ht?: number;
  stand_nt?: number;
  stand_gesamt?: number;
  dokument_id?: string;
  notiz?: string;
}

export interface Stromzaehler {
  zaehler_id: string;
  wohnung_id: ObjektZuordnung;
  zaehlernummer: string;
  typ: StromzaehlerTyp;
  einheit?: 'kWh' | 'm³'; // Default: 'kWh'
  status?: 'AKTIV' | 'AUSGEBAUT';
  ausbaudatum?: string;
  ersetzt_durch?: string;
  pin?: string;
  gps_lat?: number;
  gps_lng?: number;
  gps_adresse?: string;
  letzter_stand_ht?: number; // OBIS 1.8.1
  letzter_stand_nt?: number; // OBIS 1.8.2
  letzter_stand_gesamt?: number; // Drehstrom Analog
  ablesedatum?: string;
  dokument_id?: string;
  referenz_bild_url?: string;
  referenz_bild_blob_id?: string;
  referenz_wert?: string;
  historie: ZaehlerAblesung[];
}

export interface KalibrierPunkt {
  id: string;
  datum: string;
  skala_cm: number;
  liter: number;
  notiz?: string;
}

export type EigenheimZaehlerKategorie = 'STROM' | 'PV' | 'WASSER' | 'OELTANK';

export interface EigenheimAblesung {
  datum: string;
  wert: number; // kWh, m³ oder Liter
  wert_neben?: number; // z.B. OBIS 2.8.0 Einspeisung oder NT
  notiz?: string;
  dokument_id?: string;
}

export interface OelBetankung {
  id: string;
  datum: string;
  liter: number;
  preis_pro_liter: number;
  gesamt_betrag: number;
  lieferant: string;
  fuellstand_nachher_liter?: number;
  dokument_id?: string;
}

export interface EigenheimZaehler {
  id: string;
  kategorie: EigenheimZaehlerKategorie;
  bezeichnung: string;
  zaehlernummer?: string;
  einheit: 'kWh' | 'm³' | 'L';
  aktueller_stand: number;
  aktueller_nebenwert?: number; // z.B. PV Einspeisung 2.8.0 (kWh)
  nebenwert_label?: string;
  kapazitaet_liter?: number; // z.B. 7000 L Öltank
  skala_max_cm?: number; // z.B. 170 (0–170 mechanische Skala)
  reserve_bodensatz_liter?: number; // z.B. 350 L nicht nutzbarer Bodensatz
  aktueller_skala_cm?: number;
  pv_kwp?: number; // z.B. 18.6 kWp
  ablesedatum?: string;
  historie: EigenheimAblesung[];
  betankungen?: OelBetankung[];
  kalibrierpunkte?: KalibrierPunkt[];
}

export type EigenheimSteuerKategorie =
  | 'HANDWERKER_35A' // § 35a Abs. 3 EStG (20% Lohn, max 1.200 €/Jahr)
  | 'HAUSHALTSNAH_35A' // § 35a Abs. 2 EStG (20%, max 4.000 €/Jahr)
  | 'PV_ANLAGE' // PV 18,6 kWp (§ 3 Nr. 72 EStG)
  | 'SONSTIGES_EIGENHEIM';

export interface EigenheimSteuerBeleg {
  beleg_id: string;
  steuerjahr: number;
  datum: string;
  kategorie: EigenheimSteuerKategorie;
  bezeichnung: string;
  anbieter?: string;
  gesamt_betrag: number;
  lohnanteil_betrag: number; // Maßgeblich für § 35a EStG!
  material_betrag: number;
  ueberwiesen: boolean; // Voraussetzung für § 35a (keine Barzahlung)
  dokument_id?: string;
  notiz?: string;
}

export interface NkPosition {
  id: string;
  bezeichnung: string;
  betrag: number;
  umlagefaehig: boolean;
  betrkv_kategorie?: string;
  vorjahr_betrag?: number;
}

export interface NkAbrechnung {
  nk_id: string;
  jahr: number;
  wohnung_id: string;
  mieter_id: string;
  zeitraum_von: string; // YYYY-MM-DD
  zeitraum_bis: string; // YYYY-MM-DD
  wasser_m3: number;
  wasser_betrag: number;
  wasser_vorjahr_betrag?: number;
  positionen: NkPosition[];
  vorauszahlungen_gesamt: number;
  vorjahr_umlagefaehig_gesamt?: number;
  status: 'ENTWURF' | 'VERSENDET' | 'BEGLICHEN' | 'ARCHIVIERT';
  version?: number;
  archiviert_pdf_url?: string;
  dokument_id?: string;
  erstellt_am: string;
}

export interface SteuerBeleg {
  beleg_id: string;
  steuerjahr: number;
  eigentuemer: Eigentuemer;
  wohnung_id: ObjektZuordnung;
  kategorie: string;
  bezeichnung: string;
  datum: string; // YYYY-MM-DD
  betrag: number;
  abzugsfaehig: boolean;
  dokument_id?: string;
  notiz?: string;
}

export type ProtokollQuelle = 'KI_BEFEHL' | 'KI_UPLOAD' | 'MANUELL' | 'UNDO';

export interface KiProtokoll {
  protokoll_id: string;
  zeitstempel: string;
  quelle: ProtokollQuelle;
  aktion: string;
  zusammenfassung: string;
  vorher_snapshot: string; // JSON-encoded DataSnapshot
  nachher_snapshot: string; // JSON-encoded DataSnapshot
  rueckgaengig_gemacht: boolean;
}

export type EmailKanal = 'CSW' | 'AHORNWEG';

export interface EmailAnhang {
  name: string;
  mimeType: string;
  driveUrl: string;
}

export interface EmailEingang {
  mail_id: string;
  thread_id?: string;
  kanal: EmailKanal;
  datum: string; // YYYY-MM-DD
  absender: string;
  betreff: string;
  text_auszug: string;
  anhaenge: EmailAnhang[];
  status: 'NEU' | 'UEBERNOMMEN' | 'IGNORIERT';
  wohnung_id: ObjektZuordnung;
  ki_zusammenfassung?: string;
}

export interface KiRegel {
  regel_id: string;
  regel_text: string;
  aktiv: boolean;
  erstellt_am: string;
}

export type FristKategorie = 'WARTUNG' | 'EICHFRIST' | 'NK_FRIST' | 'RAUCHMELDER' | 'SONSTIGES';

export interface Frist {
  frist_id: string;
  titel: string;
  faellig_am: string; // YYYY-MM-DD
  wohnung_id: ObjektZuordnung;
  kategorie: FristKategorie;
  erledigt: boolean;
  notiz?: string;
}

export interface BankBuchung {
  id: string;
  datum: string;
  gegenpartei: string;
  verwendungszweck: string;
  betrag: number; // positiv = Eingang (Miete), negativ = Ausgang (Hausgeld/Handwerker)
  typ: 'MIETEINGANG' | 'HAUSGELD' | 'HANDWERKER' | 'SONSTIGES';
  wohnung_id?: ObjektZuordnung;
  mieter_id?: string;
  soll_betrag?: number;
  status: 'MATCH' | 'ABWEICHUNG' | 'OFFEN';
}

export interface BankAbgleichResult {
  dateiname: string;
  zeitraum?: string;
  buchungen: BankBuchung[];
}

export interface ImmoDataState {
  eigentuemer: EigentuemerProfil[];
  wohnungen: Wohnung[];
  mieter: Mieter[];
  kontakte: Kontakt[];
  aktivitaeten: Aktivitaet[];
  dokumente: Dokument[];
  stromzaehler: Stromzaehler[];
  nk_abrechnungen: NkAbrechnung[];
  steuer_belege: SteuerBeleg[];
  eigenheim_zaehler: EigenheimZaehler[];
  eigenheim_steuer: EigenheimSteuerBeleg[];
  email_posteingang: EmailEingang[];
  ki_regeln: KiRegel[];
  fristen: Frist[];
  ki_protokoll: KiProtokoll[];
}

export interface AppSettings {
  workerUrl: string;
  workerAccessToken: string;
  useWorkerProxyForSheets: boolean;
  showDebugLogButton: boolean;
  geminiApiKey: string;
  googleAppsScriptUrl: string;
  googleSyncSecret: string;
  googleClientId: string;
  googlePickerApiKey: string;
  spreadsheetUrl: string;
  driveFolderUrl: string;
  vermieterName: string;
  vermieterAdresse: string;
  vermieterIban: string;
}

export interface UploadedSourceFile {
  name: string;
  mimeType: string;
  base64: string; // pure base64 without data: prefix
  dataUrl: string; // data:<mime>;base64,...
  size: number;
  quelle: UploadQuelle;
  driveUrl?: string;
  captureDate?: string; // YYYY-MM-DD (EXIF / Google Photos createTime / Dateiname / lastModified)
}

export interface DocumentAnalysisResult {
  typ: DokumentTyp;
  confidence: number; // 0..1
  needsConfirmation: boolean;
  reason?: string;
  titel: string;
  zusammenfassung: string;
  belegdatum: string;
  betrag?: number;
  wohnung_id?: ObjektZuordnung;
  mieter_id?: string;
  kontakt_id?: string;
  kontakt_name_vorschlag?: string;
  abzugsfaehig?: boolean;
  steuer_kategorie?: string;
  // Optional extrahierte Zählerdaten (Strom, Wasser, Ölstand)
  zaehler_daten?: {
    kategorie?: ZaehlerFotoKategorie;
    zaehlernummer?: string;
    typ?: StromzaehlerTyp;
    einheit?: 'kWh' | 'm³' | 'L';
    stand_ht?: number;
    stand_nt?: number;
    stand_gesamt?: number;
    skala_wert?: number; // 0..170 bei mechanischer Ölstand-Anzeige (7.000 L Tank)
  };
  // Optional extrahierte HV-NK-Positionen
  nk_daten?: {
    jahr?: number;
    wasser_m3?: number;
    wasser_betrag?: number;
    positionen?: Array<{
      bezeichnung: string;
      betrag: number;
      umlagefaehig: boolean;
      betrkv_kategorie?: string;
    }>;
  };
}

export interface KiIntentResult {
  understood: boolean;
  action:
    | 'UPDATE_NK_VORAUSZAHLUNG'
    | 'ADD_MIETER'
    | 'ADD_WOHNUNG'
    | 'ADD_AKTIVITAET'
    | 'ADD_STEUERBELEG'
    | 'ADD_KONTAKT'
    | 'UPDATE_ZAEHLER'
    | 'UNKNOWN';
  summary: string;
  payload: Record<string, unknown>;
}
