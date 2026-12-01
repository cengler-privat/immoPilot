/**
 * ImmoPilot – Google Apps Script Backend (Google Sheets + Google Drive)
 * =====================================================================
 * Keine externe Datenbank (kein Supabase). Dieses Skript verbindet die
 * ImmoPilot PWA (https://cengler-privat.github.io/immoPilot/) direkt mit:
 *  1. Deinem Google Sheet (automatische Anlage aller 9 Tabellenblätter)
 *  2. Deinem Google Drive Archiv (/ImmoPilot_Archiv/HAUS/... & /WHG-xxx/...)
 *
 * EINRICHTUNG:
 *  1. Neues Google Sheet erstellen -> Erweiterungen -> Apps Script öffnen
 *  2. Diesen gesamten Code einfügen und speichern
 *  3. Oben rechts: Bereitstellen -> Neue Bereitstellung -> Web-App
 *     - Ausführen als: "Ich"
 *     - Zugriff: "Jeder" (für direkten App-Zugriff ohne CORS-Redirect-Probleme)
 *  4. Web-App-URL kopieren und in ImmoPilot unter "Einstellungen" eintragen
 */

const ARCHIVE_ROOT_FOLDER = 'ImmoPilot_Archiv';
// SICHERHEIT: Trage hier ein eigenes geheimes Passwort/Token ein (z.B. 20+ Zeichen)
// und hinterlege exakt dasselbe Secret in ImmoPilot unter "Einstellungen -> Sync-Secret".
// Solange leer (''), sind Zugriffe ohne Secret erlaubt (Abwärtskompatibilität).
const API_SECRET = '';
const GMAIL_LABEL_CSW = 'csw';
const GMAIL_LABEL_AHORNWEG = 'ahornweg';
const GMAIL_LABEL_ARCHIVED = 'ImmoPilot/Archiviert';

const SCHEMA = {
  Eigentuemer: [
    'eigentuemer_id',
    'kuerzel',
    'name',
    'email',
    'telefon',
    'mobile',
    'adresse',
    'iban',
  ],
  Wohnungen: [
    'wohnung_id',
    'objekt_typ',
    'eigentuemer',
    'strasse_hausnr',
    'plz_ort',
    'wohnungs_nr',
    'lage',
    'wohnflaeche_qm',
    'baujahr',
    'me_anteil',
    'grundsteuer_jahr',
    'breitbandkabel_jahr',
    'kaufpreis_inkl_nk',
    'eigenkapital',
    'titelbild_url',
    'icon_badge',
  ],
  Mieter: [
    'mieter_id',
    'wohnung_id',
    'name',
    'telefon',
    'email',
    'personen_anzahl',
    'einzugsdatum',
    'auszugsdatum',
    'kaltmiete_monat',
    'nk_vorauszahlung_monat',
    'nk_vorauszahlung_alt_monat',
    'nk_vorauszahlung_ab',
    'aenderungen_json',
  ],
  Kontakte: [
    'kontakt_id',
    'name',
    'kategorie',
    'telefon',
    'email',
    'kunden_nr',
    'wohnung_id',
  ],
  Aktivitaeten: [
    'aktivitaet_id',
    'datum',
    'kontakt_id',
    'mieter_id',
    'wohnung_id',
    'betreff',
    'status',
    'dokument_id',
    'notiz',
  ],
  Dokumente: [
    'dokument_id',
    'zeitstempel',
    'dateiname',
    'typ',
    'wohnung_id',
    'mieter_id',
    'kontakt_id',
    'betrag',
    'belegdatum',
    'drive_url',
    'mime_type',
    'zusammenfassung',
    'quelle',
  ],
  Stromzaehler: [
    'zaehler_id',
    'wohnung_id',
    'zaehlernummer',
    'typ',
    'status',
    'ausbaudatum',
    'ersetzt_durch',
    'pin',
    'gps_lat',
    'gps_lng',
    'gps_adresse',
    'letzter_stand_ht',
    'letzter_stand_nt',
    'letzter_stand_gesamt',
    'ablesedatum',
    'dokument_id',
    'referenz_bild_url',
    'referenz_wert',
    'historie_json',
  ],
  NK_Abrechnungen: [
    'nk_id',
    'jahr',
    'wohnung_id',
    'mieter_id',
    'zeitraum_von',
    'zeitraum_bis',
    'wasser_m3',
    'wasser_betrag',
    'vorauszahlungen_gesamt',
    'vorjahr_umlagefaehig_gesamt',
    'status',
    'version',
    'archiviert_pdf_url',
    'dokument_id',
    'erstellt_am',
    'positionen_json',
  ],
  Steuer_Belege: [
    'beleg_id',
    'steuerjahr',
    'eigentuemer',
    'wohnung_id',
    'kategorie',
    'bezeichnung',
    'datum',
    'betrag',
    'abzugsfaehig',
    'dokument_id',
    'notiz',
  ],
  Eigenheim_Zaehler: [
    'id',
    'kategorie',
    'bezeichnung',
    'zaehlernummer',
    'einheit',
    'aktueller_stand',
    'aktueller_nebenwert',
    'nebenwert_label',
    'kapazitaet_liter',
    'skala_max_cm',
    'reserve_bodensatz_liter',
    'pv_kwp',
    'ablesedatum',
    'historie_json',
    'betankungen_json',
    'kalibrierpunkte_json',
  ],
  Eigenheim_Steuer: [
    'beleg_id',
    'steuerjahr',
    'datum',
    'kategorie',
    'bezeichnung',
    'anbieter',
    'gesamt_betrag',
    'lohnanteil_betrag',
    'material_betrag',
    'ueberwiesen',
    'dokument_id',
    'notiz',
  ],
  Email_Posteingang: [
    'mail_id',
    'thread_id',
    'kanal',
    'datum',
    'absender',
    'betreff',
    'text_auszug',
    'anhaenge_json',
    'status',
    'wohnung_id',
    'ki_zusammenfassung',
  ],
  KI_Regeln: [
    'regel_id',
    'regel_text',
    'aktiv',
    'erstellt_am',
  ],
  Fristen: [
    'frist_id',
    'titel',
    'faellig_am',
    'wohnung_id',
    'kategorie',
    'erledigt',
    'notiz',
  ],
  KI_Protokoll: [
    'protokoll_id',
    'zeitstempel',
    'quelle',
    'aktion',
    'zusammenfassung',
    'vorher_snapshot',
    'nachher_snapshot',
    'rueckgaengig_gemacht',
  ],
};

function verifySecret_(provided) {
  if (!API_SECRET) return true;
  return String(provided || '') === String(API_SECRET);
}

function getMetaUrls_(ss) {
  let driveFolderUrl = '';
  try {
    const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), ARCHIVE_ROOT_FOLDER);
    driveFolderUrl = rootFolder.getUrl();
  } catch (e) {
    driveFolderUrl = '';
  }
  return {
    spreadsheetUrl: ss.getUrl(),
    driveFolderUrl: driveFolderUrl,
  };
}

function doGet(e) {
  try {
    if (!verifySecret_(e && e.parameter && e.parameter.secret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized (401): Ungültiges Sync-Secret.' });
    }
    const action = (e && e.parameter && e.parameter.action) || 'readAll';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSchema_(ss);
    const meta = getMetaUrls_(ss);

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        app: 'ImmoPilot',
        sheets: Object.keys(SCHEMA),
        spreadsheetUrl: meta.spreadsheetUrl,
        driveFolderUrl: meta.driveFolderUrl,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'readAll') {
      const data = readAllSheets_(ss);
      return jsonResponse_({
        ok: true,
        data: data,
        spreadsheetUrl: meta.spreadsheetUrl,
        driveFolderUrl: meta.driveFolderUrl,
        timestamp: new Date().toISOString(),
      });
    }

    return jsonResponse_({ ok: false, error: 'Unbekannte GET-Aktion: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);
    if (!verifySecret_(body.secret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized (401): Ungültiges Sync-Secret.' });
    }
    const action = body.action || 'syncAll';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSchema_(ss);
    const meta = getMetaUrls_(ss);

    if (action === 'syncAll') {
      const result = writeAllSheets_(ss, body.data || {});
      return jsonResponse_({
        ok: true,
        counts: result,
        spreadsheetUrl: meta.spreadsheetUrl,
        driveFolderUrl: meta.driveFolderUrl,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'uploadFile') {
      const uploaded = uploadFileToDrive_(body);
      return jsonResponse_({
        ok: true,
        file: uploaded,
        spreadsheetUrl: meta.spreadsheetUrl,
        driveFolderUrl: meta.driveFolderUrl,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'readAll') {
      const data = readAllSheets_(ss);
      return jsonResponse_({
        ok: true,
        data: data,
        spreadsheetUrl: meta.spreadsheetUrl,
        driveFolderUrl: meta.driveFolderUrl,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'syncEmails') {
      const result = syncGmailInbox_(ss);
      return jsonResponse_({
        ok: true,
        importedCount: result.importedCount,
        emails: result.emails,
        timestamp: new Date().toISOString(),
      });
    }

    return jsonResponse_({ ok: false, error: 'Unbekannte POST-Aktion: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * Legt automatisch alle 9 Tabellenblätter inkl. formatierter Kopfzeilen an.
 */
function ensureSchema_(ss) {
  const sheetNames = Object.keys(SCHEMA);
  sheetNames.forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    const headers = SCHEMA[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#0E121B')
        .setFontColor('#FACC15')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else {
      // Fehlende neue Spalten am Ende automatisch ergänzen (Upgrade-sicher)
      const currentCols = Math.max(1, sheet.getLastColumn());
      const existingHeaders = sheet.getRange(1, 1, 1, currentCols).getValues()[0].map(String);
      if (existingHeaders.length < headers.length) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      }
    }
  });
}

function readAllSheets_(ss) {
  const result = {};
  Object.keys(SCHEMA).forEach(function (sheetName) {
    const sheet = ss.getSheetByName(sheetName);
    const headers = SCHEMA[sheetName];
    if (!sheet || sheet.getLastRow() <= 1) {
      result[sheetName] = [];
      return;
    }
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
    result[sheetName] = values
      .filter(function (row) {
        return row.some(function (cell) {
          return cell !== '' && cell !== null && cell !== undefined;
        });
      })
      .map(function (row) {
        const obj = {};
        headers.forEach(function (h, idx) {
          let val = row[idx];
          if (val instanceof Date) {
            val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
          }
          obj[h] = val;
        });
        return obj;
      });
  });
  return result;
}

function writeAllSheets_(ss, data) {
  const counts = {};
  Object.keys(SCHEMA).forEach(function (sheetName) {
    if (!Array.isArray(data[sheetName])) return;
    const sheet = ss.getSheetByName(sheetName);
    const headers = SCHEMA[sheetName];
    const rows = data[sheetName];

    // Bestehende Datenzeilen leeren, Kopfzeile behalten
    if (sheet.getLastRow() > 1) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
    }

    if (rows.length > 0) {
      const matrix = rows.map(function (item) {
        return headers.map(function (h) {
          const val = item[h];
          if (val === undefined || val === null) return '';
          if (typeof val === 'object') return JSON.stringify(val);
          return val;
        });
      });
      sheet.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
    }
    counts[sheetName] = rows.length;
  });
  return counts;
}

/**
 * Speichert hochgeladene Dateien standardisiert in Google Drive:
 * /ImmoPilot_Archiv/<HAUS|WHG-xxx>/<Belegtyp>/<YYYY-MM-DD>_<TYP>_<OBJEKT>_<Dateiname>
 */
function uploadFileToDrive_(payload) {
  const base64Data = payload.base64Data;
  if (!base64Data) {
    throw new Error('Keine Datei-Daten (base64Data) übergeben.');
  }

  const mimeType = payload.mimeType || 'application/octet-stream';
  const wohnungId = sanitizeSegment_(payload.wohnungId || 'HAUS');
  const docType = sanitizeSegment_(payload.docType || 'SONSTIGES');
  const datePrefix = (payload.belegdatum || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const originalName = (payload.originalName || 'beleg').replace(/[^a-zA-Z0-9äöüÄÖÜß._-]/g, '_');

  const standardizedName = datePrefix + '_' + docType + '_' + wohnungId + '_' + originalName;

  const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), ARCHIVE_ROOT_FOLDER);
  const objectFolder = getOrCreateFolder_(rootFolder, wohnungId);
  const typeFolder = getOrCreateFolder_(objectFolder, docType);

  const bytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(bytes, mimeType, standardizedName);
  const file = typeFolder.createFile(blob);

  return {
    fileId: file.getId(),
    fileName: file.getName(),
    driveUrl: file.getUrl(),
    folderPath: '/' + ARCHIVE_ROOT_FOLDER + '/' + wohnungId + '/' + docType + '/',
  };
}

function getOrCreateFolder_(parent, name) {
  const iter = parent.getFoldersByName(name);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parent.createFolder(name);
}

function sanitizeSegment_(str) {
  return String(str || 'HAUS')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * Kann direkt als zeitgesteuerter Trigger in Apps Script eingerichtet werden
 * (z.B. alle 15 Minuten) ODER manuell über den "Mails abrufen"-Button in ImmoPilot.
 * Liest neue Mails mit Label "csw" (Mietwohnungen) und "ahornweg" (Eigenheim),
 * archiviert Anhänge in Google Drive und setzt das gemeinsame Label "ImmoPilot/Archiviert".
 */
function syncGmailInboxTrigger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchema_(ss);
  return syncGmailInbox_(ss);
}

function syncGmailInbox_(ss) {
  const sheet = ss.getSheetByName('Email_Posteingang');
  const headers = SCHEMA.Email_Posteingang;

  // Bereits bekannte mail_ids ermitteln (Duplikatschutz)
  const existingIds = {};
  if (sheet.getLastRow() > 1) {
    const idCol = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    idCol.forEach(function (r) {
      if (r[0]) existingIds[String(r[0])] = true;
    });
  }

  let archivedLabel = GmailApp.getUserLabelByName(GMAIL_LABEL_ARCHIVED);
  if (!archivedLabel) {
    archivedLabel = GmailApp.createLabel(GMAIL_LABEL_ARCHIVED);
  }

  const channels = [
    { label: GMAIL_LABEL_CSW, kanal: 'CSW', defaultObjekt: 'HAUS' },
    { label: GMAIL_LABEL_AHORNWEG, kanal: 'AHORNWEG', defaultObjekt: 'EIGENHEIM' },
  ];

  const imported = [];
  const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), ARCHIVE_ROOT_FOLDER);

  channels.forEach(function (ch) {
    const query = 'label:' + ch.label + ' -label:' + GMAIL_LABEL_ARCHIVED;
    const threads = GmailApp.search(query, 0, 20);

    threads.forEach(function (thread) {
      const messages = thread.getMessages();
      messages.forEach(function (msg) {
        const mailId = msg.getId();
        if (existingIds[mailId]) return;

        const dateStr = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        const from = msg.getFrom() || '';
        const subject = msg.getSubject() || '(Ohne Betreff)';
        const plainBody = (msg.getPlainBody() || '').replace(/\s+/g, ' ').trim().slice(0, 900);

        // Anhänge (PDFs, Bilder, Dokumente > 6 KB) direkt in Google Drive sichern
        const savedAttachments = [];
        const attachments = msg.getAttachments({ includeInlineImages: false, includeAttachments: true });
        if (attachments.length > 0) {
          const objFolder = getOrCreateFolder_(rootFolder, ch.defaultObjekt);
          const mailFolder = getOrCreateFolder_(objFolder, 'MAIL_' + ch.kanal);
          attachments.forEach(function (att) {
            try {
              const bytes = att.getBytes();
              if (bytes.length < 6000) return; // kleine Signatur-Icons überspringen
              const cleanName = (att.getName() || 'anhang').replace(/[^a-zA-Z0-9äöüÄÖÜß._-]/g, '_');
              const driveName = dateStr + '_MAIL_' + ch.kanal + '_' + cleanName;
              const file = mailFolder.createFile(att.copyBlob().setName(driveName));
              savedAttachments.push({
                name: file.getName(),
                mimeType: att.getContentType() || 'application/octet-stream',
                driveUrl: file.getUrl(),
              });
            } catch (e) {
              // einzelnen defekten Anhang überspringen
            }
          });
        }

        const entry = {
          mail_id: mailId,
          thread_id: thread.getId(),
          kanal: ch.kanal,
          datum: dateStr,
          absender: from,
          betreff: subject,
          text_auszug: plainBody,
          anhaenge_json: JSON.stringify(savedAttachments),
          status: 'NEU',
          wohnung_id: ch.defaultObjekt,
          ki_zusammenfassung: '',
        };

        const row = headers.map(function (h) {
          return entry[h] !== undefined ? entry[h] : '';
        });
        sheet.appendRow(row);
        existingIds[mailId] = true;
        imported.push({
          mail_id: mailId,
          thread_id: thread.getId(),
          kanal: ch.kanal,
          datum: dateStr,
          absender: from,
          betreff: subject,
          text_auszug: plainBody,
          anhaenge: savedAttachments,
          status: 'NEU',
          wohnung_id: ch.defaultObjekt,
          ki_zusammenfassung: '',
        });
      });

      // Thread mit gemeinsamem Archiv-Label markieren
      thread.addLabel(archivedLabel);
    });
  });

  return { importedCount: imported.length, emails: imported };
}
