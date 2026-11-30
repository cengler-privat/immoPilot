import type {
  AppSettings,
  BankAbgleichResult,
  DocumentAnalysisResult,
  DokumentTyp,
  EmailEingang,
  ImmoDataState,
  KiIntentResult,
  UploadedSourceFile,
} from '../types/immo';
import {
  addAiLog,
  type AiLogAction,
  type AiLogStatus,
  type WorkerDebugInfo,
} from '../utils/aiLogger';
import { formatEur, todayIso } from '../utils/format';

interface GeminiCallMeta {
  aktion: AiLogAction;
  requestSummary: string;
  contextCounts?: { wohnungen: number; mieter: number; regeln: number };
}

interface GeminiCallResult {
  text: string;
  endpoint: 'WORKER' | 'DIREKT';
  durationMs: number;
  _debug: WorkerDebugInfo;
}

class GeminiTraceError extends Error {
  endpoint: 'WORKER' | 'DIREKT';
  durationMs: number;
  _debug?: WorkerDebugInfo;
  constructor(
    message: string,
    endpoint: 'WORKER' | 'DIREKT',
    durationMs: number,
    debug?: WorkerDebugInfo
  ) {
    super(message);
    this.endpoint = endpoint;
    this.durationMs = durationMs;
    this._debug = debug;
  }
}

function getContextCounts(state: ImmoDataState) {
  return {
    wohnungen: state.wohnungen.length,
    mieter: state.mieter.length,
    regeln: (state.ki_regeln || []).filter((r) => r.aktiv).length,
  };
}

export type AiClientConfig = Pick<AppSettings, 'workerUrl' | 'workerAccessToken' | 'geminiApiKey'>;

function hasAiBackend(cfg: AiClientConfig | string): boolean {
  if (typeof cfg === 'string') return Boolean(cfg.trim());
  return Boolean(cfg.workerUrl?.trim() || cfg.geminiApiKey?.trim());
}

function normalizeAiConfig(cfg: AiClientConfig | string): AiClientConfig {
  if (typeof cfg === 'string') {
    return { workerUrl: '', workerAccessToken: '', geminiApiKey: cfg };
  }
  return cfg;
}

function formatActiveKiRegeln(state: ImmoDataState): string {
  const active = (state.ki_regeln || []).filter((r) => r.aktiv && r.regel_text.trim());
  if (active.length === 0) return '';
  return `\n\nAKTIVE NUTZER-REGELN (KI_Regeln – strikt beachten!):\n${active
    .map((r, i) => `${i + 1}. ${r.regel_text}`)
    .join('\n')}`;
}

let cachedModels: string[] | null = null;
let lastWorkingModel: string | null = null;

async function discoverAvailableModels(apiKey: string): Promise<string[]> {
  if (cachedModels && cachedModels.length > 0) {
    return lastWorkingModel
      ? [lastWorkingModel, ...cachedModels.filter((m) => m !== lastWorkingModel)]
      : cachedModels;
  }
  try {
    const controller = new AbortController();
    const t = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`,
      { signal: controller.signal }
    );
    window.clearTimeout(t);
    if (!res.ok) {
      return ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];
    }
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const allGemini = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          !/omni|live|tts|image|audio|embedding|aqa|veo|imagen|robotics|computer-use|gemma|thinking|exp/i.test(
            m.name
          )
      )
      .map((m) => m.name!.replace(/^models\//, ''))
      .filter((n) => /^gemini-\d+(\.\d+)?-(flash|pro)/i.test(n));

    const versionOf = (name: string): number => {
      const m = name.match(/^gemini-(\d+(?:\.\d+)?)/i);
      return m ? parseFloat(m[1]) : 0;
    };
    const sortByVersion = (a: string, b: string) => {
      const diff = versionOf(b) - versionOf(a);
      if (diff !== 0) return diff;
      // Stabile Releases vor Preview-Varianten
      const aPrev = /preview/i.test(a) ? 1 : 0;
      const bPrev = /preview/i.test(b) ? 1 : 0;
      return aPrev - bPrev;
    };

    // Nur echte numerische Standard-Modelle: Flash -> Flash-Lite -> Pro (max. 1)
    const flash = allGemini
      .filter((n) => /flash/i.test(n) && !/lite/i.test(n))
      .sort(sortByVersion);
    const lite = allGemini
      .filter((n) => /flash.*lite/i.test(n))
      .sort(sortByVersion);
    const pro = allGemini
      .filter((n) => /pro/i.test(n) && !/flash/i.test(n))
      .sort(sortByVersion)
      .slice(0, 1);

    const merged = Array.from(new Set([...flash, ...lite, ...pro]));
    if (merged.length > 0) {
      cachedModels = merged;
      return merged;
    }
    return ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];
  } catch {
    return ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];
  }
}

async function callGeminiWithModel(
  apiKey: string,
  model: string,
  parts: Array<Record<string, unknown>>,
  jsonMode: boolean,
  includeThinkingConfig = true,
  timeoutMs = 15000
): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey.trim()
  )}`;

  const thinkingConfig = includeThinkingConfig
    ? /gemini-2\.5/i.test(model)
      ? { thinkingBudget: 0 }
      : { thinkingLevel: 'minimal' }
    : undefined;

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: jsonMode ? 0.1 : 0.35,
      maxOutputTokens: 1536,
      ...(thinkingConfig ? { thinkingConfig } : {}),
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(`Timeout (${Math.round(timeoutMs / 1000)}s)`), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function callGemini(
  aiConfigOrKey: AiClientConfig | string,
  parts: Array<Record<string, unknown>>,
  jsonMode = false,
  meta?: GeminiCallMeta
): Promise<GeminiCallResult> {
  const cfg = normalizeAiConfig(aiConfigOrKey);
  const startedAt = Date.now();
  const fallbackTraceId = `cli_${startedAt}_${Math.random().toString(36).slice(2, 6)}`;

  // 1) Bevorzugt über Cloudflare Worker Proxy (/api/analyze), falls Worker-URL gesetzt
  if (cfg.workerUrl?.trim()) {
    const base = cfg.workerUrl.trim().replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort('Worker Timeout (45s)'), 45000);
    try {
      const token = cfg.workerAccessToken?.trim();
      const res = await fetch(`${base}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token
            ? {
                'X-Access-Token': token,
                Authorization: `Bearer ${token}`,
              }
            : {}),
        },
        body: JSON.stringify({
          parts,
          jsonMode,
          contextCounts: meta?.contextCounts,
        }),
        signal: controller.signal,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        text?: string;
        error?: string;
        model?: string;
        _debug?: WorkerDebugInfo;
      };
      const durationMs = Date.now() - startedAt;
      const debugInfo: WorkerDebugInfo = json._debug || {
        traceId: fallbackTraceId,
        durationMs,
        model: json.model || 'worker',
        hasAttachment: parts.some((p) => 'inline_data' in p),
        contextCounts: meta?.contextCounts,
        geminiStatus: res.status,
        rawPreview: (json.text || json.error || '').slice(0, 500),
      };
      if (!res.ok || !json.ok || !json.text) {
        throw new GeminiTraceError(
          json.error || `Worker HTTP ${res.status}`,
          'WORKER',
          durationMs,
          debugInfo
        );
      }
      return { text: json.text, endpoint: 'WORKER', durationMs, _debug: debugInfo };
    } catch (err) {
      if (err instanceof GeminiTraceError) throw err;
      const durationMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : String(err);
      throw new GeminiTraceError(msg, 'WORKER', durationMs, {
        traceId: fallbackTraceId,
        durationMs,
        model: 'worker',
        hasAttachment: parts.some((p) => 'inline_data' in p),
        contextCounts: meta?.contextCounts,
        geminiStatus: 0,
        rawPreview: msg.slice(0, 500),
      });
    } finally {
      window.clearTimeout(timer);
    }
  }

  // 2) Fallback: Direkter Gemini API Aufruf (lokaler Testmodus)
  const apiKey = cfg.geminiApiKey;
  const hasMedia = parts.some((p) => 'inline_data' in p);
  const timeoutMs = hasMedia ? 20000 : 12000;
  const models = await discoverAvailableModels(apiKey);
  const tried: string[] = [];
  let lastError = 'Kein verfügbares Gemini-Modell gefunden.';
  let lastStatus = 0;
  let lastModel = models[0] || 'unknown';
  let lastRaw = '';

  for (const model of models.slice(0, 3)) {
    tried.push(model);
    lastModel = model;
    try {
      let res = await callGeminiWithModel(apiKey, model, parts, jsonMode, true, timeoutMs);

      if (res.status === 400) {
        res = await callGeminiWithModel(apiKey, model, parts, jsonMode, false, timeoutMs);
      }
      lastStatus = res.status;

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          lastWorkingModel = model;
          const durationMs = Date.now() - startedAt;
          return {
            text,
            endpoint: 'DIREKT',
            durationMs,
            _debug: {
              traceId: fallbackTraceId,
              durationMs,
              model,
              hasAttachment: hasMedia,
              contextCounts: meta?.contextCounts,
              geminiStatus: res.status,
              rawPreview: text.slice(0, 500),
            },
          };
        }
        lastError = `Leere Antwort von ${model}.`;
        continue;
      }

      const errText = await res.text().catch(() => '');
      lastRaw = errText.slice(0, 500);
      lastError = `${model} (HTTP ${res.status}): ${errText.slice(0, 120)}`;

      if (res.status === 404 || res.status === 429 || res.status === 503) {
        continue;
      }
      break;
    } catch (err) {
      lastError = `${model}: ${err instanceof Error ? err.message : String(err)}`;
      lastRaw = lastError.slice(0, 500);
      continue;
    }
  }

  const durationMs = Date.now() - startedAt;
  const finalErr = `${lastError} [Getestet: ${tried.join(', ')}]`;
  throw new GeminiTraceError(finalErr, 'DIREKT', durationMs, {
    traceId: fallbackTraceId,
    durationMs,
    model: lastModel,
    hasAttachment: hasMedia,
    contextCounts: meta?.contextCounts,
    geminiStatus: lastStatus,
    rawPreview: lastRaw || finalErr.slice(0, 500),
  });
}

function logCallError(
  err: unknown,
  meta: GeminiCallMeta,
  cfg: AiClientConfig
): void {
  const endpoint: 'WORKER' | 'DIREKT' = cfg.workerUrl?.trim() ? 'WORKER' : 'DIREKT';
  if (err instanceof GeminiTraceError) {
    addAiLog({
      traceId: err._debug?.traceId || `err_${Date.now()}`,
      aktion: meta.aktion,
      endpoint: err.endpoint,
      requestSummary: meta.requestSummary,
      status: 'ERROR',
      durationMs: err.durationMs,
      errorMessage: err.message,
      _debug: err._debug,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  addAiLog({
    traceId: `err_${Date.now()}`,
    aktion: meta.aktion,
    endpoint,
    requestSummary: meta.requestSummary,
    status: 'ERROR',
    durationMs: 0,
    errorMessage: msg,
  });
}

function cleanJsonResponse(text: string): string {
  return text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function buildCompactContext(state: ImmoDataState): string {
  return JSON.stringify({
    heute: todayIso(),
    wohnungen: state.wohnungen.map((w) => ({
      wohnung_id: w.wohnung_id,
      wohnungs_nr: w.wohnungs_nr,
      lage: w.lage,
      adresse: `${w.strasse_hausnr}, ${w.plz_ort}`,
      eigentuemer: w.eigentuemer,
      qm: w.wohnflaeche_qm,
    })),
    mieter: state.mieter.map((m) => ({
      mieter_id: m.mieter_id,
      wohnung_id: m.wohnung_id,
      name: m.name,
      kaltmiete: m.kaltmiete_monat,
      nk: m.nk_vorauszahlung_monat,
      einzug: m.einzugsdatum,
      auszug: m.auszugsdatum || null,
    })),
    kontakte: state.kontakte.map((k) => ({
      kontakt_id: k.kontakt_id,
      name: k.name,
      kategorie: k.kategorie,
      wohnung_id: k.wohnung_id,
    })),
    stromzaehler: state.stromzaehler.map((z) => ({
      zaehler_id: z.zaehler_id,
      zaehlernummer: z.zaehlernummer,
      wohnung_id: z.wohnung_id,
      typ: z.typ,
    })),
  });
}

function parseGermanDateToIso(raw: string): string {
  const m = raw.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (!m) return todayIso();
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function matchWohnungId(text: string, state: ImmoDataState): string | undefined {
  const lower = text.toLowerCase();
  if (/\b(haus|gesamthaus|allgemein|dach|treppenhaus)\b/.test(lower)) {
    const explicitWhg = lower.match(/whg\.?\s*0*(\d+)|wohnung\s*0*(\d+)/);
    if (!explicitWhg) return 'HAUS';
  }
  for (const w of state.wohnungen) {
    const num = w.wohnungs_nr.replace(/^0+/, '');
    if (
      lower.includes(w.wohnung_id.toLowerCase()) ||
      lower.includes(`whg ${w.wohnungs_nr.toLowerCase()}`) ||
      lower.includes(`whg ${num}`) ||
      lower.includes(`wohnung ${w.wohnungs_nr.toLowerCase()}`) ||
      lower.includes(`wohnung ${num}`)
    ) {
      return w.wohnung_id;
    }
  }
  return undefined;
}

/**
 * Lokaler Offline-/Fallback-Parser für natürliche deutsche Anweisungen,
 * damit die App auch ohne Gemini Key (z.B. im Keller oder sofort nach Start) funktioniert.
 */
function parseCommandOfflineFallback(input: string, state: ImmoDataState): KiIntentResult {
  const text = input.trim();
  const lower = text.toLowerCase();

  // 1) NK-Vorauszahlung ändern
  if (/(nk|nebenkosten|vorauszahlung)/.test(lower) && /(ändert|aendert|erhöht|erhoeht|senkt|auf\s+\d+)/.test(lower)) {
    const betragMatch = text.match(/(?:auf|neu)\s*(\d+(?:[.,]\d+)?)\s*€?/i);
    const datumMatch = text.match(/ab\s+(\d{1,2}\.\d{1,2}\.\d{2,4})/i);
    const matchedMieter = state.mieter.find((m) => {
      const tokens = m.name.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
      return tokens.some((tok) => lower.includes(tok));
    });
    if (betragMatch && matchedMieter) {
      const neuerBetrag = Number(betragMatch[1].replace(',', '.'));
      const abDatum = datumMatch ? parseGermanDateToIso(datumMatch[1]) : todayIso();
      return {
        understood: true,
        action: 'UPDATE_NK_VORAUSZAHLUNG',
        summary: `NK-Vorauszahlung für ${matchedMieter.name} ab ${abDatum} auf ${formatEur(neuerBetrag)} angepasst`,
        payload: {
          mieter_id: matchedMieter.mieter_id,
          nk_vorauszahlung_monat: neuerBetrag,
          nk_vorauszahlung_ab: abDatum,
        },
      };
    }
  }

  // 2) Neuer Mieter (auch aus Mails wie "Neuer Mieter: Wohnung 002, Name Newton, ... ab 01.01.2027" oder "namens Müller zum 01.01.2027")
  if (/neue[rn]?\s+mieter/i.test(lower)) {
    const nameMatch =
      text.match(/name(?:ns)?[:\s]+([A-Za-zÄÖÜäöüß.-]+(?:\s+[A-Za-zÄÖÜäöüß.-]+)?)(?:\s+(?:in|ab|zum)\b|,|$)/i) ||
      text.match(/neue[rn]?\s+mieter\s+(?:namens\s+)?([A-Za-zÄÖÜäöüß.-]+(?:\s+[A-Za-zÄÖÜäöüß.-]+)?)(?:\s+(?:in|ab|zum)\b|,|$)/i);
    const wohnungId = matchWohnungId(text, state) || state.wohnungen[0]?.wohnung_id || 'WHG-005';
    const abMatch = text.match(/(?:ab|zum)\s+(\d{1,2}\.\d{1,2}\.\d{2,4})/i);
    const persMatch = text.match(/(\d+)\s*person/i);
    const kaltMatch = text.match(/kaltmiete\s*(\d+(?:[.,]\d+)?)/i);
    const nkMatch = text.match(/(?:nk|nebenkosten)\s*(\d+(?:[.,]\d+)?)/i);
    const emailMatch = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const telMatch = text.match(/(?:\+49|0)\s*\d[\d\s/-]{5,}/);
    const prevTenant = state.mieter.find((m) => m.wohnung_id === wohnungId && !m.auszugsdatum);
    const name = (nameMatch?.[1] || 'Neuer Mieter').trim();
    return {
      understood: true,
      action: 'ADD_MIETER',
      summary: `Neuer Mieter ${name} in ${wohnungId} ab ${abMatch ? abMatch[1] : todayIso()} anlegen`,
      payload: {
        name,
        wohnung_id: wohnungId,
        einzugsdatum: abMatch ? parseGermanDateToIso(abMatch[1]) : todayIso(),
        personen_anzahl: persMatch ? Number(persMatch[1]) : 1,
        kaltmiete_monat: kaltMatch
          ? Number(kaltMatch[1].replace(',', '.'))
          : prevTenant?.kaltmiete_monat ?? 0,
        nk_vorauszahlung_monat: nkMatch
          ? Number(nkMatch[1].replace(',', '.'))
          : prevTenant?.nk_vorauszahlung_monat ?? 0,
        email: emailMatch?.[1] || '',
        telefon: telMatch?.[0]?.trim() || '',
      },
    };
  }

  // 3) Neue Wohnung
  if (/neue\s+wohnung/i.test(lower)) {
    const cleaned = text.replace(/neue\s+wohnung[:\s]*/i, '');
    const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
    const qmMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:qm|m²|m2)/i);
    const eigentuemer = /\bmutter\b/i.test(lower) ? 'MUTTER' : 'ICH';
    const lage = parts[0] || 'EG';
    const strasse = parts[1] && !/qm|m²|mutter|ich/i.test(parts[1]) ? parts[1] : 'Hauptstr. 12';
    const nr = String(state.wohnungen.length + 1).padStart(3, '0');
    return {
      understood: true,
      action: 'ADD_WOHNUNG',
      summary: `Neue Wohnung ${lage} (${strasse}, ${qmMatch ? qmMatch[1] : '60'} m², ${eigentuemer}) angelegt`,
      payload: {
        wohnungs_nr: nr,
        lage,
        strasse_hausnr: strasse,
        plz_ort: state.wohnungen[0]?.plz_ort || '71034 Böblingen',
        wohnflaeche_qm: qmMatch ? Number(qmMatch[1].replace(',', '.')) : 60,
        eigentuemer,
      },
    };
  }

  // 4) Steuerbeleg
  if (/steuerbeleg|werbungskosten|beleg:/i.test(lower)) {
    const betragMatch = text.match(/(\d+(?:[.,]\d+)?)\s*€/);
    const wohnungId = matchWohnungId(text, state) || 'HAUS';
    const bezeichnung = text
      .replace(/steuerbeleg[:\s]*/i, '')
      .replace(/\d+(?:[.,]\d+)?\s*€/g, '')
      .replace(/für\s+whg\.?\s*\d+/gi, '')
      .replace(/\(haus\)/gi, '')
      .trim();
    const matchedWhg = state.wohnungen.find((w) => w.wohnung_id === wohnungId);
    const isRuecklage = /rücklage|ruecklage/i.test(lower);
    return {
      understood: true,
      action: 'ADD_STEUERBELEG',
      summary: `Steuerbeleg „${bezeichnung || 'Ausgabe'}“ (${formatEur(
        betragMatch ? Number(betragMatch[1].replace(',', '.')) : 0
      )}) für ${wohnungId} erfasst`,
      payload: {
        bezeichnung: bezeichnung || 'Steuerbeleg',
        betrag: betragMatch ? Number(betragMatch[1].replace(',', '.')) : 0,
        wohnung_id: wohnungId,
        eigentuemer: /\bmutter\b/i.test(lower) ? 'MUTTER' : matchedWhg?.eigentuemer || 'ICH',
        steuerjahr: new Date().getFullYear(),
        datum: todayIso(),
        kategorie: isRuecklage ? 'Instandhaltungsrücklage' : 'Erhaltungsaufwand / Nebenkosten',
        abzugsfaehig: !isRuecklage,
      },
    };
  }

  // 5) Aktivität / Vorgang
  if (/aktivität|aktivitaet|vorgang|telefoniert|angerufen|mail|geschrieben|termin/i.test(lower)) {
    const wohnungId = matchWohnungId(text, state) || 'HAUS';
    const matchedKontakt = state.kontakte.find((k) =>
      k.name
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.length > 3 && lower.includes(w))
    );
    const betreff = text.replace(/^(aktivität|aktivitaet|vorgang)[:\s]*/i, '').trim();
    return {
      understood: true,
      action: 'ADD_AKTIVITAET',
      summary: `Aktivität „${betreff}“ (${wohnungId}) protokolliert`,
      payload: {
        betreff,
        wohnung_id: wohnungId,
        kontakt_id: matchedKontakt?.kontakt_id,
        datum: todayIso(),
        status: 'OFFEN',
      },
    };
  }

  return {
    understood: false,
    action: 'UNKNOWN',
    summary:
      'Befehl lokal nicht eindeutig erkannt. Hinterlege einen Gemini API Key in den Einstellungen für beliebige Freitext-Befehle oder nutze eines der Muster.',
    payload: {},
  };
}

export async function parseNaturalCommand(
  input: string,
  state: ImmoDataState,
  aiConfig: AiClientConfig | string,
  aktion: 'TEXTBEFEHL' | 'SPRACHBEFEHL' = 'TEXTBEFEHL'
): Promise<KiIntentResult> {
  const cfg = normalizeAiConfig(aiConfig);
  if (!hasAiBackend(cfg)) {
    return parseCommandOfflineFallback(input, state);
  }

  const meta: GeminiCallMeta = {
    aktion,
    requestSummary: input.slice(0, 140),
    contextCounts: getContextCounts(state),
  };

  const prompt = `Du bist der KI-Befehlsinterpreter von ImmoPilot (deutsche Immobilienverwaltung).
Aktueller Datenbestand (JSON):
${buildCompactContext(state)}${formatActiveKiRegeln(state)}

Benutzerbefehl:
"${input}"

Gib EXAKT ein JSON-Objekt mit folgendem Schema zurück:
{
  "understood": true | false,
  "action": "UPDATE_NK_VORAUSZAHLUNG" | "ADD_MIETER" | "ADD_WOHNUNG" | "ADD_AKTIVITAET" | "ADD_STEUERBELEG" | "ADD_KONTAKT" | "UPDATE_ZAEHLER" | "UNKNOWN",
  "summary": "Kurze deutsche Zusammenfassung der Aktion",
  "payload": { ... }
}

Regeln für payload:
- UPDATE_NK_VORAUSZAHLUNG: { mieter_id, nk_vorauszahlung_monat (number), nk_vorauszahlung_ab ("YYYY-MM-DD") }
- ADD_MIETER: { name, wohnung_id, einzugsdatum ("YYYY-MM-DD"), personen_anzahl (number), kaltmiete_monat (number), nk_vorauszahlung_monat (number), telefon?, email? }
- ADD_WOHNUNG: { wohnungs_nr, lage, strasse_hausnr, plz_ort, wohnflaeche_qm (number), eigentuemer ("ICH"|"MUTTER"), baujahr?, grundsteuer_jahr? }
- ADD_AKTIVITAET: { betreff, wohnung_id ("HAUS" oder konkrete wohnung_id), kontakt_id?, datum ("YYYY-MM-DD"), status ("OFFEN"|"ERLEDIGT"), notiz? }
- ADD_STEUERBELEG: { bezeichnung, betrag (number), wohnung_id ("HAUS" oder wohnung_id), eigentuemer ("ICH"|"MUTTER"), steuerjahr (number), datum ("YYYY-MM-DD"), kategorie, abzugsfaehig (boolean - false bei Rücklagen!) }
- ADD_KONTAKT: { name, kategorie ("HAUSVERWALTUNG"|"HANDWERKER"|"MESSDIENST"|"VERSORGER"|"SONSTIGE"), telefon?, email?, kunden_nr?, wohnung_id ("HAUS" oder wohnung_id) }
- UPDATE_ZAEHLER: { zaehler_id?, zaehlernummer?, wohnung_id?, stand_ht?, stand_nt?, stand_gesamt?, ablesedatum }`;

  try {
    const res = await callGemini(cfg, [{ text: prompt }], true, meta);
    const parsed = JSON.parse(cleanJsonResponse(res.text)) as KiIntentResult;
    addAiLog({
      traceId: res._debug.traceId,
      aktion: meta.aktion,
      endpoint: res.endpoint,
      requestSummary: meta.requestSummary,
      status: parsed.understood ? 'SUCCESS' : 'LOW_CONFIDENCE',
      durationMs: res.durationMs,
      parsedResult: parsed,
      _debug: res._debug,
    });
    return parsed;
  } catch (err) {
    logCallError(err, meta, cfg);
    return parseCommandOfflineFallback(input, state);
  }
}

export interface MeterReferenceFewShot {
  base64: string;
  mimeType: string;
  referenceValue?: string;
}

/**
 * Analysiert hochgeladene Belege & Fotos (Kamera, Datei, Google Fotos, Google Drive)
 * via Cloudflare Worker oder Gemini Vision + OCR. Bei Unklarheit wird needsConfirmation = true gesetzt,
 * damit die kompakte Zuordnungs-Karte (Human-in-the-Loop) geöffnet wird.
 */
export async function analyzeUploadedDocument(
  file: UploadedSourceFile,
  state: ImmoDataState,
  aiConfig: AiClientConfig | string,
  hintType?: DokumentTyp,
  meterReference?: MeterReferenceFewShot
): Promise<DocumentAnalysisResult> {
  // Fallback ohne KI-Backend -> Öffnet immer sauber die Zuordnungs-Karte!
  if (!hasAiBackend(aiConfig)) {
    const lowerName = file.name.toLowerCase();
    let guessedType: DokumentTyp = hintType || 'SONSTIGES';
    if (!hintType) {
      if (/(hv|wohngeld|nebenkosten|abrechnung|thermomess)/i.test(lowerName)) guessedType = 'HV_ABRECHNUNG';
      else if (/(mietvertrag|vertrag)/i.test(lowerName)) guessedType = 'MIETVERTRAG';
      else if (/(zähler|zaehler|strom|obis|kwh|wasser|oel|öl|tank|peil)/i.test(lowerName))
        guessedType = 'STROMZAEHLER';
      else if (/(handwerker|rechnung|sanitär|dach|reparatur|schornsteinfeger)/i.test(lowerName))
        guessedType = 'HANDWERKER';
      else if (/(steuer|versicherung|grundsteuer|bescheid)/i.test(lowerName)) guessedType = 'STEUERBELEG';
    }

    const guessedWhg = matchWohnungId(file.name, state);
    const guessedKat = /(oel|öl|tank|peil)/i.test(lowerName)
      ? 'OELTANK'
      : /wasser/i.test(lowerName)
        ? 'WASSER'
        : 'STROM';

    if (!hintType && guessedType === 'STROMZAEHLER') {
      if (guessedKat === 'OELTANK') guessedType = 'OELSTAND';
      else if (guessedKat === 'WASSER') guessedType = 'WASSERZAEHLER';
    }

    return {
      typ: guessedType,
      confidence: 0.45,
      needsConfirmation: true,
      reason: 'Ohne Gemini API Key wird die Zuordnung manuell über die Zuordnungs-Karte bestätigt.',
      titel: file.name.replace(/\.[^.]+$/, ''),
      zusammenfassung: `Hochgeladene Datei (${file.name}) – bitte Belegtyp & Objektzuordnung prüfen.`,
      belegdatum: file.captureDate || todayIso(),
      wohnung_id: guessedKat === 'OELTANK' ? 'EIGENHEIM' : guessedWhg,
      abzugsfaehig: true,
      ...(guessedType === 'STROMZAEHLER' || guessedType === 'WASSERZAEHLER' || guessedType === 'OELSTAND'
        ? {
            zaehler_daten: {
              kategorie: guessedKat,
              typ: guessedKat === 'WASSER' ? 'WASSERZAEHLER' : 'DIGITAL_HT_NT',
              einheit: guessedKat === 'OELTANK' ? 'L' : guessedKat === 'WASSER' ? 'm³' : 'kWh',
            },
          }
        : {}),
    };
  }

  const oelTank = state.eigenheim_zaehler.find((z) => z.kategorie === 'OELTANK');
  const oelCap = oelTank?.kapazitaet_liter || 7000;
  const oelSkalaMax = oelTank?.skala_max_cm || 170;

  const prompt = `Du bist die Dokumenten- & Foto-KI von ImmoPilot (deutsche Immobilienverwaltung & Eigenheim).
Analysiere das beigefügte Dokument/Foto gründlich.
Aktueller Datenbestand:
${buildCompactContext(state)}${formatActiveKiRegeln(state)}
${hintType ? `Hinweis des Nutzers zum vermuteten Typ: ${hintType}` : ''}
${file.captureDate ? `Aufnahmedatum des Fotos (EXIF/Dateiname): ${file.captureDate}` : ''}

WICHTIGE REGELN:
1. Klassifiziere typ in genau einen Wert: "HV_ABRECHNUNG", "MIETVERTRAG", "HANDWERKER", "STEUERBELEG", "STROMZAEHLER", "WASSERZAEHLER", "OELSTAND", "KORRESPONDENZ", "SONSTIGES".
2. Ordne wohnung_id zu: Verwende eine vorhandene wohnung_id aus dem Bestand, "EIGENHEIM" (bei Eigenheim / Öltank / PV) ODER "HAUS" bei hausweiten Belegen (Wohngebäudeversicherung, Dach, Treppenhaus, WEG-Rundschreiben, Gesamt-Grundsteuer). Wenn unklar, lasse wohnung_id weg und setze needsConfirmation: true.
3. Belegdatum ("YYYY-MM-DD", 4-stellige Jahreszahl ab 2000): Bei Fotos ohne aufgedrucktes Rechnungsdatum (insbesondere Zählerfotos & Ölstand) verwende EXAKT das Aufnahmedatum${file.captureDate ? ` (${file.captureDate})` : ''}.
4. Bei "HV_ABRECHNUNG" (Hausverwaltungs-Wohngeldabrechnung):
   - Extrahiere alle Kostenpositionen in nk_daten.positionen und trenne STRIKT umlagefaehig=true (BetrKV: Heizung, Müll, Reinigung, Versicherung, Allgemeinstrom, Grundsteuer, Hauswart) vs. umlagefaehig=false (Instandhaltungsrücklage, Verwaltergebühr/Hausverwaltung, Bankspesen, Reparaturen).
   - Wasserverbrauch (z.B. Thermomess): erfasse wasser_m3 und wasser_betrag.
5. Bei Zähler- & Füllstandsfotos:
   - Stromzähler -> typ="STROMZAEHLER", zaehler_daten: kategorie="STROM", einheit="kWh", typ="DIGITAL_HT_NT" (OBIS 1.8.1/1.8.2) oder "DREHSTROM_ANALOG", zaehlernummer, stand_ht, stand_nt, stand_gesamt.
   - Wasserzähler (m³) -> typ="WASSERZAEHLER", zaehler_daten: kategorie="WASSER", einheit="m³", typ="WASSERZAEHLER", zaehlernummer, stand_gesamt (schwarze Vorkomma-Ziffern + ggf. rote Nachkommastellen als Dezimalzahl in m³).
   - Öltank-Anzeige / Füllstandsmesser (mechanische Skala 0 bis ${oelSkalaMax} für ${oelCap} L Öltank) -> typ="OELSTAND", wohnung_id="EIGENHEIM", zaehler_daten: kategorie="OELTANK", einheit="L", lies den exakten Zeiger-/Skalenwert zwischen 0 und ${oelSkalaMax} in skala_wert ab und berechne stand_gesamt = Math.round((skala_wert / ${oelSkalaMax}) * ${oelCap}) in Litern.
6. Setze needsConfirmation = true, wenn confidence < 0.85 ODER wenn typ, wohnung_id, mieter_id oder kontakt_id nicht eindeutig erkennbar ist.

Antworte EXAKT als JSON:
{
  "typ": "HV_ABRECHNUNG" | "MIETVERTRAG" | "HANDWERKER" | "STEUERBELEG" | "STROMZAEHLER" | "WASSERZAEHLER" | "OELSTAND" | "KORRESPONDENZ" | "SONSTIGES",
  "confidence": 0.0,
  "needsConfirmation": true,
  "reason": "Kurzer Grund falls Rückfrage nötig",
  "titel": "Kurzer sprechender Titel",
  "zusammenfassung": "1-2 prägnante Sätze zum Inhalt",
  "belegdatum": "${file.captureDate || 'YYYY-MM-DD'}",
  "betrag": 0,
  "wohnung_id": "HAUS oder EIGENHEIM oder wohnung_id oder null",
  "mieter_id": "mieter_id oder null",
  "kontakt_id": "kontakt_id oder null",
  "kontakt_name_vorschlag": "Optionaler Name des Ausstellers",
  "abzugsfaehig": true,
  "steuer_kategorie": "z.B. Erhaltungsaufwand / Versicherung / Verwaltung",
  "zaehler_daten": { "kategorie": "STROM" | "WASSER" | "OELTANK", "zaehlernummer": "", "typ": "DIGITAL_HT_NT" | "DREHSTROM_ANALOG" | "WASSERZAEHLER", "einheit": "kWh" | "m³" | "L", "stand_ht": null, "stand_nt": null, "stand_gesamt": null, "skala_wert": null },
  "nk_daten": { "jahr": 2025, "wasser_m3": null, "wasser_betrag": null, "positionen": [] }
}`;

  const supportedVisionMime =
    file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf';

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (meterReference?.base64 && meterReference?.mimeType) {
    parts.push({
      text: `REFERENZBILD dieses Zählers (bekannter Referenzwert: ${
        meterReference.referenceValue || 'siehe Bild'
      }). Nutze dieses Bild als visuelle Vorlage zum Ablesen des neuen Fotos:`,
    });
    parts.push({
      inline_data: {
        mime_type: meterReference.mimeType,
        data: meterReference.base64,
      },
    });
  }
  if (supportedVisionMime && file.base64) {
    parts.push({
      inline_data: {
        mime_type: file.mimeType,
        data: file.base64,
      },
    });
  } else {
    parts.push({ text: `Dateiname: ${file.name} (MIME: ${file.mimeType})` });
  }

  const cfg = normalizeAiConfig(aiConfig);
  const meta: GeminiCallMeta = {
    aktion: 'DATEI_UPLOAD',
    requestSummary: `${file.name} (${file.mimeType}, ${Math.max(1, Math.round(file.size / 1024))} KB)${
      hintType ? ` · Typ-Hinweis: ${hintType}` : ''
    }`,
    contextCounts: getContextCounts(state),
  };

  try {
    const res = await callGemini(cfg, parts, true, meta);
    const parsed = JSON.parse(cleanJsonResponse(res.text)) as Partial<DocumentAnalysisResult>;
    const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0.6;
    const wohnungId = parsed.wohnung_id || undefined;
    const needsConfirmation =
      Boolean(parsed.needsConfirmation) || confidence < 0.85 || !wohnungId || !parsed.typ;

    const resolvedTyp: DokumentTyp = (parsed.typ as DokumentTyp) || hintType || 'SONSTIGES';
    const isMeterPhoto =
      resolvedTyp === 'STROMZAEHLER' ||
      resolvedTyp === 'WASSERZAEHLER' ||
      resolvedTyp === 'OELSTAND';
    const validParsedDate =
      typeof parsed.belegdatum === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(parsed.belegdatum)
        ? parsed.belegdatum
        : undefined;
    // Bei Zähler-/Ölstand-Fotos hat das Aufnahmedatum (EXIF/Dateiname) immer Vorrang!
    const finalBelegdatum = isMeterPhoto
      ? file.captureDate || validParsedDate || todayIso()
      : validParsedDate || file.captureDate || todayIso();

    const finalResult: DocumentAnalysisResult = {
      typ: resolvedTyp,
      confidence,
      needsConfirmation,
      reason: parsed.reason || (needsConfirmation ? 'Bitte Zuordnung kurz prüfen & bestätigen.' : undefined),
      titel: parsed.titel || file.name,
      zusammenfassung: parsed.zusammenfassung || `Analysierter Beleg: ${file.name}`,
      belegdatum: finalBelegdatum,
      betrag: typeof parsed.betrag === 'number' && parsed.betrag > 0 ? parsed.betrag : undefined,
      wohnung_id: wohnungId,
      mieter_id: parsed.mieter_id || undefined,
      kontakt_id: parsed.kontakt_id || undefined,
      kontakt_name_vorschlag: parsed.kontakt_name_vorschlag || undefined,
      abzugsfaehig: parsed.abzugsfaehig ?? true,
      steuer_kategorie: parsed.steuer_kategorie || undefined,
      zaehler_daten: parsed.zaehler_daten || undefined,
      nk_daten: parsed.nk_daten || undefined,
    };

    const status: AiLogStatus = needsConfirmation ? 'LOW_CONFIDENCE' : 'SUCCESS';
    addAiLog({
      traceId: res._debug.traceId,
      aktion: meta.aktion,
      endpoint: res.endpoint,
      requestSummary: meta.requestSummary,
      status,
      durationMs: res.durationMs,
      parsedResult: finalResult,
      _debug: res._debug,
    });
    return finalResult;
  } catch (err) {
    logCallError(err, meta, cfg);
    return {
      typ: hintType || 'SONSTIGES',
      confidence: 0.4,
      needsConfirmation: true,
      reason: `KI-Analyse fehlgeschlagen (${err instanceof Error ? err.message : 'Fehler'}) – bitte manuell zuordnen.`,
      titel: file.name.replace(/\.[^.]+$/, ''),
      zusammenfassung: `Datei ${file.name} bereit zur manuellen Zuordnung.`,
      belegdatum: file.captureDate || todayIso(),
      abzugsfaehig: true,
    };
  }
}

export interface EmailKiAnalysis {
  zusammenfassung: string;
  wohnung_id: string;
  kontakt_id?: string;
  betrag?: number;
  aktion_vorschlag?: string;
  intent?: KiIntentResult;
}

/**
 * Analysiert eine importierte E-Mail (csw / ahornweg) mit Gemini und schlägt
 * Zusammenfassung, Objektzuordnung (HAUS / EIGENHEIM / Wohnung), Kontakt
 * sowie ggf. eine direkt ausführbare Datenänderung (z.B. Neuer Mieter, NK-Änderung, Steuerbeleg) vor.
 */
export async function analyzeEmailEntry(
  mail: EmailEingang,
  state: ImmoDataState,
  aiConfig: AiClientConfig | string
): Promise<EmailKiAnalysis> {
  const defaultObj = mail.kanal === 'AHORNWEG' ? 'EIGENHEIM' : 'HAUS';

  if (!hasAiBackend(aiConfig)) {
    const combined = `${mail.betreff} ${mail.text_auszug} ${mail.absender}`;
    const guessedObj =
      mail.kanal === 'AHORNWEG' ? 'EIGENHEIM' : matchWohnungId(combined, state) || 'HAUS';
    const matchedKontakt = state.kontakte.find((k) =>
      k.name
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.length > 3 && combined.toLowerCase().includes(w))
    );
    const betragMatch = combined.match(/(\d+(?:[.,]\d{2})?)\s*€/);
    const fallbackIntent = parseCommandOfflineFallback(`${mail.betreff}: ${mail.text_auszug}`, state);
    return {
      zusammenfassung: `${mail.betreff} – ${mail.text_auszug.slice(0, 140)}`,
      wohnung_id: guessedObj,
      kontakt_id: matchedKontakt?.kontakt_id,
      betrag: betragMatch ? Number(betragMatch[1].replace(',', '.')) : undefined,
      aktion_vorschlag: fallbackIntent.understood
        ? fallbackIntent.summary
        : 'Als Vorgang & Akte-Eintrag übernehmen',
      intent: fallbackIntent.understood ? fallbackIntent : undefined,
    };
  }

  const prompt = `Du bist die E-Mail-KI von ImmoPilot (Immobilienverwaltung & Eigenheim).
Aktueller Datenbestand:
${buildCompactContext(state)}

Eingehende E-Mail:
- Kanal: ${mail.kanal} (${mail.kanal === 'AHORNWEG' ? 'Eigenheim Ahornweg' : 'Mietwohnungen CSW'})
- Datum: ${mail.datum}
- Absender: ${mail.absender}
- Betreff: ${mail.betreff}
- Anhänge: ${mail.anhaenge.map((a) => a.name).join(', ') || 'keine'}
- Textauszug: ${mail.text_auszug}

Analysiere die Mail gründlich. WICHTIG:
Falls die Mail eine konkrete Bestandsänderung enthält (z.B. neuer Mieter, Mieterwechsel, NK-Vorauszahlung ändern, neue Wohnung, Steuerbeleg/Rechnung, neuer Kontakt, Zählerstand), MUSST du das Feld "intent" mit "understood": true ausfüllen – AUCH DANN, wenn einzelne Felder wie Kaltmiete, NK-Vorauszahlung oder Personenzahl in der Mail fehlen (lasse fehlende Zahlen einfach weg oder nutze die Werte des bisherigen Mieters)!

Antworte EXAKT als JSON:
{
  "zusammenfassung": "1 prägnanter deutscher Satz zum Kerninhalt / Handlungsbedarf",
  "wohnung_id": "EIGENHEIM (bei Kanal AHORNWEG) oder konkrete wohnung_id aus dem Bestand oder HAUS",
  "kontakt_id": "passende kontakt_id aus dem Bestand oder null",
  "betrag": null,
  "aktion_vorschlag": "kurze Handlungsempfehlung",
  "intent": null ODER {
    "understood": true,
    "action": "UPDATE_NK_VORAUSZAHLUNG" | "ADD_MIETER" | "ADD_WOHNUNG" | "ADD_STEUERBELEG" | "ADD_KONTAKT" | "UPDATE_ZAEHLER",
    "summary": "Kurze Beschreibung der Bestandsänderung",
    "payload": {
      // Bei ADD_MIETER: { name, wohnung_id, einzugsdatum ("YYYY-MM-DD"), personen_anzahl? (number), kaltmiete_monat? (number), nk_vorauszahlung_monat? (number), telefon?, email? }
      // Bei UPDATE_NK_VORAUSZAHLUNG: { mieter_id, nk_vorauszahlung_monat (number), nk_vorauszahlung_ab ("YYYY-MM-DD") }
      // Bei ADD_WOHNUNG: { wohnungs_nr, lage, strasse_hausnr, plz_ort, wohnflaeche_qm (number), eigentuemer ("ICH"|"MUTTER") }
      // Bei ADD_STEUERBELEG: { bezeichnung, betrag (number), wohnung_id, eigentuemer ("ICH"|"MUTTER"), steuerjahr (number), datum ("YYYY-MM-DD"), kategorie, abzugsfaehig (boolean) }
      // Bei ADD_KONTAKT: { name, kategorie, telefon?, email?, kunden_nr?, wohnung_id }
      // Bei UPDATE_ZAEHLER: { zaehler_id?, zaehlernummer?, wohnung_id?, stand_ht?, stand_nt?, stand_gesamt?, ablesedatum }
    }
  }
}`;

  const cfg = normalizeAiConfig(aiConfig);
  const meta: GeminiCallMeta = {
    aktion: 'EMAIL_KI',
    requestSummary: `[${mail.kanal}] ${mail.betreff.slice(0, 120)}`,
    contextCounts: getContextCounts(state),
  };

  try {
    const res = await callGemini(cfg, [{ text: prompt }], true, meta);
    const parsed = JSON.parse(cleanJsonResponse(res.text)) as Partial<EmailKiAnalysis>;
    let validIntent =
      parsed.intent && parsed.intent.understood && parsed.intent.action && parsed.intent.action !== 'UNKNOWN'
        ? parsed.intent
        : undefined;
    if (!validIntent) {
      const localCheck = parseCommandOfflineFallback(`${mail.betreff}: ${mail.text_auszug}`, state);
      if (localCheck.understood && localCheck.action !== 'ADD_AKTIVITAET') {
        validIntent = localCheck;
      }
    }
    const finalMailRes: EmailKiAnalysis = {
      zusammenfassung: parsed.zusammenfassung || mail.betreff,
      wohnung_id: parsed.wohnung_id || defaultObj,
      kontakt_id: parsed.kontakt_id || undefined,
      betrag: typeof parsed.betrag === 'number' ? parsed.betrag : undefined,
      aktion_vorschlag: parsed.aktion_vorschlag || validIntent?.summary || undefined,
      intent: validIntent,
    };
    addAiLog({
      traceId: res._debug.traceId,
      aktion: meta.aktion,
      endpoint: res.endpoint,
      requestSummary: meta.requestSummary,
      status: 'SUCCESS',
      durationMs: res.durationMs,
      parsedResult: finalMailRes,
      _debug: res._debug,
    });
    return finalMailRes;
  } catch (err) {
    logCallError(err, meta, cfg);
    throw new Error(err instanceof Error ? err.message : 'E-Mail KI-Analyse fehlgeschlagen');
  }
}

/**
 * Kontoauszugs-Abgleich-Light: Analysiert hochgeladene Bank-CSV oder Kontoauszug-PDF
 * und gleicht Mieteingänge (Soll/Ist), Hausgeld und Handwerkerzahlungen ab.
 */
export async function analyzeBankStatement(
  file: UploadedSourceFile,
  state: ImmoDataState,
  aiConfig: AiClientConfig | string
): Promise<BankAbgleichResult> {
  const isCsv =
    file.mimeType.includes('csv') ||
    file.mimeType.startsWith('text/') ||
    /\.csv$/i.test(file.name);

  let csvPreview = '';
  if (isCsv && file.base64) {
    try {
      csvPreview = atob(file.base64).slice(0, 12000);
    } catch {
      csvPreview = '';
    }
  }

  // Offline-Fallback für CSV
  if (!hasAiBackend(aiConfig)) {
    const buchungen: BankAbgleichResult['buchungen'] = [];
    if (csvPreview) {
      const lines = csvPreview.split(/\r?\n/).filter((l) => l.trim()).slice(1, 25);
      lines.forEach((line, idx) => {
        const cols = line.split(/[;,]/).map((c) => c.replace(/^"|"$/g, '').trim());
        const amountCol = cols.find((c) => /^-?\d+[.,]\d{2}$/.test(c.replace(/\./g, '').replace(',', '.')));
        const betrag = amountCol ? Number(amountCol.replace(/\./g, '').replace(',', '.')) : 0;
        const lower = line.toLowerCase();
        const matchedMieter = state.mieter.find((m) =>
          m.name.toLowerCase().split(/\s+/).some((t) => t.length > 3 && lower.includes(t))
        );
        const soll = matchedMieter
          ? matchedMieter.kaltmiete_monat + matchedMieter.nk_vorauszahlung_monat
          : undefined;
        buchungen.push({
          id: `bk-${idx}`,
          datum: cols[0] || todayIso(),
          gegenpartei: cols[1] || matchedMieter?.name || 'Buchung',
          verwendungszweck: cols.slice(2, 4).join(' ') || line.slice(0, 80),
          betrag,
          typ: matchedMieter
            ? 'MIETEINGANG'
            : /hausgeld|weg|verwaltung/i.test(lower)
            ? 'HAUSGELD'
            : betrag < 0
            ? 'HANDWERKER'
            : 'SONSTIGES',
          wohnung_id: matchedMieter?.wohnung_id || 'HAUS',
          mieter_id: matchedMieter?.mieter_id,
          soll_betrag: soll,
          status:
            soll !== undefined
              ? Math.abs(betrag - soll) < 1
                ? 'MATCH'
                : 'ABWEICHUNG'
              : 'OFFEN',
        });
      });
    }
    return { dateiname: file.name, buchungen };
  }

  const prompt = `Du bist die Kontoauszugs-KI von ImmoPilot.
Aktueller Bestand (Soll-Mieten = kaltmiete + nk):
${buildCompactContext(state)}${formatActiveKiRegeln(state)}

Extrahiere relevante Immobilien-Buchungen (Mieteingänge, Hausgeld/WEG, Handwerker/Versicherungen) und vergleiche Mieteingänge mit dem Soll-Betrag (Kaltmiete + NK-Vorauszahlung).
Antworte EXAKT als JSON:
{
  "zeitraum": "z.B. November 2026",
  "buchungen": [
    {
      "datum": "YYYY-MM-DD",
      "gegenpartei": "Name",
      "verwendungszweck": "Kurztext",
      "betrag": 875.00,
      "typ": "MIETEINGANG" | "HAUSGELD" | "HANDWERKER" | "SONSTIGES",
      "wohnung_id": "wohnung_id oder HAUS",
      "mieter_id": "mieter_id oder null",
      "soll_betrag": 875.00,
      "status": "MATCH" | "ABWEICHUNG" | "OFFEN"
    }
  ]
}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (csvPreview) {
    parts.push({ text: `CSV-Auszug (${file.name}):\n${csvPreview}` });
  } else if (file.base64 && (file.mimeType === 'application/pdf' || file.mimeType.startsWith('image/'))) {
    parts.push({ inline_data: { mime_type: file.mimeType, data: file.base64 } });
  }

  const cfg = normalizeAiConfig(aiConfig);
  const meta: GeminiCallMeta = {
    aktion: 'KONTOAUSZUG',
    requestSummary: `${file.name} (${file.mimeType})`,
    contextCounts: getContextCounts(state),
  };
  try {
    const res = await callGemini(cfg, parts, true, meta);
    const parsed = JSON.parse(cleanJsonResponse(res.text)) as Partial<BankAbgleichResult>;
    const bankRes: BankAbgleichResult = {
      dateiname: file.name,
      zeitraum: parsed.zeitraum,
      buchungen: (parsed.buchungen || []).map((b, i) => ({
        ...b,
        id: b.id || `bk-${Date.now()}-${i}`,
      })),
    };
    addAiLog({
      traceId: res._debug.traceId,
      aktion: meta.aktion,
      endpoint: res.endpoint,
      requestSummary: meta.requestSummary,
      status: 'SUCCESS',
      durationMs: res.durationMs,
      parsedResult: { zeitraum: bankRes.zeitraum, anzahlBuchungen: bankRes.buchungen.length },
      _debug: res._debug,
    });
    return bankRes;
  } catch (err) {
    logCallError(err, meta, cfg);
    throw err;
  }
}

export interface HelperMessage {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Schwebender KI-Helfer mit vollständigem Zugriff auf Live-Datenbestand
 * sowie Fachwissen zu Mietrecht, BetrKV, Anlage V und Instandhaltung.
 */
export async function askKiHelper(
  question: string,
  history: HelperMessage[],
  state: ImmoDataState,
  aiConfig: AiClientConfig | string
): Promise<string> {
  if (!hasAiBackend(aiConfig)) {
    const q = question.toLowerCase();
    if (/rücklage|ruecklage|anlage v|steuer/.test(q)) {
      const abzug = state.steuer_belege
        .filter((b) => b.abzugsfaehig)
        .reduce((s, b) => s + b.betrag, 0);
      const rueck = state.steuer_belege
        .filter((b) => !b.abzugsfaehig)
        .reduce((s, b) => s + b.betrag, 0);
      return `**Anlage V – Kurzüberblick (Live-Daten):**\n• Abzugsfähige Werbungskosten erfasst: **${formatEur(
        abzug
      )}**\n• Nicht abzugsfähige Rücklagen: **${formatEur(
        rueck
      )}**\n\n**Fachhinweis (§ 9 EStG):** Zuführungen zur WEG-Instandhaltungsrücklage sind im Jahr der Einzahlung *nicht* abzugsfähig – erst wenn die WEG daraus tatsächlich eine Instandhaltung bezahlt (Entnahme).\n\n*(Für freie KI-Analysen bitte Gemini API Key in den Einstellungen hinterlegen.)*`;
    }
    if (/umlage|betrkv|nebenkosten|hausverwaltung|bankspesen/.test(q)) {
      return `**BetrKV-Check (Umlagefähigkeit):**\n• **Umlagefähig (§ 2 BetrKV):** Grundsteuer, Wasser/Abwasser (z. B. Thermomess), Heizung/Warmwasser, Müllabfuhr, Gebäudereinigung, Gartenpflege, Allgemeinstrom, Gebäude- & Haftpflichtversicherung, Hauswart (ohne Reparaturanteil).\n• **NICHT umlagefähig (Eigentümer):** Verwaltergebühren (HV), Instandhaltungsrücklage, Reparaturen, Bank-/Kontoführungsspesen, interne Eigentümer-Stromzähler.`;
    }
    if (/offen|aktivität|vorgang|todo/.test(q)) {
      const open = state.aktivitaeten.filter((a) => a.status === 'OFFEN');
      if (open.length === 0) return 'Aktuell sind alle Aktivitäten/Vorgänge als **ERLEDIGT** markiert.';
      return `**Offene Vorgänge (${open.length}):**\n${open
        .map((a) => `• **${a.datum}** (${a.wohnung_id}): ${a.betreff}`)
        .join('\n')}`;
    }
    if (/mieter|kaltmiete|bastürk|bastuerk|wohnung/.test(q)) {
      const active = state.mieter.filter((m) => !m.auszugsdatum);
      return `**Aktive Mietverhältnisse (${active.length}):**\n${active
        .map(
          (m) =>
            `• **${m.name}** (${m.wohnung_id}): Kaltmiete ${formatEur(
              m.kaltmiete_monat
            )} + NK ${formatEur(m.nk_vorauszahlung_monat)}/Monat`
        )
        .join('\n')}`;
    }
    return `Ich habe Zugriff auf **${state.wohnungen.length} Wohnungen**, **${state.mieter.length} Mieter**, **${state.dokumente.length} Dokumente**, **${state.aktivitaeten.filter((a) => a.status === 'OFFEN').length} offene Vorgänge** und **${state.stromzaehler.length} interne Zähler**.\n\nFrag mich z. B. nach *offenen Vorgängen*, *Mietern*, *BetrKV-Umlagefähigkeit* oder *Anlage V / Rücklagen* – oder hinterlege deinen Gemini API Key in den Einstellungen für vollwertige KI-Beratung.`;
  }

  const liveSnapshot = JSON.stringify({
    heute: todayIso(),
    wohnungen: state.wohnungen,
    mieter: state.mieter,
    kontakte: state.kontakte,
    aktivitaeten: state.aktivitaeten,
    dokumente: state.dokumente.map((d) => ({
      id: d.dokument_id,
      dateiname: d.dateiname,
      typ: d.typ,
      wohnung_id: d.wohnung_id,
      betrag: d.betrag,
      belegdatum: d.belegdatum,
      zusammenfassung: d.zusammenfassung,
    })),
    nk_abrechnungen: state.nk_abrechnungen,
    steuer_belege: state.steuer_belege,
    eigenheim_zaehler: state.eigenheim_zaehler,
    eigenheim_steuer: state.eigenheim_steuer,
    stromzaehler: state.stromzaehler.map((z) => ({
      zaehler_id: z.zaehler_id,
      wohnung_id: z.wohnung_id,
      zaehlernummer: z.zaehlernummer,
      typ: z.typ,
      letzter_stand_ht: z.letzter_stand_ht,
      letzter_stand_nt: z.letzter_stand_nt,
      letzter_stand_gesamt: z.letzter_stand_gesamt,
      ablesedatum: z.ablesedatum,
    })),
  });

  const systemText = `Du bist „ImmoPilot KI-Helfer“, ein präziser, ultra-klarer Assistent für deutsche Privatvermieter.
Du kennst:
- Den kompletten Live-Datenbestand des Nutzers (Haus, Wohnungen, Mieter, Akten, Kontakte, Aktivitäten, NK-Abrechnungen, Steuer/Anlage V, interne Stromzähler).
- Deutsches Mietrecht (BGB §§ 535–580a), Betriebskostenverordnung (BetrKV), HeizkostenV, Einkommensteuer Anlage V (§ 9 / § 21 EStG) und WEG-Instandhaltung.
Antworte kurz, strukturiert, auf Deutsch und ohne unnötige Floskeln. Beachte: Interne Stromzähler gehören NIEMALS in die Mieter-NK-Abrechnung.

LIVE-DATENBESTAND:
${liveSnapshot}`;

  const conversationText = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Nutzer' : 'KI-Helfer'}: ${m.text}`)
    .join('\n');

  const cfg = normalizeAiConfig(aiConfig);
  const meta: GeminiCallMeta = {
    aktion: 'KI_HELFER',
    requestSummary: question.slice(0, 140),
    contextCounts: getContextCounts(state),
  };
  try {
    const res = await callGemini(
      cfg,
      [{ text: `${systemText}\n\n${conversationText ? `Verlauf:\n${conversationText}\n\n` : ''}Nutzer: ${question}` }],
      false,
      meta
    );
    addAiLog({
      traceId: res._debug.traceId,
      aktion: meta.aktion,
      endpoint: res.endpoint,
      requestSummary: meta.requestSummary,
      status: 'SUCCESS',
      durationMs: res.durationMs,
      parsedResult: res.text.slice(0, 240),
      _debug: res._debug,
    });
    return res.text;
  } catch (err) {
    logCallError(err, meta, cfg);
    throw err;
  }
}
