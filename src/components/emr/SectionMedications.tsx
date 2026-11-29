import { PrescriptionData, Medication } from './types';
import { Plus, Trash2, Pill } from 'lucide-react';

export default function SectionMedications({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  const addMedication = () => {
    update({ 
      medications: [...data.medications, { 
        id: Date.now().toString(), name: '', strength: '', dose: '', frequency: '', route: '', timing: '', duration: '', instructions: '' 
      }] 
    });
  };

  const removeMedication = (id: string) => {
    update({ medications: data.medications.filter(m => m.id !== id) });
  };

  const updateMed = (id: string, field: keyof Medication, value: string) => {
    update({
      medications: data.medications.map(m => m.id === id ? { ...m, [field]: value } : m)
    });
  };

  return (
    <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
      <div className="flex justify-between items-center mb-4 border-b pb-2">
        <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2"><Pill className="w-5 h-5 text-blue-600" /> 12. Medications</h3>
        <button onClick={addMedication} className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium flex items-center gap-1 hover:bg-blue-700 transition-colors shadow-sm">
          <Plus className="w-4 h-4" /> Add Medication
        </button>
      </div>

      <div className="space-y-4">
        {data.medications.map((med, index) => (
          <div key={med.id} className="border border-gray-200 rounded-lg p-4 bg-gray-50 relative group">
            <div className="absolute -left-2 -top-2 bg-blue-600 text-white w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shadow">{index + 1}</div>
            {data.medications.length > 1 && (
              <button onClick={() => removeMedication(med.id)} className="absolute right-2 top-2 text-gray-400 hover:text-red-500 transition-colors">
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-2">
              <div className="md:col-span-2"><label className="block text-xs font-medium mb-1">Medicine Name</label><input type="text" placeholder="e.g. Tab. Paracetamol" className="w-full border-gray-300 rounded p-2 border font-medium text-blue-900" value={med.name} onChange={e => updateMed(med.id, 'name', e.target.value)} /></div>
              <div><label className="block text-xs font-medium mb-1">Strength</label><input type="text" placeholder="e.g. 500mg" className="w-full border-gray-300 rounded p-2 border" value={med.strength} onChange={e => updateMed(med.id, 'strength', e.target.value)} /></div>
              <div><label className="block text-xs font-medium mb-1">Dose</label><input type="text" placeholder="e.g. 1 Tablet" className="w-full border-gray-300 rounded p-2 border" value={med.dose} onChange={e => updateMed(med.id, 'dose', e.target.value)} /></div>
              
              <div><label className="block text-xs font-medium mb-1">Frequency</label><input type="text" placeholder="e.g. BD (1-0-1)" className="w-full border-gray-300 rounded p-2 border" value={med.frequency} onChange={e => updateMed(med.id, 'frequency', e.target.value)} /></div>
              <div><label className="block text-xs font-medium mb-1">Route</label><input type="text" placeholder="e.g. Oral" className="w-full border-gray-300 rounded p-2 border" value={med.route} onChange={e => updateMed(med.id, 'route', e.target.value)} /></div>
              <div><label className="block text-xs font-medium mb-1">Timing</label><input type="text" placeholder="e.g. After Food" className="w-full border-gray-300 rounded p-2 border" value={med.timing} onChange={e => updateMed(med.id, 'timing', e.target.value)} /></div>
              <div><label className="block text-xs font-medium mb-1">Duration</label><input type="text" placeholder="e.g. 5 Days" className="w-full border-gray-300 rounded p-2 border" value={med.duration} onChange={e => updateMed(med.id, 'duration', e.target.value)} /></div>
              
              <div className="md:col-span-4"><label className="block text-xs font-medium mb-1">Special Instructions</label><input type="text" placeholder="Any specific instructions..." className="w-full border-gray-300 rounded p-2 border" value={med.instructions} onChange={e => updateMed(med.id, 'instructions', e.target.value)} /></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
