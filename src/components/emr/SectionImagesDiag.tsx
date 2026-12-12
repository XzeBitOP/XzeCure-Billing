import type { ChangeEvent } from 'react';
import { Image as ImageIcon, ListChecks, Microscope, Trash2 } from 'lucide-react';
import { PrescriptionData, ClinicalImage } from './types';
import { Card, ChipToggle, Field, inputCls, textareaCls } from './ui';

const PROC_OPTIONS = ['ECG', 'IV Cannulation', 'Urinary Catheterization (Foley)', 'Nasogastric Tube Insertion', 'Tracheostomy Tube Change', 'Nebulization', 'Oxygen Therapy', 'Blood Sample Collection', 'Wound Dressing', 'Drain Removal', 'Suture Removal', 'PICC Dressing', 'Others'];

export function SectionDiagnosis({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const dx = data.diagnosis;
  const set = (patch: Partial<PrescriptionData['diagnosis']>) => update({ diagnosis: { ...dx, ...patch } });
  return (
    <Card title="Provisional diagnosis" icon={<Microscope className="w-4 h-4 text-green-600" />}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field label="Primary diagnosis" htmlFor="dx-primary" className="md:col-span-2">
          <input id="dx-primary" type="text" className={`${inputCls} font-semibold`} value={dx.primary} onChange={(e) => set({ primary: e.target.value })} />
        </Field>
        <Field label="Secondary diagnosis" htmlFor="dx-secondary">
          <input id="dx-secondary" type="text" className={inputCls} value={dx.secondary} onChange={(e) => set({ secondary: e.target.value })} />
        </Field>
        <Field label="Differential diagnosis (optional)" htmlFor="dx-differential">
          <textarea id="dx-differential" rows={2} className={textareaCls} value={dx.differential} onChange={(e) => set({ differential: e.target.value })} />
        </Field>
      </div>
    </Card>
  );
}

export function SectionProcedures({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const toggle = (item: string) => {
    const cur = data.procedures.list;
    update({ procedures: { ...data.procedures, list: cur.includes(item) ? cur.filter((i) => i !== item) : [...cur, item] } });
  };
  return (
    <Card title="Procedures performed" icon={<ListChecks className="w-4 h-4 text-green-600" />}>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {PROC_OPTIONS.map((opt) => <ChipToggle key={opt} label={opt} active={data.procedures.list.includes(opt)} onToggle={() => toggle(opt)} />)}
      </div>
      <Field label="Procedure notes" htmlFor="proc-notes">
        <textarea id="proc-notes" rows={2} className={textareaCls} value={data.procedures.notes} onChange={(e) => update({ procedures: { ...data.procedures, notes: e.target.value } })} />
      </Field>
    </Card>
  );
}

export function SectionImages({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    if (data.images.length + files.length > 4) {
      alert('Maximum 4 images allowed');
      e.target.value = '';
      return;
    }
    const readers = Array.from(files).map(
      (file) =>
        new Promise<ClinicalImage>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve({ id: Date.now().toString() + Math.random(), url: reader.result as string, caption: '', site: '', notes: '' });
          reader.readAsDataURL(file);
        }),
    );
    // Add all images in one update so none are lost when several are picked at once.
    Promise.all(readers).then((added) => update({ images: [...data.images, ...added] }));
    e.target.value = '';
  };
  const updateImage = (id: string, patch: Partial<ClinicalImage>) => update({ images: data.images.map((img) => (img.id === id ? { ...img, ...patch } : img)) });

  return (
    <Card
      title="Clinical images"
      icon={<ImageIcon className="w-4 h-4 text-green-600" />}
      subtitle="Up to 4 photos. They print on the record."
      actions={
        <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
          <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" /> Add images
          <input type="file" accept="image/*" multiple onChange={handleImageUpload} className="sr-only" />
        </label>
      }
    >
      {data.images.length === 0 ? (
        <p className="text-xs text-slate-400">No images added.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.images.map((img, idx) => (
            <div key={img.id} className="border border-slate-200 rounded-xl p-3 flex gap-3 bg-slate-50">
              <img src={img.url} alt={`Clinical ${idx + 1}`} className="w-20 h-20 object-cover rounded-lg border" />
              <div className="flex-1 space-y-1.5 min-w-0">
                <input type="text" placeholder="Caption (e.g. Cellulitis)" className={`${inputCls} py-1.5`} value={img.caption} onChange={(e) => updateImage(img.id, { caption: e.target.value })} />
                <input type="text" placeholder="Body site (e.g. Left leg)" className={`${inputCls} py-1.5`} value={img.site} onChange={(e) => updateImage(img.id, { site: e.target.value })} />
                <input type="text" placeholder="Notes (e.g. Warm, tender)" className={`${inputCls} py-1.5`} value={img.notes} onChange={(e) => updateImage(img.id, { notes: e.target.value })} />
              </div>
              <button type="button" aria-label="Remove image" onClick={() => update({ images: data.images.filter((i) => i.id !== img.id) })} className="text-slate-400 hover:text-red-600 h-fit">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Kept for compatibility: renders images, diagnosis and procedures in the original order. */
export default function SectionImagesDiag(props: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  return (
    <>
      <SectionImages {...props} />
      <SectionDiagnosis {...props} />
      <SectionProcedures {...props} />
    </>
  );
}
