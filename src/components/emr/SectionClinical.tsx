import { PrescriptionData } from './types';

export default function SectionClinical({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  const historyOptions = ['Diabetes', 'Hypertension', 'Hypothyroidism', 'Hyperthyroidism', 'Asthma', 'COPD', 'CKD', 'CAD', 'Stroke', 'Tuberculosis', 'Malignancy', 'Pregnancy', 'Drug Allergy', 'Smoking', 'Alcohol', 'Previous Surgery', 'Others'];
  
  const toggleHistory = (item: string) => {
    const current = data.history.conditions;
    const next = current.includes(item) ? current.filter(i => i !== item) : [...current, item];
    update({ history: { ...data.history, conditions: next } });
  };

  return (
    <>
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">5. Vital Signs</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div><label className="block text-sm font-medium mb-1">Blood Pressure</label><input type="text" placeholder="120/80 mmHg" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.bp} onChange={e => update({ vitals: { ...data.vitals, bp: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Pulse Rate</label><input type="text" placeholder="72 bpm" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.pulse} onChange={e => update({ vitals: { ...data.vitals, pulse: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Respiratory Rate</label><input type="text" placeholder="16 /min" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.rr} onChange={e => update({ vitals: { ...data.vitals, rr: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Temperature</label><input type="text" placeholder="98.6 F" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.temp} onChange={e => update({ vitals: { ...data.vitals, temp: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">SpO₂</label><input type="text" placeholder="98% RA" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.spo2} onChange={e => update({ vitals: { ...data.vitals, spo2: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Random Blood Sugar</label><input type="text" placeholder="mg/dL" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.rbs} onChange={e => update({ vitals: { ...data.vitals, rbs: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Pain Score</label><input type="text" placeholder="0-10" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.pain} onChange={e => update({ vitals: { ...data.vitals, pain: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">GCS</label><input type="text" placeholder="E4 V5 M6" className="w-full border-gray-300 rounded-md p-2 border" value={data.vitals.gcs} onChange={e => update({ vitals: { ...data.vitals, gcs: e.target.value } })} /></div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">6. Presenting Complaints</h3>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[100px]" value={data.complaints} onChange={e => update({ complaints: e.target.value })} />
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">7. Medical History</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
          {historyOptions.map(opt => (
            <label key={opt} className="flex items-center space-x-2 text-sm text-gray-700">
              <input type="checkbox" className="rounded text-blue-600 focus:ring-blue-500" checked={data.history.conditions.includes(opt)} onChange={() => toggleHistory(opt)} />
              <span>{opt}</span>
            </label>
          ))}
        </div>
        <label className="block text-sm font-medium mb-1">Additional History</label>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[80px]" value={data.history.additional} onChange={e => update({ history: { ...data.history, additional: e.target.value } })} />
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">8. Clinical Examination</h3>
        <div className="space-y-4">
          <div><label className="block text-sm font-medium mb-1">General Examination</label><textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[80px]" value={data.examination.general} onChange={e => update({ examination: { ...data.examination, general: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Cardiovascular System (CVS)</label><textarea className="w-full border-gray-300 rounded-md p-2 border" rows={2} value={data.examination.cvs} onChange={e => update({ examination: { ...data.examination, cvs: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Respiratory System (RS)</label><textarea className="w-full border-gray-300 rounded-md p-2 border" rows={2} value={data.examination.rs} onChange={e => update({ examination: { ...data.examination, rs: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Central Nervous System (CNS)</label><textarea className="w-full border-gray-300 rounded-md p-2 border" rows={2} value={data.examination.cns} onChange={e => update({ examination: { ...data.examination, cns: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Abdomen</label><textarea className="w-full border-gray-300 rounded-md p-2 border" rows={2} value={data.examination.abdomen} onChange={e => update({ examination: { ...data.examination, abdomen: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Local Examination</label><textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[80px]" value={data.examination.local} onChange={e => update({ examination: { ...data.examination, local: e.target.value } })} /></div>
        </div>
      </div>
    </>
  );
}
