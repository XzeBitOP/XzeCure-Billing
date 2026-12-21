import { useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import { extractPdfLines, parsePatientPdfText, SCANNED_PDF_MESSAGE, type ParsedPatientPdf } from "../utils/pdfPatientImport";
import { formatDateTimeDisplay } from "../lib/dateTime";

export type ImportBanner = {
  tone: "success" | "warning" | "error";
  text: string;
  /** Date/time printed on the PDF, offered as a manual date choice. */
  pdfDate?: string;
  pdfTime?: string;
};

/**
 * "Import from PDF" button. Reads the PDF locally in the browser (pdfjs-dist);
 * the file and its contents never leave the device.
 */
export default function PdfImportButton({
  onParsed,
  banner,
  setBanner,
  onUsePdfDate,
}: {
  /** Applies parsed fields and returns the labels of the fields that were filled. */
  onParsed: (parsed: ParsedPatientPdf) => string[];
  banner: ImportBanner | null;
  setBanner: (b: ImportBanner | null) => void;
  onUsePdfDate?: (date: string, time: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBanner(null);
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
      setBanner({ tone: "error", text: "Please choose a PDF file." });
      return;
    }
    setLoading(true);
    try {
      const lines = await extractPdfLines(file);
      const parsed = parsePatientPdfText(lines);
      if (parsed.scanned) {
        setBanner({ tone: "warning", text: SCANNED_PDF_MESSAGE });
        return;
      }
      const filled = onParsed(parsed);
      const pdfDateNote = parsed.date ? { pdfDate: parsed.date, pdfTime: parsed.time } : {};
      if (!filled.length) {
        setBanner({
          tone: "warning",
          text: `Read ${file.name}, but could not find patient details in it. Please enter them below.`,
          ...pdfDateNote,
        });
        return;
      }
      setBanner({ tone: "success", text: `Imported from ${file.name}: ${filled.join(", ")}`, ...pdfDateNote });
    } catch (err) {
      console.error("PDF import failed", err);
      setBanner({ tone: "error", text: "Could not read this PDF. It may be password-protected or damaged." });
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const toneCls =
    banner?.tone === "success"
      ? "bg-green-50 border-green-200 text-green-900"
      : banner?.tone === "warning"
        ? "bg-amber-50 border-amber-200 text-amber-900"
        : "bg-red-50 border-red-200 text-red-900";

  return (
    <div className="no-print print:hidden space-y-2" data-testid="pdf-import">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => void handleFile(e.target.files?.[0])}
          data-testid="pdf-import-input"
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
          data-testid="pdf-import-button"
        >
          {loading ? (
            <span className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
          ) : (
            <FileUp className="w-4 h-4" aria-hidden="true" />
          )}
          {loading ? "Reading PDF…" : "Import from PDF"}
        </button>
        <span className="text-xs text-slate-500">Fills patient details from an old bill, consultation note or report. Read only on this device.</span>
      </div>
      {banner && (
        <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${toneCls}`} role="status" data-testid="pdf-import-banner">
          <div className="flex-1 min-w-0">
            <p className="break-words">{banner.text}</p>
            {banner.pdfDate && onUsePdfDate && (
              <p className="mt-1 text-xs font-medium">
                PDF date: {formatDateTimeDisplay(banner.pdfDate, banner.pdfTime || "")}.{" "}
                <button
                  type="button"
                  className="underline font-bold"
                  onClick={() => onUsePdfDate(banner.pdfDate!, banner.pdfTime || "")}
                  data-testid="pdf-use-date"
                >
                  Use this date &amp; time
                </button>
              </p>
            )}
          </div>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss" className="shrink-0 rounded-md p-0.5 hover:bg-black/5">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
