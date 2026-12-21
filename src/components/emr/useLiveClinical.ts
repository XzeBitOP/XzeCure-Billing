import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PrescriptionData, Medication } from './types';
import { appendLine } from '../../lib/clinicalAssist';
import {
  LiveAiError,
  liveContextFrom,
  requestDifferentials,
  requestWorkup,
  signalsOf,
  type DifferentialsResult,
  type SuggestedMedication,
  type WorkupResult,
} from '../../lib/liveClinical';

const DEBOUNCE_MS = 1200;

export type LiveStatus = 'idle' | 'waiting' | 'analyzing' | 'done' | 'error';

type DiffState = { status: LiveStatus; error: string; result: DifferentialsResult | null; key: string; signals: string[] };
type WorkupState = { status: LiveStatus; error: string; result: WorkupResult | null; key: string; forDiagnoses: string[] };

const DIFF_INIT: DiffState = { status: 'idle', error: '', result: null, key: '', signals: [] };
const WORKUP_INIT: WorkupState = { status: 'idle', error: '', result: null, key: '', forDiagnoses: [] };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Live, persistent AI reasoning. Differential diagnoses refresh automatically (debounced) whenever
 * complaints, vitals, history, examination or finalized media descriptions change. Selecting one or
 * more differentials fetches suggested investigations, imaging and medications. Nothing is written
 * into the record unless the doctor clicks + Add.
 */
export function useLiveClinical(data: PrescriptionData, update: (patch: Partial<PrescriptionData>) => void) {
  const ctx = useMemo(() => liveContextFrom(data), [data]);
  const ctxKey = useMemo(() => JSON.stringify(ctx), [ctx]);
  const signals = useMemo(() => signalsOf(ctx), [ctx]);
  const hasComplaints = !!ctx.complaints || ctx.mediaFindings.length > 0 || !!ctx.reportFindings;

  const [paused, setPaused] = useState(false);
  const [diff, setDiff] = useState<DiffState>(DIFF_INIT);
  const [selected, setSelected] = useState<string[]>([]);
  const [workup, setWorkup] = useState<WorkupState>(WORKUP_INIT);
  const [added, setAdded] = useState<string[]>([]);

  const dataRef = useRef(data);
  dataRef.current = data;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const diffAbort = useRef<AbortController | null>(null);
  const workupAbort = useRef<AbortController | null>(null);

  const runDifferentials = useCallback(async (key: string) => {
    diffAbort.current?.abort();
    const ctrl = new AbortController();
    diffAbort.current = ctrl;
    setDiff((s) => ({ ...s, status: 'analyzing', error: '' }));
    try {
      const result = await requestDifferentials(ctxRef.current, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setDiff({ status: 'done', error: '', result, key, signals: signalsOf(ctxRef.current) });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) return;
      setDiff((s) => ({ ...s, status: 'error', error: err instanceof LiveAiError ? err.message : 'Live AI suggestions are not available just now.' }));
    }
  }, []);

  // Auto-run differentials, debounced, whenever the anonymized clinical context changes.
  useEffect(() => {
    if (paused) return;
    if (!hasComplaints) {
      diffAbort.current?.abort();
      setDiff(DIFF_INIT);
      return;
    }
    if (diff.key === ctxKey && diff.status !== 'error') return;
    setDiff((s) => ({ ...s, status: 'waiting' }));
    const t = setTimeout(() => void runDifferentials(ctxKey), DEBOUNCE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxKey, hasComplaints, paused, runDifferentials]);

  const selectedKey = selected.join('|').toLowerCase();

  const runWorkup = useCallback(async (key: string, names: string[]) => {
    workupAbort.current?.abort();
    const ctrl = new AbortController();
    workupAbort.current = ctrl;
    setWorkup((s) => ({ ...s, status: 'analyzing', error: '', forDiagnoses: names }));
    try {
      const result = await requestWorkup(ctxRef.current, names, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setWorkup({ status: 'done', error: '', result, key, forDiagnoses: names });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) return;
      setWorkup((s) => ({ ...s, status: 'error', error: err instanceof LiveAiError ? err.message : 'Could not get suggestions for the selected diagnosis.' }));
    }
  }, []);

  // Workup re-runs when the selection changes, and is refined when the clinical context changes.
  const workupKey = `${selectedKey}##${ctxKey}`;
  useEffect(() => {
    if (!selected.length) {
      workupAbort.current?.abort();
      setWorkup(WORKUP_INIT);
      return;
    }
    if (paused && workup.result) return;
    if (workup.key === workupKey && workup.status !== 'error') return;
    setWorkup((s) => ({ ...s, status: 'waiting' }));
    const names = [...selected];
    // Selection changes should feel immediate; context changes wait for the debounce.
    const delay = workup.forDiagnoses.join('|').toLowerCase() === selectedKey ? DEBOUNCE_MS : 250;
    const t = setTimeout(() => void runWorkup(workupKey, names), delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workupKey, paused]);

  const toggleSelected = useCallback((name: string) => {
    setSelected((cur) => (cur.some((n) => sameName(n, name)) ? cur.filter((n) => !sameName(n, name)) : [...cur, name]));
  }, []);

  const refresh = useCallback(() => {
    if (!hasComplaints) return;
    void runDifferentials(ctxKey);
    if (selected.length) void runWorkup(workupKey, [...selected]);
  }, [hasComplaints, runDifferentials, ctxKey, selected, runWorkup, workupKey]);

  const markAdded = (k: string) => setAdded((a) => (a.includes(k) ? a : [...a, k]));

  const addInvestigation = useCallback((name: string) => {
    update({ investigations: appendLine(dataRef.current.investigations, name, ', ') });
    markAdded(`inv:${name.toLowerCase()}`);
  }, [update]);

  const addMedication = useCallback((m: SuggestedMedication) => {
    const meds = dataRef.current.medications;
    const row: Medication = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: m.drug,
      strength: '',
      dose: m.dose,
      frequency: m.frequency,
      route: '',
      timing: '',
      duration: m.duration,
      instructions: m.caution ? `Caution: ${m.caution}` : '',
    };
    const blankOnly = meds.length === 1 && !meds[0].name.trim() && !meds[0].dose.trim();
    update({ medications: blankOnly ? [row] : [...meds, row] });
    markAdded(`med:${m.drug.toLowerCase()}`);
  }, [update]);

  /** Adds the selected differential(s) to the "Differential diagnosis" field. */
  const addSelectedToDifferential = useCallback(() => {
    const dx = dataRef.current.diagnosis;
    const differential = selected.reduce((acc, n) => appendLine(acc, n, '; '), dx.differential);
    update({ diagnosis: { ...dx, differential } });
    markAdded('dx');
  }, [selected, update]);

  const reset = useCallback(() => {
    diffAbort.current?.abort();
    workupAbort.current?.abort();
    setDiff(DIFF_INIT);
    setSelected([]);
    setWorkup(WORKUP_INIT);
    setAdded([]);
  }, []);

  const isAdded = (k: string) => added.includes(k);
  const stale = diff.status === 'done' && diff.key !== ctxKey;
  const refinedLabel = diff.signals.length > 1 ? `Refined with ${diff.signals.slice(1).map((s) => s.toLowerCase()).join(', ')}` : diff.signals.length === 1 ? 'Based on complaints' : '';

  return {
    paused, setPaused, diff, selected, toggleSelected, workup, refresh, reset, hasComplaints, signals,
    addInvestigation, addMedication, addSelectedToDifferential, isAdded, stale, refinedLabel,
  };
}

export type LiveClinical = ReturnType<typeof useLiveClinical>;
