/**
 * POST /api/consult-media-ai
 *
 * Short, objective AI description of a clinical image, or of a clinical video clip (sent as
 * evenly spaced key frames), for the consultation page at staff.xzecure.com/dr.
 * The description is a draft: the doctor reviews and edits it before it goes on the record.
 *
 * Request (JSON):
 *   { "type": "image", "image": "data:image/jpeg;base64,...", "context"?: "complaints / body part" }
 *   { "type": "video", "frames": [{ "t": 0, "image": "data:image/jpeg;base64,..." }, ...], "duration"?: 8.2, "context"?: "..." }
 * Reply: { ok: true, description: string, model: string }
 *
 * Security / privacy: same staff session cookie, same-origin and rate limit as /api/clinical-assist.
 * Providers: Google AI Studio gemini-3-flash-preview, gemini-3.1-flash-lite, gemma-4-31b-it, gemma-4-26b-a4b-it, then OpenRouter Gemma 4 31B / 26B free. Never Nemotron.
 * Media is processed in memory only and never stored. The browser sends only the media and an optional
 * short clinical context; no patient name, phone, address or date of birth.
 * Self-contained (no local imports) so the serverless bundle has nothing to trace.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 60;

export const DEFAULT_MODEL = 'google/gemma-4-31b-it:free';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const ATTEMPT_TIMEOUT_MS = 25000;
const MAX_BODY_CHARS = 4_200_000; // under Vercel's 4.5 MB request limit
const MAX_IMAGE_CHARS = 1_500_000; // one base64 data URL (~1.1 MB binary)
const MAX_FRAMES = 8;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 60;

export type MediaFrame = { t: number; image: string };
export type MediaInput =
  | { type: 'image'; image: string; context: string }
  | { type: 'video'; frames: MediaFrame[]; duration: number; context: string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
}

const DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/;

function validImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (v.length < 100 || v.length > MAX_IMAGE_CHARS || !DATA_URL.test(v)) return null;
  return v;
}

export function sanitizeMediaInput(raw: unknown): MediaInput | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'No media received.' };
  const r = raw as Record<string, unknown>;
  const context = str(r.context, 600);
  if (r.type === 'video') {
    if (!Array.isArray(r.frames)) return { error: 'No video frames received.' };
    const frames: MediaFrame[] = [];
    for (const f of r.frames.slice(0, MAX_FRAMES)) {
      const o = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
      const image = validImage(o.image);
      if (!image) continue;
      const t = typeof o.t === 'number' && Number.isFinite(o.t) ? Math.max(0, Math.round(o.t * 10) / 10) : frames.length;
      frames.push({ t, image });
    }
    if (frames.length < 2) return { error: 'Could not read enough frames from this video. Try another clip.' };
    frames.sort((a, b) => a.t - b.t);
    const duration = typeof r.duration === 'number' && Number.isFinite(r.duration) ? Math.max(0, Math.min(60, r.duration)) : frames[frames.length - 1].t;
    return { type: 'video', frames, duration, context };
  }
  const image = validImage(r.image);
  if (!image) return { error: 'Could not read this image. Please try a JPEG or PNG photo.' };
  return { type: 'image', image, context };
}

const IMAGE_SYSTEM = `You are assisting a doctor during a home-visit consultation by drafting a short description of a clinical photograph.
Rules:
- Describe only what is visibly observable in the photo: body region, side if clear, contour, swelling, deformity, colour, bruising, wounds, rashes, dressings, tubes, posture, or what a device/report in the image shows.
- 1 to 2 crisp sentences, clinical English, under 40 words in total.
- You may add "suggestive of ..." or "consistent with ..." for an appearance, but never state a definitive diagnosis.
- Do not guess the patient's identity, age or history. Do not mention that you are an AI. Do not give treatment advice.
- If the image is unclear or not clinical, say so briefly.
- Reply with ONE JSON object only: {"description":"string"}`;

const VIDEO_SYSTEM = `You are assisting a doctor during a home-visit consultation by drafting a short description of a short clinical video.
You receive ordered still frames taken from the clip, each labelled with its time in seconds.
Rules:
- Describe the dynamic physical finding across the frames: for example gait, tremor, involuntary movements, respiratory effort, work of breathing, chest movement symmetry, joint range of motion, limb movement or weakness, speech or facial symmetry, seizures or posturing.
- Compare earlier and later frames to describe change over time where visible.
- 1 to 2 concise clinical sentences, under 45 words in total.
- You may say "suggestive of ..." but never state a definitive diagnosis.
- Do not guess identity. Do not mention that you are an AI. Do not give treatment advice.
- Reply with ONE JSON object only: {"description":"string"}`;

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export function buildMessages(input: MediaInput): Array<{ role: 'system' | 'user'; content: string | Part[] }> {
  const ctx = input.context ? `Clinical context typed by the doctor (may be empty): """${input.context}"""\n` : '';
  if (input.type === 'image') {
    return [
      { role: 'system', content: IMAGE_SYSTEM },
      { role: 'user', content: [{ type: 'text', text: `${ctx}Draft the short clinical description of this photograph.` }, { type: 'image_url', image_url: { url: input.image } }] },
    ];
  }
  const parts: Part[] = [{ type: 'text', text: `${ctx}This clip is about ${input.duration.toFixed(1)} seconds long. ${input.frames.length} frames follow in time order.` }];
  input.frames.forEach((f, i) => {
    parts.push({ type: 'text', text: `Frame ${i + 1} at ${f.t.toFixed(1)} s:` });
    parts.push({ type: 'image_url', image_url: { url: f.image } });
  });
  parts.push({ type: 'text', text: 'Draft the short clinical description of the dynamic finding across these frames.' });
  return [
    { role: 'system', content: VIDEO_SYSTEM },
    { role: 'user', content: parts },
  ];
}

function extractJsonObject(text: string): unknown {
  let t = text.trim();
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/.exec(t);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/** Clean the model's description: one or two sentences, no markdown, bounded length. */
export function cleanDescription(text: string | null): string {
  if (!text) return '';
  const obj = extractJsonObject(text) as { description?: unknown } | null;
  let d = obj && typeof obj.description === 'string' ? obj.description : '';
  if (!d) {
    // Plain-text fallback if the model ignored the JSON instruction.
    const plain = text.replace(/```[a-z]*|\**/gi, '').trim();
    if (plain && !plain.startsWith('{') && plain.length < 600) d = plain;
  }
  d = d.replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (d.length > 400) d = d.slice(0, 400).replace(/\s+\S*$/, '') + '…';
  return d;
}

// ---------- Google AI Studio (Gemma 4 direct, native generateContent) ----------
// Used first when GOOGLE_AI_STUDIO_API_KEY is set, so requests use the clinic's own quota instead of
// OpenRouter's shared free pool. The key is read from the environment only and is never logged.

export const GOOGLE_MODELS = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemma-4-31b-it', 'gemma-4-26b-a4b-it'] as const;
const GOOGLE_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

export type ProviderKeys = { google: string; openrouter: string };
export function readProviderKeys(): ProviderKeys {
  return {
    google: (process.env.GOOGLE_AI_STUDIO_API_KEY || '').trim(),
    openrouter: (process.env.OPENROUTER_API_KEY || '').trim(),
  };
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] };

/** Convert OpenAI-style chat messages (text or image_url data URLs) into Gemini native contents. */
export function toGeminiRequest(messages: Array<{ role: string; content: unknown }>): { systemInstruction?: { parts: Array<{ text: string }> }; contents: GeminiContent[] } {
  const system: string[] = [];
  const contents: GeminiContent[] = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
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
    if (parts.length) contents.push({ role, parts });
  }
  return system.length ? { systemInstruction: { parts: system.map((text) => ({ text })) }, contents } : { contents };
}

/** Take only the answer parts; Gemma 4 may also return separate "thought" parts, which are dropped. */
export function geminiAnswerText(data: unknown): string | null {
  const parts = (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown; thought?: unknown }> } }> } | null)?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts.filter((p) => p && p.thought !== true && typeof p.text === 'string').map((p) => p.text as string).join('').trim();
  return text || null;
}

async function callGoogle(googleKey: string, model: string, messages: Array<{ role: string; content: unknown }>, maxTokens: number, timeoutMs: number, signal: AbortSignal, tag: string): Promise<{ text: string | null; status: number }> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), timeoutMs);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);
  try {
    const res = await fetch(GOOGLE_BASE + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      signal: timeout.signal,
      headers: { 'x-goog-api-key': googleKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...toGeminiRequest(messages),
        generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      console.error(tag, 'google ai studio status', model, res.status);
      return { text: null, status: res.status };
    }
    return { text: geminiAnswerText(await res.json().catch(() => null)), status: 200 };
  } catch (err) {
    console.error(tag, 'google ai studio error', model, err instanceof Error ? err.name : 'error');
    return { text: null, status: 0 };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Image/video model chain: Gemma 4 31B first, then Gemma 4 26B. Nemotron is never used for media.
 * OPENROUTER_MODEL can override the primary; OPENROUTER_VISION_FALLBACK_MODEL can override the second.
 */
export const DEFAULT_VISION_FALLBACK_MODEL = 'google/gemma-4-26b-a4b-it:free';

function resolveModels(): string[][] {
  const primary = (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_MODEL;
  let fb = (process.env.OPENROUTER_VISION_FALLBACK_MODEL || '').trim() || DEFAULT_VISION_FALLBACK_MODEL;
  if (/nemotron/i.test(fb)) fb = DEFAULT_VISION_FALLBACK_MODEL;
  return fb && fb !== primary ? [[primary], [fb], [primary, fb]] : [[primary], [primary]];
}

async function callModel(apiKey: string, models: string[], input: MediaInput, signal: AbortSignal): Promise<{ text: string | null; model: string; status: number }> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), ATTEMPT_TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);
  try {
    const body: Record<string, unknown> = {
      model: models[0],
      stream: false,
      temperature: 0.2,
      max_tokens: 300,
      messages: buildMessages(input),
    };
    if (models.length > 1) body.models = models.slice(1);
    if (models.some((m) => /nemotron/i.test(m))) body.reasoning = { enabled: false };
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      signal: timeout.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://staff.xzecure.com',
        'X-Title': 'XzeCure Consultation Media',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error('consult-media-ai upstream status', res.status);
      return { text: null, model: models[0], status: res.status };
    }
    const data = (await res.json().catch(() => null)) as { model?: string; choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = data?.choices?.[0]?.message?.content;
    return { text: typeof content === 'string' && content.trim() ? content : null, model: data?.model || models[0], status: 200 };
  } catch (err) {
    console.error('consult-media-ai upstream error', err instanceof Error ? err.name : 'error');
    return { text: null, model: models[0], status: 0 };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

const TOTAL_BUDGET_MS = 54000; // stay under the 60 s function limit
// Gemini 3 models answer in ~1-3 s; later Gemma models can be slow or hang under load, so cap them.
const GOOGLE_ATTEMPT_TIMEOUT_MS = 18000;

/**
 * Image/video order (when GOOGLE_AI_STUDIO_API_KEY is set), tried one after another:
 *   Google AI Studio gemini-3-flash-preview, gemini-3.1-flash-lite, gemma-4-31b-it, gemma-4-26b-a4b-it;
 * then OpenRouter google/gemma-4-31b-it:free, then google/gemma-4-26b-a4b-it:free.
 * Nemotron is never used for image or video.
 */
export async function runMediaAnalysis(keys: ProviderKeys | string, input: MediaInput, signal: AbortSignal): Promise<{ ok: true; description: string; model: string; attempts: number } | { ok: false; attempts: number }> {
  const k: ProviderKeys = typeof keys === 'string' ? { google: '', openrouter: keys } : keys;
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let attempts = 0;
  if (k.google) {
    const messages = buildMessages(input);
    for (const model of GOOGLE_MODELS) {
      if (signal.aborted || deadline - Date.now() < 4000) break;
      attempts++;
      const out = await callGoogle(k.google, model, messages, 1200, Math.min(GOOGLE_ATTEMPT_TIMEOUT_MS, deadline - Date.now()), signal, 'consult-media-ai');
      const description = cleanDescription(out.text);
      if (description) return { ok: true, description, model: `google-ai-studio/${model}`, attempts };
    }
  }
  if (k.openrouter) {
    for (const models of resolveModels()) {
      if (signal.aborted || deadline - Date.now() < 4000) break;
      attempts++;
      const out = await callModel(k.openrouter, models, input, signal);
      const description = cleanDescription(out.text);
      if (description) return { ok: true, description, model: out.model, attempts };
    }
  }
  return { ok: false, attempts };
}

// ---------- Rate limit & same-origin ----------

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

// ---------- Staff session cookie (same scheme as api/staff-auth.ts; keep in sync) ----------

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

function verifyStaff(request: Request): { ok: true; user: string } | { ok: false; status: number } {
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
  const expected = Buffer.from(createHmac('sha256', key).update(`v1.${payload}`).digest('base64url'));
  const given = Buffer.from(token.slice(dot + 1));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, status: 401 };
  if (Number(payload) * 1000 <= Date.now()) return { ok: false, status: 401 };
  return { ok: true, user: 'kenil' };
}

export const MEDIA_FAILURE = 'AI could not describe this media just now. Please type a short description yourself, or tap Re-analyze in a minute.';

export async function handleMedia(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!isSameOrigin(request)) return json({ error: 'This tool only works from staff.xzecure.com.' }, 403);
  const staff = verifyStaff(request);
  if (!staff.ok) return json({ error: 'Please sign in again to use AI descriptions.' }, staff.status);
  if (rateLimited(`${staff.user}|${clientIp(request)}`)) return json({ error: 'Too many AI requests in a short time. Wait a few minutes and try again.' }, 429);
  const keys = readProviderKeys();
  if (!keys.google && !keys.openrouter) return json({ error: 'AI descriptions are not set up on this server (AI key missing). Please type the description yourself.', code: 'not_configured' }, 503);

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return json({ error: 'Could not read the upload.' }, 400);
  }
  if (rawText.length > MAX_BODY_CHARS) return json({ error: 'This media is too large to analyse. Please try again.' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return json({ error: 'Could not read the upload.' }, 400);
  }
  const input = sanitizeMediaInput(parsed);
  if ('error' in input) return json({ error: input.error }, 400);
  const outcome = await runMediaAnalysis(keys, input, request.signal ?? new AbortController().signal);
  if (outcome.ok) return json({ ok: true, description: outcome.description, model: outcome.model });
  return json({ error: MEDIA_FAILURE, code: 'unavailable' }, 502);
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleMedia(request);
    } catch (err) {
      console.error('consult-media-ai failed', err instanceof Error ? err.message : 'error');
      return json({ error: MEDIA_FAILURE }, 500);
    }
  },
};
