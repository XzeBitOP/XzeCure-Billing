import { PrescriptionData } from './types';

export default function SectionFooter({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  const adviceChips = ['Hydration', 'Salt Restriction', 'Diabetic Diet', 'High Protein Diet', 'Exercise', 'Smoking Cessation', 'Rest', 'Isolation', 'Fluid Restriction', 'Others'];
  const redFlags = ['Respiratory Distress', 'Hypotension', 'Chest Pain', 'Altered Sensorium', 'Persistent Fever', 'Active Bleeding', 'Seizure', 'Severe Dehydration', 'None Identified'];

  const toggleAdvice = (item: string) => {
    const current = data.advice.chips;
    const next = current.includes(item) ? current.filter(i => i !== item) : [...current, item];
    update({ advice: { ...data.advice, chips: next } });
  };

  const toggleRedFlag = (item: string) => {
    const current = data.redFlags;
    const next = current.includes(item) ? current.filter(i => i !== item) : [...current, item];
    update({ redFlags: next });
  };

  return (
    <>
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">13. Investigations</h3>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[100px]" value={data.investigations} onChange={e => update({ investigations: e.target.value })} />
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">14. Advice</h3>
        <div className="flex flex-wrap gap-2 mb-4">
          {adviceChips.map(chip => (
            <button key={chip} onClick={() => toggleAdvice(chip)} className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors ${data.advice.chips.includes(chip) ? 'bg-blue-100 border-blue-300 text-blue-800' : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'}`}>
              {chip}
            </button>
          ))}
        </div>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[100px]" placeholder="Detailed advice..." value={data.advice.text} onChange={e => update({ advice: { ...data.advice, text: e.target.value } })} />
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">15. Referral</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">Referral Type</label>
            <select className="w-full border-gray-300 rounded-md p-2 border" value={data.referral.type} onChange={e => update({ referral: { ...data.referral, type: e.target.value } })}>
              {['No Referral', 'Hospital Admission', 'ICU Admission', 'Emergency Referral', 'Specialist Consultation', 'Continue Home Care'].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div><label className="block text-sm font-medium mb-1">Reason</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.referral.reason} onChange={e => update({ referral: { ...data.referral, reason: e.target.value } })} /></div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">16. Follow-up</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">Schedule</label>
            <select className="w-full border-gray-300 rounded-md p-2 border" value={data.followUp.type} onChange={e => update({ followUp: { ...data.followUp, type: e.target.value } })}>
              {['24 Hours', '48 Hours', '3 Days', '5 Days', '7 Days', 'SOS', 'As Advised'].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div><label className="block text-sm font-medium mb-1">Additional Notes</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.followUp.notes} onChange={e => update({ followUp: { ...data.followUp, notes: e.target.value } })} /></div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">17. Clinical Red Flags</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {redFlags.map(opt => (
            <label key={opt} className="flex items-center space-x-2 text-sm text-gray-700">
              <input type="checkbox" className="rounded text-red-600 focus:ring-red-500" checked={data.redFlags.includes(opt)} onChange={() => toggleRedFlag(opt)} />
              <span>{opt}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">18. Visit Disposition</h3>
        <select className="w-full border-gray-300 rounded-md p-2 border" value={data.disposition} onChange={e => update({ disposition: e.target.value })}>
          {['Patient Stable', 'Continue Home Care', 'Consultant Informed', 'Family Counselled', 'Admission Recommended', 'ICU Recommended', 'Patient Declined Admission', 'Others'].map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">19. Doctor Remarks</h3>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[100px]" value={data.remarks} onChange={e => update({ remarks: e.target.value })} />
      </div>
    </>
  );
}
