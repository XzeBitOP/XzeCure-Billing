import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { FileText, Loader2, Paperclip, RefreshCw, Trash2 } from 'lucide-react';
import type { PrescriptionData, ReportAttachment } from './types';
import { Card, textareaCls } from './ui';
import { extractReportPdf, isPdfFile, MAX_REPORTS, ReportPdfError, type ExtractedReport } from '../../utils/pdfReportExtractor';
import { extractReportImage, requestReportSummary } from '../../lib/reportSummaryClient';
import type { ReportIntakeRef } from './phoneIntake';

type Props = { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void; intakeRef?: ReportIntakeRef };

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function statusLabel(r: ReportAttachment): string {
  if (r.status === 'extracting') return 'Extracting…';
  if (r.status === 'analyzing') return 'Analyzing important findings…';
  if (r.status === 'error') return 'Needs attention';
  return 'Ready';
}

function pageBadge(r: ReportAttachment): string {
  if (!r.pageCount) return '';
  const pages = r.pageCount + (r.pageCount === 1 ? ' page' : ' pages');
  if (r.scanned) return pages + ' · scanned' + (r.condensed ? ', first 4 read' : '');
  if (r.condensed) return pages + ' · condensed by AI';
  return pages;
}

/**
 * "Patient Reports (PDFs)": attach several report PDFs. Each is read in the browser, identifiers are
 * removed, and AI returns only the important / abnormal findings, which the doctor can edit.
 */
export default function SectionPatientReports({ data, update, intakeRef }: Props) {
  const [notice, setNotice] = useState('');
  // On-screen previews of report photos. Never put into the form data or the printed record.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbsRef = useRef<string[]>([]);
  useEffect(() => () => thumbsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const dataRef = useRef(data);
  dataRef.current = data;
  // The reports list is owned here and mirrored to the record. Async steps (extract, AI reply) can finish
  // before React re-renders, so every change is applied to this ref synchronously; otherwise a later
  // change built from stale props could overwrite an earlier one.
  const reportsRef = useRef<ReportAttachment[]>(data.reports || []);
  if ((data.reports || []) !== reportsRef.current && (data.reports || []).length === 0 && reportsRef.current.length > 0) {
    // "New patient" cleared the record.
    reportsRef.current = [];
  }
  // Kept in memory only so "Retry" can re-analyse without asking for the file again.
  const extractedRef = useRef<Record<string, ExtractedReport>>({});
  const filesRef = useRef<Record<string, File>>({});
  const aborts = useRef<Record<string, AbortController>>({});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => Object.values(aborts.current).forEach((c) => c.abort()), []);

  const reports = reportsRef.current;

  const commit = (next: ReportAttachment[]) => {
    reportsRef.current = next;
    update({ reports: next });
  };

  const patch = (id: string, p: Partial<ReportAttachment>) => {
    const cur = reportsRef.current;
    if (!cur.some((r) => r.id === id)) return; // removed, or a new patient was started
    commit(cur.map((r) => (r.id === id ? { ...r, ...p } : r)));
  };

  const analyze = async (id: string, extracted: ExtractedReport) => {
    aborts.current[id]?.abort();
    const ctrl = new AbortController();
    aborts.current[id] = ctrl;
    patch(id, { status: 'analyzing', error: '', condensed: extracted.condensed, scanned: extracted.scanned, pageCount: extracted.pageCount });
    try {
      const d = dataRef.current;
      const result = await requestReportSummary(
        extracted,
        { patientAge: d.patient.age, patientSex: d.patient.gender, chiefComplaints: d.complaints.slice(0, 800) },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      patch(id, {
        status: 'ready',
        error: '',
        reportTitle: result.reportTitle || extracted.fileName,
        importantFindings: Array.isArray(result.importantFindings) ? result.importantFindings : [],
        summaryText: result.summaryText || '',
        normalNote: result.normalNote,
        condensed: extracted.condensed,
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) return;
      patch(id, { status: 'error', error: err instanceof Error ? err.message : 'AI could not summarise this report.' });
    }
  };

  const processFile = async (id: string, file: File) => {
    if (!reportsRef.current.some((r) => r.id === id)) return;
    patch(id, { status: 'extracting', error: '' });
    try {
      const d = dataRef.current;
      const extracted = file.type.startsWith('image/') ? await extractReportImage(file) : await extractReportPdf(file, {
        name: d.patient.name,
        phone: d.patient.mobile,
        address: d.patient.address,
        dob: d.patient.dob,
      });
      extractedRef.current[id] = extracted;
      await analyze(id, extracted);
    } catch (err) {
      patch(id, { status: 'error', error: err instanceof ReportPdfError || err instanceof Error ? err.message : 'Could not read this PDF.' });
    }
  };

  const onFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    addFiles(files);
  };

  const addFiles = (files: File[], fromPhone = false) => {
    const pdfs = fromPhone ? files : files.filter(isPdfFile);
    const skipped = files.length - pdfs.length;
    const room = Math.max(0, MAX_REPORTS - reportsRef.current.length);
    const take = pdfs.slice(0, room);
    const notes: string[] = [];
    if (skipped) notes.push(skipped + ' file(s) skipped: only PDF reports can be attached.');
    if (pdfs.length > take.length) notes.push('Up to ' + MAX_REPORTS + ' reports per patient.');
    setNotice(notes.join(' '));
    if (!take.length) return;
    const added: ReportAttachment[] = take.map((f) => ({
      id: newId(),
      fileName: f.name.replace(/\.(pdf|jpe?g|png|webp)$/i, ''),
      pageCount: 0,
      status: 'extracting',
      condensed: false,
      scanned: false,
      reportTitle: '',
      importantFindings: [],
      summaryText: '',
      include: true,
    }));
    take.forEach((f, i) => (filesRef.current[added[i].id] = f));
    take.forEach((f, i) => {
      if (!f.type.startsWith('image/')) return;
      const u = URL.createObjectURL(f);
      thumbsRef.current.push(u);
      setThumbs((t) => ({ ...t, [added[i].id]: u }));
    });
    commit([...reportsRef.current, ...added]);
    // One report at a time keeps requests comfortably inside the free AI quota.
    added.forEach((r, i) => {
      queue.current = queue.current.then(() => processFile(r.id, take[i])).catch(() => undefined);
    });
  };

  if (intakeRef) {
    intakeRef.current = (file) => {
      if (reportsRef.current.length >= MAX_REPORTS) return { ok: false, full: true, error: 'Up to ' + MAX_REPORTS + ' reports per patient.' };
      addFiles([file], true);
      return { ok: true };
    };
  }

  const retry = (id: string) => {
    const extracted = extractedRef.current[id];
    queue.current = queue.current
      .then(() => (extracted ? analyze(id, extracted) : filesRef.current[id] ? processFile(id, filesRef.current[id]) : undefined))
      .catch(() => undefined);
  };

  const remove = (id: string) => {
    aborts.current[id]?.abort();
    delete extractedRef.current[id];
    delete filesRef.current[id];
    commit(reportsRef.current.filter((r) => r.id !== id));
  };

  return (
    <Card
      title="Patient Reports (PDFs)"
      icon={<FileText className="w-4 h-4 text-green-600" aria-hidden="true" />}
      subtitle="Attach lab, imaging or discharge PDFs. AI lists only the important / abnormal findings; edit them before printing."
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-green-200">
          <Paperclip className="w-4 h-4" aria-hidden="true" />
          {reports.length ? 'Add more report PDFs' : 'Attach report PDFs'}
          <input
            ref={inputRef}
            data-testid="report-upload"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={onFiles}
            aria-label="Attach patient report PDFs"
          />
        </label>
        <span className="text-[11px] text-slate-500">Read on this device; patient name, phone and address are removed before AI analysis.</span>
      </div>
      {reports.some((r) => thumbs[r.id]) && <p className="mt-2 text-xs text-slate-700">Report photos are read by AI as taken, so any name visible in the photo reaches the AI. Cover it before capturing if you prefer.</p>}
      {notice && <p className="mt-2 text-xs text-amber-700">{notice}</p>}

      {reports.length > 0 && (
        <ul className="mt-3 space-y-3" data-testid="report-list">
          {reports.map((r) => {
            const busy = r.status === 'extracting' || r.status === 'analyzing';
            return (
              <li key={r.id} data-testid="report-item" className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate text-sm font-bold text-slate-800" title={r.fileName}>{r.reportTitle || r.fileName}</span>
                  {pageBadge(r) && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{pageBadge(r)}</span>}
                  <span
                    data-testid="report-status"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      r.status === 'ready' ? 'bg-green-100 text-green-800' : r.status === 'error' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {busy && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                    {statusLabel(r)}
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={r.include}
                        onChange={(e) => patch(r.id, { include: e.target.checked })}
                        className="h-4 w-4 accent-green-600"
                      />
                      Include on PDF
                    </label>
                    {r.status === 'error' && (
                      <button type="button" onClick={() => retry(r.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50">
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
                      </button>
                    )}
                    <button type="button" onClick={() => remove(r.id)} aria-label={'Remove ' + r.fileName} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-600 hover:bg-red-50 hover:text-red-700">
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Remove
                    </button>
                  </div>
                </div>
                {r.reportTitle && r.fileName && r.reportTitle !== r.fileName && <p className="mt-0.5 text-[11px] text-slate-500">{r.fileName}</p>}
                {thumbs[r.id] && (
                  <a href={thumbs[r.id]} target="_blank" rel="noreferrer" className="mt-2 inline-block" title="Open full photo">
                    <img src={thumbs[r.id]} alt="Report photo" className="h-24 w-auto rounded-lg border border-slate-300 object-contain bg-white" />
                  </a>
                )}
                {r.error && <p className="mt-2 text-xs text-red-700">{r.error} You can type the key findings below.</p>}
                {r.importantFindings.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5" data-testid="report-findings">
                    {r.importantFindings.map((f, i) => (
                      <span key={i} className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{f}</span>
                    ))}
                  </div>
                )}
                {(r.status === 'ready' || r.status === 'error' || r.summaryText) && (
                  <div className="mt-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor={'report-summary-' + r.id}>Key findings summary (editable)</label>
                    <textarea
                      id={'report-summary-' + r.id}
                      data-testid="report-summary"
                      rows={3}
                      className={textareaCls}
                      value={r.summaryText}
                      onChange={(e) => patch(r.id, { summaryText: e.target.value })}
                      placeholder="Key findings from this report"
                    />
                    {r.normalNote && <p className="mt-1 text-[11px] italic text-slate-500">{r.normalNote}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
