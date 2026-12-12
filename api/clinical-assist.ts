/**
 * POST /api/clinical-assist
 *
 * AI suggestions for the consultation page at staff.xzecure.com/dr.
 * Suggestions only: the browser never writes anything into the notes unless the doctor clicks.
 *
 * Security:
 * - Only signed-in, allowlisted staff can call it. The browser sends its Firebase ID token and we
 *   verify it with Google's Identity Toolkit before anything is sent to the model.
 * - Same-origin requests only, plus a small in-memory rate limit.
 * - OPENROUTER_API_KEY stays on the server. If it is missing, we return 503 and the page still works.
 * - Only clinical context is sent (age, sex, complaints, history, vitals, weight/height).
 *   No patient name, phone, address, or date of birth.
 *
 * Self-contained on purpose (no local imports) so the serverless bundle has nothing to trace.
 */

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 60;

export const DEFAULT_MODEL = 'google/gemma-4-31b-it:free';
export const DEFAULT_FALLBACK_MODEL = 'nvidia/nemotron-3.5-super-vl:free';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const ATTEMPT_TIMEOUT_MS = 28000;
const MAX_BODY_CHARS = 20000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;

/** Keep in sync with src/auth.ts (ALLOWED_STAFF_EMAILS). */
const STAFF_EMAILS = ['xzecure2022@gmail.com', 'kenil0703@gmail.com', 'xzebitop@xzecure.com', 'xzecurestaff@xzecure.com'];

/** Public Firebase web key (same value already shipped to the browser in src/firebase.ts). */
const FIREBASE_WEB_API_KEY_PUBLIC = 'AIzaSyD6vkmFz0rrzn-xpGQwfXq3Szx-x6Onp8I';

const EXAM_SYSTEMS = ['general', 'cvs', 'rs', 'cns', 'abdomen', 'local'] as const;
type ExamSystem = (typeof EXAM_SYSTEMS)[number];

export type AssistMode = 'full' | 'polish';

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
};

export type AssistResult = {
  refined_complaints: string;
  suggested_diagnoses: Array<{ name: string; rationale: string }>;
  suggested_examinations: Array<{ name: string; detail: string; system: ExamSystem }>;
  red_flags: string[];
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
  const mode: AssistMode = r.mode === 'polish' ? 'polish' : 'full';
  const complaints = str(r.complaints, 2000);
  if (!complaints) return { error: 'Add the brief complaints first, then ask for suggestions.' };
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
4. "red_flags": 2 to 5 short red flags to screen for that would need urgent escalation.
JSON shape:
{"refined_complaints":"string","suggested_diagnoses":[{"name":"string","rationale":"string"}],"suggested_examinations":[{"name":"string","detail":"string","system":"general"}],"red_flags":["string"]}`;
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
  if (mode === 'polish') return refined ? { refined_complaints: refined, suggested_diagnoses: [], suggested_examinations: [], red_flags: [] } : null;
  if (!refined && suggested_diagnoses.length === 0 && suggested_examinations.length === 0) return null;
  return { refined_complaints: refined, suggested_diagnoses, suggested_examinations, red_flags };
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

async function verifyStaff(request: Request): Promise<{ ok: true; email: string } | { ok: false; status: number }> {
  const header = request.headers.get('authorization') || '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  if (!token || token.length > 4096) return { ok: false, status: 401 };
  const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim() || FIREBASE_WEB_API_KEY_PUBLIC;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    });
    if (!res.ok) return { ok: false, status: 401 };
    const data = (await res.json().catch(() => null)) as { users?: Array<{ email?: string; disabled?: boolean }> } | null;
    const user = data?.users?.[0];
    const email = (user?.email || '').trim().toLowerCase();
    if (!email || user?.disabled || !STAFF_EMAILS.includes(email)) return { ok: false, status: 403 };
    return { ok: true, email };
  } catch {
    return { ok: false, status: 503 };
  }
}

// ---------- OpenRouter ----------

async function callModel(apiKey: string, models: string[], input: AssistInput, signal: AbortSignal): Promise<string | null> {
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
      max_tokens: mode === 'polish' ? 400 : 1100,
      messages: [
        { role: 'system', content: systemPrompt(mode) },
        { role: 'user', content: buildUserPrompt(input) },
      ],
    };
    if (models.length > 1) body.models = models.slice(1);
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
    return typeof content === 'string' && content.trim() ? content : null;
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

  const staff = await verifyStaff(request);
  if (!staff.ok) {
    const msg = staff.status === 503 ? 'Could not check your sign-in right now. Try again.' : 'Please sign in again to use AI suggestions.';
    return json({ error: msg }, staff.status);
  }
  if (rateLimited(`${staff.email}|${clientIp(request)}`)) {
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

  const { primary, fallback } = resolveModels();
  const attempts: string[][] = fallback ? [[primary, fallback], [fallback]] : [[primary]];
  for (const models of attempts) {
    if (request.signal?.aborted) break;
    const text = await callModel(apiKey, models, input, request.signal ?? new AbortController().signal);
    if (!text) continue;
    const result = normalizeResult(extractJsonObject(text), input.mode);
    if (result) return json({ ok: true, mode: input.mode, result });
    console.error('clinical-assist could not parse model JSON');
  }
  return json({ error: 'The AI is busy right now. Try again in a moment. Your notes are not affected.' }, 502);
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleAssist(request);
    } catch (err) {
      console.error('clinical-assist failed', err instanceof Error ? err.message : 'error');
      return json({ error: 'AI suggestions failed. Your notes are not affected.' }, 500);
    }
  },
};
