/**
 * ImmoPilot Cloudflare Worker – Zentraler Gemini KI-Proxy, Strukturiertes Logging & Sheets-Relay
 * ==============================================================================================
 * - Hält GEMINI_API_KEY sicher serverseitig (nie im Browser oder GitHub Repo).
 * - Authentifizierung flexibel über `Authorization: Bearer <token>` ODER `X-Access-Token`.
 * - Dynamische numerische Gemini-Modell-Erkennung + thinkingLevel: "minimal" + Multi-Modell-Failover.
 * - Strukturiertes Logging (traceId, durationMs, MIME/KB, Status, rawPreview) für `wrangler tail`
 *   und immer als `_debug`-Objekt in jeder `/api/analyze`-Antwort (200 & 4xx/5xx).
 */

const rateBuckets = new Map();
let cachedModels = null;
let cachedModelsAt = 0;
let lastWorkingModel = null;

function createTraceId() {
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function stripBase64Prefix(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const idx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && idx !== -1) {
    return trimmed.slice(idx + 1).trim();
  }
  return trimmed;
}

function estimateBase64Kb(b64) {
  if (!b64) return 0;
  return Math.max(1, Math.round((b64.length * 3) / 4 / 1024));
}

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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Access-Token',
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
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  const headerToken = request.headers.get('X-Access-Token');
  if (headerToken) return headerToken.trim();
  return '';
}

function validateAccessToken(token, env) {
  const raw = String(env.APP_ACCESS_TOKENS || '').trim();
  if (!raw) return { ok: true, mode: 'open' };
  const allowed = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return { ok: allowed.includes(token), mode: 'token' };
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
  const timer = setTimeout(() => controller.abort(), 5000);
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

    // Diverse Reihenfolge: abwechselnd Flash & Flash-Lite (schnellstes Failover & getrennte Quotas)
    const interleaved = [];
    const maxLen = Math.max(flash.length, lite.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (flash[i]) interleaved.push(flash[i]);
      if (lite[i]) interleaved.push(lite[i]);
    }
    const merged = Array.from(new Set([...interleaved, ...pro]));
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

function sanitizeParts(rawParts) {
  let hasAttachment = false;
  let attachmentInfo = '';
  let promptChars = 0;

  const cleanParts = rawParts.map((part) => {
    if (!part || typeof part !== 'object') return part;
    if (typeof part.text === 'string') {
      promptChars += part.text.length;
      return part;
    }
    const inline = part.inline_data || part.inlineData;
    if (inline && typeof inline.data === 'string') {
      const cleanData = stripBase64Prefix(inline.data);
      const mime = inline.mime_type || inline.mimeType || 'application/octet-stream';
      const kb = estimateBase64Kb(cleanData);
      hasAttachment = true;
      attachmentInfo = attachmentInfo ? `${attachmentInfo}, ${mime} (${kb} KB)` : `${mime} (${kb} KB)`;
      return {
        inline_data: {
          mime_type: mime,
          data: cleanData,
        },
      };
    }
    return part;
  });

  return { cleanParts, hasAttachment, attachmentInfo, promptChars };
}

async function callGeminiModel(apiKey, model, parts, opts) {
  const { jsonMode, responseSchema, includeThinkingConfig, timeoutMs } = opts;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const thinkingConfig = includeThinkingConfig
    ? /gemini-2\.5/i.test(model)
      ? { thinkingBudget: 0 }
      : { thinkingLevel: 'minimal' }
    : undefined;

  const generationConfig = {
    temperature: jsonMode ? 0.1 : 0.35,
    maxOutputTokens: 2048,
    ...(thinkingConfig ? { thinkingConfig } : {}),
    ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    ...(jsonMode && responseSchema ? { responseSchema } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig,
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function runGeminiFailover(apiKey, parts, jsonMode, responseSchema, traceId) {
  const failoverStartedAt = Date.now();
  const hasMedia = parts.some((p) => p && typeof p === 'object' && 'inline_data' in p);
  const perModelTimeoutMs = hasMedia ? 12000 : 9000;
  const maxTotalBudgetMs = 34000;
  const models = await discoverGeminiModels(apiKey);
  const candidates = models.slice(0, 5);
  const tried = [];
  const attemptNotes = [];
  let lastError = 'Kein verfügbares Gemini-Modell gefunden.';
  let lastStatus = 502;
  let lastModel = candidates[0] || 'unknown';
  let lastRawPreview = '';

  console.log(
    JSON.stringify({
      traceId,
      event: 'gemini_candidates',
      candidates,
      perModelTimeoutMs,
    })
  );

  for (const model of candidates) {
    const remainingBudget = maxTotalBudgetMs - (Date.now() - failoverStartedAt);
    if (remainingBudget < 3500) {
      lastStatus = 504;
      lastError = `Zeitbudget erreicht (${attemptNotes.join(' | ')})`;
      break;
    }
    const timeoutMs = Math.min(perModelTimeoutMs, remainingBudget);
    const attemptStart = Date.now();
    tried.push(model);
    lastModel = model;
    try {
      let res = await callGeminiModel(apiKey, model, parts, {
        jsonMode,
        responseSchema,
        includeThinkingConfig: true,
        timeoutMs,
      });

      // Bei 400 INVALID_ARGUMENT (z.B. durch responseSchema oder thinkingConfig):
      // Exakte Fehlermeldung loggen und sauber im kompatiblen JSON-Mode ohne Schema/thinkingConfig wiederholen
      if (res.status === 400) {
        const err400 = await res.text().catch(() => '');
        lastRawPreview = err400.slice(0, 500);
        console.error(
          JSON.stringify({
            traceId,
            event: 'gemini_400_fallback',
            model,
            rawPreview: lastRawPreview.slice(0, 260),
          })
        );
        const retryBudget = Math.max(3000, maxTotalBudgetMs - (Date.now() - failoverStartedAt));
        res = await callGeminiModel(apiKey, model, parts, {
          jsonMode,
          responseSchema: undefined,
          includeThinkingConfig: false,
          timeoutMs: Math.min(timeoutMs, retryBudget),
        });
      }

      lastStatus = res.status;
      const attemptMs = Date.now() - attemptStart;

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          lastWorkingModel = model;
          return {
            ok: true,
            text,
            model,
            geminiStatus: res.status,
            rawPreview: text.slice(0, 500),
            tried,
          };
        }
        lastError = `Leere Antwort von ${model}`;
        attemptNotes.push(`${model}: empty (${attemptMs}ms)`);
        lastRawPreview = JSON.stringify(data).slice(0, 500);
        continue;
      }

      const errText = await res.text().catch(() => '');
      lastRawPreview = errText.slice(0, 500);
      lastError = `${model} (HTTP ${res.status}): ${errText.slice(0, 180)}`;
      attemptNotes.push(`${model}: HTTP ${res.status} (${attemptMs}ms)`);
      console.error(
        JSON.stringify({
          traceId,
          event: 'gemini_error',
          model,
          status: res.status,
          attemptMs,
          rawPreview: lastRawPreview.slice(0, 260),
        })
      );

      if (res.status === 404 || res.status === 429 || res.status === 503) {
        continue;
      }
      break;
    } catch (err) {
      const attemptMs = Date.now() - attemptStart;
      lastStatus = 504;
      const errName = err instanceof Error ? err.message : String(err);
      lastError = `${model}: ${errName}`;
      attemptNotes.push(`${model}: timeout/err (${attemptMs}ms)`);
      lastRawPreview = `${attemptNotes.join(' | ')} :: ${errName}`.slice(0, 500);
      console.error(
        JSON.stringify({ traceId, event: 'gemini_exception', model, attemptMs, error: lastError })
      );
      continue;
    }
  }

  return {
    ok: false,
    error: `${lastError} [Verlauf: ${attemptNotes.join(' → ')}]`,
    model: lastModel,
    geminiStatus: lastStatus,
    rawPreview: lastRawPreview || lastError.slice(0, 500),
    tried,
  };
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

    const traceId = createTraceId();
    const startedAt = Date.now();
    const token = extractToken(request);
    const authCheck = validateAccessToken(token, env);

    if (!authCheck.ok) {
      console.error(
        JSON.stringify({ traceId, path: url.pathname, event: 'auth_failed', tokenMode: authCheck.mode })
      );
      return jsonOut(
        {
          ok: false,
          error: 'Ungültiges Zugangs-Token (401).',
          _debug: {
            traceId,
            durationMs: Date.now() - startedAt,
            model: 'none',
            hasAttachment: false,
            attachmentInfo: '',
            geminiStatus: 401,
            rawPreview: 'Ungültiges Zugangs-Token (Authorization / X-Access-Token).',
          },
        },
        401,
        origin,
        env
      );
    }

    if (!checkRateLimit(token, env)) {
      console.error(JSON.stringify({ traceId, path: url.pathname, event: 'rate_limited' }));
      return jsonOut(
        {
          ok: false,
          error: 'Rate-Limit erreicht – bitte kurz warten (429).',
          _debug: {
            traceId,
            durationMs: Date.now() - startedAt,
            model: 'none',
            hasAttachment: false,
            attachmentInfo: '',
            geminiStatus: 429,
            rawPreview: 'Rate-Limit erreicht.',
          },
        },
        429,
        origin,
        env
      );
    }

    // 1) POST /api/analyze -> Zentrale Gemini KI-Brücke mit strukturiertem Logging & _debug
    if (url.pathname === '/api/analyze' && request.method === 'POST') {
      const apiKey = String(env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        console.error(JSON.stringify({ traceId, event: 'missing_gemini_key' }));
        return jsonOut(
          {
            ok: false,
            error: 'GEMINI_API_KEY ist im Cloudflare Worker nicht konfiguriert.',
            _debug: {
              traceId,
              durationMs: Date.now() - startedAt,
              model: 'none',
              hasAttachment: false,
              attachmentInfo: '',
              geminiStatus: 500,
              rawPreview: 'Missing env.GEMINI_API_KEY',
            },
          },
          500,
          origin,
          env
        );
      }

      let contextCounts = undefined;
      let hasAttachment = false;
      let attachmentInfo = '';

      try {
        const payload = await request.json();
        const jsonMode = Boolean(payload.jsonMode);
        const responseSchema = payload.responseSchema || undefined;
        contextCounts = payload.contextCounts || undefined;

        const rawParts = [];
        if (Array.isArray(payload.parts) && payload.parts.length > 0) {
          rawParts.push(...payload.parts);
        } else if (payload.prompt) {
          let promptText = String(payload.prompt);
          if (Array.isArray(payload.kiRegeln) && payload.kiRegeln.length > 0) {
            promptText += `\n\nAKTIVE NUTZER-REGELN (KI_Regeln – strikt beachten!):\n${payload.kiRegeln
              .map((r, i) => `${i + 1}. ${r}`)
              .join('\n')}`;
          }
          rawParts.push({ text: promptText });

          if (payload.referenceImage?.base64 && payload.referenceImage?.mimeType) {
            rawParts.push({
              text: `REFERENZBILD dieses Zählers (bekannter Referenzwert: ${
                payload.referenceValue || 'siehe Bild'
              }). Vergleiche das neue Foto direkt mit diesem Referenzbild:`,
            });
            rawParts.push({
              inline_data: {
                mime_type: payload.referenceImage.mimeType,
                data: payload.referenceImage.base64,
              },
            });
          }

          if (payload.file?.base64 && payload.file?.mimeType) {
            rawParts.push({
              inline_data: {
                mime_type: payload.file.mimeType,
                data: payload.file.base64,
              },
            });
          }
        } else {
          return jsonOut(
            {
              ok: false,
              error: 'Kein Prompt oder Parts übergeben.',
              _debug: {
                traceId,
                durationMs: Date.now() - startedAt,
                model: 'none',
                hasAttachment: false,
                attachmentInfo: '',
                contextCounts,
                geminiStatus: 400,
                rawPreview: 'Empty prompt/parts payload',
              },
            },
            400,
            origin,
            env
          );
        }

        const sanitized = sanitizeParts(rawParts);
        hasAttachment = sanitized.hasAttachment;
        attachmentInfo = sanitized.attachmentInfo;

        console.log(
          JSON.stringify({
            traceId,
            event: 'analyze_start',
            tokenStatus: authCheck.mode,
            jsonMode,
            promptChars: sanitized.promptChars,
            hasAttachment,
            attachmentInfo,
            contextCounts,
          })
        );

        const outcome = await runGeminiFailover(
          apiKey,
          sanitized.cleanParts,
          jsonMode,
          responseSchema,
          traceId
        );

        const durationMs = Date.now() - startedAt;
        const debugPayload = {
          traceId,
          durationMs,
          model: outcome.model,
          hasAttachment,
          attachmentInfo,
          contextCounts,
          geminiStatus: outcome.geminiStatus,
          rawPreview: outcome.rawPreview,
        };

        if (!outcome.ok) {
          console.error(
            JSON.stringify({
              traceId,
              event: 'analyze_failed',
              durationMs,
              model: outcome.model,
              geminiStatus: outcome.geminiStatus,
              error: outcome.error,
            })
          );
          return jsonOut(
            { ok: false, error: outcome.error, _debug: debugPayload },
            502,
            origin,
            env
          );
        }

        let parsedResult = undefined;
        if (jsonMode) {
          try {
            const clean = outcome.text
              .replace(/^```json\s*/i, '')
              .replace(/^```\s*/i, '')
              .replace(/\s*```$/i, '')
              .trim();
            parsedResult = JSON.parse(clean);
          } catch {
            parsedResult = undefined;
          }
        }

        console.log(
          JSON.stringify({
            traceId,
            event: 'analyze_success',
            durationMs,
            model: outcome.model,
            geminiStatus: outcome.geminiStatus,
            responseChars: outcome.text.length,
          })
        );

        return jsonOut(
          {
            ok: true,
            text: outcome.text,
            result: parsedResult,
            model: outcome.model,
            _debug: debugPayload,
          },
          200,
          origin,
          env
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const durationMs = Date.now() - startedAt;
        console.error(JSON.stringify({ traceId, event: 'analyze_crash', durationMs, error: msg }));
        return jsonOut(
          {
            ok: false,
            error: msg,
            _debug: {
              traceId,
              durationMs,
              model: 'unknown',
              hasAttachment,
              attachmentInfo,
              contextCounts,
              geminiStatus: 500,
              rawPreview: msg.slice(0, 500),
            },
          },
          500,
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
        console.log(
          JSON.stringify({
            traceId,
            event: 'proxy_sheets',
            method,
            status: upstream.status,
            durationMs: Date.now() - startedAt,
          })
        );
        return new Response(text, {
          status: upstream.status,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...corsHeaders(origin, env),
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(JSON.stringify({ traceId, event: 'proxy_sheets_error', error: msg }));
        return jsonOut({ ok: false, error: `Proxy-Fehler: ${msg}` }, 502, origin, env);
      }
    }

    return jsonOut({ ok: false, error: 'Endpunkt nicht gefunden.' }, 404, origin, env);
  },
};
