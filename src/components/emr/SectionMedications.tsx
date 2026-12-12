import { Plus, Trash2, Pill } from 'lucide-react';
import { PrescriptionData, Medication } from './types';
import { Card, inputCls } from './ui';

const COLS: Array<{ key: keyof Medication; label: string; placeholder: string; span: string }> = [
  { key: 'name', label: 'Medicine', placeholder: 'Tab. Paracetamol', span: 'col-span-2 md:col-span-4' },
  { key: 'strength', label: 'Strength', placeholder: '500 mg', span: 'md:col-span-2' },
  { key: 'dose', label: 'Dose', placeholder: '1 tab', span: 'md:col-span-2' },
  { key: 'frequency', label: 'Frequency', placeholder: 'BD (1-0-1)', span: 'md:col-span-2' },
  { key: 'route', label: 'Route', placeholder: 'Oral', span: 'md:col-span-2' },
  { key: 'timing', label: 'Timing', placeholder: 'After food', span: 'md:col-span-3' },
  { key: 'duration', label: 'Duration', placeholder: '5 days', span: 'md:col-span-2' },
  { key: 'instructions', label: 'Instructions', placeholder: 'Any special instructions', span: 'col-span-2 md:col-span-7' },
];

export default function SectionMedications({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const addMedication = () =>
    update({ medications: [...data.medications, { id: Date.now().toString(), name: '', strength: '', dose: '', frequency: '', route: '', timing: '', duration: '', instructions: '' }] });
  const removeMedication = (id: string) => update({ medications: data.medications.filter((m) => m.id !== id) });
  const updateMed = (id: string, field: keyof Medication, value: string) => update({ medications: data.medications.map((m) => (m.id === id ? { ...m, [field]: value } : m)) });

  return (
    <Card
      title="Medications"
      icon={<Pill className="w-4 h-4 text-green-600" />}
      actions={
        <button type="button" onClick={addMedication} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-black">
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add medicine
        </button>
      }
    >
      <ol className="space-y-3">
        {data.medications.map((med, index) => (
          <li key={med.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black text-slate-500">#{index + 1}</span>
              {data.medications.length > 1 && (
                <button type="button" aria-label={`Remove medicine ${index + 1}`} onClick={() => removeMedication(med.id)} className="text-slate-400 hover:text-red-600">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-12 gap-2">
              {COLS.map((c) => (
                <div key={c.key} className={c.span}>
                  <label htmlFor={`med-${med.id}-${c.key}`} className="block text-[11px] font-semibold text-slate-500 mb-0.5">{c.label}</label>
                  <input
                    id={`med-${med.id}-${c.key}`}
                    type="text"
                    autoComplete="off"
                    placeholder={c.placeholder}
                    className={`${inputCls} py-1.5 ${c.key === 'name' ? 'font-semibold text-slate-900' : ''}`}
                    value={med[c.key]}
                    onChange={(e) => updateMed(med.id, c.key, e.target.value)}
                  />
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
