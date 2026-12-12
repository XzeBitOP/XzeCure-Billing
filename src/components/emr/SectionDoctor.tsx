import { PrescriptionData } from './types';
import { Field, inputCls } from './ui';

export default function SectionDoctor({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const d = data.doctor;
  const set = (patch: Partial<PrescriptionData['doctor']>) => update({ doctor: { ...d, ...patch } });
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-800 mb-1">Visiting doctor</legend>
        <Field label="Name"><input type="text" placeholder="Dr. …" className={inputCls} value={d.visitingName} onChange={(e) => set({ visitingName: e.target.value })} /></Field>
        <Field label="Designation"><input type="text" placeholder="MBBS, MD" className={inputCls} value={d.visitingDesignation} onChange={(e) => set({ visitingDesignation: e.target.value })} /></Field>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-800 mb-1">Treating consultant</legend>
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
