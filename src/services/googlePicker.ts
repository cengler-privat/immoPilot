import type { UploadedSourceFile } from '../types/immo';

export type GooglePickerMode = 'PHOTOS' | 'DRIVE';

interface GooglePickerConfig {
  clientId: string;
  apiKey: string;
}

declare global {
  interface Window {
    gapi?: {
      load: (lib: string, cb: () => void) => void;
    };
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: { access_token?: string; error?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
      picker?: {
        ViewId: {
          PHOTOS: string;
          DOCS: string;
        };
        Action: {
          PICKED: string;
          CANCEL: string;
        };
        Document: {
          ID: string;
          NAME: string;
          MIME_TYPE: string;
          URL: string;
        };
        PickerBuilder: new () => {
          addView: (view: unknown) => unknown;
          setOAuthToken: (token: string) => unknown;
          setDeveloperKey: (key: string) => unknown;
          setLocale: (lang: string) => unknown;
          setOrigin: (origin: string) => unknown;
          setTitle: (title: string) => unknown;
          setCallback: (cb: (data: Record<string, unknown>) => void) => unknown;
          build: () => { setVisible: (v: boolean) => void };
        };
        DocsView: new (viewId: string) => {
          setIncludeFolders: (b: boolean) => unknown;
          setSelectFolderEnabled: (b: boolean) => unknown;
        };
      };
    };
  }
}

const TOKEN_STORAGE_PREFIX = 'immopilot_gp_token_';
const AUTHED_STORAGE_PREFIX = 'immopilot_gp_authed_';

interface CachedTokenEntry {
  token: string;
  expiresAt: number;
}

const cachedTokens: Partial<Record<GooglePickerMode, CachedTokenEntry>> = {};

function readPersistedToken(mode: GooglePickerMode): CachedTokenEntry | undefined {
  if (cachedTokens[mode]) return cachedTokens[mode];
  try {
    const raw = window.localStorage.getItem(`${TOKEN_STORAGE_PREFIX}${mode}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CachedTokenEntry>;
    if (typeof parsed.token === 'string' && typeof parsed.expiresAt === 'number') {
      const entry: CachedTokenEntry = { token: parsed.token, expiresAt: parsed.expiresAt };
      cachedTokens[mode] = entry;
      return entry;
    }
  } catch {
    // ignore storage errors
  }
  return undefined;
}

function writePersistedToken(mode: GooglePickerMode, entry: CachedTokenEntry): void {
  cachedTokens[mode] = entry;
  try {
    window.localStorage.setItem(`${TOKEN_STORAGE_PREFIX}${mode}`, JSON.stringify(entry));
    window.localStorage.setItem(`${AUTHED_STORAGE_PREFIX}${mode}`, '1');
  } catch {
    // ignore storage errors
  }
}

function hasPreviouslyAuthorized(mode: GooglePickerMode): boolean {
  try {
    return window.localStorage.getItem(`${AUTHED_STORAGE_PREFIX}${mode}`) === '1';
  } catch {
    return false;
  }
}

function loadExternalScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Konnte Skript nicht laden: ${src}`));
    document.head.appendChild(script);
  });
}

async function ensureGsiScript(): Promise<void> {
  await loadExternalScript('https://accounts.google.com/gsi/client');
}

async function ensureDrivePickerScripts(): Promise<void> {
  await Promise.all([
    loadExternalScript('https://apis.google.com/js/api.js'),
    loadExternalScript('https://accounts.google.com/gsi/client'),
  ]);
  await new Promise<void>((resolve, reject) => {
    if (!window.gapi) {
      reject(new Error('Google API (gapi) nicht verfügbar.'));
      return;
    }
    window.gapi.load('picker', () => resolve());
  });
}

async function getOAuthToken(clientId: string, mode: GooglePickerMode): Promise<string> {
  const existing = readPersistedToken(mode);
  if (existing && Date.now() < existing.expiresAt) {
    return existing.token;
  }

  const requestWithPrompt = (promptValue: string) =>
    new Promise<string>((resolve, reject) => {
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2) {
        reject(new Error('Google Identity Services nicht geladen.'));
        return;
      }
      const scope =
        mode === 'PHOTOS'
          ? 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly'
          : 'https://www.googleapis.com/auth/drive.readonly';

      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope,
        callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => {
          if (resp.error || !resp.access_token) {
            reject(new Error(resp.error || 'Google Anmeldung abgebrochen.'));
            return;
          }
          const ttlSec = typeof resp.expires_in === 'number' && resp.expires_in > 180 ? resp.expires_in - 120 : 50 * 60;
          writePersistedToken(mode, {
            token: resp.access_token,
            expiresAt: Date.now() + ttlSec * 1000,
          });
          resolve(resp.access_token);
        },
      });
      client.requestAccessToken({ prompt: promptValue });
    });

  // Wenn bereits einmal zugestimmt wurde: erst ohne erneuten Consent-Dialog anfordern!
  const alreadyAuthed = Boolean(existing) || hasPreviouslyAuthorized(mode);
  if (alreadyAuthed) {
    try {
      return await requestWithPrompt('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/consent_required|interaction_required|login_required/i.test(msg)) {
        return requestWithPrompt('consent');
      }
      throw err;
    }
  }
  return requestWithPrompt('consent');
}

function blobToBase64(blob: Blob): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      resolve({
        dataUrl,
        base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

function isValidIsoDate(y: number, m: number, d: number): boolean {
  return y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

/**
 * Ermittelt das Aufnahmedatum (YYYY-MM-DD) zuverlässig aus:
 * 1) EXIF/Google-Photos createTime (ISO-String)
 * 2) Dateinamen-Muster (PXL_20261129_..., IMG_20261129_..., IMG-20261129-WA..., 2026-11-29)
 * 3) file.lastModified (lokaler Upload)
 */
export function extractCaptureDate(
  filename?: string,
  isoTimestamp?: string,
  lastModifiedMs?: number
): string | undefined {
  if (isoTimestamp) {
    const dt = new Date(isoTimestamp);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 2000 && dt.getFullYear() <= 2099) {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  if (filename) {
    const dashMatch = filename.match(/(20\d{2})[-_.](\d{2})[-_.](\d{2})/);
    if (dashMatch) {
      const y = Number(dashMatch[1]);
      const m = Number(dashMatch[2]);
      const d = Number(dashMatch[3]);
      if (isValidIsoDate(y, m, d)) {
        return `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`;
      }
    }
    const compactMatch = filename.match(/(?:^|[^0-9])(20\d{2})(\d{2})(\d{2})(?:[^0-9]|$)/);
    if (compactMatch) {
      const y = Number(compactMatch[1]);
      const m = Number(compactMatch[2]);
      const d = Number(compactMatch[3]);
      if (isValidIsoDate(y, m, d)) {
        return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
      }
    }
  }
  if (typeof lastModifiedMs === 'number' && lastModifiedMs > 0) {
    const dt = new Date(lastModifiedMs);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 2000 && dt.getFullYear() <= 2099) {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function isGooglePickerConfigured(config: GooglePickerConfig): boolean {
  return Boolean(config.clientId.trim() && config.apiKey.trim());
}

/**
 * Moderner Google Photos Picker API Workflow (photospicker.googleapis.com/v1/sessions),
 * da Google das alte Drive-ViewId.PHOTOS (403) eingestellt hat.
 */
async function pickFromGooglePhotosApi(clientId: string): Promise<UploadedSourceFile | null> {
  await ensureGsiScript();
  const accessToken = await getOAuthToken(clientId, 'PHOTOS');

  // 1) Picker-Session anlegen
  const createRes = await fetch('https://photospicker.googleapis.com/v1/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      pickingConfig: { maxItemCount: '1' },
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(
      `Google Photos Picker Fehler (${createRes.status}): ${errText.slice(0, 140) || 'Prüfe ob Google Photos Picker API aktiviert ist.'}`
    );
  }

  const session = (await createRes.json()) as {
    id: string;
    pickerUri: string;
    mediaItemsSet?: boolean;
  };

  // 2) Google Photos Auswahlfenster öffnen (/autoclose schließt es nach Auswahl automatisch)
  const popup = window.open(
    `${session.pickerUri}/autoclose`,
    'immoPilotGooglePhotosPicker',
    'width=980,height=740'
  );

  if (!popup) {
    throw new Error('Popup wurde vom Browser blockiert – bitte Popups für diese Seite erlauben.');
  }

  // 3) Pollen bis Nutzer ein Foto gewählt hat (NICHT auf popup.closed prüfen, da photos.google.com
  //    per Cross-Origin-Opener-Policy popup.closed sofort auf true setzt!)
  let pickedReady = false;
  for (let i = 0; i < 120; i++) {
    await sleep(1500);

    const pollRes = await fetch(
      `https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(session.id)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (pollRes.ok) {
      const pollData = (await pollRes.json()) as { mediaItemsSet?: boolean };
      if (pollData.mediaItemsSet) {
        pickedReady = true;
        break;
      }
    }
  }

  try {
    if (!popup.closed) popup.close();
  } catch {
    // ignore COOP
  }

  if (!pickedReady) {
    return null;
  }

  // 4) Ausgewähltes Foto abrufen
  const listRes = await fetch(
    `https://photospicker.googleapis.com/v1/mediaItems?sessionId=${encodeURIComponent(session.id)}&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!listRes.ok) {
    throw new Error(`Konnte ausgewähltes Foto nicht abrufen (HTTP ${listRes.status}).`);
  }

  const listData = (await listRes.json()) as {
    mediaItems?: Array<{
      id: string;
      createTime?: string;
      mediaFile?: {
        baseUrl: string;
        mimeType?: string;
        filename?: string;
      };
    }>;
  };

  const item = listData.mediaItems?.[0];
  if (!item?.mediaFile?.baseUrl) {
    return null;
  }

  // 5) Bilddaten mit Bearer Token laden (=w1280-h1280: scharf für OCR, aber 3-4x schneller beim Upload)
  const imgRes = await fetch(`${item.mediaFile.baseUrl}=w1280-h1280`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!imgRes.ok) {
    throw new Error(`Foto-Download fehlgeschlagen (HTTP ${imgRes.status}).`);
  }

  const blob = await imgRes.blob();
  const { base64, dataUrl } = await blobToBase64(blob);

  // Session aufräumen (best effort)
  void fetch(`https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(session.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});

  const fileName = item.mediaFile.filename || `google-foto-${Date.now()}.jpg`;
  return {
    name: fileName,
    mimeType: blob.type || item.mediaFile.mimeType || 'image/jpeg',
    base64,
    dataUrl,
    size: blob.size,
    quelle: 'GOOGLE_FOTOS',
    captureDate: extractCaptureDate(fileName, item.createTime),
  };
}

/**
 * Öffnet je nach Modus entweder:
 * - Google Photos Picker API (PHOTOS)
 * - Google Drive Picker (DRIVE)
 * und gibt die ausgewählte Datei direkt als UploadedSourceFile zurück.
 */
export async function pickFileFromGoogle(
  mode: GooglePickerMode,
  config: GooglePickerConfig
): Promise<UploadedSourceFile | null> {
  if (!isGooglePickerConfigured(config)) {
    throw new Error('GOOGLE_PICKER_NOT_CONFIGURED');
  }

  if (mode === 'PHOTOS') {
    return pickFromGooglePhotosApi(config.clientId.trim());
  }

  await ensureDrivePickerScripts();
  const accessToken = await getOAuthToken(config.clientId.trim(), 'DRIVE');

  const pickerApi = window.google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker API konnte nicht initialisiert werden.');
  }

  return new Promise<UploadedSourceFile | null>((resolve, reject) => {
    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS);

    const builder = new pickerApi.PickerBuilder() as unknown as {
      addView: (v: unknown) => typeof builder;
      setOAuthToken: (t: string) => typeof builder;
      setDeveloperKey: (k: string) => typeof builder;
      setLocale: (l: string) => typeof builder;
      setOrigin: (o: string) => typeof builder;
      setTitle: (t: string) => typeof builder;
      setCallback: (cb: (data: Record<string, unknown>) => void) => typeof builder;
      build: () => { setVisible: (b: boolean) => void };
    };

    const picker = builder
      .addView(view)
      .setOAuthToken(accessToken)
      .setDeveloperKey(config.apiKey.trim())
      .setOrigin(window.location.origin)
      .setLocale('de')
      .setTitle('Beleg aus Google Drive wählen')
      .setCallback(async (data) => {
        if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
          return;
        }
        if (data.action !== pickerApi.Action.PICKED) return;

        try {
          const docs = (data.docs as Array<Record<string, string>>) || [];
          const doc = docs[0];
          if (!doc) {
            resolve(null);
            return;
          }
          const fileId = doc[pickerApi.Document.ID] || doc.id;
          const fileName = doc[pickerApi.Document.NAME] || doc.name || 'google-datei';
          const mimeType = doc[pickerApi.Document.MIME_TYPE] || doc.mimeType || 'application/octet-stream';
          const driveUrl = doc[pickerApi.Document.URL] || doc.url;

          let downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
          let finalMime = mimeType;
          let finalName = fileName;

          if (mimeType.startsWith('application/vnd.google-apps.')) {
            downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=application/pdf`;
            finalMime = 'application/pdf';
            if (!finalName.toLowerCase().endsWith('.pdf')) finalName += '.pdf';
          }

          const resp = await fetch(downloadUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });

          if (!resp.ok) {
            throw new Error(`Download fehlgeschlagen (HTTP ${resp.status}). Prüfe API-Scopes für Drive.`);
          }

          const blob = await resp.blob();
          const { base64, dataUrl } = await blobToBase64(blob);

          resolve({
            name: finalName,
            mimeType: blob.type || finalMime,
            base64,
            dataUrl,
            size: blob.size,
            quelle: 'GOOGLE_DRIVE',
            driveUrl,
            captureDate: extractCaptureDate(finalName),
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      })
      .build();

    picker.setVisible(true);
  });
}

export function fileToUploadedSource(
  file: File,
  quelle: UploadedSourceFile['quelle']
): Promise<UploadedSourceFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      const fileName = file.name || `upload-${Date.now()}`;
      resolve({
        name: fileName,
        mimeType: file.type || 'application/octet-stream',
        base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl,
        dataUrl,
        size: file.size,
        quelle,
        captureDate: extractCaptureDate(fileName, undefined, file.lastModified),
      });
    };
    reader.onerror = () => reject(new Error('Lokale Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}
