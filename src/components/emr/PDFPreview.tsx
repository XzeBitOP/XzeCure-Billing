import { formatDateDMY, formatTime12 } from '../../lib/dateTime';
import { PrescriptionData } from './types';
import { includedReports } from '../../lib/reportSummaryClient';

export default function PDFPreview({ data, id = 'pdf-content' }: { data: PrescriptionData; id?: string }) {
  const isXzeCure = data.organization.type === 'XzeCure';
  const docName = data.doctor.visitingName.trim();
  const docDesignation = data.doctor.visitingDesignation.trim();
  // Never print "Home Healthcare" on the consultation paper.
  const orgName = (data.organization.name || '').replace(/\s*home\s*health\s*care/gi, '').trim();
  
  return (
    <div id={id} className="bg-white mx-auto text-black flex flex-col" style={{ width: '794px', minHeight: '1123px', padding: '0' }}>
      
      {/* Header */}
      <div className="rx-head flex justify-between items-start gap-6 border-b-2 border-blue-800 pb-3 mb-3 pt-6 px-8">
        <div className="flex items-center gap-4 min-w-0">
          {isXzeCure && data.organization.logoUrl && (
            <img src={data.organization.logoUrl} alt="Logo" className="h-[72px] w-auto max-w-[110px] shrink-0 object-contain" />
          )}
          <div className="min-w-0">
            <h1 className={`font-black text-blue-900 tracking-tight ${!isXzeCure ? 'text-4xl' : 'text-3xl'}`}>{orgName || 'Clinical Record'}</h1>
            <p className="text-sm font-medium text-gray-600 mt-1">{data.organization.address}</p>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500 mt-1">
              {data.organization.phone && <span className="whitespace-nowrap">📞 {data.organization.phone}</span>}
              {data.organization.email && <span className="whitespace-nowrap">✉️ {data.organization.email}</span>}
              {data.organization.website && <span className="whitespace-nowrap">🌐 {data.organization.website}</span>}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <h2 className="text-xl font-bold text-gray-800">Home Visit Record</h2>
          <div className="mt-2 text-sm">
            <p><span className="font-semibold">Record ID:</span> {data.id}</p>
            <p><span className="font-semibold">Date:</span> {formatDateDMY(data.date)}</p>
            <p><span className="font-semibold">Time:</span> {formatTime12(data.time)}</p>
            <p className="inline-block mt-1 bg-blue-100 text-blue-800 px-2 py-0.5 rounded text-xs font-bold">{data.visitInfo.type}</p>
          </div>
        </div>
      </div>

      <div className="rx-body px-8 pb-6 space-y-3">
        
        {/* Doctor: printed only when a name or designation was entered, and only here (the stamp area stays blank). */}
        {(docName || docDesignation || data.doctor.treatingName || data.doctor.referredByName) && (
          <div className="bg-blue-50/50 rounded-lg p-3 border border-blue-100 flex justify-between text-sm">
            {(docName || docDesignation) && (
              <div>
                <p className="font-semibold text-blue-900">Doctor</p>
                {docName && <p className="font-bold">{docName}</p>}
                {docDesignation && <p className="text-gray-600 text-xs">{docDesignation}</p>}
              </div>
            )}
            {data.doctor.treatingName && (
              <div>
                <p className="font-semibold text-blue-900">Treating Consultant</p>
                <p className="font-bold">{data.doctor.treatingName}</p>
                <p className="text-gray-600 text-xs">{data.doctor.treatingDesignation} {data.doctor.treatingHospital && `| ${data.doctor.treatingHospital}`}</p>
              </div>
            )}
            {data.doctor.referredByName && (
              <div>
                <p className="font-semibold text-blue-900">Referred By</p>
                <p className="font-bold">{data.doctor.referredByName}</p>
                <p className="text-gray-600 text-xs">{data.doctor.referredByDesignation}</p>
              </div>
            )}
          </div>
        )}

        {/* Patient Info */}
        <div className="border border-gray-300 rounded-lg p-0 overflow-hidden">
          <div className="bg-gray-100 px-3 py-1 border-b border-gray-300 font-bold text-sm text-gray-800">Patient Information</div>
          <div className="p-3 grid grid-cols-4 gap-x-4 gap-y-2 text-sm">
            <div className="col-span-2"><span className="text-gray-500 block text-xs">Name</span><span className="font-bold">{data.patient.name || '-'}</span></div>
            <div><span className="text-gray-500 block text-xs">Age/Gender</span><span className="font-semibold">{data.patient.age ? `${data.patient.age}Y` : '-'} / {data.patient.gender}</span></div>
            <div><span className="text-gray-500 block text-xs">Mobile</span><span className="font-semibold">{data.patient.mobile || '-'}</span></div>
            <div className="col-span-4"><span className="text-gray-500 block text-xs">Address</span><span>{data.patient.address || '-'}</span></div>
            <div><span className="text-gray-500 block text-xs">Height</span><span>{data.patient.heightFeet ? `${data.patient.heightFeet}'${data.patient.heightInches}"` : '-'}</span></div>
            <div><span className="text-gray-500 block text-xs">Weight</span><span>{data.patient.weightKg ? `${data.patient.weightKg} kg` : '-'}</span></div>
            <div className="col-span-2"><span className="text-gray-500 block text-xs">DOB</span><span>{data.patient.dob || '-'}</span></div>
          </div>
        </div>

        {/* Vitals */}
        <div className="border border-gray-300 rounded-lg overflow-hidden">
          <div className="bg-gray-100 px-3 py-1 border-b border-gray-300 font-bold text-sm text-gray-800">Vital Signs</div>
          <div className="grid grid-cols-4 md:grid-cols-8 divide-x divide-y divide-gray-200 text-center text-xs">
            <div className="p-1.5"><div className="text-gray-500 font-medium">BP</div><div className="font-bold mt-0.5">{data.vitals.bp || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">Pulse</div><div className="font-bold mt-0.5">{data.vitals.pulse || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">RR</div><div className="font-bold mt-0.5">{data.vitals.rr || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">Temp</div><div className="font-bold mt-0.5">{data.vitals.temp || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">SpO2</div><div className="font-bold mt-0.5">{data.vitals.spo2 || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">RBS</div><div className="font-bold mt-0.5">{data.vitals.rbs || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">Pain</div><div className="font-bold mt-0.5">{data.vitals.pain || '-'}</div></div>
            <div className="p-1.5"><div className="text-gray-500 font-medium">GCS</div><div className="font-bold mt-0.5">{data.vitals.gcs || '-'}</div></div>
          </div>
        </div>

        {/* Clinical Sections - Dynamic rendering if they have content */}
        {data.complaints && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Presenting Complaints</h4>
            <p className="text-sm whitespace-pre-wrap">{data.complaints}</p>
          </div>
        )}

        {(data.history.conditions.length > 0 || data.history.additional) && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Medical History</h4>
            {data.history.conditions.length > 0 && <p className="text-sm font-medium text-gray-800">{data.history.conditions.join(', ')}</p>}
            {data.history.additional && <p className="text-sm mt-1 whitespace-pre-wrap">{data.history.additional}</p>}
          </div>
        )}

        {(data.examination.general || data.examination.cvs || data.examination.rs || data.examination.cns || data.examination.abdomen || data.examination.local) && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Clinical Examination</h4>
            <div className="grid grid-cols-2 gap-2 text-sm">
              {data.examination.general && <div><span className="font-semibold">General:</span> {data.examination.general}</div>}
              {data.examination.cvs && <div><span className="font-semibold">CVS:</span> {data.examination.cvs}</div>}
              {data.examination.rs && <div><span className="font-semibold">RS:</span> {data.examination.rs}</div>}
              {data.examination.cns && <div><span className="font-semibold">CNS:</span> {data.examination.cns}</div>}
              {data.examination.abdomen && <div><span className="font-semibold">Abdomen:</span> {data.examination.abdomen}</div>}
              {data.examination.local && <div className="col-span-2"><span className="font-semibold">Local:</span> {data.examination.local}</div>}
            </div>
          </div>
        )}

        {/* Diagnosis */}
        {(data.diagnosis.primary || data.diagnosis.secondary || data.diagnosis.differential) && (
          <div className="mb-2 bg-blue-50/30 p-2 rounded border border-blue-100">
            <h4 className="font-bold text-sm text-blue-900 mb-1">Diagnosis</h4>
            <div className="text-sm">
              {data.diagnosis.primary && <p><span className="font-semibold">Primary:</span> {data.diagnosis.primary}</p>}
              {data.diagnosis.secondary && <p><span className="font-semibold">Secondary:</span> {data.diagnosis.secondary}</p>}
              {data.diagnosis.differential && <p><span className="font-semibold">Differential:</span> {data.diagnosis.differential}</p>}
            </div>
          </div>
        )}

        {/* Key findings from attached patient reports (only ticked reports with summary text) */}
        {includedReports(data.reports).length > 0 && (
          <div className="mb-2" data-testid="pdf-report-findings">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Key Investigation / Report Findings</h4>
            <div className="space-y-1.5">
              {includedReports(data.reports).map((r) => (
                <div key={r.id} className="text-sm">
                  {r.reportTitle.trim() && <p className="font-semibold text-gray-800">{r.reportTitle.trim()}</p>}
                  <p className="whitespace-pre-wrap">{r.summaryText.trim()}</p>
                  {r.normalNote?.trim() && <p className="text-xs italic text-gray-600">{r.normalNote.trim()}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Suggested blood workup / investigations */}
        {data.investigations.trim() && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Suggested Blood Workup / Investigations</h4>
            <p className="text-sm whitespace-pre-wrap">{data.investigations}</p>
          </div>
        )}

        {/* Procedures */}
        {(data.procedures.list.length > 0 || data.procedures.notes) && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Procedures Performed</h4>
            {data.procedures.list.length > 0 && <p className="text-sm font-medium">{data.procedures.list.join(', ')}</p>}
            {data.procedures.notes && <p className="text-sm mt-1">{data.procedures.notes}</p>}
          </div>
        )}

        {/* Medications */}
        {data.medications.some(m => m.name) && (
          <div className="rx-meds mb-2">
            <h4 className="font-bold text-lg text-blue-900 border-b-2 border-gray-300 mb-2 mt-4 flex items-center gap-1">
              <span className="font-serif italic text-2xl pr-1">Rx</span> Medications
            </h4>
            <table className="w-full text-sm border-collapse border border-gray-300">
              <thead>
                <tr className="bg-gray-100 border-b border-gray-300">
                  <th className="text-left p-2 border-r border-gray-300 font-bold">Medicine</th>
                  <th className="text-left p-2 border-r border-gray-300 font-bold w-24">Dose</th>
                  <th className="text-left p-2 border-r border-gray-300 font-bold w-24">Freq</th>
                  <th className="text-left p-2 border-r border-gray-300 font-bold w-20">Timing</th>
                  <th className="text-left p-2 font-bold w-20">Duration</th>
                </tr>
              </thead>
              <tbody>
                {data.medications.filter(m => m.name).map((m, i) => (
                  <tr key={i} className="border-b border-gray-200">
                    <td className="p-2 border-r border-gray-300">
                      <div className="font-bold text-gray-900">{m.name} {m.strength && <span className="text-gray-500 font-normal">({m.strength})</span>}</div>
                      {m.instructions && <div className="text-xs text-gray-600 mt-0.5">Note: {m.instructions}</div>}
                    </td>
                    <td className="p-2 border-r border-gray-300">{m.dose}</td>
                    <td className="p-2 border-r border-gray-300">{m.frequency}</td>
                    <td className="p-2 border-r border-gray-300 text-xs">{m.timing}</td>
                    <td className="p-2">{m.duration}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Advice */}
        {(data.advice.chips.length > 0 || data.advice.text) && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Suggested Treatment</h4>
            {data.advice.chips.length > 0 && (
              <div className="flex gap-2 flex-wrap mb-1">
                {data.advice.chips.map(c => <span key={c} className="text-xs font-semibold px-2 py-0.5 bg-gray-100 rounded-full border border-gray-200">{c}</span>)}
              </div>
            )}
            {data.advice.text && <p className="text-sm whitespace-pre-wrap">{data.advice.text}</p>}
          </div>
        )}

        {/* Suggested management */}
        {data.management.trim() && (
          <div className="mb-2">
            <h4 className="font-bold text-sm text-blue-900 border-b border-gray-200 mb-1">Suggested Management</h4>
            <p className="text-sm whitespace-pre-wrap">{data.management}</p>
          </div>
        )}

        {/* Follow Up & Referral & Disposition */}
        <div className="grid grid-cols-2 gap-4 mt-4 bg-gray-50 p-3 rounded border border-gray-200">
          <div>
            <span className="font-bold text-sm block text-blue-900">Follow-up:</span>
            <span className="text-sm font-medium">{data.followUp.type}</span>
            {data.followUp.notes && <span className="text-sm text-gray-600 ml-1">({data.followUp.notes})</span>}
          </div>
          <div>
            <span className="font-bold text-sm block text-blue-900">Disposition:</span>
            <span className="text-sm font-medium">{data.disposition}</span>
          </div>
          {data.referral.type !== 'No Referral' && (
            <div className="col-span-2">
              <span className="font-bold text-sm block text-blue-900">Referral: <span className="text-red-600 font-medium">{data.referral.type}</span></span>
              {data.referral.reason && <span className="text-sm">Reason: {data.referral.reason}</span>}
            </div>
          )}
        </div>

        {data.redFlags.length > 0 && (
          <div className="mt-2 border border-red-300 bg-red-50 p-2 rounded">
            <span className="font-bold text-sm text-red-700">Clinical Red Flags: </span>
            <span className="text-sm text-red-900 font-medium">{data.redFlags.join(', ')}</span>
          </div>
        )}
        
        {/* Signatures: the doctor's own stamp carries name, designation and registration, so only clean space is printed here. */}
        <div className="mt-6 flex justify-between items-end border-t border-gray-300 px-4 pt-4">
          <div className="text-center self-end">
            <div className="w-40 border-b border-gray-400 mb-1 mx-auto"></div>
            <p className="text-xs text-gray-600 font-medium">Patient / Attendant Signature</p>
          </div>
          <div className="text-center" style={{ width: '260px' }}>
            {/* Space for the physical stamp and signature. */}
            <div style={{ height: '120px' }} aria-hidden="true"></div>
            <div className="border-b border-gray-400 mb-1 mx-auto"></div>
            <p className="text-xs text-gray-600 font-medium">Doctor&rsquo;s Stamp &amp; Signature</p>
          </div>
        </div>
        
        {/* Clinical images with the doctor's finalized descriptions. Each photo + caption stays together on one page. */}
        {data.images.length > 0 && (
          <div className="mt-6 border-t border-gray-300 pt-4 px-2">
            <h4 className="font-bold text-sm text-blue-900 mb-3">Clinical Examination Findings (Visual)</h4>
            <div className={`grid gap-4 ${data.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {data.images.map((img, idx) => {
                const description = (img.description || '').trim();
                const legacy = [img.caption, img.site ? `Site: ${img.site}` : '', img.notes].map((x) => (x || '').trim()).filter(Boolean).join(' · ');
                return (
                  <div key={img.id} className={`rx-media-item border border-gray-200 rounded-lg p-2 bg-white ${data.images.length === 1 ? 'flex gap-4 items-start' : ''}`} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                    <div className={`flex items-center justify-center rounded bg-gray-50 overflow-hidden ${data.images.length === 1 ? 'w-[46%] shrink-0' : 'w-full'}`}>
                      <img src={img.url} alt={`Clinical image ${idx + 1}`} className={`w-full object-contain ${data.images.length === 1 ? 'max-h-72' : 'h-56'}`} />
                    </div>
                    <div className={data.images.length === 1 ? 'flex-1 min-w-0 pt-1' : 'mt-2'}>
                      <p className="text-xs font-bold text-blue-900">Image {idx + 1}</p>
                      {legacy && !description && <p className="text-sm text-gray-800">{legacy}</p>}
                      {description && <p className="text-sm leading-snug text-gray-800">{description}</p>}
                      {description && legacy && <p className="text-xs text-gray-500 mt-0.5">{legacy}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Video: only the doctor's finalized text description is printed. The video itself is never attached. */}
        {data.videoNote?.description?.trim() && (
          <div className="rx-media-item mt-4 border-t border-gray-300 pt-4 px-2" style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
            <h4 className="font-bold text-sm text-blue-900 mb-1">Clinical Examination Video Note</h4>
            <p className="text-sm leading-snug text-gray-800 whitespace-pre-line">{data.videoNote.description.trim()}</p>
          </div>
        )}

      </div>

      {/* Footer */}
      {isXzeCure ? (
        <div className="mt-auto border-t-2 border-blue-800 p-4 text-center text-xs text-gray-700 bg-gray-50 flex flex-col items-center">
          {data.organization.logoUrl && (
            <img src={data.organization.logoUrl} alt="Footer Logo" className={`${isXzeCure ? 'h-11' : 'h-8'} w-auto object-contain mb-1.5`} />
          )}
          {orgName && <p className="font-bold text-gray-800">{orgName}</p>}
          <p>
            {data.organization.address && `${data.organization.address} | `}
            {data.organization.phone && `Phone: ${data.organization.phone} | `}
            {data.organization.email && `Email: ${data.organization.email}`}
          </p>
          <div className="flex gap-4 justify-center mt-1 text-blue-600 font-medium">
            {data.organization.website && <span>🌐 {data.organization.website}</span>}
            <span>📱 @XzeCure</span>
          </div>
          <div className="mt-3 bg-yellow-100 text-yellow-800 border border-yellow-300 px-4 py-2 rounded font-bold text-sm w-[80%] mx-auto shadow-sm">
            <p>🎉 Avail 60% discount on blood report exclusively for this visit!</p>
            <p className="mt-0.5">🎁 Free video consultation for follow up <s className="text-gray-500 font-normal ml-1">₹499</s></p>
          </div>
          <p className="mt-3 opacity-70 text-[10px]">This is an electronically generated record. Valid without physical signature if transmitted directly from EMR.</p>
        </div>
      ) : (
        <div className="mt-auto border-t-2 border-blue-800 p-6 text-center text-xs text-gray-500 bg-gray-50 flex flex-col items-center">
          {orgName && <p className="font-bold text-lg text-gray-800 mb-1">{orgName}</p>}
          <p className="text-sm">
            {data.organization.address && `${data.organization.address} | `}
            {data.organization.phone && `Phone: ${data.organization.phone} `}
            {data.organization.email && `| Email: ${data.organization.email}`}
          </p>
          <p className="mt-4 opacity-70">This is an electronically generated record. Valid without physical signature if transmitted directly from EMR.</p>
        </div>
      )}

    </div>
  );
}
