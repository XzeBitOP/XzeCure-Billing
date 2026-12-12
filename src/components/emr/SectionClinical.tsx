import type { ReactNode } from 'react';
import { Activity, ClipboardList, HeartPulse, Sparkles, Stethoscope } from 'lucide-react';
import { PrescriptionData } from './types';
import { Card, ChipToggle, Field, inputCls, textareaCls } from './ui';

const HISTORY_OPTIONS = ['Diabetes', 'Hypertension', 'Hypothyroidism', 'Hyperthyroidism', 'Asthma', 'COPD', 'CKD', 'CAD', 'Stroke', 'Tuberculosis', 'Malignancy', 'Pregnancy', 'Drug Allergy', 'Smoking', 'Alcohol', 'Previous Surgery', 'Others'];

type VitalKey = keyof PrescriptionData['vitals'];
const VITALS: Array<{ key: VitalKey; label: string; placeholder: string; inputMode: 'text' | 'decimal' }> = [
  { key: 'bp', label: 'BP', placeholder: '120/80 mmHg', inputMode: 'text' },
  { key: 'pulse', label: 'Pulse', placeholder: '72 /min', inputMode: 'decimal' },
  { key: 'temp', label: 'Temp', placeholder: '98.6 °F', inputMode: 'decimal' },
  { key: 'spo2', label: 'SpO₂', placeholder: '98% RA', inputMode: 'decimal' },
  { key: 'rr', label: 'Resp. rate', placeholder: '16 /min', inputMode: 'decimal' },
  { key: 'rbs', label: 'RBS', placeholder: 'mg/dL', inputMode: 'decimal' },
  { key: 'pain', label: 'Pain', placeholder: '0–10', inputMode: 'decimal' },
  { key: 'gcs', label: 'GCS', placeholder: 'E4 V5 M6', inputMode: 'text' },
];

type ExamKey = keyof PrescriptionData['examination'];
const EXAMS: Array<{ key: ExamKey; label: string; wide?: boolean }> = [
  { key: 'general', label: 'General examination', wide: true },
  { key: 'cvs', label: 'CVS' },
  { key: 'rs', label: 'RS' },
  { key: 'cns', label: 'CNS' },
  { key: 'abdomen', label: 'Abdomen' },
  { key: 'local', label: 'Local examination', wide: true },
];

export default function SectionClinical({
  data,
  update,
  onPolishComplaints,
  polishing = false,
  afterComplaints,
}: {
  data: PrescriptionData;
  update: (data: Partial<PrescriptionData>) => void;
  onPolishComplaints?: () => void;
  polishing?: boolean;
  afterComplaints?: ReactNode;
}) {
  const toggleHistory = (item: string) => {
    const cur = data.history.conditions;
    update({ history: { ...data.history, conditions: cur.includes(item) ? cur.filter((i) => i !== item) : [...cur, item] } });
  };

  return (
    <>
      <Card title="Vitals" icon={<HeartPulse className="w-4 h-4 text-green-600" />}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {VITALS.map((v) => (
            <Field key={v.key} label={v.label} htmlFor={`vital-${v.key}`}>
              <input
                id={`vital-${v.key}`}
                type="text"
                inputMode={v.inputMode}
                autoComplete="off"
                placeholder={v.placeholder}
                className={`${inputCls} font-semibold tabular-nums`}
                value={data.vitals[v.key]}
                onChange={(e) => update({ vitals: { ...data.vitals, [v.key]: e.target.value } })}
              />
            </Field>
          ))}
        </div>
      </Card>

      <Card
        title="Presenting complaints"
        icon={<ClipboardList className="w-4 h-4 text-green-600" />}
        subtitle="Type briefly, e.g. “headache, fever for one week”."
        actions={
          onPolishComplaints && (
            <button
              type="button"
              onClick={onPolishComplaints}
              disabled={polishing || !data.complaints.trim()}
              className="print:hidden inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-40"
              title="Ask AI to rewrite the complaints in clinical wording. Nothing changes until you apply it."
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {polishing ? 'Polishing…' : 'Polish with AI'}
            </button>
          )
        }
      >
        <label htmlFor="complaints" className="sr-only">Presenting complaints</label>
        <textarea id="complaints" className={`${textareaCls} min-h-[96px]`} value={data.complaints} onChange={(e) => update({ complaints: e.target.value })} />
      </Card>

      {afterComplaints}

      <Card title="Medical history" icon={<Activity className="w-4 h-4 text-green-600" />}>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {HISTORY_OPTIONS.map((opt) => (
            <ChipToggle key={opt} label={opt} active={data.history.conditions.includes(opt)} onToggle={() => toggleHistory(opt)} />
          ))}
        </div>
        <Field label="Additional history (allergies, surgeries, current medicines)" htmlFor="history-additional">
          <textarea id="history-additional" rows={2} className={textareaCls} value={data.history.additional} onChange={(e) => update({ history: { ...data.history, additional: e.target.value } })} />
        </Field>
      </Card>

      <Card title="Clinical examination" icon={<Stethoscope className="w-4 h-4 text-green-600" />}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {EXAMS.map((ex) => (
            <Field key={ex.key} label={ex.label} htmlFor={`exam-${ex.key}`} className={ex.wide ? 'md:col-span-2' : ''}>
              <textarea
                id={`exam-${ex.key}`}
                rows={ex.wide ? 2 : 2}
                className={textareaCls}
                value={data.examination[ex.key]}
                onChange={(e) => update({ examination: { ...data.examination, [ex.key]: e.target.value } })}
              />
            </Field>
          ))}
        </div>
      </Card>
    </>
  );
}
