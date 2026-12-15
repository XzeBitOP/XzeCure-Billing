import { useState } from 'react';
import { Check, ChevronDown, HeartHandshake, Info, Plus, RotateCcw, Sparkles, Undo2, Wand2 } from 'lucide-react';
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

/** Rough row count so a draft shows in full without scrolling (about 40 characters a line in the side panel). */
function draftRows(text: string, min: number) {
  const rows = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 40)), 0);
  return Math.min(14, Math.max(min, rows + 1));
}

export default function ClinicalAssistPanel({ assist, hasComplaints, className = '' }: { assist: ClinicalAssist; hasComplaints: boolean; className?: string }) {
  const [open, setOpen] = useState(true);
  const { state, run, retry, applyComplaints, undoComplaints, addDiagnosis, addExamination, addInvestigation, setAdviceDraft, setFollowDraft, applyAdvice, applyFollowUp, canUndo, stale } = assist;
  const loading = state.status === 'loading';
  const adviceLoading = state.loadingMode === 'advice';
  const hasAdvice = !!(state.result?.patient_advice.length || state.result?.follow_up);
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
            Sends clinical details only (age, sex, complaints, history, vitals; for advice also diagnosis and medicine names). Never name, phone or address.
          </p>

          {loading && !adviceLoading && (
            <div className="space-y-2" aria-live="polite">
              <div className="h-3 rounded bg-violet-100 animate-pulse w-3/4" />
              <div className="h-3 rounded bg-violet-100 animate-pulse w-1/2" />
              <div className="h-3 rounded bg-violet-100 animate-pulse w-2/3" />
            </div>
          )}

          {state.status === 'error' && (
            <div role="status" className="flex gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700">
              <Info className="w-4 h-4 shrink-0 text-violet-600 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 space-y-2">
                <p className="font-semibold text-slate-800 leading-snug">{state.error}</p>
                <p className="text-slate-500 leading-snug">You can keep writing the note by hand. Print and PDF work as usual.</p>
                {hasComplaints && (
                  <button type="button" onClick={retry} className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-800 hover:bg-violet-100">
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Try again
                  </button>
                )}
              </div>
            </div>
          )}

          {stale && (
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Complaints changed since these suggestions. Refresh if needed.
            </p>
          )}

          {r && !(loading && !adviceLoading) && (r.refined_complaints || r.suggested_diagnoses.length > 0) && (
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

          {/* Patient advice and follow-up: drafted by AI, edited by the doctor, written only on Apply. */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-3">
            <div className="flex items-start gap-2">
              <HeartHandshake className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <h3 className="text-[11px] font-black uppercase tracking-wider text-emerald-900">Patient advice &amp; follow-up</h3>
                <p className="text-[11px] text-emerald-900/70 leading-snug mt-0.5">Drafts plain-language advice from your complaints, diagnosis and medicines. Edit freely, then apply.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => run('advice')}
              disabled={loading || !hasComplaints}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {adviceLoading ? 'Drafting…' : hasAdvice ? 'Redraft advice & follow-up' : 'Suggest advice & follow-up'}
            </button>
            {adviceLoading && (
              <div className="space-y-2" aria-live="polite">
                <div className="h-3 rounded bg-emerald-100 animate-pulse w-3/4" />
                <div className="h-3 rounded bg-emerald-100 animate-pulse w-2/3" />
              </div>
            )}
            {hasAdvice && !adviceLoading && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="ai-advice-draft" className="block text-[11px] font-bold text-slate-600 mb-1">Advice for the patient <span className="font-normal text-slate-400">(one line each)</span></label>
                  <textarea
                    id="ai-advice-draft"
                    rows={draftRows(state.adviceDraft, 4)}
                    value={state.adviceDraft}
                    onChange={(e) => setAdviceDraft(e.target.value)}
                    className="field-sizing-content min-h-16 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                  />
                  <div className="mt-1.5 flex items-center gap-2">
                    {state.appliedAdvice ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-green-700"><Check className="w-3.5 h-3.5" aria-hidden="true" /> Added to Suggested Treatment</span>
                    ) : (
                      <button type="button" onClick={applyAdvice} disabled={!state.adviceDraft.trim()} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-black disabled:opacity-40">
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Apply to Suggested Treatment
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label htmlFor="ai-follow-draft" className="block text-[11px] font-bold text-slate-600 mb-1">Follow-up wording</label>
                  <textarea
                    id="ai-follow-draft"
                    rows={draftRows(state.followDraft, 3)}
                    value={state.followDraft}
                    onChange={(e) => setFollowDraft(e.target.value)}
                    className="field-sizing-content min-h-16 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                  />
                  <div className="mt-1.5 flex items-center gap-2">
                    {state.appliedFollow ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-green-700"><Check className="w-3.5 h-3.5" aria-hidden="true" /> Added to Follow-up notes</span>
                    ) : (
                      <button type="button" onClick={applyFollowUp} disabled={!state.followDraft.trim()} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-black disabled:opacity-40">
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Apply to Follow-up notes
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
