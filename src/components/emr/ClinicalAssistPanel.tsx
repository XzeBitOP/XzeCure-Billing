import { useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Plus, RotateCcw, Sparkles, Undo2, Wand2 } from 'lucide-react';
import type { ClinicalAssist } from './useClinicalAssist';
import { examTargetLabel } from './useClinicalAssist';

/**
 * AI Clinical Assist. Suggestions only: nothing is written into the notes or the printed
 * record unless the doctor clicks Apply or + Add. Never printed.
 */
const INV_PILL: Record<string, string> = {
  Blood: 'bg-rose-50 text-rose-700',
  Imaging: 'bg-sky-50 text-sky-700',
  'ECG/Other': 'bg-amber-50 text-amber-700',
};

export default function ClinicalAssistPanel({ assist, hasComplaints, className = '' }: { assist: ClinicalAssist; hasComplaints: boolean; className?: string }) {
  const [open, setOpen] = useState(true);
  const { state, run, applyComplaints, undoComplaints, addDiagnosis, addExamination, addInvestigation, canUndo, stale } = assist;
  const loading = state.status === 'loading';
  const r = state.result;

  return (
    <section aria-label="AI clinical assist" className={`no-print print:hidden rounded-2xl border border-violet-200 bg-gradient-to-b from-violet-50 to-white shadow-sm ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-start gap-2 p-4 text-left"
      >
        <Sparkles className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-black text-violet-950">AI Suggestions — Consultant Decision Only</span>
          <span className="block text-xs text-violet-900/70 mt-0.5 leading-snug">
            Suggestions only, not clinical decisions. Nothing is added to your notes or prescription unless you click to apply.
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-violet-700 shrink-0 mt-1 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => run('full')}
              disabled={loading || !hasComplaints}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-violet-800 disabled:opacity-40"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              {state.loadingMode === 'full' ? 'Thinking…' : r ? 'Refresh suggestions' : 'Get AI Suggestions'}
            </button>
            <button
              type="button"
              onClick={() => run('polish')}
              disabled={loading || !hasComplaints}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-white px-3 py-2 text-sm font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-40"
            >
              <Wand2 className="w-4 h-4" aria-hidden="true" />
              {state.loadingMode === 'polish' ? 'Polishing…' : 'Polish Complaints'}
            </button>
          </div>
          {!hasComplaints && <p className="text-xs text-slate-500">Type the brief complaints (and vitals, if taken) to get suggestions.</p>}
          <p className="text-[11px] text-slate-500 leading-snug">
            Sends age, sex, complaints, history and vitals only. No name, phone or address.
          </p>

          {loading && (
            <div className="space-y-2" aria-live="polite">
              <div className="h-3 rounded bg-violet-100 animate-pulse w-3/4" />
              <div className="h-3 rounded bg-violet-100 animate-pulse w-1/2" />
              <div className="h-3 rounded bg-violet-100 animate-pulse w-2/3" />
            </div>
          )}

          {state.status === 'error' && (
            <div role="alert" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{state.error}</span>
            </div>
          )}

          {stale && (
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Complaints changed since these suggestions. Refresh if needed.
            </p>
          )}

          {r && !loading && (
            <div className="space-y-4">
              {r.refined_complaints && (
                <div>
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Refined complaints</h3>
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">{r.refined_complaints}</p>
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      {canUndo ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-green-700"><Check className="w-3.5 h-3.5" aria-hidden="true" /> Applied</span>
                          <button type="button" onClick={undoComplaints} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50">
                            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> Undo
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={applyComplaints} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-black">
                          Apply to Complaints
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {r.suggested_diagnoses.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Differentials to consider</h3>
                  <ul className="space-y-1.5">
                    {r.suggested_diagnoses.map((d) => {
                      const added = state.addedDx.includes(d.name);
                      return (
                        <li key={d.name} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">{d.name}</p>
                            {d.rationale && <p className="text-xs text-slate-600 leading-snug mt-0.5">{d.rationale}</p>}
                          </div>
                          <button
                            type="button"
                            onClick={() => addDiagnosis(d.name)}
                            disabled={added}
                            title="Add to Differential diagnosis"
                            className="shrink-0 inline-flex items-center gap-0.5 rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:border-green-300 disabled:bg-green-50 disabled:text-green-700"
                          >
                            {added ? <><Check className="w-3.5 h-3.5" aria-hidden="true" /> Added</> : <><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add</>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-[11px] text-slate-500 mt-1">+ Add appends to Differential diagnosis.</p>
                </div>
              )}

              {r.suggested_examinations.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Examinations to do</h3>
                  <ul className="space-y-1.5">
                    {r.suggested_examinations.map((e) => {
                      const added = state.addedEx.includes(e.name);
                      return (
                        <li key={e.name} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">
                              {e.name} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 align-middle">{examTargetLabel(e.system)}</span>
                            </p>
                            {e.detail && <p className="text-xs text-slate-600 leading-snug mt-0.5">{e.detail}</p>}
                          </div>
                          <button
                            type="button"
                            onClick={() => addExamination(e.name, e.system)}
                            disabled={added}
                            title={`Add to ${examTargetLabel(e.system)} examination`}
                            className="shrink-0 inline-flex items-center gap-0.5 rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:border-green-300 disabled:bg-green-50 disabled:text-green-700"
                          >
                            {added ? <><Check className="w-3.5 h-3.5" aria-hidden="true" /> Added</> : <><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add</>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {(r.suggested_investigations?.length ?? 0) > 0 && (
                <div>
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Suggested blood reports &amp; imaging</h3>
                  <ul className="space-y-1.5">
                    {r.suggested_investigations.map((v) => {
                      const added = state.addedInv.includes(v.name);
                      return (
                        <li key={v.name} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-slate-900">
                              {v.name}{' '}
                              <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold align-middle ${INV_PILL[v.category] || INV_PILL.Blood}`}>{v.category}</span>
                            </p>
                            {v.rationale && <p className="text-xs text-slate-600 leading-snug mt-0.5">{v.rationale}</p>}
                          </div>
                          <button
                            type="button"
                            onClick={() => addInvestigation(v.name)}
                            disabled={added}
                            title="Add to Investigations"
                            className="shrink-0 inline-flex items-center gap-0.5 rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:border-green-300 disabled:bg-green-50 disabled:text-green-700"
                          >
                            {added ? <><Check className="w-3.5 h-3.5" aria-hidden="true" /> Added</> : <><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add</>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-[11px] text-slate-500 mt-1">+ Add appends to Investigations.</p>
                </div>
              )}

              {r.red_flags.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-red-800 mb-1">Red flags to screen for</h3>
                  <ul className="list-disc pl-4 space-y-0.5 text-xs text-red-900">
                    {r.red_flags.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
