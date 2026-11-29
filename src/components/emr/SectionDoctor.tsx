import { PrescriptionData } from './types';

export default function SectionDoctor({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  return (
    <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
      <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">2. Doctor Details</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h4 className="font-semibold text-gray-700 mb-2">Visiting Doctor</h4>
          <div className="space-y-3">
            <input placeholder="Doctor Name" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.visitingName} onChange={e => update({ doctor: { ...data.doctor, visitingName: e.target.value } })} />
            <input placeholder="Designation" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.visitingDesignation} onChange={e => update({ doctor: { ...data.doctor, visitingDesignation: e.target.value } })} />
          </div>
        </div>
        <div>
          <h4 className="font-semibold text-gray-700 mb-2">Treating Consultant</h4>
          <div className="space-y-3">
            <input placeholder="Doctor Name" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.treatingName} onChange={e => update({ doctor: { ...data.doctor, treatingName: e.target.value } })} />
            <input placeholder="Designation" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.treatingDesignation} onChange={e => update({ doctor: { ...data.doctor, treatingDesignation: e.target.value } })} />
            <input placeholder="Hospital (Optional)" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.treatingHospital} onChange={e => update({ doctor: { ...data.doctor, treatingHospital: e.target.value } })} />
          </div>
        </div>
        <div className="md:col-span-2">
          <h4 className="font-semibold text-gray-700 mb-2">Referred By (Optional)</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input placeholder="Doctor Name" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.referredByName} onChange={e => update({ doctor: { ...data.doctor, referredByName: e.target.value } })} />
            <input placeholder="Designation" type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.doctor.referredByDesignation} onChange={e => update({ doctor: { ...data.doctor, referredByDesignation: e.target.value } })} />
          </div>
        </div>
      </div>
    </div>
  );
}
