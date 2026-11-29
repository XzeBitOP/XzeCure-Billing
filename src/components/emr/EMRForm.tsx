import { PrescriptionData } from './types';
import SectionOrganization from './SectionOrganization';
import SectionDoctor from './SectionDoctor';
import SectionVisitPatient from './SectionVisitPatient';
import SectionClinical from './SectionClinical';
import SectionImagesDiag from './SectionImagesDiag';
import SectionMedications from './SectionMedications';
import SectionFooter from './SectionFooter';

export default function EMRForm({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  return (
    <div className="max-w-5xl mx-auto p-4 md:p-6 bg-gray-50 min-h-screen">
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-black text-gray-800 tracking-tight">Home Visit Clinical Record</h1>
          <p className="text-gray-500 font-medium text-sm">Professional EMR & Prescription Generator</p>
        </div>
      </div>
      
      <SectionOrganization data={data} update={update} />
      <SectionDoctor data={data} update={update} />
      <SectionVisitPatient data={data} update={update} />
      <SectionClinical data={data} update={update} />
      <SectionImagesDiag data={data} update={update} />
      <SectionMedications data={data} update={update} />
      <SectionFooter data={data} update={update} />
    </div>
  );
}
