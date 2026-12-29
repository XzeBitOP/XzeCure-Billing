import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Download, Eye, PencilLine, Printer, UserPlus } from 'lucide-react';
import { createInitialPrescription, hasPatientContent, nextPatientFrom, PrescriptionData } from './components/emr/types';
import EMRForm from './components/emr/EMRForm';
import PDFPreview from './components/emr/PDFPreview';
import { useClinicalAssist } from './components/emr/useClinicalAssist';
import { useLiveClinical } from './components/emr/useLiveClinical';
import DateTimeChoiceCard, { useDateTimeChoice } from './components/DateTimeChoiceCard';
import PdfImportButton, { type ImportBanner } from './components/PdfImportButton';
import { formatDateDMY, formatTime12 } from './lib/dateTime';
import { archivePdf, hasFolder } from './lib/offlineFolder';
import { renderArchivePdf } from './lib/archivePdf';
import { useFolder } from './components/OfflineFolder';
import { importedFieldLabels, type ParsedPatientPdf } from './utils/pdfPatientImport';

/** Older versions kept an auto-saved draft here. This page no longer saves anything. */
const LEGACY_DRAFT_KEY = 'xzecure_emr_draft';

/** A4 at 96 dpi is 794 × 1123 px. Page 1 keeps a 10 mm bottom margin for the page number, leaving about 1085 px. */
const PAGE1_PX = 1085;
/** A record that overflows page 1 by only a few lines (up to 15%) is scaled down onto one page; longer records flow onto page 2. */
const FIT_LIMIT = 1.15;

/** Text for a CSS @page margin box: quotes and backslashes escaped, no line breaks. */
function cssString(text: string) {
  return `"${text.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ').slice(0, 120)}"`;
}

/**
 * Print / Save-as-PDF layout. The browser prints the real HTML, so the PDF keeps sharp, selectable text.
 * - Page 1: the full letterhead. Pages 2+: a compact running header (practice, patient, record ID, date).
 * - Every page: "Page X of Y" at the bottom.
 * - Sections are kept whole; a long medicines table may continue on the next page, with its header row repeated.
 */
function printCss(data: PrescriptionData) {
  const org = (data.organization.name || 'Clinical Record').replace(/\s*home\s*health\s*care/gi, '').trim() || 'Clinical Record';
  const left = cssString(`${org} · Home Visit Record`);
  const right = cssString([data.patient.name.trim(), data.id, data.date].filter(Boolean).join(' · '));
  const box = 'font-family: Inter, "Segoe UI", Helvetica, Arial, sans-serif; font-size: 8pt; color: #475569;';
  return `.rx-print-root { position: fixed; left: -10000px; top: 0; visibility: hidden; pointer-events: none; }
@media print {
  @page {
    size: A4;
    margin: 12mm 0 10mm 0;
    @top-left { content: ${left}; ${box} font-weight: 700; color: #1e3a8a; padding-left: 8.5mm; vertical-align: bottom; padding-bottom: 2.5mm; border-bottom: 0.6pt solid #1e40af; }
    @top-right { content: ${right}; ${box} padding-right: 8.5mm; vertical-align: bottom; padding-bottom: 2.5mm; border-bottom: 0.6pt solid #1e40af; }
    @bottom-center { content: "Page " counter(page) " of " counter(pages); ${box} }
  }
  @page :first {
    margin-top: 0;
    @top-left { content: none; }
    @top-right { content: none; }
  }
  html, body { background: #fff !important; }
  .rx-print-root { position: static; visibility: visible; }
  .rx-print-root #rx-print { zoom: var(--rx-fit, 1); min-height: calc(286mm / var(--rx-fit, 1)) !important; }
  .rx-print-root .rx-head,
  .rx-print-root .rx-body > div,
  .rx-print-root #rx-print > div:last-child { break-inside: avoid; }
  .rx-print-root .rx-media-item { break-inside: avoid; page-break-inside: avoid; }
  .rx-print-root .rx-media-item img { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .rx-print-root .rx-body > .rx-meds { break-inside: auto; }
  .rx-print-root .rx-body h4 { break-after: avoid; }
  .rx-print-root .rx-meds thead { display: table-header-group; }
  .rx-print-root .rx-meds tr { break-inside: avoid; }
}`;
}

/** Natural content height of a rendered record, ignoring its A4 min-height. */
function contentHeight(el: HTMLElement) {
  return Array.from(el.children).reduce((sum, c) => {
    const s = getComputedStyle(c);
    return sum + (c as HTMLElement).offsetHeight + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0);
  }, 0);
}

function fitScale(height: number) {
  return height > PAGE1_PX && height <= PAGE1_PX * FIT_LIMIT ? (PAGE1_PX - 2) / height : 1;
}

async function waitForImages(root: HTMLElement) {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) =>
      img.complete && img.naturalWidth > 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
            setTimeout(resolve, 4000);
          }),
    ),
  );
}

export default function Consultation({ initialData }: { initialData?: PrescriptionData } = {}) {
  // Kept only in memory: Kenil prints the record in the office and hands it to the patient.
  // initialData is only used by the local preview harness; the staff app passes nothing.
  const [data, setData] = useState<PrescriptionData>(() => initialData ?? createInitialPrescription());
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [pdfState, setPdfState] = useState<'idle' | 'generating'>('idle');
  const printRef = useRef<HTMLDivElement>(null);
  const [printFit, setPrintFit] = useState(1);

  const dateTime = useDateTimeChoice();
  const [importBanner, setImportBanner] = useState<ImportBanner | null>(null);

  // The record shown, printed and saved always carries the chosen date & time:
  // the live clock in "today" mode, or the manually set values for backdating.
  const record = useMemo<PrescriptionData>(
    () => ({ ...data, date: dateTime.resolved.date, time: dateTime.resolved.time }),
    [data, dateTime.resolved.date, dateTime.resolved.time],
  );


  // Keep the print copy's fit-to-one-page scale current as content (and images) change.
  useLayoutEffect(() => {
    const el = printRef.current?.querySelector<HTMLElement>('#rx-print');
    if (!el) return;
    const measure = () => setPrintFit(fitScale(contentHeight(el)));
    measure();
    const ro = new ResizeObserver(measure);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [record]);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_DRAFT_KEY);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }, []);

  const updateData = useCallback((updates: Partial<PrescriptionData>) => setData((prev) => ({ ...prev, ...updates })), []);
  const assist = useClinicalAssist(record, updateData);
  const live = useLiveClinical(record, updateData);

  /** Fill fields found in the PDF; fields not found keep whatever is already typed. */
  const applyPdfImport = (parsed: ParsedPatientPdf): string[] => {
    setData((prev) => {
      const patient = { ...prev.patient };
      if (parsed.name) patient.name = parsed.name;
      if (parsed.age) patient.age = parsed.age;
      if (parsed.sex) patient.gender = parsed.sex;
      if (parsed.phone) patient.mobile = parsed.phone;
      if (parsed.address) patient.address = parsed.address;
      if (parsed.dob) patient.dob = parsed.dob;
      if (parsed.heightFeet) {
        patient.heightFeet = parsed.heightFeet;
        patient.heightInches = parsed.heightInches;
      }
      if (parsed.weightKg) patient.weightKg = parsed.weightKg;
      const vitals = { ...prev.vitals, ...parsed.vitals };
      const examination = { ...prev.examination, ...parsed.examination };
      const diagnosis = {
        primary: parsed.diagnosisPrimary || prev.diagnosis.primary,
        secondary: parsed.diagnosisSecondary || prev.diagnosis.secondary,
        differential: parsed.diagnosisDifferential || prev.diagnosis.differential,
      };
      const medications = parsed.medications.length
        ? parsed.medications.map((m, i) => ({
            id: `imp-${Date.now()}-${i}`,
            name: m.name,
            strength: m.strength,
            dose: m.dose,
            frequency: m.frequency,
            route: '',
            timing: m.timing,
            duration: m.duration,
            instructions: m.instructions,
          }))
        : prev.medications;
      return {
        ...prev,
        patient,
        vitals,
        examination,
        diagnosis,
        medications,
        complaints: parsed.complaints || prev.complaints,
        history: parsed.historyAdditional
          ? { conditions: prev.history.conditions, additional: parsed.historyAdditional }
          : prev.history,
        investigations: parsed.investigations || prev.investigations,
        advice: parsed.advice ? { ...prev.advice, text: parsed.advice } : prev.advice,
        management: parsed.management || prev.management,
      };
    });
    return importedFieldLabels(parsed, 'consultation');
  };

  const newPatient = () => {
    if (hasPatientContent(data) && !window.confirm('Start a new patient? This clears the patient and clinical details on screen. Letterhead and doctor details are kept.')) return;
    setData((prev) => nextPatientFrom(prev));
    dateTime.reset();
    setImportBanner(null);
    assist.reset();
    live.reset();
    setView('edit');
    window.scrollTo({ top: 0 });
    setTimeout(() => document.getElementById('pt-name')?.focus(), 50);
  };

  const folder = useFolder().folder;

  /** Starts the optional offline copy right away; it never delays or blocks printing. */
  const saveOfflineCopy = () => {
    const el = printRef.current?.querySelector<HTMLElement>('#rx-print');
    if (!el || !hasFolder() || !hasPatientContent(data)) return;
    const org = (record.organization.name || 'Clinical Record').replace(/\s*home\s*health\s*care/gi, '').trim() || 'Clinical Record';
    const job = renderArchivePdf(el, {
      fit: fitScale(contentHeight(el)),
      left: org + ' · Home Visit Record',
      right: [record.patient.name.trim(), record.id, record.date].filter(Boolean).join(' · '),
      title: 'Consultation ' + record.date + ' ' + record.id,
    });
    job.catch(() => undefined);
    void archivePdf({ date: record.date, patientName: record.patient.name, id: record.id }, () => job);
  };

  const print = () => {
    saveOfflineCopy();
    window.print();
  };

  /**
   * Save as PDF: opens the print window on the same A4 layout as Print, with the file name filled in.
   * The browser writes real text into the PDF (sharp, selectable, searchable), not a picture of the page.
   */
  const downloadPdf = async () => {
    if (pdfState === 'generating') return;
    setPdfState('generating');
    const el = printRef.current?.querySelector<HTMLElement>('#rx-print');
    if (el) await waitForImages(el);
    saveOfflineCopy();
    const previousTitle = document.title;
    const safeName = (data.patient.name.trim() || 'Patient').replace(/[^\w.-]+/g, '_');
    document.title = `${safeName}_${record.date.replace(/-/g, '')}_${record.id}`;
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.title = previousTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    setPdfState('idle');
    // Some mobile browsers never fire afterprint; put the tab title back after a minute anyway.
    setTimeout(restore, 60000);
  };

  const btn = 'glass-pill inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2.5 text-sm font-bold disabled:opacity-50';

  return (
    <div className="glass-page min-h-screen print:min-h-0 print:bg-white">
      <style>{printCss(record)}</style>

      {/* Screen only */}
      <div className="print:hidden">
        <div className="px-3 sm:px-5 pt-3">
          <div className="glass-card max-w-7xl mx-auto px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 leading-tight">Consultation Notes</h1>
              <p className="text-xs text-slate-700">{folder ? `Fill, print, hand to the patient. A PDF copy is saved to "${folder}". Use New patient between patients.` : 'Fill, print, hand to the patient. Nothing is saved: use New patient between patients.'}</p>
            </div>
            <div className="ml-auto flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className="rounded-full bg-white/90 border border-slate-300 px-2.5 py-1 font-mono text-slate-800">{data.id}</span>
              <span data-testid="rx-header-datetime">{formatDateDMY(record.date)}, {formatTime12(record.time)}</span>
            </div>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-3 space-y-3">
          <PdfImportButton
            onParsed={applyPdfImport}
            banner={importBanner}
            setBanner={setImportBanner}
            onUsePdfDate={(d, t) => dateTime.useManual(d, t)}
          />
          <DateTimeChoiceCard
            idPrefix="rx"
            tone="blue"
            choice={dateTime.choice}
            resolved={dateTime.resolved}
            onMode={dateTime.setMode}
            onChange={(patch) => dateTime.setChoice((prev) => ({ ...prev, ...patch }))}
          />
        </div>

        {/* The form stays mounted behind the preview so a connected phone and attached video are kept. */}
        <div className={view === 'edit' ? '' : 'hidden'}>
          <EMRForm data={record} update={updateData} assist={assist} live={live} />
        </div>
        {view === 'preview' && (
          <div className="py-6 pb-32 overflow-x-auto flex justify-center min-h-screen">
            <div className="origin-top scale-[0.45] sm:scale-[0.62] md:scale-75 lg:scale-90 xl:scale-100 shadow-2xl">
              <PDFPreview data={record} id="rx-screen" />
            </div>
          </div>
        )}

        {/* Sticky action bar */}
        <div className="fixed bottom-3 inset-x-3 z-40 pb-[env(safe-area-inset-bottom)]">
          <div className="glass-bar max-w-7xl mx-auto rounded-full px-3 sm:px-4 py-2 flex items-center gap-2">
            <button type="button" onClick={newPatient} className={`${btn} border border-slate-300 bg-white/90 text-slate-900 hover:bg-white`} title="Clear the patient and start fresh">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">New patient</span>
              <span className="sm:hidden">New</span>
            </button>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setView((v) => (v === 'edit' ? 'preview' : 'edit'))}
                className={`${btn} bg-white/80 text-slate-900 hover:bg-white`}
              >
                {view === 'edit' ? <Eye className="w-4 h-4" aria-hidden="true" /> : <PencilLine className="w-4 h-4" aria-hidden="true" />}
                <span className="hidden sm:inline">{view === 'edit' ? 'Preview' : 'Edit'}</span>
              </button>
              <button type="button" onClick={print} className={`${btn} bg-slate-900 text-white hover:bg-black`} title="Print an A4 copy (Ctrl/Cmd + P)">
                <Printer className="w-4 h-4" aria-hidden="true" /> Print
              </button>
              <button type="button" onClick={downloadPdf} disabled={pdfState === 'generating'} className={`${btn} bg-teal-800 text-white hover:bg-teal-900`} title="Opens the print window: choose Save as PDF. Sharp, selectable text.">
                {pdfState === 'generating' ? (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{pdfState === 'generating' ? 'Opening…' : 'Save as PDF'}</span>
                <span className="sm:hidden">PDF</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Print only: the clean A4 record, whichever view is on screen. Laid out off-screen so it can be measured. */}
      <div ref={printRef} className="rx-print-root" aria-hidden="true" style={{ '--rx-fit': printFit } as CSSProperties}>
        <PDFPreview data={record} id="rx-print" />
      </div>
    </div>
  );
}
