import { UserRound } from 'lucide-react';
import { PrescriptionData } from './types';
import { Card, Field, inputCls } from './ui';

const VISIT_TYPES = ['Initial Home Visit', 'Follow-up Visit', 'Emergency Visit', 'Procedure Visit', 'Assessment Only', 'Teleconsultation', 'Review Visit'];

export function calcBmi(p: PrescriptionData['patient']): string {
  if (!p.heightFeet || !p.weightKg) return '';
  const heightM = (parseFloat(p.heightFeet) * 12 + (parseFloat(p.heightInches) || 0)) * 0.0254;
  const weight = parseFloat(p.weightKg);
  return heightM > 0 && weight > 0 ? (weight / (heightM * heightM)).toFixed(1) : '';
}

export default function SectionVisitPatient({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const p = data.patient;
  const set = (patch: Partial<PrescriptionData['patient']>) => update({ patient: { ...p, ...patch } });
  const bmi = calcBmi(p);
  return (
    <Card title="Patient" icon={<UserRound className="w-4 h-4 text-green-600" />}>
      <div className="grid grid-cols-2 md:grid-cols-12 gap-3">
        <Field label="Patient name" htmlFor="pt-name" className="col-span-2 md:col-span-5">
          <input id="pt-name" type="text" autoComplete="off" className={`${inputCls} font-semibold`} value={p.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Age" htmlFor="pt-age" className="md:col-span-2">
          <input id="pt-age" type="text" inputMode="numeric" placeholder="Years" className={inputCls} value={p.age} onChange={(e) => set({ age: e.target.value })} />
        </Field>
        <Field label="Gender" htmlFor="pt-gender" className="md:col-span-2">
          <select id="pt-gender" className={inputCls} value={p.gender} onChange={(e) => set({ gender: e.target.value })}>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </select>
        </Field>
        <Field label="Mobile" htmlFor="pt-mobile" className="col-span-2 md:col-span-3">
          <input id="pt-mobile" type="tel" inputMode="tel" autoComplete="off" className={inputCls} value={p.mobile} onChange={(e) => set({ mobile: e.target.value })} />
        </Field>

        <Field label="Address" htmlFor="pt-address" className="col-span-2 md:col-span-6">
          <input id="pt-address" type="text" autoComplete="off" className={inputCls} value={p.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="Date of birth (optional)" htmlFor="pt-dob" className="col-span-2 md:col-span-3">
          <input id="pt-dob" type="date" className={inputCls} value={p.dob} onChange={(e) => set({ dob: e.target.value })} />
        </Field>
        <Field label="Visit type" htmlFor="visit-type" className="col-span-2 md:col-span-3">
          <select id="visit-type" className={inputCls} value={data.visitInfo.type} onChange={(e) => update({ visitInfo: { type: e.target.value } })}>
            {VISIT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>

        <Field label="Height (ft)" htmlFor="pt-hft" className="md:col-span-2">
          <input id="pt-hft" type="number" inputMode="numeric" min={0} placeholder="ft" className={inputCls} value={p.heightFeet} onChange={(e) => set({ heightFeet: e.target.value })} />
        </Field>
        <Field label="Height (in)" htmlFor="pt-hin" className="md:col-span-2">
          <input id="pt-hin" type="number" inputMode="numeric" min={0} placeholder="in" className={inputCls} value={p.heightInches} onChange={(e) => set({ heightInches: e.target.value })} />
        </Field>
        <Field label="Weight (kg)" htmlFor="pt-wt" className="md:col-span-2">
          <input id="pt-wt" type="number" inputMode="decimal" min={0} placeholder="kg" className={inputCls} value={p.weightKg} onChange={(e) => set({ weightKg: e.target.value })} />
        </Field>
        <div className="md:col-span-2">
          <span className={'block text-xs font-semibold text-slate-600 mb-1'}>BMI</span>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-800" aria-live="polite">{bmi || '—'}</div>
        </div>
        <Field label="Date" htmlFor="rx-date" className="md:col-span-2">
          <input id="rx-date" type="date" className={inputCls} value={data.date} onChange={(e) => update({ date: e.target.value })} />
        </Field>
        <Field label="Time" htmlFor="rx-time" className="md:col-span-2">
          <input id="rx-time" type="time" className={inputCls} value={data.time} onChange={(e) => update({ time: e.target.value })} />
        </Field>
      </div>
    </Card>
  );
}
