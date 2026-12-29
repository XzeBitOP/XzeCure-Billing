import { Fragment, useRef, useState } from 'react';
import PhoneConnect from './PhoneConnect';
import type { MediaIntakeRef, ReportIntakeRef } from './phoneIntake';
import { Building2, ChevronDown } from 'lucide-react';
import { PrescriptionData } from './types';
import SectionOrganization from './SectionOrganization';
import SectionDoctor, { SectionOtherDoctors } from './SectionDoctor';
import SectionVisitPatient from './SectionVisitPatient';
import SectionClinical from './SectionClinical';
import { SectionDiagnosis, SectionProcedures } from './SectionImagesDiag';
import SectionClinicalMedia from './SectionClinicalMedia';
import SectionPatientReports from './SectionPatientReports';
import SectionMedications from './SectionMedications';
import { SectionInvestigationsAdvice, SectionManagement, SectionPlan, SectionRemarks } from './SectionFooter';
import ClinicalAssistPanel from './ClinicalAssistPanel';
import type { ClinicalAssist } from './useClinicalAssist';
import LiveClinicalPanel from './LiveClinicalPanel';
import type { LiveClinical } from './useLiveClinical';

type Props = {
  data: PrescriptionData;
  update: (data: Partial<PrescriptionData>) => void;
  assist?: ClinicalAssist;
  live?: LiveClinical;
};

function PracticeCard({ data, update }: Props) {
  const [open, setOpen] = useState(false);
  const summary = data.organization.name || 'Organization not set';
  return (
    <section className="glass-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-2 p-4 sm:px-5 text-left">
        <Building2 className="w-4 h-4 text-green-600 shrink-0" aria-hidden="true" />
        <span className="text-sm font-black uppercase tracking-wider text-slate-900">Clinic letterhead</span>
        <span className="ml-1 text-xs text-slate-700 truncate min-w-0">{summary}</span>
        <ChevronDown className={`w-4 h-4 text-slate-500 ml-auto shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="px-4 sm:px-5 pb-5 border-t border-slate-100 pt-4">
          <SectionOrganization data={data} update={update} />
          <SectionOtherDoctors data={data} update={update} />
          <p className="mt-3 text-[11px] text-slate-500">Kept when you start a new patient. Not saved after you close or refresh the page.</p>
        </div>
      )}
    </section>
  );
}

export default function EMRForm({ data, update, assist, live }: Props) {
  const hasComplaints = !!data.complaints.trim();
  const mediaRef: MediaIntakeRef = useRef(null);
  const reportRef: ReportIntakeRef = useRef(null);
  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4 pb-32">
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-5 xl:items-start">
        <div className="space-y-4 min-w-0">
          <PracticeCard data={data} update={update} />
          <SectionDoctor data={data} update={update} />
          <SectionVisitPatient data={data} update={update} />
          <SectionClinical
            data={data}
            update={update}
            onComplaintsLeave={assist ? () => assist.polishComplaintsIfNeeded() : undefined}
            polishing={assist?.state.loadingMode === 'polish'}
            canUndoPolish={!!assist?.canUndo}
            onUndoPolish={assist ? () => assist.undoComplaints() : undefined}
            afterComplaints={
              assist && (
                <div className="xl:hidden">
                  <ClinicalAssistPanel assist={assist} hasComplaints={hasComplaints} />
                </div>
              )
            }
          />
          {/* Keyed by patient so a phone session or clip never carries over to the next patient. */}
          <Fragment key={data.id}>
          <PhoneConnect images={data.images} mediaRef={mediaRef} reportRef={reportRef} />
          <SectionClinicalMedia data={data} update={update} intakeRef={mediaRef} />
          <SectionPatientReports data={data} update={update} intakeRef={reportRef} />
          </Fragment>
          {live && <LiveClinicalPanel live={live} />}
          <SectionDiagnosis data={data} update={update} />
          <SectionMedications data={data} update={update} />
          <SectionInvestigationsAdvice data={data} update={update} />
          <SectionManagement data={data} update={update} />
          <SectionPlan data={data} update={update} />
          <SectionProcedures data={data} update={update} />
          <SectionRemarks data={data} update={update} />
        </div>
        {assist && (
          <aside className="hidden xl:block xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto space-y-3">
            <ClinicalAssistPanel assist={assist} hasComplaints={hasComplaints} />
          </aside>
        )}
      </div>
    </div>
  );
}
