import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Download, Eye, PencilLine, Printer, UserPlus } from 'lucide-react';
import { createInitialPrescription, hasPatientContent, nextPatientFrom, PrescriptionData } from './components/emr/types';
import EMRForm from './components/emr/EMRForm';
import PDFPreview from './components/emr/PDFPreview';
import { useClinicalAssist } from './components/emr/useClinicalAssist';
import { useLiveClinical } from './components/emr/useLiveClinical';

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

  // Keep the print copy's fit-to-one-page scale current as content (and images) change.
  useLayoutEffect(() => {
    const el = printRef.current?.querySelector<HTMLElement>('#rx-print');
    if (!el) return;
    const measure = () => setPrintFit(fitScale(contentHeight(el)));
    measure();
    const ro = new ResizeObserver(measure);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [data]);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_DRAFT_KEY);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }, []);

  const updateData = useCallback((updates: Partial<PrescriptionData>) => setData((prev) => ({ ...prev, ...updates })), []);
  const assist = useClinicalAssist(data, updateData);
  const live = useLiveClinical(data, updateData);

  const newPatient = () => {
    if (hasPatientContent(data) && !window.confirm('Start a new patient? This clears the patient and clinical details on screen. Letterhead and doctor details are kept.')) return;
    setData((prev) => nextPatientFrom(prev));
    assist.reset();
    live.reset();
    setView('edit');
    window.scrollTo({ top: 0 });
    setTimeout(() => document.getElementById('pt-name')?.focus(), 50);
  };

  const print = () => window.print();

  /**
   * Save as PDF: opens the print window on the same A4 layout as Print, with the file name filled in.
   * The browser writes real text into the PDF (sharp, selectable, searchable), not a picture of the page.
   */
  const downloadPdf = async () => {
    if (pdfState === 'generating') return;
    setPdfState('generating');
    const el = printRef.current?.querySelector<HTMLElement>('#rx-print');
    if (el) await waitForImages(el);
    const previousTitle = document.title;
    const safeName = (data.patient.name.trim() || 'Patient').replace(/[^\w.-]+/g, '_');
    document.title = `${safeName}_${data.date.replace(/-/g, '')}_${data.id}`;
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

  const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 sm:px-4 py-2.5 text-sm font-bold transition-colors disabled:opacity-50';

  return (
    <div className="min-h-screen bg-slate-100 print:min-h-0 print:bg-white">
      <style>{printCss(data)}</style>

      {/* Screen only */}
      <div className="print:hidden">
        <div className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-3 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 leading-tight">Consultation Notes</h1>
              <p className="text-xs text-slate-500">Fill, print, hand to the patient. Nothing is saved: use New patient between patients.</p>
            </div>
            <div className="ml-auto flex items-center gap-2 text-xs font-semibold text-slate-500">
              <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-slate-700">{data.id}</span>
              <span>{data.date}</span>
              <span>{data.time}</span>
            </div>
          </div>
        </div>

        {view === 'edit' ? (
          <EMRForm data={data} update={updateData} assist={assist} live={live} />
        ) : (
          <div className="py-6 pb-32 overflow-x-auto flex justify-center bg-slate-200 min-h-screen">
            <div className="origin-top scale-[0.45] sm:scale-[0.62] md:scale-75 lg:scale-90 xl:scale-100 shadow-2xl">
              <PDFPreview data={data} id="rx-screen" />
            </div>
          </div>
        )}

        {/* Sticky action bar */}
        <div className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur shadow-[0_-6px_16px_-8px_rgba(15,23,42,0.25)] pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2.5 flex items-center gap-2">
            <button type="button" onClick={newPatient} className={`${btn} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`} title="Clear the patient and start fresh">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">New patient</span>
              <span className="sm:hidden">New</span>
            </button>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setView((v) => (v === 'edit' ? 'preview' : 'edit'))}
                className={`${btn} bg-slate-100 text-slate-800 hover:bg-slate-200`}
              >
                {view === 'edit' ? <Eye className="w-4 h-4" aria-hidden="true" /> : <PencilLine className="w-4 h-4" aria-hidden="true" />}
                <span className="hidden sm:inline">{view === 'edit' ? 'Preview' : 'Edit'}</span>
              </button>
              <button type="button" onClick={print} className={`${btn} bg-slate-900 text-white hover:bg-black`} title="Print an A4 copy (Ctrl/Cmd + P)">
                <Printer className="w-4 h-4" aria-hidden="true" /> Print
              </button>
              <button type="button" onClick={downloadPdf} disabled={pdfState === 'generating'} className={`${btn} bg-green-600 text-white hover:bg-green-700`} title="Opens the print window: choose Save as PDF. Sharp, selectable text.">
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
        <PDFPreview data={data} id="rx-print" />
      </div>
    </div>
  );
}
