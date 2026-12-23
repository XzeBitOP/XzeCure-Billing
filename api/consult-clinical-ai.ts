/**
 * POST /api/consult-clinical-ai
 *
 * AI clinical reasoning for the consultation page at staff.xzecure.com/dr.
 * Suggestions only: the browser never writes anything into the notes unless the doctor clicks.
 * The page asks for differentials only when the doctor taps Start interpretation.
 *
 * mode "differentials": ranked differential diagnoses from the anonymized clinical picture
 *   (age, sex, complaints, vitals, history, examination, finalized image/video findings, report key findings).
 * mode "workup_and_plan": for the differential(s) the doctor selected, suggested blood
 *   investigations, imaging, and guideline-based medications for the doctor to review.
 *
 * Security / privacy: same staff session cookie, same-origin check as /api/clinical-assist.
 * Only anonymized clinical text is sent to Google AI Studio or OpenRouter. No patient name, phone, address or DOB.
 * Self-contained (no local imports) so the serverless bundle has nothing to trace.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 60;

export const DEFAULT_MODEL = 'google/gemma-4-31b-it:free';
export const DEFAULT_FALLBACK_MODEL = 'nvidia/nemotron-3.5-super-vl:free';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const ATTEMPT_TIMEOUT_MS = 26000;
const MAX_BODY_CHARS = 20000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 120;

export type ClinicalMode = 'differentials' | 'workup_and_plan';
export type Likelihood = 'High' | 'Moderate' | 'Consider';

export type ClinicalContext = {
  age: string;
  sex: string;
  complaints: string;
  vitals: Record<string, string>;
  history: string;
  examNotes: string;
  mediaFindings: string[];
  weightKg: string;
  reportFindings: string;
};

export type ClinicalInput = ClinicalContext & { mode: ClinicalMode; selectedDiagnoses: string[] };

export type Differential = { name: string; likelihood: Likelihood; rationale: string; redFlags: string[] };
export type DifferentialsResult = { differentials: Differential[]; refinedWith: string[] };
export type WorkupResult = {
  bloodInvestigations: Array<{ name: string; reason: string }>;
  imaging: Array<{ name: string; reason: string }>;
  medications: Array<{ drug: string; dose: string; frequency: string; duration: string; guidelineNote: string; caution: string }>;
};
export type ClinicalResult = DifferentialsResult | WorkupResult;

const VITAL_KEYS = ['bp', 'pulse', 'rr', 'temp', 'spo2', 'rbs', 'pain', 'gcs'] as const;
const VITAL_LABELS: Record<string, string> = {
  bp: 'BP', pulse: 'Pulse', rr: 'Respiratory rate', temp: 'Temperature', spo2: 'SpO2', rbs: 'Random blood sugar', pain: 'Pain score', gcs: 'GCS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function multiline(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
}

export function sanitizeClinicalInput(raw: unknown): ClinicalInput | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'Enter the clinical details first.' };
  const r = raw as Record<string, unknown>;
  const mode: ClinicalMode = r.mode === 'workup_and_plan' ? 'workup_and_plan' : 'differentials';
  const complaints = multiline(r.complaints, 2000);
  const mediaFindings = Array.isArray(r.mediaFindings) ? r.mediaFindings.map((m) => str(m, 400)).filter(Boolean).slice(0, 6) : [];
  const reportFindings = multiline(r.reportFindings, 3500);
  const history = multiline(r.history, 1500);
  const examNotes = multiline(r.examNotes, 2000);
  const v = (r.vitals && typeof r.vitals === 'object' ? r.vitals : {}) as Record<string, unknown>;
  const vitals: Record<string, string> = {};
  for (const k of VITAL_KEYS) {
    const val = str(v[k], 40);
    if (val) vitals[k] = val;
  }
  const hasDetails = !!(complaints || mediaFindings.length || reportFindings || history || examNotes || Object.keys(vitals).length);
  if (!hasDetails && mode !== 'workup_and_plan') return { error: 'Enter the clinical details first.' };
  const selectedDiagnoses = Array.isArray(r.selectedDiagnoses) ? r.selectedDiagnoses.map((d) => str(d, 120)).filter(Boolean).slice(0, 6) : [];
  if (mode === 'workup_and_plan' && !selectedDiagnoses.length) return { error: 'Select at least one differential diagnosis.' };
  if (!hasDetails && !selectedDiagnoses.length) return { error: 'Enter the clinical details first.' };
  return {
    mode,
    age: str(r.age, 20),
    sex: str(r.sex ?? r.gender, 20),
    complaints,
    vitals,
    history,
    examNotes,
    mediaFindings,
    weightKg: str(r.weightKg, 10),
    reportFindings,
    selectedDiagnoses,
  };
}

/** Which signals the differential list is based on. Computed here, not trusted from the model. */
export function refinedWith(input: ClinicalContext): string[] {
  const out = ['Complaints'];
  if (Object.keys(input.vitals).length) out.push('Vitals');
  if (input.history.trim()) out.push('History');
  if (input.examNotes.trim()) out.push('Examination');
  if (input.mediaFindings.length) out.push('Clinical Media');
  if (input.reportFindings.trim()) out.push('Report Findings');
  if (!input.complaints.trim()) out.shift();
  return out;
}

function contextLines(input: ClinicalInput): string {
  const lines: string[] = [];
  lines.push(`Age: ${input.age || 'not given'}`);
  lines.push(`Sex: ${input.sex || 'not given'}`);
  if (input.weightKg) lines.push(`Weight: ${input.weightKg} kg`);
  lines.push(`Presenting complaints: """${input.complaints || 'not given'}"""`);
  const vit = Object.entries(input.vitals).map(([k, val]) => `${VITAL_LABELS[k] || k} ${val}`);
  lines.push(`Vitals: ${vit.length ? vit.join(', ') : 'not recorded'}`);
  lines.push(`History, comorbidities, allergies and current medicines: ${input.history || 'not given'}`);
  lines.push(`Examination findings: ${input.examNotes || 'not recorded'}`);
  lines.push(`Clinical photo / video findings (doctor-reviewed descriptions): ${input.mediaFindings.length ? input.mediaFindings.map((m, i) => `(${i + 1}) ${m}`).join(' ') : 'none'}`);
  if (input.reportFindings.trim()) lines.push(`Key findings from the patient's attached reports (doctor-reviewed, anonymized): """${input.reportFindings.trim()}"""`);
  if (input.mode === 'workup_and_plan') lines.push(`Differential diagnosis(es) selected by the doctor: ${input.selectedDiagnoses.join('; ')}`);
  return lines.join('\n');
}

const SHARED = `You are a clinical decision-support assistant for a qualified doctor doing home visits in India (adults and children).
The doctor reviews every suggestion and makes all decisions.
Rules:
- Reply with ONE JSON object only. No markdown, no code fences, no text before or after.
- Use only the facts given. Never invent symptoms, durations, findings, vitals or history.
- Use concise, standard clinical English.
- The setting is a home visit: prefer what can reasonably be started or arranged from home, and flag when hospital care is needed.`;

export function systemPrompt(mode: ClinicalMode): string {
  if (mode === 'workup_and_plan') {
    return `${SHARED}
Task: for the differential diagnosis(es) the doctor selected, suggest the workup and initial treatment to consider.
1. "bloodInvestigations": 3 to 6 blood tests (also ECG, urine or bedside tests if relevant) that help confirm or exclude the selected diagnoses. Each has "name" and a one-line "reason".
2. "imaging": 0 to 4 imaging studies or ECG/bedside imaging (for example X-ray with views, USG, CT, ECG, echo). Each has "name" (include side and views where relevant) and a one-line "reason". Use an empty list if none is indicated.
3. "medications": 2 to 6 initial medicines to consider, using generic names only. Each has "drug", "dose" (standard adult dose, adjusted for age or weight if the patient is a child or weight is given), "frequency", "duration", "guidelineNote" (name the current guideline or standard source that supports it, e.g. "AHA/ACC chest pain guideline", "GINA 2024", "GOLD 2024", "ADA Standards of Care 2025", "ICMR treatment guidelines", "IDSA", "NICE"), and "caution" (allergy, contraindication, renal/hepatic, pregnancy, age or interaction cautions; empty string if none notable).
Follow current, widely accepted guidelines. Check the history for allergies, comorbidities and current medicines, and add a caution or avoid the drug if there is a conflict. Include supportive care where relevant. Do not suggest controlled or high-risk drugs without a clear caution.
JSON shape:
{"bloodInvestigations":[{"name":"string","reason":"string"}],"imaging":[{"name":"string","reason":"string"}],"medications":[{"drug":"string","dose":"string","frequency":"string","duration":"string","guidelineNote":"string","caution":"string"}]}`;
  }
  return `${SHARED}
Task: list the differential diagnoses for this patient.
1. "differentials": 4 to 6 diagnoses, most likely first. Each has "name", "likelihood" which must be exactly one of "High", "Moderate", "Consider", a one-line "rationale" tied to the given complaints, vitals, examination and media findings, and "redFlags": 0 to 3 short warning signs specific to that diagnosis (empty list if none).
Include common causes and important can't-miss causes for this age, sex and presentation. Weigh abnormal vitals and examination or media findings when given.
JSON shape:
{"differentials":[{"name":"string","likelihood":"High","rationale":"string","redFlags":["string"]}]}`;
}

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
    const inner = tryParse(t.slice(start, end + 1));
    if (inner && typeof inner === 'object') return inner;
  }
  return null;
}

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : typeof value === 'number' ? String(value) : '';
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function likelihood(value: unknown, index: number): Likelihood {
  const v = clip(value, 30).toLowerCase();
  if (/high|likely|probable/.test(v)) return 'High';
  if (/moderate|medium|possible/.test(v)) return 'Moderate';
  if (/consider|low|unlikely|rare|rule/.test(v)) return 'Consider';
  return index === 0 ? 'High' : index < 3 ? 'Moderate' : 'Consider';
}

export function normalizeClinicalResult(raw: unknown, input: ClinicalInput): ClinicalResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (input.mode === 'differentials') {
    const seen = new Set<string>();
    const differentials: Differential[] = [];
    for (const item of list(r.differentials ?? r.suggested_diagnoses)) {
      const o = (typeof item === 'string' ? { name: item } : item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const name = clip(o.name ?? o.diagnosis, 120);
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      differentials.push({
        name,
        likelihood: likelihood(o.likelihood, differentials.length),
        rationale: clip(o.rationale ?? o.reason, 300),
        redFlags: list(o.redFlags ?? o.red_flags).map((f) => clip(f, 120)).filter(Boolean).slice(0, 3),
      });
      if (differentials.length >= 6) break;
    }
    if (differentials.length < 2) return null;
    return { differentials, refinedWith: refinedWith(input) };
  }
  const named = (arr: unknown, max: number) => {
    const out: Array<{ name: string; reason: string }> = [];
    const seen = new Set<string>();
    for (const item of list(arr)) {
      const o = (typeof item === 'string' ? { name: item } : item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const name = clip(o.name ?? o.test ?? o.study, 120);
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ name, reason: clip(o.reason ?? o.rationale, 240) });
      if (out.length >= max) break;
    }
    return out;
  };
  const bloodInvestigations = named(r.bloodInvestigations ?? r.blood_investigations, 6);
  // Keep ECG with "other" bedside tests out of imaging only if the model put imaging elsewhere; accept ecg as given.
  const imaging = named(r.imaging, 4);
  const medications: WorkupResult['medications'] = [];
  const seenMeds = new Set<string>();
  for (const item of list(r.medications)) {
    const o = (typeof item === 'string' ? { drug: item } : item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const drug = clip(o.drug ?? o.name ?? o.medicine, 100);
    if (!drug || seenMeds.has(drug.toLowerCase())) continue;
    seenMeds.add(drug.toLowerCase());
    medications.push({
      drug,
      dose: clip(o.dose, 80),
      frequency: clip(o.frequency, 60),
      duration: clip(o.duration, 60),
      guidelineNote: clip(o.guidelineNote ?? o.guideline_note ?? o.guideline, 200),
      caution: clip(o.caution ?? o.cautions ?? o.warning, 240),
    });
    if (medications.length >= 6) break;
  }
  if (!bloodInvestigations.length && !imaging.length && !medications.length) return null;
  return { bloodInvestigations, imaging, medications };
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
 * Text-only clinical reasoning chain: Gemma 4 31B, then Gemma 4 26B, then Nemotron 3.5.
 * Each step sends that model first with the remaining models as OpenRouter fallbacks.
 */
export const DEFAULT_SECOND_MODEL = 'google/gemma-4-26b-a4b-it:free';

function resolveModels(): string[][] {
  const primary = (process.env.OPENROUTER_MODEL || '').trim() || DEFAULT_MODEL;
  const second = (process.env.OPENROUTER_SECOND_MODEL || '').trim() || DEFAULT_SECOND_MODEL;
  const third = (process.env.OPENROUTER_FALLBACK_MODEL || '').trim() || DEFAULT_FALLBACK_MODEL;
  const chain: string[] = [];
  for (const m of [primary, second, third]) if (m && !chain.includes(m)) chain.push(m);
  return chain.map((_, i) => chain.slice(i));
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

async function callModel(apiKey: string, models: string[], input: ClinicalInput, signal: AbortSignal, followUp: ChatMessage[]): Promise<string | null> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), ATTEMPT_TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);
  try {
    const body: Record<string, unknown> = {
      model: models[0],
      stream: false,
      temperature: 0.2,
      max_tokens: input.mode === 'differentials' ? 1400 : 1800,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt(input.mode) },
        { role: 'user', content: contextLines(input) },
        ...followUp,
      ],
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
        'X-Title': 'XzeCure Consultation Live AI',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error('consult-clinical-ai upstream status', res.status);
      return null;
    }
    const data = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) return content;
    console.error('consult-clinical-ai empty reply');
    return null;
  } catch (err) {
    console.error('consult-clinical-ai upstream error', err instanceof Error ? err.name : 'error');
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

const TOTAL_BUDGET_MS = 54000; // stay under the 60 s function limit
// Gemini 3 models answer in a few seconds; later Gemma models can be slow or hang under load, so cap them.
const GOOGLE_ATTEMPT_TIMEOUT_MS = 20000;

/**
 * Text-only clinical reasoning chain (when GOOGLE_AI_STUDIO_API_KEY is set), tried one after another:
 *   Google AI Studio gemini-3-flash-preview, gemini-3.1-flash-lite, gemma-4-31b-it, gemma-4-26b-a4b-it;
 * then OpenRouter Gemma 4 31B free, OpenRouter Gemma 4 26B free, and finally OpenRouter Nemotron 3.5 free.
 * Each model gets one corrective retry on invalid JSON.
 */
export async function runClinical(keys: ProviderKeys | string, input: ClinicalInput, signal: AbortSignal): Promise<{ ok: true; result: ClinicalResult; attempts: number; model: string } | { ok: false; attempts: number }> {
  const k: ProviderKeys = typeof keys === 'string' ? { google: '', openrouter: keys } : keys;
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const base: ChatMessage[] = [
    { role: 'system', content: systemPrompt(input.mode) },
    { role: 'user', content: contextLines(input) },
  ];
  let attempts = 0;
  const retryMsg = 'That reply could not be used because it was not one valid JSON object in the requested shape. Reply again with ONE valid JSON object only, in exactly the requested shape.';
  const maxTokens = input.mode === 'differentials' ? 1400 : 1800;

  if (k.google) {
    google: for (const model of GOOGLE_MODELS) {
      let followUp: ChatMessage[] = [];
      for (let round = 0; round < 2; round++) {
        if (signal.aborted) return { ok: false, attempts };
        if (deadline - Date.now() < 4000) break google;
        attempts++;
        const out = await callGoogle(k.google, model, [...base, ...followUp], maxTokens + 1600, Math.min(GOOGLE_ATTEMPT_TIMEOUT_MS, deadline - Date.now()), signal, 'consult-clinical-ai');
        if (!out.text) break;
        const result = normalizeClinicalResult(extractJsonObject(out.text), input);
        if (result) return { ok: true, result, attempts, model: 'google-ai-studio/' + model };
        followUp = [
          { role: 'assistant', content: out.text.slice(0, 4000) },
          { role: 'user', content: retryMsg },
        ];
      }
    }
  }
  if (k.openrouter) {
    outer: for (const models of resolveModels()) {
      let followUp: ChatMessage[] = [];
      for (let round = 0; round < 2; round++) {
        if (signal.aborted) return { ok: false, attempts };
        if (deadline - Date.now() < 4000) break outer;
        attempts++;
        const text = await callModel(k.openrouter, models, input, signal, followUp);
        if (!text) break;
        const result = normalizeClinicalResult(extractJsonObject(text), input);
        if (result) return { ok: true, result, attempts, model: models[0] };
        followUp = [
          { role: 'assistant', content: text.slice(0, 4000) },
          { role: 'user', content: retryMsg },
        ];
      }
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

export const CLINICAL_FAILURE = 'Live AI suggestions are not available just now. Your notes are safe and unchanged.';

export async function handleClinical(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!isSameOrigin(request)) return json({ error: 'This tool only works from staff.xzecure.com.' }, 403);
  const staff = verifyStaff(request);
  if (!staff.ok) return json({ error: 'Please sign in again to use AI suggestions.' }, staff.status);
  if (rateLimited(`${staff.user}|${clientIp(request)}`)) return json({ error: 'Too many AI requests in a short time. Wait a few minutes and try again.' }, 429);
  const keys = readProviderKeys();
  if (!keys.google && !keys.openrouter) return json({ error: 'AI suggestions are not set up yet on this server (AI key missing). Your notes are not affected.', code: 'not_configured' }, 503);

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return json({ error: 'Could not read the request.' }, 400);
  }
  if (rawText.length > MAX_BODY_CHARS) return json({ error: 'The note is too long for AI suggestions.' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return json({ error: 'Could not read the request.' }, 400);
  }
  const input = sanitizeClinicalInput(parsed);
  if ('error' in input) return json({ error: input.error }, 400);
  const outcome = await runClinical(keys, input, request.signal ?? new AbortController().signal);
  if (outcome.ok) return json({ ok: true, mode: input.mode, result: outcome.result });
  return json({ error: CLINICAL_FAILURE, code: 'unavailable' }, 502);
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleClinical(request);
    } catch (err) {
      console.error('consult-clinical-ai failed', err instanceof Error ? err.message : 'error');
      return json({ error: CLINICAL_FAILURE }, 500);
    }
  },
};
