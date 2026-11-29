import { PrescriptionData } from './types';

export default function SectionVisitPatient({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  const calculateBMI = () => {
    if (!data.patient.heightFeet || !data.patient.weightKg) return '';
    const heightM = ((parseFloat(data.patient.heightFeet) * 12) + (parseFloat(data.patient.heightInches) || 0)) * 0.0254;
    const weight = parseFloat(data.patient.weightKg);
    if (heightM > 0 && weight > 0) return (weight / (heightM * heightM)).toFixed(1);
    return '';
  };
  const bmi = calculateBMI();

  return (
    <>
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">3. Visit Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div><label className="block text-sm font-medium mb-1">Prescription ID</label><input type="text" readOnly className="w-full bg-gray-50 border-gray-300 rounded-md shadow-sm p-2 border" value={data.id} /></div>
          <div><label className="block text-sm font-medium mb-1">Date</label><input type="date" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.date} onChange={e => update({ date: e.target.value })} /></div>
          <div><label className="block text-sm font-medium mb-1">Time</label><input type="time" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.time} onChange={e => update({ time: e.target.value })} /></div>
          <div>
            <label className="block text-sm font-medium mb-1">Visit Type</label>
            <select className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.visitInfo.type} onChange={e => update({ visitInfo: { type: e.target.value } })}>
              {['Initial Home Visit', 'Follow-up Visit', 'Emergency Visit', 'Procedure Visit', 'Assessment Only', 'Teleconsultation', 'Review Visit'].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">4. Patient Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div><label className="block text-sm font-medium mb-1">Patient Name</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.name} onChange={e => update({ patient: { ...data.patient, name: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Age</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.age} onChange={e => update({ patient: { ...data.patient, age: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Gender</label><select className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.gender} onChange={e => update({ patient: { ...data.patient, gender: e.target.value } })}><option>Male</option><option>Female</option><option>Other</option></select></div>
          <div><label className="block text-sm font-medium mb-1">Date of Birth (Optional)</label><input type="date" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.dob} onChange={e => update({ patient: { ...data.patient, dob: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Mobile Number</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.mobile} onChange={e => update({ patient: { ...data.patient, mobile: e.target.value } })} /></div>
          <div className="md:col-span-3"><label className="block text-sm font-medium mb-1">Address</label><textarea className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.address} onChange={e => update({ patient: { ...data.patient, address: e.target.value } })} rows={2} /></div>
          <div className="flex gap-2">
            <div className="flex-1"><label className="block text-sm font-medium mb-1">Height (Ft)</label><input type="number" placeholder="Ft" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.heightFeet} onChange={e => update({ patient: { ...data.patient, heightFeet: e.target.value } })} /></div>
            <div className="flex-1"><label className="block text-sm font-medium mb-1">Height (In)</label><input type="number" placeholder="In" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.heightInches} onChange={e => update({ patient: { ...data.patient, heightInches: e.target.value } })} /></div>
          </div>
          <div><label className="block text-sm font-medium mb-1">Weight (Kg)</label><input type="number" className="w-full border-gray-300 rounded-md p-2 border" value={data.patient.weightKg} onChange={e => update({ patient: { ...data.patient, weightKg: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">BMI</label><div className="p-2 bg-gray-50 border border-gray-200 rounded-md font-medium text-gray-700">{bmi || '-'}</div></div>
        </div>
      </div>
    </>
  );
}
