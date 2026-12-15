import type { PrescriptionData } from '../components/emr/types';

export type ExamSystem = 'general' | 'cvs' | 'rs' | 'cns' | 'abdomen' | 'local';
export type AssistMode = 'full' | 'polish' | 'advice';
export type InvestigationCategory = 'Blood' | 'Imaging' | 'ECG/Other';

export type AssistResult = {
  refined_complaints: string;
  suggested_diagnoses: Array<{ name: string; rationale: string }>;
  suggested_examinations: Array<{ name: string; detail: string; system: ExamSystem }>;
  suggested_investigations: Array<{ name: string; category: InvestigationCategory; rationale: string }>;
  red_flags: string[];
  patient_advice: string[];
  follow_up: string;
};

export class AssistError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Only clinical context leaves the browser: age, sex, complaints, history, vitals, weight/height.
 * No name, phone, address or date of birth is sent. "Suggest advice & follow-up" also sends the doctor's
 * diagnosis, medicine names (no doses) and investigations, so the advice matches the plan.
 */
export function assistPayload(data: PrescriptionData, mode: AssistMode) {
  return {
    mode,
    age: data.patient.age,
    gender: data.patient.gender,
    complaints: data.complaints,
    history: { conditions: data.history.conditions, additional: data.history.additional },
    vitals: { ...data.vitals },
    weightKg: data.patient.weightKg,
    heightFeet: data.patient.heightFeet,
    heightInches: data.patient.heightInches,
    plan:
      mode === 'advice'
        ? {
            diagnosis: [data.diagnosis.primary, data.diagnosis.secondary, data.diagnosis.differential].map((d) => d.trim()).filter(Boolean).join('; '),
            medicines: data.medications.map((m) => m.name.trim()).filter(Boolean),
            investigations: data.investigations,
          }
        : undefined,
  };
}

export async function requestClinicalAssist(data: PrescriptionData, mode: AssistMode, signal?: AbortSignal): Promise<AssistResult> {
  let res: Response;
  try {
    res = await fetch('/api/clinical-assist', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assistPayload(data, mode)),
      signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new AssistError('Could not reach the AI service. Your notes are safe: check the internet connection and try again when ready.', 0);
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: AssistResult; error?: string } | null;
  if (!res.ok || !body?.ok || !body.result) {
    throw new AssistError(body?.error || 'AI suggestions failed. Your notes are not affected.', res.status);
  }
  return body.result;
}

/** Append a suggestion to a free-text field without overwriting what is already there. */
export function appendLine(current: string, addition: string, separator = '\n'): string {
  const cur = current.trim();
  const add = addition.trim();
  if (!add) return current;
  if (!cur) return add;
  if (cur.toLowerCase().includes(add.toLowerCase())) return current;
  return `${cur}${separator}${add}`;
}
