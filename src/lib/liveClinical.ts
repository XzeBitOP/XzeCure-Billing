/** Client for the live AI clinical reasoning endpoint (/api/consult-clinical-ai). Anonymized clinical text only. */
import type { PrescriptionData } from '../components/emr/types';
import { reportFindingsForAi } from './reportSummaryClient';

export type Likelihood = 'High' | 'Moderate' | 'Consider';
export type Differential = { name: string; likelihood: Likelihood; rationale: string; redFlags: string[] };
export type DifferentialsResult = { differentials: Differential[]; refinedWith: string[] };
export type NamedReason = { name: string; reason: string };
export type SuggestedMedication = { drug: string; dose: string; frequency: string; duration: string; guidelineNote: string; caution: string };
export type WorkupResult = { bloodInvestigations: NamedReason[]; imaging: NamedReason[]; medications: SuggestedMedication[] };

export class LiveAiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type LiveContext = {
  age: string;
  sex: string;
  complaints: string;
  vitals: Record<string, string>;
  history: string;
  examNotes: string;
  mediaFindings: string[];
  weightKg: string;
  /** Key findings from attached patient reports (anonymized AI summaries, edited by the doctor). */
  reportFindings: string;
};

/** Build the anonymized clinical context. Never includes name, phone, address or date of birth. */
export function liveContextFrom(data: PrescriptionData): LiveContext {
  const history = [data.history.conditions.join(', '), data.history.additional].map((s) => s.trim()).filter(Boolean).join('; ');
  const examLabels: Array<[keyof PrescriptionData['examination'], string]> = [
    ['general', 'General'], ['cvs', 'CVS'], ['rs', 'RS'], ['cns', 'CNS'], ['abdomen', 'Abdomen'], ['local', 'Local'],
  ];
  const examNotes = examLabels
    .map(([k, label]) => (data.examination[k].trim() ? `${label}: ${data.examination[k].trim()}` : ''))
    .filter(Boolean)
    .join('\n');
  const mediaFindings: string[] = [];
  data.images.forEach((img, i) => {
    const desc = [img.description, img.caption, img.site ? `Site: ${img.site}` : '', img.notes].map((s) => (s || '').trim()).filter(Boolean).join('. ');
    if (desc) mediaFindings.push(`Photo ${i + 1}: ${desc}`);
  });
  if (data.videoNote.description.trim()) mediaFindings.push(`Video clip: ${data.videoNote.description.trim()}`);
  const vitals: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.vitals)) if (v.trim()) vitals[k] = v.trim();
  return {
    age: data.patient.age.trim(),
    sex: data.patient.gender.trim(),
    complaints: data.complaints.trim(),
    vitals,
    history,
    examNotes,
    mediaFindings,
    weightKg: data.patient.weightKg.trim(),
    reportFindings: reportFindingsForAi(data.reports),
  };
}

async function post(body: unknown, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch('/api/consult-clinical-ai', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new LiveAiError('Could not reach the AI service. Your notes are safe.', 0);
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown; error?: string } | null;
  if (!res.ok || !data?.ok || !data.result) throw new LiveAiError(data?.error || 'Live AI suggestions are not available just now.', res.status);
  return data.result;
}

export async function requestDifferentials(ctx: LiveContext, signal?: AbortSignal): Promise<DifferentialsResult> {
  return (await post({ mode: 'differentials', ...ctx }, signal)) as DifferentialsResult;
}

export async function requestWorkup(ctx: LiveContext, selectedDiagnoses: string[], signal?: AbortSignal): Promise<WorkupResult> {
  return (await post({ mode: 'workup_and_plan', ...ctx, selectedDiagnoses }, signal)) as WorkupResult;
}

/** Which signals are present, for the "Based on …" label. */
export function signalsOf(ctx: LiveContext): string[] {
  const out: string[] = [];
  if (ctx.complaints) out.push('Complaints');
  if (Object.keys(ctx.vitals).length) out.push('Vitals');
  if (ctx.history) out.push('History');
  if (ctx.examNotes) out.push('Examination');
  if (ctx.mediaFindings.length) out.push('Clinical Media');
  if (ctx.reportFindings) out.push('Report Findings');
  return out;
}

/** True when there is enough clinical detail to ask for an interpretation. */
export function hasClinicalDetails(ctx: LiveContext): boolean {
  return !!(
    ctx.complaints ||
    Object.keys(ctx.vitals).length ||
    ctx.history ||
    ctx.examNotes ||
    ctx.mediaFindings.length ||
    ctx.reportFindings
  );
}

/** Gentle checklist of key sections that are still empty. Never blocks interpretation. */
export function emptyKeySections(data: PrescriptionData): string[] {
  const missing: string[] = [];
  if (!Object.values(data.vitals).some((v) => v.trim())) missing.push('Vitals');
  const systemic = (['general', 'cvs', 'rs', 'cns', 'abdomen'] as const).some((k) => data.examination[k].trim());
  if (!systemic) missing.push('Systemic exam (chest, CVS, CNS / sensorium, abdomen)');
  if (!data.examination.local.trim()) missing.push('Local exam');
  return missing;
}
