/**
 * POST /api/clinical-assist
 *
 * AI suggestions for the consultation page at staff.xzecure.com/dr.
 * Suggestions only: the browser never writes anything into the notes unless the doctor clicks.
 *
 * Security:
 * - Only signed-in staff can call it. The browser sends the signed staff session cookie set by
 *   /api/staff-auth, and we check its HMAC signature and expiry here.
 * - Same-origin requests only, plus a small in-memory rate limit.
 * - OPENROUTER_API_KEY stays on the server. If it is missing, we return 503 and the page still works.
 * - Only clinical context is sent (age, sex, complaints, history, vitals, weight/height; in advice mode
 *   also the doctor's diagnosis, medicine names and investigations).
 *   No patient name, phone, address, or date of birth.
 *
 * Self-contained on purpose (no local imports) so the serverless bundle has nothing to trace.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 60;

export const DEFAULT_MODEL = 'google/gemma-4-31b-it:free';
export const DEFAULT_FALLBACK_MODEL = 'nvidia/nemotron-3.5-super-vl:free';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const ATTEMPT_TIMEOUT_MS = 28000;
const MAX_BODY_CHARS = 20000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;

const EXAM_SYSTEMS = ['general', 'cvs', 'rs', 'cns', 'abdomen', 'local'] as const;
const INVESTIGATION_CATEGORIES = ['Blood', 'Imaging', 'ECG/Other'] as const;
type InvestigationCategory = (typeof INVESTIGATION_CATEGORIES)[number];

/** Map free-form model categories onto the three pills the panel shows. */
function investigationCategory(raw: unknown, name: string): InvestigationCategory {
  const c = String(raw || '').toLowerCase();
  const n = name.toLowerCase();
  if (/imag|radio|x-?ray|ct|mri|ultra|usg|doppler|echo|scan/.test(c) || /x-?ray|\bct\b|mri|ultra|usg|doppler|echo|scan/.test(n)) return 'Imaging';
  if (/ecg|ekg|other|urine|abg|pft|culture/.test(c) || /\becg\b|\bekg\b|urine|\babg\b|blood gas|spirometr|nerve conduction|\bncs\b|\bpft\b|sputum|swab|stool/.test(n)) return 'ECG/Other';
  return 'Blood';
}
type ExamSystem = (typeof EXAM_SYSTEMS)[number];

export type AssistMode = 'full' | 'polish' | 'advice';

export type AssistInput = {
  mode: AssistMode;
  age: string;
  gender: string;
  complaints: string;
  history: { conditions: string[]; additional: string };
  vitals: Record<string, string>;
  weightKg: string;
  heightFeet: string;
  heightInches: string;
  /** Advice mode only: what the doctor has already decided (clinical text only, no identifiers). */
  plan: { diagnosis: string; medicines: string[]; investigations: string };
};

export type AssistResult = {
  refined_complaints: string;
  suggested_diagnoses: Array<{ name: string; rationale: string }>;
  suggested_examinations: Array<{ name: string; detail: string; system: ExamSystem }>;
  suggested_investigations: Array<{ name: string; category: InvestigationCategory; rationale: string }>;
  red_flags: string[];
  /** Advice mode: short patient-friendly advice lines the doctor can edit, then apply. */
  patient_advice: string[];
  /** Advice mode: one line of follow-up wording. */
  follow_up: string;
};

const VITAL_KEYS = ['bp', 'pulse', 'rr', 'temp', 'spo2', 'rbs', 'pain', 'gcs'] as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
}

/** Validate and trim what the browser sent. Unknown fields are dropped. */
export function sanitizeInput(raw: unknown): AssistInput | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'Add the complaints first.' };
  const r = raw as Record<string, unknown>;
  const mode: AssistMode = r.mode === 'polish' ? 'polish' : r.mode === 'advice' ? 'advice' : 'full';
  const complaints = str(r.complaints, 2000);
  if (!complaints) return { error: 'Add the brief complaints first, then ask for suggestions.' };
  const pl = (r.plan && typeof r.plan === 'object' ? r.plan : {}) as Record<string, unknown>;
  const plan = {
    diagnosis: mode === 'advice' ? str(pl.diagnosis, 600) : '',
    medicines: mode === 'advice' && Array.isArray(pl.medicines) ? pl.medicines.map((m) => str(m, 80)).filter(Boolean).slice(0, 15) : [],
    investigations: mode === 'advice' ? str(pl.investigations, 600) : '',
  };
  const h = (r.history && typeof r.history === 'object' ? r.history : {}) as Record<string, unknown>;
  const conditions = Array.isArray(h.conditions)
    ? h.conditions.map((c) => str(c, 60)).filter(Boolean).slice(0, 30)
    : [];
  const v = (r.vitals && typeof r.vitals === 'object' ? r.vitals : {}) as Record<string, unknown>;
  const vitals: Record<string, string> = {};
  for (const k of VITAL_KEYS) {
    const val = str(v[k], 40);
    if (val) vitals[k] = val;
  }
  return {
    mode,
    age: str(r.age, 20),
    gender: str(r.gender, 20),
    complaints,
    history: { conditions, additional: str(h.additional, 1500) },
    vitals,
    weightKg: str(r.weightKg, 10),
    heightFeet: str(r.heightFeet, 4),
    heightInches: str(r.heightInches, 4),
    plan,
  };
}

const VITAL_LABELS: Record<string, string> = {
  bp: 'BP', pulse: 'Pulse', rr: 'Respiratory rate', temp: 'Temperature', spo2: 'SpO2', rbs: 'Random blood sugar', pain: 'Pain score', gcs: 'GCS',
};

export function buildUserPrompt(input: AssistInput): string {
  const lines: string[] = [];
  lines.push(`Age: ${input.age || 'not given'}`);
  lines.push(`Sex: ${input.gender || 'not given'}`);
  if (input.weightKg) lines.push(`Weight: ${input.weightKg} kg`);
  if (input.heightFeet) lines.push(`Height: ${input.heightFeet} ft ${input.heightInches || 0} in`);
  const vit = Object.entries(input.vitals).map(([k, val]) => `${VITAL_LABELS[k] || k} ${val}`);
  lines.push(`Vitals: ${vit.length ? vit.join(', ') : 'not recorded'}`);
  const hist = [input.history.conditions.join(', '), input.history.additional].filter(Boolean).join('; ');
  lines.push(`Past history: ${hist || 'not given'}`);
  lines.push(`Brief complaints as typed by the doctor: """${input.complaints}"""`);
  if (input.plan.diagnosis) lines.push(`Doctor's working diagnosis: ${input.plan.diagnosis}`);
  if (input.plan.medicines.length) lines.push(`Medicines the doctor has prescribed (names only): ${input.plan.medicines.join(', ')}`);
  if (input.plan.investigations) lines.push(`Investigations the doctor has advised: ${input.plan.investigations}`);
  return lines.join('\n');
}

const SHARED_RULES = `You help a consultant physician in Ahmedabad, India, who is writing a home-visit or office consultation note.
Your output is a SUGGESTION for the doctor, never a decision. The doctor decides everything.
Rules:
- Reply with ONE JSON object only. No markdown, no code fences, no text before or after.
- Use only the facts given. Never invent symptoms, durations, findings, or history that were not provided.
- Use concise, standard clinical English suitable for a printed prescription.
- Do not suggest medicines or doses.`;

export function systemPrompt(mode: AssistMode): string {
  if (mode === 'advice') {
    return `${SHARED_RULES}
Task: draft the patient-facing advice and follow-up wording for the printed consultation note. The doctor will read, edit and decide.
1. "patient_advice": 3 to 5 short lines in simple, polite English a patient and family can follow at home (fluids and diet, rest and activity, how to monitor, what to avoid). Each line under 18 words. Tie them to the complaints and the doctor's working diagnosis. Do not name new medicines, doses or brands; you may say "take the prescribed medicines as advised".
2. "follow_up": ONE line of follow-up wording: when to review (for example "after 3 days") and with which reports if investigations were advised, plus the 1 to 3 most important warning signs that need earlier review or an emergency visit. Under 40 words.
JSON shape: {"patient_advice":["string"],"follow_up":"string"}`;
  }
  if (mode === 'polish') {
    return `${SHARED_RULES}
Task: rewrite the doctor's brief complaints into clear, proper clinical wording for the "Presenting complaints" section.
Keep every complaint and duration that was typed; do not add new ones. Prefer a short line per complaint with its duration, e.g.
"Fever for 1 week.\\nHeadache for 1 week."
JSON shape: {"refined_complaints": "string"}`;
  }
  return `${SHARED_RULES}
Tasks:
1. "refined_complaints": rewrite the doctor's brief complaints into clear, proper clinical wording. Keep every complaint and duration; add nothing new. Prefer one short line per complaint with its duration.
2. "suggested_diagnoses": 3 to 5 differential diagnoses worth considering, most likely first. Each has "name" and a one-line "rationale" tied to the given complaints and vitals.
3. "suggested_examinations": 4 to 6 focused physical examinations or bedside checks to do. Each has "name" (short, e.g. "Neck stiffness / Kernig's sign"), "detail" (one short line on what to look for), and "system" which must be one of: "general", "cvs", "rs", "cns", "abdomen", "local".
4. "suggested_investigations": 4 to 6 targeted blood tests, ECG, or imaging studies to consider, most useful first. Each has "name" (short, e.g. "Serum potassium", "ECG", "Chest X-ray"), "category" which must be one of: "Blood", "Imaging", "ECG/Other", and a one-line "rationale" tied to the differentials.
5. "red_flags": 2 to 5 short red flags to screen for that would need urgent escalation.
Think broadly but stay relevant: include common causes and important can't-miss causes for the patient's age, sex, complaints and vitals (for example neurological, metabolic/electrolyte, cardiac, respiratory, endocrine, toxic, infectious or vascular causes where they fit). Do not list unrelated conditions.
JSON shape:
{"refined_complaints":"string","suggested_diagnoses":[{"name":"string","rationale":"string"}],"suggested_examinations":[{"name":"string","detail":"string","system":"general"}],"suggested_investigations":[{"name":"string","category":"Blood","rationale":"string"}],"red_flags":["string"]}`;
}

/** Pull the JSON object out of a model reply, even if it is wrapped in fences or prose. */
export function extractJsonObject(text: string): unknown {
  if (!text) return null;
  let t = text.trim();
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/.exec(t);
  if (fence) t = fence[1].trim();
  const tryParse = (s: string) => {
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const direct = tryParse(t);
  if (direct && typeof direct === 'object') return direct;
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const slice = t.slice(start, end + 1);
    const parsed = tryParse(slice) ?? tryParse(slice.replace(/,\s*([}\]])/g, '$1'));
    if (parsed && typeof parsed === 'object') return parsed;
  }
  return null;
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+\n/g, '\n').trim().slice(0, max) : '';
}

/** Normalise the model's JSON into exactly the shape the page renders. */
export function normalizeResult(raw: unknown, mode: AssistMode): AssistResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const refined = clip(r.refined_complaints ?? r.refinedComplaints, 1500);
  const dxRaw = Array.isArray(r.suggested_diagnoses) ? r.suggested_diagnoses : [];
  const exRaw = Array.isArray(r.suggested_examinations) ? r.suggested_examinations : [];
  const rfRaw = Array.isArray(r.red_flags) ? r.red_flags : [];
  const invRaw = Array.isArray(r.suggested_investigations) ? r.suggested_investigations : [];
  const suggested_diagnoses = dxRaw
    .map((d) => (typeof d === 'string' ? { name: clip(d, 120), rationale: '' } : { name: clip((d as any)?.name, 120), rationale: clip((d as any)?.rationale, 240) }))
    .filter((d) => d.name)
    .slice(0, 5);
  const suggested_examinations = exRaw
    .map((e) => {
      if (typeof e === 'string') return { name: clip(e, 120), detail: '', system: 'general' as ExamSystem };
      const sys = String((e as any)?.system || '').toLowerCase().trim();
      const system: ExamSystem = (EXAM_SYSTEMS as readonly string[]).includes(sys) ? (sys as ExamSystem) : 'general';
      return { name: clip((e as any)?.name, 120), detail: clip((e as any)?.detail, 240), system };
    })
    .filter((e) => e.name)
    .slice(0, 6);
  const red_flags = rfRaw.map((f) => clip(f, 140)).filter(Boolean).slice(0, 5);
  const suggested_investigations = invRaw
    .map((v) => {
      if (typeof v === 'string') return { name: clip(v, 120), category: investigationCategory('', v), rationale: '' };
      const name = clip((v as any)?.name, 120);
      return { name, category: investigationCategory((v as any)?.category, name), rationale: clip((v as any)?.rationale, 240) };
    })
    .filter((v) => v.name)
    .slice(0, 6);
  const advRaw = Array.isArray(r.patient_advice) ? r.patient_advice : typeof r.patient_advice === 'string' ? r.patient_advice.split(/\n+/) : [];
  const seenAdvice = new Set<string>();
  const patient_advice = advRaw
    .map((a) => clip(a, 200).replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((a) => {
      const k = a.toLowerCase();
      if (!a || seenAdvice.has(k)) return false;
      seenAdvice.add(k);
      return true;
    })
    .slice(0, 5);
  const follow_up = clip(r.follow_up ?? r.followUp, 300).replace(/\s*\n+\s*/g, ' ');
  const empty: AssistResult = { refined_complaints: '', suggested_diagnoses: [], suggested_examinations: [], suggested_investigations: [], red_flags: [], patient_advice: [], follow_up: '' };
  if (mode === 'polish') return refined ? { ...empty, refined_complaints: refined } : null;
  if (mode === 'advice') return patient_advice.length || follow_up ? { ...empty, patient_advice, follow_up } : null;
  if (!refined && suggested_diagnoses.length === 0 && suggested_examinations.length === 0) return null;
  return { ...empty, refined_complaints: refined, suggested_diagnoses, suggested_examinations, suggested_investigations, red_flags };
}

/** Medicine doses are never suggested. Catches "500 mg", "5 ml", "1 g", "10 units", but not lab values such as "212 mg/dL" or "12 g/dL". */
const DOSE_PATTERN = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|ml|g|gm|iu|units?)\b(?!\s*\/)/i;

/**
 * Check a normalised result before the doctor sees it. Returns the problem in plain words
 * (sent back to the model on the one retry), or null when the result is usable.
 */
export function validateResult(result: AssistResult, input: AssistInput): string | null {
  if (input.mode === 'polish') {
    if (!result.refined_complaints) return 'refined_complaints was empty';
    if (result.refined_complaints.length > input.complaints.length * 4 + 300) return 'refined_complaints added far more than was typed; keep only the given complaints';
    return null;
  }
  if (input.mode === 'advice') {
    if (result.patient_advice.length < 2) return 'patient_advice needs 3 to 5 short lines';
    if (!result.follow_up) return 'follow_up was empty';
    if ([...result.patient_advice, result.follow_up].some((t) => DOSE_PATTERN.test(t))) return 'it included a medicine dose; never give doses';
    return null;
  }
  if (!result.refined_complaints) return 'refined_complaints was empty';
  if (result.suggested_diagnoses.length < 2) return 'suggested_diagnoses needs 3 to 5 items';
  if (result.suggested_examinations.length < 2) return 'suggested_examinations needs 4 to 6 items';
  if (result.suggested_investigations.length < 1) return 'suggested_investigations needs 4 to 6 items';
  const texts = [
    ...result.suggested_diagnoses.map((d) => d.rationale),
    ...result.suggested_examinations.map((e) => e.detail),
    ...result.suggested_investigations.map((v) => v.rationale),
    ...result.red_flags,
  ];
  if (texts.some((t) => DOSE_PATTERN.test(t))) return 'it included a medicine dose; never give doses';
  return null;
}

// ---------- request guards ----------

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
  if (hits.size > 2000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
  }
  return false;
}

function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
  return fwd.split(',')[0]?.trim() || 'local';
}

/** Browser requests must come from this same site (staff domain, a preview of it, or localhost). */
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

// ---------- OpenRouter ----------

type ChatMessage = { role: 'assistant' | 'user'; content: string };

async function callModel(apiKey: string, models: string[], input: AssistInput, signal: AbortSignal, followUp: ChatMessage[] = []): Promise<string | null> {
  const mode = input.mode;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), ATTEMPT_TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);
  try {
    const body: Record<string, unknown> = {
      model: models[0],
      stream: false,
      temperature: 0.2,
      max_tokens: mode === 'polish' ? 400 : mode === 'advice' ? 700 : 1800,
      messages: [
        { role: 'system', content: systemPrompt(mode) },
        { role: 'user', content: buildUserPrompt(input) },
        ...followUp,
      ],
    };
    if (models.length > 1) body.models = models.slice(1);
    // Nemotron is a reasoning model: left alone it can spend the whole token budget thinking and return
    // empty content. Turning reasoning off gives valid JSON in a few seconds.
    // This also applies when OpenRouter routes to Nemotron as the fallback inside the first request.
    if (models.some((m) => /nemotron/i.test(m))) body.reasoning = { enabled: false };
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      signal: timeout.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://staff.xzecure.com',
        'X-Title': 'XzeCure Consultation Assist',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error('clinical-assist upstream status', res.status);
      return null;
    }
    const data = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) return content;
    console.error('clinical-assist empty reply');
    return null;
  } catch (err) {
    console.error('clinical-assist upstream error', err instanceof Error ? err.name : 'error');
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

function resolveModels(): { primary: string; fallback: string | null } {
  const primary = (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_MODEL;
  const fb = (process.env.OPENROUTER_FALLBACK_MODEL || '').trim() || DEFAULT_FALLBACK_MODEL;
  return { primary, fallback: fb === primary ? null : fb };
}

export async function handleAssist(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!isSameOrigin(request)) return json({ error: 'This tool only works from staff.xzecure.com.' }, 403);

  const staff = verifyStaff(request);
  if (!staff.ok) {
    const msg = 'Please sign in again to use AI suggestions.';
    return json({ error: msg }, staff.status);
  }
  if (rateLimited(`${staff.user}|${clientIp(request)}`)) {
    return json({ error: 'Too many AI requests in a short time. Wait a few minutes and try again.' }, 429);
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return json({ error: 'AI suggestions are not set up yet on this server (OpenRouter key missing). Your notes are not affected.', code: 'not_configured' }, 503);
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return json({ error: 'Could not read the request.' }, 400);
  }
  if (rawText.length > MAX_BODY_CHARS) return json({ error: 'The note is too long for AI suggestions. Shorten the complaints.' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return json({ error: 'Could not read the request.' }, 400);
  }
  const input = sanitizeInput(parsed);
  if ('error' in input) return json({ error: input.error }, 400);

  const outcome = await runAssist(apiKey, input, request.signal ?? new AbortController().signal);
  if (outcome.ok) return json({ ok: true, mode: input.mode, result: outcome.result });
  return json({ error: GENTLE_FAILURE, code: 'unavailable' }, 502);
}

export const GENTLE_FAILURE = 'AI suggestions are not available just now. Your notes are safe and unchanged: please carry on as usual, and try again in a minute if you like.';

/**
 * Ask the model, validate the reply, and retry once with the problem explained.
 * If the primary model (with OpenRouter's fallback routing) still gives nothing usable, try the fallback model alone.
 * Exported so a local preview server can run the same logic without the staff cookie.
 */
export async function runAssist(apiKey: string, input: AssistInput, signal: AbortSignal): Promise<{ ok: true; result: AssistResult; attempts: number } | { ok: false; attempts: number }> {
  const { primary, fallback } = resolveModels();
  const groups: string[][] = fallback ? [[primary, fallback], [fallback]] : [[primary]];
  let attempts = 0;
  for (const models of groups) {
    let followUp: ChatMessage[] = [];
    for (let round = 0; round < 2; round++) {
      if (signal.aborted) return { ok: false, attempts };
      attempts++;
      const text = await callModel(apiKey, models, input, signal, followUp);
      if (!text) break; // upstream error or timeout: move on to the next model group
      const result = normalizeResult(extractJsonObject(text), input.mode);
      const problem = result ? validateResult(result, input) : 'the reply was not one valid JSON object in the requested shape';
      if (result && !problem) return { ok: true, result, attempts };
      console.error('clinical-assist reply rejected:', problem);
      followUp = [
        { role: 'assistant', content: text.slice(0, 4000) },
        { role: 'user', content: `That reply could not be used because ${problem}. Reply again with ONE valid JSON object only, in exactly the requested shape, following every rule.` },
      ];
    }
  }
  return { ok: false, attempts };
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleAssist(request);
    } catch (err) {
      console.error('clinical-assist failed', err instanceof Error ? err.message : 'error');
      return json({ error: GENTLE_FAILURE }, 500);
    }
  },
};
