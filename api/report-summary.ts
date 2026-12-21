/**
 * POST /api/report-summary — Patient Reports (PDFs) on Consultation Notes, staff.xzecure.com/dr.
 *
 * The browser reads each attached PDF locally with pdfjs-dist, removes repeated headers, condenses very
 * large reports and scrubs patient identifiers. It then sends ONE report per call:
 *   { fileName, pageCount, text?, images?: [{ base64, mimeType }], patientAge?, patientSex?, chiefComplaints? }
 * Reply: { ok: true, result: { reportTitle, importantFindings[], summaryText, isLargeReport, normalNote? }, model }
 *
 * Security / privacy: same staff session cookie (401 when not signed in), same-origin check and a per-user
 * rate limit, as /api/clinical-assist and /api/camp-extract. Report text/images are processed in memory
 * only and never stored. Identifiers are scrubbed again here before any AI call.
 * Providers: Google AI Studio gemini-3-flash-preview, gemini-3.1-flash-lite, gemma-4-31b-it,
 * gemma-4-26b-a4b-it, then OpenRouter google/gemma-4-31b-it:free, google/gemma-4-26b-a4b-it:free, and
 * nvidia/nemotron-3.5-super-vl:free ONLY for text-only reports (never for scanned page images).
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  buildReportMessages,
  extractJsonObject,
  normalizeReportSummary,
  sanitizeReportInput,
  type ReportSummaryInput,
  type ReportSummaryResult,
} from './_lib/reportSummary.js';

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 60;

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const GOOGLE_MODELS = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemma-4-31b-it', 'gemma-4-26b-a4b-it'] as const;
export const OPENROUTER_TEXT_MODELS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3.5-super-vl:free'] as const;
export const OPENROUTER_IMAGE_MODELS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'] as const;
const GOOGLE_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const MAX_BODY_CHARS = 4_400_000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX = 300;
const TOTAL_BUDGET_MS = 52000;
const GOOGLE_ATTEMPT_TIMEOUT_MS = 24000;
const OPENROUTER_ATTEMPT_TIMEOUT_MS = 22000;

export const REPORT_FAILURE = 'AI could not summarise this report just now. Try again in a minute, or type the key findings yourself.';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// ---------- Rate limit ----------

const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
  return fwd.split(',')[0]?.trim() || 'local';
}

export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (!origin) return fetchSite === 'same-origin';
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  return originHost === host;
}

// ---------- Staff session cookie (same scheme as api/staff-auth.ts and api/clinical-assist.ts; keep in sync) ----------

const SESSION_COOKIE = 'xzs_session';
const DEFAULT_PASSWORD_HASH = 'scrypt$16384$8$1$ZFKNwYRSVTrMm68/8IbNuw==$Q2j+vyDj6mIOlsA1WekeOaWnjI72DbjWcE/Mi1DQvXKwZOP1y9PEjjhdOsV4ViCK9LH+Eho6qT5AS/5kSf1kOQ==';

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return undefined;
}

export function verifyStaff(request: Request): { ok: true; user: string } | { ok: false; status: number } {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 200) return { ok: false, status: 401 };
  const dot = token.indexOf('.');
  if (dot <= 0) return { ok: false, status: 401 };
  const payload = token.slice(0, dot);
  if (!/^\d{1,12}$/.test(payload)) return { ok: false, status: 401 };
  const secret = (process.env.STAFF_SESSION_SECRET || '').trim();
  const hash = (process.env.STAFF_PASSWORD_HASH || '').trim() || DEFAULT_PASSWORD_HASH;
  const key = secret
    ? createHmac('sha256', 'xzecure-staff-session-key').update(secret).digest()
    : createHmac('sha256', 'xzecure-staff-session-fallback').update(hash).digest();
  const expected = Buffer.from(createHmac('sha256', key).update('v1.' + payload).digest('base64url'));
  const given = Buffer.from(token.slice(dot + 1));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, status: 401 };
  if (Number(payload) * 1000 <= Date.now()) return { ok: false, status: 401 };
  return { ok: true, user: 'kenil' };
}

// ---------- Providers ----------

export type ProviderKeys = { google: string; openrouter: string };
export function readProviderKeys(): ProviderKeys {
  return {
    google: (process.env.GOOGLE_AI_STUDIO_API_KEY || '').trim(),
    openrouter: (process.env.OPENROUTER_API_KEY || '').trim(),
  };
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] };

export function toGeminiRequest(messages: Array<{ role: string; content: unknown }>): { systemInstruction?: { parts: Array<{ text: string }> }; contents: GeminiContent[] } {
  const system: string[] = [];
  const contents: GeminiContent[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      if (typeof m.content === 'string') system.push(m.content);
      continue;
    }
    const parts: GeminiPart[] = [];
    if (typeof m.content === 'string') {
      parts.push({ text: m.content });
    } else if (Array.isArray(m.content)) {
      for (const p of m.content as Array<Record<string, unknown>>) {
        if (p?.type === 'text' && typeof p.text === 'string') parts.push({ text: p.text });
        else if (p?.type === 'image_url') {
          const url = (p.image_url as { url?: unknown } | undefined)?.url;
          const match = typeof url === 'string' ? /^data:(image\/(?:jpeg|jpg|png|webp));base64,([\s\S]+)$/.exec(url.trim()) : null;
          if (match) parts.push({ inlineData: { mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1], data: match[2].replace(/\s+/g, '') } });
        }
      }
    }
    if (parts.length) contents.push({ role: 'user', parts });
  }
  return system.length ? { systemInstruction: { parts: system.map((text) => ({ text })) }, contents } : { contents };
}

export function geminiAnswerText(data: unknown): string | null {
  const parts = (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown; thought?: unknown }> } }> } | null)?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts.filter((p) => p && p.thought !== true && typeof p.text === 'string').map((p) => p.text as string).join('').trim();
  return text || null;
}

type Attempt = { text: string | null; status: number };

function withTimeout(timeoutMs: number, signal: AbortSignal) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), timeoutMs);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);
  return {
    signal: timeout.signal,
    done: () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    },
  };
}

async function callGoogle(googleKey: string, model: string, messages: Array<{ role: string; content: unknown }>, timeoutMs: number, signal: AbortSignal): Promise<Attempt> {
  const t = withTimeout(timeoutMs, signal);
  try {
    const res = await fetch(GOOGLE_BASE + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      signal: t.signal,
      headers: { 'x-goog-api-key': googleKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...toGeminiRequest(messages),
        generationConfig: { temperature: 0.1, maxOutputTokens: 4000, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      console.error('report-summary google ai studio status', model, res.status);
      return { text: null, status: res.status };
    }
    return { text: geminiAnswerText(await res.json().catch(() => null)), status: 200 };
  } catch (err) {
    console.error('report-summary google ai studio error', model, err instanceof Error ? err.name : 'error');
    return { text: null, status: 0 };
  } finally {
    t.done();
  }
}

async function callOpenRouter(apiKey: string, model: string, messages: Array<{ role: string; content: unknown }>, timeoutMs: number, signal: AbortSignal): Promise<Attempt> {
  // Defence in depth: Nemotron is allowed only for text-only reports, never for scanned page images.
  const carriesImage = messages.some((m) => Array.isArray(m.content) && (m.content as Array<Record<string, unknown>>).some((p) => p?.type === 'image_url'));
  if (/nemotron/i.test(model) && carriesImage) return { text: null, status: 0 };
  const t = withTimeout(timeoutMs, signal);
  try {
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      signal: t.signal,
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://staff.xzecure.com',
        'X-Title': 'XzeCure Consultation Reports',
      },
      body: JSON.stringify({ model, stream: false, temperature: 0.1, max_tokens: 4000, messages, ...(/nemotron/i.test(model) ? { reasoning: { enabled: false } } : {}) }),
    });
    if (!res.ok) {
      console.error('report-summary openrouter status', model, res.status);
      return { text: null, status: res.status };
    }
    const data = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = data?.choices?.[0]?.message?.content;
    return { text: typeof content === 'string' && content.trim() ? content : null, status: 200 };
  } catch (err) {
    console.error('report-summary openrouter error', model, err instanceof Error ? err.name : 'error');
    return { text: null, status: 0 };
  } finally {
    t.done();
  }
}

export type ReportOutcome =
  | { ok: true; result: ReportSummaryResult; model: string; attempts: number }
  | { ok: false; attempts: number; rateLimited: boolean };

/** Models tried for this request. Image (scanned) requests never include Nemotron. */
export function openRouterChain(hasImages: boolean): string[] {
  return hasImages ? [...OPENROUTER_IMAGE_MODELS] : [...OPENROUTER_TEXT_MODELS];
}

export async function runReportSummary(
  keys: ProviderKeys,
  input: ReportSummaryInput,
  signal: AbortSignal,
  fetchers?: {
    google?: typeof callGoogle;
    openrouter?: typeof callOpenRouter;
  },
): Promise<ReportOutcome> {
  const messages = buildReportMessages(input);
  const hasImages = input.images.length > 0 && !input.text;
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let attempts = 0;
  let saw429 = false;
  const google = fetchers?.google ?? callGoogle;
  const openrouter = fetchers?.openrouter ?? callOpenRouter;

  const accept = (text: string | null) => normalizeReportSummary(extractJsonObject(text), input);

  if (keys.google) {
    for (const model of GOOGLE_MODELS) {
      if (signal.aborted || deadline - Date.now() < 4000) break;
      attempts++;
      const out = await google(keys.google, model, messages, Math.min(GOOGLE_ATTEMPT_TIMEOUT_MS, deadline - Date.now()), signal);
      if (out.status === 429) saw429 = true;
      const result = accept(out.text);
      if (result) return { ok: true, result, model: 'google-ai-studio/' + model, attempts };
    }
  }
  if (keys.openrouter) {
    for (const model of openRouterChain(hasImages)) {
      if (hasImages && /nemotron/i.test(model)) continue;
      if (signal.aborted || deadline - Date.now() < 4000) break;
      attempts++;
      const out = await openrouter(keys.openrouter, model, messages, Math.min(OPENROUTER_ATTEMPT_TIMEOUT_MS, deadline - Date.now()), signal);
      if (out.status === 429) saw429 = true;
      const result = accept(out.text);
      if (result) return { ok: true, result, model, attempts };
    }
  }
  return { ok: false, attempts, rateLimited: saw429 };
}

// ---------- Handler ----------

export async function handleReportSummary(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const staff = verifyStaff(request);
  if (!staff.ok) return json({ error: 'Please sign in again to analyse patient reports.' }, 401);
  if (!isSameOrigin(request)) return json({ error: 'This tool only works from staff.xzecure.com.' }, 403);
  if (rateLimited(staff.user + '|' + clientIp(request))) return json({ error: 'Too many report analyses in a short time. Wait a few minutes and try again.', code: 'rate_limited' }, 429);
  const keys = readProviderKeys();
  if (!keys.google && !keys.openrouter) return json({ error: 'AI report analysis is not set up on this server (AI key missing). You can still type the key findings yourself.', code: 'not_configured' }, 503);

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return json({ error: 'Could not read the report data.' }, 400);
  }
  if (rawText.length > MAX_BODY_CHARS) return json({ error: 'This report is too large to analyse. Try attaching fewer pages.' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return json({ error: 'Could not read the report data.' }, 400);
  }
  const input = sanitizeReportInput(parsed);
  if ('error' in input) return json({ error: input.error }, 400);

  const outcome = await runReportSummary(keys, input, request.signal ?? new AbortController().signal);
  if (outcome.ok) return json({ ok: true, result: outcome.result, model: outcome.model });
  if (outcome.rateLimited) return json({ error: 'The free AI quota is busy right now. Please retry in a minute.', code: 'upstream_rate_limited' }, 429);
  return json({ error: REPORT_FAILURE, code: 'unavailable' }, 502);
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleReportSummary(request);
    } catch (err) {
      console.error('report-summary failed', err instanceof Error ? err.message : 'error');
      return json({ error: REPORT_FAILURE }, 500);
    }
  },
};
