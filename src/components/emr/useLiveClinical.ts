import { useCallback, useMemo, useRef, useState } from 'react';
import type { PrescriptionData, Medication } from './types';
import { appendLine } from '../../lib/clinicalAssist';
import {
  LiveAiError,
  emptyKeySections,
  hasClinicalDetails,
  liveContextFrom,
  requestDifferentials,
  requestWorkup,
  signalsOf,
  type DifferentialsResult,
  type SuggestedMedication,
  type WorkupResult,
} from '../../lib/liveClinical';

export type LiveStatus = 'idle' | 'waiting' | 'analyzing' | 'done' | 'error';

type DiffState = { status: LiveStatus; error: string; result: DifferentialsResult | null; key: string; signals: string[] };
type WorkupState = { status: LiveStatus; error: string; result: WorkupResult | null; key: string; forDiagnoses: string[] };

const DIFF_INIT: DiffState = { status: 'idle', error: '', result: null, key: '', signals: [] };
const WORKUP_INIT: WorkupState = { status: 'idle', error: '', result: null, key: '', forDiagnoses: [] };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Manual AI clinical reasoning. Typing, field edits, image/video descriptions and report
 * key findings never call the diagnostic AI. Differentials run only when the doctor taps
 * Start interpretation (or Re-run). Selecting a differential then asks for workup.
 * Nothing is written into the record unless the doctor clicks + Add.
 */
export function useLiveClinical(data: PrescriptionData, update: (patch: Partial<PrescriptionData>) => void) {
  const ctx = useMemo(() => liveContextFrom(data), [data]);
  const ctxKey = useMemo(() => JSON.stringify(ctx), [ctx]);
  const signals = useMemo(() => signalsOf(ctx), [ctx]);
  const canInterpret = hasClinicalDetails(ctx);
  const missingSections = useMemo(() => emptyKeySections(data), [data]);

  const [diff, setDiff] = useState<DiffState>(DIFF_INIT);
  const [selected, setSelected] = useState<string[]>([]);
  const [workup, setWorkup] = useState<WorkupState>(WORKUP_INIT);
  const [added, setAdded] = useState<string[]>([]);
  const [started, setStarted] = useState(false);

  const dataRef = useRef(data);
  dataRef.current = data;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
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

  /** Doctor-triggered interpretation. Sends the current anonymized clinical picture. */
  const startInterpretation = useCallback(() => {
    if (!hasClinicalDetails(ctxRef.current)) return;
    const key = JSON.stringify(ctxRef.current);
    const names = [...selectedRef.current];
    setStarted(true);
    void runDifferentials(key);
    if (names.length) void runWorkup(`${names.join('|').toLowerCase()}##${key}`, names);
  }, [runDifferentials, runWorkup]);

  const toggleSelected = useCallback((name: string) => {
    const cur = selectedRef.current;
    const next = cur.some((n) => sameName(n, name)) ? cur.filter((n) => !sameName(n, name)) : [...cur, name];
    setSelected(next);
    if (!next.length) {
      workupAbort.current?.abort();
      setWorkup(WORKUP_INIT);
      return;
    }
    // Selecting a diagnosis is an explicit ask for workup. Field edits do not re-run it.
    const key = `${next.join('|').toLowerCase()}##${JSON.stringify(ctxRef.current)}`;
    void runWorkup(key, next);
  }, [runWorkup]);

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
    setStarted(false);
  }, []);

  const isAdded = (k: string) => added.includes(k);
  const stale = started && diff.status === 'done' && diff.key !== ctxKey;
  const refinedLabel = diff.signals.length > 1 ? `Based on ${diff.signals.map((s) => s.toLowerCase()).join(', ')}` : diff.signals.length === 1 ? `Based on ${diff.signals[0].toLowerCase()}` : '';

  return {
    diff, selected, toggleSelected, workup, startInterpretation, reset, canInterpret, missingSections, signals, started,
    addInvestigation, addMedication, addSelectedToDifferential, isAdded, stale, refinedLabel,
  };
}

export type LiveClinical = ReturnType<typeof useLiveClinical>;
