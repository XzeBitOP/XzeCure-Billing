import { auth } from '../firebase';
import type { PrescriptionData } from '../components/emr/types';

export type ExamSystem = 'general' | 'cvs' | 'rs' | 'cns' | 'abdomen' | 'local';
export type AssistMode = 'full' | 'polish';

export type AssistResult = {
  refined_complaints: string;
  suggested_diagnoses: Array<{ name: string; rationale: string }>;
  suggested_examinations: Array<{ name: string; detail: string; system: ExamSystem }>;
  red_flags: string[];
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
 * No name, phone, address or date of birth is sent.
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
  };
}

export async function requestClinicalAssist(data: PrescriptionData, mode: AssistMode, signal?: AbortSignal): Promise<AssistResult> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (!token) throw new AssistError('Please sign in again to use AI suggestions.', 401);
  let res: Response;
  try {
    res = await fetch('/api/clinical-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(assistPayload(data, mode)),
      signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new AssistError('Could not reach the AI service. Check the internet connection and try again.', 0);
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
