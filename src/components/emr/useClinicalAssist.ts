import { useCallback, useRef, useState } from 'react';
import type { PrescriptionData } from './types';
import { AssistError, appendLine, requestClinicalAssist, type AssistMode, type AssistResult, type ExamSystem } from '../../lib/clinicalAssist';

const EXAM_LABEL: Record<ExamSystem, string> = { general: 'General', cvs: 'CVS', rs: 'RS', cns: 'CNS', abdomen: 'Abdomen', local: 'Local' };
export const examTargetLabel = (s: ExamSystem) => EXAM_LABEL[s] || 'General';

export type AssistState = {
  status: 'idle' | 'loading' | 'error' | 'done';
  loadingMode: AssistMode | null;
  error: string;
  result: AssistResult | null;
  /** The complaints text the suggestions were based on (to flag when it changes). */
  basedOn: string;
  addedDx: string[];
  addedEx: string[];
  addedInv: string[];
  /** Editable drafts of the advice / follow-up suggestion. Written to the notes only on Apply. */
  adviceDraft: string;
  followDraft: string;
  appliedAdvice: boolean;
  appliedFollow: boolean;
  /** Set right after "Apply to complaints" so the doctor can undo it. */
  undo: { previous: string; applied: string } | null;
};

const INITIAL: AssistState = { status: 'idle', loadingMode: null, error: '', result: null, basedOn: '', addedDx: [], addedEx: [], addedInv: [], adviceDraft: '', followDraft: '', appliedAdvice: false, appliedFollow: false, undo: null };

/**
 * State for the AI Clinical Assist panel. Suggestions are only ever written into the record
 * through the explicit apply / add actions below.
 */
export function useClinicalAssist(data: PrescriptionData, update: (patch: Partial<PrescriptionData>) => void) {
  const [state, setState] = useState<AssistState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  /** The last mode asked for, so "Try again" repeats it. */
  const lastModeRef = useRef<AssistMode>('full');
  const dataRef = useRef(data);
  dataRef.current = data;
  /** Last complaints text that was sent for polish, so blur does not re-run the same wording. */
  const lastPolishSourceRef = useRef('');

  const run = useCallback(async (mode: AssistMode) => {
    const current = dataRef.current;
    if (!current.complaints.trim()) {
      setState((s) => ({ ...s, status: 'error', error: 'Type the brief complaints first, then ask for suggestions.', loadingMode: null }));
      return;
    }
    lastModeRef.current = mode;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (mode === 'polish') lastPolishSourceRef.current = current.complaints;
    setState((s) => ({ ...s, status: 'loading', loadingMode: mode, error: '' }));
    try {
      const result = await requestClinicalAssist(current, mode, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const refined = mode === 'polish' ? result.refined_complaints?.trim() : '';
      // Auto-apply polish only if the doctor has not edited the field while the request was in flight.
      const canApplyPolish = mode === 'polish' && !!refined && dataRef.current.complaints === current.complaints;
      if (canApplyPolish && refined !== current.complaints) {
        update({ complaints: refined });
        lastPolishSourceRef.current = refined;
      }
      setState((s) => {
        const merged: AssistResult =
          mode === 'polish' && s.result
            ? { ...s.result, refined_complaints: result.refined_complaints }
            : mode === 'advice'
              ? { ...(s.result ?? result), patient_advice: result.patient_advice, follow_up: result.follow_up }
              : { ...result, patient_advice: s.result?.patient_advice ?? [], follow_up: s.result?.follow_up ?? '' };
        const fresh = mode === 'full';
        const advice = mode === 'advice';
        return {
          ...s,
          adviceDraft: advice ? result.patient_advice.join('\n') : s.adviceDraft,
          followDraft: advice ? result.follow_up : s.followDraft,
          appliedAdvice: advice ? false : s.appliedAdvice,
          appliedFollow: advice ? false : s.appliedFollow,
          status: 'done',
          loadingMode: null,
          result: merged,
          basedOn: current.complaints,
          addedDx: fresh ? [] : s.addedDx,
          addedEx: fresh ? [] : s.addedEx,
          addedInv: fresh ? [] : s.addedInv,
          undo: canApplyPolish && refined !== current.complaints ? { previous: current.complaints, applied: refined } : s.undo,
        };
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (mode === 'polish') lastPolishSourceRef.current = '';
      const message = err instanceof AssistError ? err.message : 'AI suggestions are not available just now. Your notes are safe and unchanged.';
      setState((s) => ({ ...s, status: 'error', loadingMode: null, error: message }));
    }
  }, [update]);

  /** Polish once the doctor leaves the complaints field, if the text is new and non-empty. */
  const polishComplaintsIfNeeded = useCallback(() => {
    const text = dataRef.current.complaints;
    if (!text.trim()) return;
    if (text === lastPolishSourceRef.current) return;
    void run('polish');
  }, [run]);

  const applyComplaints = useCallback(() => {
    const refined = state.result?.refined_complaints?.trim();
    if (!refined) return;
    const previous = dataRef.current.complaints;
    update({ complaints: refined });
    setState((s) => ({ ...s, undo: { previous, applied: refined } }));
  }, [state.result, update]);

  const undoComplaints = useCallback(() => {
    if (!state.undo) return;
    update({ complaints: state.undo.previous });
    lastPolishSourceRef.current = '';
    setState((s) => ({ ...s, undo: null }));
  }, [state.undo, update]);

  const addDiagnosis = useCallback(
    (name: string) => {
      const dx = dataRef.current.diagnosis;
      update({ diagnosis: { ...dx, differential: appendLine(dx.differential, name, '; ') } });
      setState((s) => ({ ...s, addedDx: s.addedDx.includes(name) ? s.addedDx : [...s.addedDx, name] }));
    },
    [update],
  );

  const addExamination = useCallback(
    (name: string, system: ExamSystem) => {
      const ex = dataRef.current.examination;
      update({ examination: { ...ex, [system]: appendLine(ex[system], name) } });
      setState((s) => ({ ...s, addedEx: s.addedEx.includes(name) ? s.addedEx : [...s.addedEx, name] }));
    },
    [update],
  );

  const addInvestigation = useCallback(
    (name: string) => {
      update({ investigations: appendLine(dataRef.current.investigations, name, ', ') });
      setState((s) => ({ ...s, addedInv: s.addedInv.includes(name) ? s.addedInv : [...s.addedInv, name] }));
    },
    [update],
  );

  const retry = useCallback(() => run(lastModeRef.current), [run]);

  const setAdviceDraft = useCallback((adviceDraft: string) => setState((s) => ({ ...s, adviceDraft, appliedAdvice: false })), []);
  const setFollowDraft = useCallback((followDraft: string) => setState((s) => ({ ...s, followDraft, appliedFollow: false })), []);

  /** Adds the (possibly edited) advice lines under Suggested Treatment, keeping what is already typed. */
  const applyAdvice = useCallback(() => {
    const lines = state.adviceDraft.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    const adv = dataRef.current.advice;
    const text = lines.reduce((acc, l) => appendLine(acc, `• ${l.replace(/^[•\-*]\s*/, '')}`), adv.text);
    update({ advice: { ...adv, text } });
    setState((s) => ({ ...s, appliedAdvice: true }));
  }, [state.adviceDraft, update]);

  /** Puts the (possibly edited) follow-up wording into Follow-up notes, keeping what is already typed. */
  const applyFollowUp = useCallback(() => {
    const wording = state.followDraft.trim();
    if (!wording) return;
    const fu = dataRef.current.followUp;
    update({ followUp: { ...fu, notes: appendLine(fu.notes, wording, ' ') } });
    setState((s) => ({ ...s, appliedFollow: true }));
  }, [state.followDraft, update]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    lastPolishSourceRef.current = '';
    setState(INITIAL);
  }, []);

  // Undo is offered only while the complaints still match what was applied.
  const canUndo = !!state.undo && data.complaints === state.undo.applied;
  const stale = state.status === 'done' && !!state.basedOn && state.basedOn !== data.complaints && !canUndo;

  return { state, run, retry, polishComplaintsIfNeeded, applyComplaints, undoComplaints, addDiagnosis, addExamination, addInvestigation, setAdviceDraft, setFollowDraft, applyAdvice, applyFollowUp, reset, canUndo, stale };
}

export type ClinicalAssist = ReturnType<typeof useClinicalAssist>;
