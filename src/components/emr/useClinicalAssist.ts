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
  /** Set right after "Apply to complaints" so the doctor can undo it. */
  undo: { previous: string; applied: string } | null;
};

const INITIAL: AssistState = { status: 'idle', loadingMode: null, error: '', result: null, basedOn: '', addedDx: [], addedEx: [], addedInv: [], undo: null };

/**
 * State for the AI Clinical Assist panel. Suggestions are only ever written into the record
 * through the explicit apply / add actions below.
 */
export function useClinicalAssist(data: PrescriptionData, update: (patch: Partial<PrescriptionData>) => void) {
  const [state, setState] = useState<AssistState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const run = useCallback(async (mode: AssistMode) => {
    const current = dataRef.current;
    if (!current.complaints.trim()) {
      setState((s) => ({ ...s, status: 'error', error: 'Type the brief complaints first, then ask for suggestions.', loadingMode: null }));
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setState((s) => ({ ...s, status: 'loading', loadingMode: mode, error: '' }));
    try {
      const result = await requestClinicalAssist(current, mode, ctrl.signal);
      setState((s) => {
        const merged: AssistResult =
          mode === 'polish' && s.result
            ? { ...s.result, refined_complaints: result.refined_complaints }
            : result;
        const fresh = mode === 'full';
        return {
          ...s,
          status: 'done',
          loadingMode: null,
          result: merged,
          basedOn: current.complaints,
          addedDx: fresh ? [] : s.addedDx,
          addedEx: fresh ? [] : s.addedEx,
          addedInv: fresh ? [] : s.addedInv,
        };
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      const message = err instanceof AssistError ? err.message : 'AI suggestions failed. Your notes are not affected.';
      setState((s) => ({ ...s, status: 'error', loadingMode: null, error: message }));
    }
  }, []);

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

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setState(INITIAL);
  }, []);

  // Undo is offered only while the complaints still match what was applied.
  const canUndo = !!state.undo && data.complaints === state.undo.applied;
  const stale = state.status === 'done' && !!state.basedOn && state.basedOn !== data.complaints && !canUndo;

  return { state, run, applyComplaints, undoComplaints, addDiagnosis, addExamination, addInvestigation, reset, canUndo, stale };
}

export type ClinicalAssist = ReturnType<typeof useClinicalAssist>;
