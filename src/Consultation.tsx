import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle, Download, Eye, PencilLine, Printer, UserPlus } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { createInitialPrescription, hasPatientContent, nextPatientFrom, PrescriptionData } from './components/emr/types';
import EMRForm from './components/emr/EMRForm';
import PDFPreview from './components/emr/PDFPreview';
import { useClinicalAssist } from './components/emr/useClinicalAssist';

/** Older versions kept an auto-saved draft here. This page no longer saves anything. */
const LEGACY_DRAFT_KEY = 'xzecure_emr_draft';

/** A4 at 96 dpi is 794 × 1123 px. Print with no browser margins so the record fills the page. */
const A4_PX = 1123;
/** A record that overflows A4 by up to this much is scaled down onto one page instead of spilling a few lines. */
const FIT_LIMIT = 1.25;
const PRINT_CSS = `.rx-print-root { position: fixed; left: -10000px; top: 0; visibility: hidden; pointer-events: none; }
@media print {
  @page { size: A4; margin: 0; }
  html, body { background: #fff !important; }
  .rx-print-root { position: static; visibility: visible; }
  .rx-print-root #rx-print { zoom: var(--rx-fit, 1); min-height: calc(296mm / var(--rx-fit, 1)) !important; }
  .rx-print-root #rx-print > div > div { break-inside: avoid; }
}`;

/** Natural content height of a rendered record, ignoring its A4 min-height. */
function contentHeight(el: HTMLElement) {
  return Array.from(el.children).reduce((sum, c) => {
    const s = getComputedStyle(c);
    return sum + (c as HTMLElement).offsetHeight + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0);
  }, 0);
}

function fitScale(height: number) {
  return height > A4_PX && height <= A4_PX * FIT_LIMIT ? (A4_PX - 2) / height : 1;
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

export default function Consultation(_props: { user?: User }) {
  // Kept only in memory: Kenil prints the record in the office and hands it to the patient.
  const [data, setData] = useState<PrescriptionData>(createInitialPrescription);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [pdfState, setPdfState] = useState<'idle' | 'generating' | 'done'>('idle');
  const captureRef = useRef<HTMLDivElement>(null);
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

  const newPatient = () => {
    if (hasPatientContent(data) && !window.confirm('Start a new patient? This clears the patient and clinical details on screen. Letterhead and doctor details are kept.')) return;
    setData((prev) => nextPatientFrom(prev));
    assist.reset();
    setView('edit');
    window.scrollTo({ top: 0 });
    setTimeout(() => document.getElementById('pt-name')?.focus(), 50);
  };

  const print = () => window.print();

  const downloadPdf = async () => {
    if (pdfState === 'generating') return;
    setPdfState('generating');
    try {
      // Let React mount the off-screen copy, then wait for its images.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const element = captureRef.current?.querySelector<HTMLElement>('#rx-capture');
      if (!element) throw new Error('Preview not ready');
      await waitForImages(element);
      const dataUrl = await toJpeg(element, { quality: 0.95, pixelRatio: 2, backgroundColor: '#ffffff' });
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgWidth = 210;
      const pageHeight = 297;
      const imgHeight = (element.offsetHeight * imgWidth) / element.offsetWidth;
      if (fitScale(contentHeight(element)) < 1) {
        // Slight overflow: shrink onto one page rather than cutting a few lines onto page 2.
        const w = (imgWidth * pageHeight) / imgHeight;
        pdf.addImage(dataUrl, 'JPEG', (imgWidth - w) / 2, 0, w, pageHeight);
      } else {
        let heightLeft = imgHeight;
        let position = 0;
        pdf.addImage(dataUrl, 'JPEG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
        while (heightLeft > 1) {
          position = heightLeft - imgHeight;
          pdf.addPage();
          pdf.addImage(dataUrl, 'JPEG', 0, position, imgWidth, imgHeight);
          heightLeft -= pageHeight;
        }
      }
      const safeName = (data.patient.name.trim() || 'Patient').replace(/[^\w.-]+/g, '_');
      pdf.save(`${safeName}_${data.date.replace(/-/g, '')}_${data.id}.pdf`);
      setPdfState('done');
      setTimeout(() => setPdfState('idle'), 2500);
    } catch (error) {
      console.error('PDF generation failed:', error);
      alert('Could not create the PDF. Try Print instead, or try again.');
      setPdfState('idle');
    }
  };

  const btn = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 sm:px-4 py-2.5 text-sm font-bold transition-colors disabled:opacity-50';

  return (
    <div className="min-h-screen bg-slate-100 print:min-h-0 print:bg-white">
      <style>{PRINT_CSS}</style>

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
          <EMRForm data={data} update={updateData} assist={assist} />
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
              {pdfState === 'done' && (
                <span className="hidden sm:inline-flex items-center gap-1 text-sm font-bold text-green-700"><CheckCircle className="w-4 h-4" aria-hidden="true" /> PDF saved</span>
              )}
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
              <button type="button" onClick={downloadPdf} disabled={pdfState === 'generating'} className={`${btn} bg-green-600 text-white hover:bg-green-700`}>
                {pdfState === 'generating' ? (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{pdfState === 'generating' ? 'Creating PDF…' : 'Download PDF'}</span>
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

      {/* Off-screen copy used to build the PDF file. */}
      {pdfState === 'generating' && (
        <div ref={captureRef} aria-hidden="true" style={{ position: 'fixed', left: '-10000px', top: 0, width: '794px', pointerEvents: 'none' }}>
          <PDFPreview data={data} id="rx-capture" />
        </div>
      )}
    </div>
  );
}
