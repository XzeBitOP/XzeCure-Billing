import { useState } from 'react';
import { Activity, AlertTriangle, Check, ChevronDown, FlaskConical, Pill, Plus, RefreshCw, ScanLine, Sparkles } from 'lucide-react';
import type { LiveClinical } from './useLiveClinical';
import type { Likelihood, SuggestedMedication } from '../../lib/liveClinical';

const LIKELIHOOD_CLS: Record<Likelihood, string> = {
  High: 'bg-rose-100 text-rose-800 border-rose-200',
  Moderate: 'bg-amber-100 text-amber-800 border-amber-200',
  Consider: 'bg-slate-100 text-slate-700 border-slate-200',
};

function AddButton({ done, onClick, label = '+ Add' }: { done: boolean; onClick: () => void; label?: string }) {
  if (done) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-green-50 px-2 py-1 text-[11px] font-bold text-green-700">
        <Check className="w-3 h-3" aria-hidden="true" /> Added
      </span>
    );
  }
  return (
    <button type="button" onClick={onClick} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-bold text-white hover:bg-black">
      <Plus className="w-3 h-3" aria-hidden="true" /> {label.replace(/^\+\s*/, '')}
    </button>
  );
}

function Skeleton({ label }: { label: string }) {
  return (
    <div className="space-y-2" aria-live="polite">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-violet-800">
        <span className="h-3 w-3 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" aria-hidden="true" /> {label}
      </p>
      <div className="h-3 w-3/4 animate-pulse rounded bg-violet-100" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-violet-100" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-violet-100" />
    </div>
  );
}

function medLine(m: SuggestedMedication) {
  return [m.dose, m.frequency, m.duration].filter(Boolean).join(' · ');
}

/** Live AI clinical reasoning panel. Suggestions only; never printed. Runs only when the doctor asks. */
export default function LiveClinicalPanel({ live, className = '' }: { live: LiveClinical; className?: string }) {
  const [open, setOpen] = useState(true);
  const { diff, workup, selected, started, stale, canInterpret, missingSections } = live;
  const busy = diff.status === 'analyzing';
  const workupBusy = workup.status === 'analyzing';

  let statusText = 'Waiting for you';
  if (!started) statusText = 'Waiting for you';
  else if (busy) statusText = 'Interpreting…';
  else if (diff.status === 'done') statusText = stale ? 'Details changed' : live.refinedLabel || 'Ready';
  else if (diff.status === 'error') statusText = 'AI unavailable';

  const r = diff.result;
  const w = workup.result;
  const showStart = !started || diff.status === 'error' || !r;
  const startLabel = busy ? 'Interpreting…' : started && diff.status === 'error' ? 'Try interpretation again' : 'Start interpretation';

  return (
    <section aria-label="Live AI clinical reasoning" className={`no-print print:hidden rounded-2xl border border-indigo-200 bg-gradient-to-b from-indigo-50 to-white shadow-sm ${className}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-2 p-4 text-left">
        <Activity className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-black text-indigo-950">Live AI Clinical Assistant</span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${busy ? 'bg-violet-100 text-violet-800' : stale ? 'bg-amber-100 text-amber-800' : started && diff.status === 'done' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
              {busy && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-600" aria-hidden="true" />}
              {statusText}
            </span>
          </span>
          <span className="mt-0.5 block text-xs leading-snug text-indigo-900/70">
            Enter history, vitals, examination, images and reports first. Interpretation starts only when you tap the button. Suggestions only; nothing is added unless you click.
          </span>
        </span>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-indigo-700 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="space-y-4 px-4 pb-4">
          {!started && (
            <div className="space-y-2">
              <p className="text-sm leading-snug text-slate-700">Enter the details, then tap Start interpretation.</p>
              {missingSections.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                  <li className="font-semibold text-slate-500">Still empty (optional):</li>
                  {missingSections.map((s) => (
                    <li key={s}>· {s}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {showStart && (
            <button
              type="button"
              data-testid="start-interpretation"
              onClick={live.startInterpretation}
              disabled={!canInterpret || busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-black text-white shadow-sm hover:bg-indigo-800 disabled:opacity-40"
            >
              {busy ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              )}
              {startLabel}
            </button>
          )}

          {started && stale && !busy && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-amber-800">Details changed since last interpretation.</p>
              <button
                type="button"
                data-testid="rerun-interpretation"
                onClick={live.startInterpretation}
                disabled={!canInterpret}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-300 bg-white px-4 py-2.5 text-sm font-bold text-indigo-800 hover:bg-indigo-50 disabled:opacity-40"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Re-run interpretation
              </button>
            </div>
          )}

          {started && !stale && r && !busy && (
            <button
              type="button"
              data-testid="rerun-interpretation"
              onClick={live.startInterpretation}
              disabled={!canInterpret}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-50 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Re-run interpretation
            </button>
          )}

          <p className="text-[11px] leading-snug text-slate-500">Sends anonymized clinical details only (age, sex, complaints, vitals, history, exam, media descriptions, report key findings). Never name, phone or address.</p>

          {diff.status === 'error' && (
            <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{diff.error}</p>
          )}
          {busy && !r && <Skeleton label="Interpreting the details you entered…" />}

          {r && (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-indigo-900">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Differential diagnoses
                </h3>
                {busy && <span className="text-[11px] font-semibold text-violet-700">Updating…</span>}
              </div>
              <p className="mb-2 text-[11px] text-slate-500">Tap one or more to get suggested investigations, imaging and medications.</p>
              <ul className="space-y-1.5">
                {r.differentials.map((d) => {
                  const on = selected.some((n) => n.toLowerCase() === d.name.toLowerCase());
                  return (
                    <li key={d.name}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => live.toggleSelected(d.name)}
                        className={`w-full rounded-xl border px-3 py-2 text-left transition-colors ${on ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200' : 'border-slate-200 bg-white hover:border-indigo-300'}`}
                      >
                        <span className="flex items-start gap-2">
                          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden="true">
                            {on && <Check className="h-3 w-3" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900">{d.name}</span>
                              <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide ${LIKELIHOOD_CLS[d.likelihood]}`}>{d.likelihood}</span>
                            </span>
                            {d.rationale && <span className="mt-0.5 block text-xs leading-snug text-slate-600">{d.rationale}</span>}
                            {d.redFlags.length > 0 && (
                              <span className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-red-700">
                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> {d.redFlags.join(' · ')}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {selected.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-slate-500">Selected: {selected.join('; ')}</span>
                  <AddButton done={live.isAdded('dx')} onClick={live.addSelectedToDifferential} label="+ Add to Differential diagnosis" />
                </div>
              )}
            </div>
          )}

          {selected.length > 0 && (
            <div className="space-y-3 rounded-xl border border-indigo-100 bg-white p-3">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-indigo-900">Workup &amp; plan for selected diagnosis</h3>
              {workup.status === 'error' && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{workup.error}</p>}
              {workupBusy && !w && <Skeleton label="Preparing suggested workup and plan…" />}
              {w && (
                <>
                  {workupBusy && <p className="text-[11px] font-semibold text-violet-700">Updating for the latest selection…</p>}
                  <div>
                    <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-rose-800"><FlaskConical className="h-3.5 w-3.5" aria-hidden="true" /> Suggested blood investigations</h4>
                    {w.bloodInvestigations.length === 0 ? <p className="text-xs text-slate-400">None suggested.</p> : (
                      <ul className="space-y-1.5">
                        {w.bloodInvestigations.map((b) => (
                          <li key={b.name} className="flex items-start gap-2 rounded-lg bg-rose-50/50 px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 text-xs"><span className="font-bold text-slate-900">{b.name}</span>{b.reason && <span className="block text-slate-600">{b.reason}</span>}</span>
                            <AddButton done={live.isAdded(`inv:${b.name.toLowerCase()}`)} onClick={() => live.addInvestigation(b.name)} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-sky-800"><ScanLine className="h-3.5 w-3.5" aria-hidden="true" /> Suggested imaging</h4>
                    {w.imaging.length === 0 ? <p className="text-xs text-slate-400">No imaging suggested.</p> : (
                      <ul className="space-y-1.5">
                        {w.imaging.map((b) => (
                          <li key={b.name} className="flex items-start gap-2 rounded-lg bg-sky-50/60 px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 text-xs"><span className="font-bold text-slate-900">{b.name}</span>{b.reason && <span className="block text-slate-600">{b.reason}</span>}</span>
                            <AddButton done={live.isAdded(`inv:${b.name.toLowerCase()}`)} onClick={() => live.addInvestigation(b.name)} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-emerald-800"><Pill className="h-3.5 w-3.5" aria-hidden="true" /> Suggested medications <span className="font-semibold text-emerald-700/70">(current guidelines)</span></h4>
                    {w.medications.length === 0 ? <p className="text-xs text-slate-400">None suggested.</p> : (
                      <ul className="space-y-1.5">
                        {w.medications.map((m) => (
                          <li key={m.drug} className="rounded-lg bg-emerald-50/60 px-2.5 py-2">
                            <div className="flex items-start gap-2">
                              <span className="min-w-0 flex-1 text-xs">
                                <span className="font-bold text-slate-900">{m.drug}</span>
                                {medLine(m) && <span className="block font-semibold text-slate-700">{medLine(m)}</span>}
                                {m.guidelineNote && <span className="mt-0.5 block text-[11px] text-emerald-800">Guideline: {m.guidelineNote}</span>}
                                {m.caution && <span className="mt-0.5 block text-[11px] font-semibold text-amber-800">Caution: {m.caution}</span>}
                              </span>
                              <AddButton done={live.isAdded(`med:${m.drug.toLowerCase()}`)} onClick={() => live.addMedication(m)} label="+ Add to Rx" />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-1.5 text-[11px] text-slate-500">Check dose, allergies and contraindications before prescribing.</p>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
