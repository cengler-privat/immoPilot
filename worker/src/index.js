/**
 * ImmoPilot Cloudflare Worker – Zentraler Gemini KI-Proxy & Google-Sheets-Relay
 * =============================================================================
 * - Hält GEMINI_API_KEY sicher serverseitig (nie im Browser oder GitHub Repo).
 * - Authentifizierung über APP_ACCESS_TOKENS (kommaseparierte Zugangscodes für dich & Freunde).
 * - Dynamische Gemini-Modell-Erkennung + thinkingLevel: "minimal" + Multi-Modell-Failover (404/429/503).
 * - CORS-stabiles Relay (/api/proxy-sheets) für große PDF-Uploads an Google Apps Script.
 */

const rateBuckets = new Map();
let cachedModels = null;
let cachedModelsAt = 0;
let lastWorkingModel = null;

function isOriginAllowed(origin, env) {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin)) return true;
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

function corsHeaders(origin, env) {
  const allow = isOriginAllowed(origin, env) ? origin || '*' : 'https://cengler-privat.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Access-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonOut(data, status, origin, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin, env),
    },
  });
}

function extractToken(request) {
  const headerToken = request.headers.get('X-Access-Token');
  if (headerToken) return headerToken.trim();
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

function validateAccessToken(token, env) {
  const raw = String(env.APP_ACCESS_TOKENS || '').trim();
  if (!raw) return true; // Falls im Dev-Modus noch keine Tokens gesetzt sind
  const allowed = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return allowed.includes(token);
}

function checkRateLimit(tokenKey, env) {
  const maxPerMin = Number(env.RATE_LIMIT_PER_MIN || 30);
  const now = Date.now();
  const key = tokenKey || 'anon';
  const list = (rateBuckets.get(key) || []).filter((ts) => now - ts < 60000);
  if (list.length >= maxPerMin) {
    return false;
  }
  list.push(now);
  rateBuckets.set(key, list);
  return true;
}

async function discoverGeminiModels(apiKey) {
  if (cachedModels && cachedModels.length > 0 && Date.now() - cachedModelsAt < 30 * 60 * 1000) {
    return lastWorkingModel
      ? [lastWorkingModel, ...cachedModels.filter((m) => m !== lastWorkingModel)]
      : cachedModels;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];
    const data = await res.json();
    const allGemini = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          !/omni|live|tts|image|audio|embedding|aqa|veo|imagen|robotics|computer-use|gemma|thinking|exp/i.test(
            m.name
          )
      )
      .map((m) => m.name.replace(/^models\//, ''))
      .filter((n) => /^gemini-\d+(\.\d+)?-(flash|pro)/i.test(n));

    const versionOf = (name) => {
      const m = name.match(/^gemini-(\d+(?:\.\d+)?)/i);
      return m ? parseFloat(m[1]) : 0;
    };
    const sortByVersion = (a, b) => {
      const diff = versionOf(b) - versionOf(a);
      if (diff !== 0) return diff;
      return (/preview/i.test(a) ? 1 : 0) - (/preview/i.test(b) ? 1 : 0);
    };

    const flash = allGemini.filter((n) => /flash/i.test(n) && !/lite/i.test(n)).sort(sortByVersion);
    const lite = allGemini.filter((n) => /flash.*lite/i.test(n)).sort(sortByVersion);
    const pro = allGemini
      .filter((n) => /pro/i.test(n) && !/flash/i.test(n))
      .sort(sortByVersion)
      .slice(0, 1);

    const merged = Array.from(new Set([...flash, ...lite, ...pro]));
    if (merged.length > 0) {
      cachedModels = merged;
      cachedModelsAt = Date.now();
      return lastWorkingModel
        ? [lastWorkingModel, ...merged.filter((m) => m !== lastWorkingModel)]
        : merged;
    }
  } catch {
    clearTimeout(timer);
  }
  return ['gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];
}

async function callGeminiModel(apiKey, model, parts, jsonMode, includeThinkingConfig, timeoutMs) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const thinkingConfig = includeThinkingConfig
    ? /gemini-2\.5/i.test(model)
      ? { thinkingBudget: 0 }
      : { thinkingLevel: 'minimal' }
    : undefined;

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: jsonMode ? 0.1 : 0.35,
      maxOutputTokens: 2048,
      ...(thinkingConfig ? { thinkingConfig } : {}),
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function runGeminiFailover(apiKey, parts, jsonMode) {
  const hasMedia = parts.some((p) => p && typeof p === 'object' && 'inline_data' in p);
  const timeoutMs = hasMedia ? 30000 : 18000;
  const models = await discoverGeminiModels(apiKey);
  const tried = [];
  let lastError = 'Kein verfügbares Gemini-Modell gefunden.';

  for (const model of models.slice(0, 4)) {
    tried.push(model);
    try {
      let res = await callGeminiModel(apiKey, model, parts, jsonMode, true, timeoutMs);
      if (res.status === 400) {
        res = await callGeminiModel(apiKey, model, parts, jsonMode, false, timeoutMs);
      }
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          lastWorkingModel = model;
          return { text, model };
        }
        lastError = `Leere Antwort von ${model}`;
        continue;
      }
      const errText = await res.text().catch(() => '');
      lastError = `${model} (HTTP ${res.status}): ${errText.slice(0, 140)}`;
      if (res.status === 404 || res.status === 429 || res.status === 503) {
        continue;
      }
      break;
    } catch (err) {
      lastError = `${model}: ${err instanceof Error ? err.message : String(err)}`;
      continue;
    }
  }

  throw new Error(`${lastError} [Getestet: ${tried.join(', ')}]`);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonOut(
        { ok: true, service: 'ImmoPilot Worker', modelCached: lastWorkingModel },
        200,
        origin,
        env
      );
    }

    const token = extractToken(request);
    if (!validateAccessToken(token, env)) {
      return jsonOut({ ok: false, error: 'Ungültiges Zugangs-Token (401).' }, 401, origin, env);
    }

    if (!checkRateLimit(token, env)) {
      return jsonOut(
        { ok: false, error: 'Rate-Limit erreicht – bitte kurz warten (429).' },
        429,
        origin,
        env
      );
    }

    // 1) POST /api/analyze -> Zentrale Gemini KI-Brücke
    if (url.pathname === '/api/analyze' && request.method === 'POST') {
      const apiKey = String(env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return jsonOut(
          { ok: false, error: 'GEMINI_API_KEY ist im Cloudflare Worker nicht konfiguriert.' },
          500,
          origin,
          env
        );
      }

      try {
        const payload = await request.json();
        const jsonMode = Boolean(payload.jsonMode);
        const parts = [];

        if (Array.isArray(payload.parts) && payload.parts.length > 0) {
          parts.push(...payload.parts);
        } else if (payload.prompt) {
          let promptText = String(payload.prompt);
          if (Array.isArray(payload.kiRegeln) && payload.kiRegeln.length > 0) {
            promptText += `\n\nAKTIVE NUTZER-REGELN (KI_Regeln – strikt beachten!):\n${payload.kiRegeln
              .map((r, i) => `${i + 1}. ${r}`)
              .join('\n')}`;
          }
          parts.push({ text: promptText });

          // Optionales Referenzfoto für Zähler-Visual-Few-Shot
          if (payload.referenceImage?.base64 && payload.referenceImage?.mimeType) {
            parts.push({
              text: `REFERENZBILD dieses Zählers (bekannter Referenzwert: ${
                payload.referenceValue || 'siehe Bild'
              }). Vergleiche das neue Foto direkt mit diesem Referenzbild:`,
            });
            parts.push({
              inline_data: {
                mime_type: payload.referenceImage.mimeType,
                data: payload.referenceImage.base64,
              },
            });
          }

          // Hauptdatei / Foto / PDF
          if (payload.file?.base64 && payload.file?.mimeType) {
            parts.push({
              inline_data: {
                mime_type: payload.file.mimeType,
                data: payload.file.base64,
              },
            });
          }
        } else {
          return jsonOut({ ok: false, error: 'Kein Prompt oder Parts übergeben.' }, 400, origin, env);
        }

        const result = await runGeminiFailover(apiKey, parts, jsonMode);
        return jsonOut({ ok: true, text: result.text, model: result.model }, 200, origin, env);
      } catch (err) {
        return jsonOut(
          { ok: false, error: err instanceof Error ? err.message : String(err) },
          502,
          origin,
          env
        );
      }
    }

    // 2) POST /api/proxy-sheets -> CORS-stabiles Relay für Google Apps Script
    if (url.pathname === '/api/proxy-sheets' && request.method === 'POST') {
      try {
        const body = await request.json();
        const scriptUrl = String(body.scriptUrl || '').trim();
        if (!scriptUrl.startsWith('https://script.google.com/macros/s/')) {
          return jsonOut(
            { ok: false, error: 'Ungültige Google Apps Script URL.' },
            400,
            origin,
            env
          );
        }

        const method = String(body.method || 'POST').toUpperCase();
        let targetUrl = scriptUrl;
        const fetchOpts = {
          method,
          redirect: 'follow',
        };

        if (method === 'GET') {
          const qs = new URLSearchParams(body.query || {}).toString();
          if (qs) targetUrl += (targetUrl.includes('?') ? '&' : '?') + qs;
        } else {
          fetchOpts.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
          fetchOpts.body = JSON.stringify(body.payload || {});
        }

        const upstream = await fetch(targetUrl, fetchOpts);
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...corsHeaders(origin, env),
          },
        });
      } catch (err) {
        return jsonOut(
          { ok: false, error: `Proxy-Fehler: ${err instanceof Error ? err.message : String(err)}` },
          502,
          origin,
          env
        );
      }
    }

    return jsonOut({ ok: false, error: 'Endpunkt nicht gefunden.' }, 404, origin, env);
  },
};
