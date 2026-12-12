import { ClipboardCheck, FlaskConical, MessageSquareText, NotebookPen } from 'lucide-react';
import { PrescriptionData } from './types';
import { Card, ChipToggle, Field, inputCls, textareaCls } from './ui';

const ADVICE_CHIPS = ['Hydration', 'Salt Restriction', 'Diabetic Diet', 'High Protein Diet', 'Exercise', 'Smoking Cessation', 'Rest', 'Isolation', 'Fluid Restriction', 'Others'];
const RED_FLAGS = ['Respiratory Distress', 'Hypotension', 'Chest Pain', 'Altered Sensorium', 'Persistent Fever', 'Active Bleeding', 'Seizure', 'Severe Dehydration', 'None Identified'];
const REFERRALS = ['No Referral', 'Hospital Admission', 'ICU Admission', 'Emergency Referral', 'Specialist Consultation', 'Continue Home Care'];
const FOLLOW_UPS = ['24 Hours', '48 Hours', '3 Days', '5 Days', '7 Days', 'SOS', 'As Advised'];
const DISPOSITIONS = ['Patient Stable', 'Continue Home Care', 'Consultant Informed', 'Family Counselled', 'Admission Recommended', 'ICU Recommended', 'Patient Declined Admission', 'Others'];

type Props = { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void };

export function SectionInvestigationsAdvice({ data, update }: Props) {
  const toggleAdvice = (item: string) => {
    const cur = data.advice.chips;
    update({ advice: { ...data.advice, chips: cur.includes(item) ? cur.filter((i) => i !== item) : [...cur, item] } });
  };
  return (
    <>
      <Card title="Investigations" icon={<FlaskConical className="w-4 h-4 text-green-600" />}>
        <label htmlFor="investigations" className="sr-only">Investigations</label>
        <textarea id="investigations" rows={3} placeholder="CBC, CRP, …" className={textareaCls} value={data.investigations} onChange={(e) => update({ investigations: e.target.value })} />
      </Card>
      <Card title="Advice" icon={<MessageSquareText className="w-4 h-4 text-green-600" />}>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {ADVICE_CHIPS.map((chip) => <ChipToggle key={chip} label={chip} active={data.advice.chips.includes(chip)} onToggle={() => toggleAdvice(chip)} />)}
        </div>
        <label htmlFor="advice-text" className="sr-only">Detailed advice</label>
        <textarea id="advice-text" rows={3} placeholder="Detailed advice…" className={textareaCls} value={data.advice.text} onChange={(e) => update({ advice: { ...data.advice, text: e.target.value } })} />
      </Card>
    </>
  );
}

export function SectionPlan({ data, update }: Props) {
  const toggleRedFlag = (item: string) => update({ redFlags: data.redFlags.includes(item) ? data.redFlags.filter((i) => i !== item) : [...data.redFlags, item] });
  return (
    <Card title="Plan and follow-up" icon={<ClipboardCheck className="w-4 h-4 text-green-600" />}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Referral" htmlFor="referral-type">
          <select id="referral-type" className={inputCls} value={data.referral.type} onChange={(e) => update({ referral: { ...data.referral, type: e.target.value } })}>
            {REFERRALS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Referral reason" htmlFor="referral-reason">
          <input id="referral-reason" type="text" className={inputCls} value={data.referral.reason} onChange={(e) => update({ referral: { ...data.referral, reason: e.target.value } })} />
        </Field>
        <Field label="Follow-up" htmlFor="followup-type">
          <select id="followup-type" className={inputCls} value={data.followUp.type} onChange={(e) => update({ followUp: { ...data.followUp, type: e.target.value } })}>
            {FOLLOW_UPS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Follow-up notes" htmlFor="followup-notes">
          <input id="followup-notes" type="text" className={inputCls} value={data.followUp.notes} onChange={(e) => update({ followUp: { ...data.followUp, notes: e.target.value } })} />
        </Field>
        <Field label="Visit disposition" htmlFor="disposition" className="sm:col-span-2 lg:col-span-2">
          <select id="disposition" className={inputCls} value={data.disposition} onChange={(e) => update({ disposition: e.target.value })}>
            {DISPOSITIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
      </div>
      <div className="mt-3">
        <span className="block text-xs font-semibold text-slate-600 mb-1.5">Clinical red flags</span>
        <div className="flex flex-wrap gap-1.5">
          {RED_FLAGS.map((opt) => <ChipToggle key={opt} label={opt} tone="red" active={data.redFlags.includes(opt)} onToggle={() => toggleRedFlag(opt)} />)}
        </div>
      </div>
    </Card>
  );
}

export function SectionRemarks({ data, update }: Props) {
  return (
    <Card title="Doctor remarks" icon={<NotebookPen className="w-4 h-4 text-green-600" />}>
      <label htmlFor="remarks" className="sr-only">Doctor remarks</label>
      <textarea id="remarks" rows={3} className={textareaCls} value={data.remarks} onChange={(e) => update({ remarks: e.target.value })} />
    </Card>
  );
}

/** Kept for compatibility: investigations, advice, plan and remarks in the original order. */
export default function SectionFooter(props: Props) {
  return (
    <>
      <SectionInvestigationsAdvice {...props} />
      <SectionPlan {...props} />
      <SectionRemarks {...props} />
    </>
  );
}
