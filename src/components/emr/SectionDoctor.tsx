import { Stethoscope } from 'lucide-react';
import { PrescriptionData } from './types';
import { Card, Field, inputCls } from './ui';

type Props = { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void };

/** Doctor name and designation: blank by default, typed by whoever is consulting today. */
export default function SectionDoctor({ data, update }: Props) {
  const d = data.doctor;
  const set = (patch: Partial<PrescriptionData['doctor']>) => update({ doctor: { ...d, ...patch } });
  return (
    <Card
      title="Doctor"
      icon={<Stethoscope className="w-4 h-4 text-green-600" />}
      subtitle="Blank on every fresh page load. Kept when you start a new patient, until you close or refresh the page."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Doctor name" htmlFor="doctor-name">
          <input id="doctor-name" type="text" autoComplete="off" placeholder="Doctor name (e.g., Dr. Kenil Shah)" className={inputCls} value={d.visitingName} onChange={(e) => set({ visitingName: e.target.value })} />
        </Field>
        <Field label="Designation" htmlFor="doctor-designation">
          <input id="doctor-designation" type="text" autoComplete="off" placeholder="Designation (e.g., MBBS, MD / MS General Surgery)" className={inputCls} value={d.visitingDesignation} onChange={(e) => set({ visitingDesignation: e.target.value })} />
        </Field>
      </div>
    </Card>
  );
}

/** Optional treating consultant and referring doctor, kept in the collapsible letterhead card. */
export function SectionOtherDoctors({ data, update }: Props) {
  const d = data.doctor;
  const set = (patch: Partial<PrescriptionData['doctor']>) => update({ doctor: { ...d, ...patch } });
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-800 mb-1">Treating consultant (optional)</legend>
        <Field label="Name"><input type="text" placeholder="Dr. …" className={inputCls} value={d.treatingName} onChange={(e) => set({ treatingName: e.target.value })} /></Field>
        <Field label="Designation"><input type="text" className={inputCls} value={d.treatingDesignation} onChange={(e) => set({ treatingDesignation: e.target.value })} /></Field>
        <Field label="Hospital (optional)"><input type="text" className={inputCls} value={d.treatingHospital} onChange={(e) => set({ treatingHospital: e.target.value })} /></Field>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-800 mb-1">Referred by (optional)</legend>
        <Field label="Name"><input type="text" className={inputCls} value={d.referredByName} onChange={(e) => set({ referredByName: e.target.value })} /></Field>
        <Field label="Designation"><input type="text" className={inputCls} value={d.referredByDesignation} onChange={(e) => set({ referredByDesignation: e.target.value })} /></Field>
      </fieldset>
    </div>
  );
}
