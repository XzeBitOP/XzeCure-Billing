import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileDown,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { localDateISO } from "./lib/dateTime";
import { downloadCampSheetPdf, formatToken } from "./lib/campSheetPdf";
import {
  downloadCampCombinedPdf,
  downloadCampPatientPdf,
  downloadCampZip,
  type CampMedication,
  type CampPatient,
} from "./lib/campBatchPdf";

/**
 * Camp Batch Mode (/camp): upload photos of handwritten camp intake sheets, let the AI
 * transcribe them one by one (paced for the free quota), review/edit, then export
 * XzeCure consultation PDFs as a ZIP or one combined print PDF.
 * Everything except the AI transcription stays in this browser tab; nothing is stored on a server.
 */

export const MAX_SHEETS = 200;
const PACE_MS = 2500;
const MAX_IMAGE_EDGE = 1600;
const JPEG_QUALITY = 0.82;

type Status = "queued" | "processing" | "done" | "failed";

export type CampRow = CampPatient & {
  id: string;
  fileName: string;
  /** Compressed JPEG data URL of the sheet photo (empty for manual rows). */
  photo: string;
  status: Status;
  error: string;
  warnings: string[];
  include: boolean;
  reviewed: boolean;
  model: string;
};

type ExtractedRecord = Partial<Omit<CampPatient, "vitals">> & { vitals?: Partial<CampPatient["vitals"]>; warnings?: unknown };

let idCounter = 0;
const newId = () => "camp-" + Date.now().toString(36) + "-" + (++idCounter).toString(36);

export function emptyPatient(date: string): CampPatient {
  return {
    name: "",
    age: "",
    sex: "",
    date,
    phone: "",
    tokenNo: "",
    vitals: { bp: "", pulse: "", spo2: "", temp: "", sugar: "", heightCm: "", weightKg: "", bmi: "" },
    complaints: "",
    comorbidities: "",
    medications: [],
    advice: "",
  };
}

const s = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function recordToPatient(rec: ExtractedRecord | null | undefined, defaultDate: string): { patient: CampPatient; warnings: string[] } {
  const r = rec || {};
  const v = r.vitals || {};
  const meds: CampMedication[] = Array.isArray(r.medications)
    ? r.medications.map((m) => ({ name: s(m?.name), dose: s(m?.dose), frequency: s(m?.frequency), duration: s(m?.duration) }))
    : [];
  return {
    patient: {
      name: s(r.name),
      age: s(r.age),
      sex: s(r.sex),
      date: /^\d{4}-\d{2}-\d{2}$/.test(s(r.date)) ? s(r.date) : defaultDate,
      phone: s(r.phone),
      tokenNo: s(r.tokenNo),
      vitals: {
        bp: s(v.bp),
        pulse: s(v.pulse),
        spo2: s(v.spo2),
        temp: s(v.temp),
        sugar: s(v.sugar),
        heightCm: s(v.heightCm),
        weightKg: s(v.weightKg),
        bmi: s(v.bmi),
      },
      complaints: s(r.complaints),
      comorbidities: s(r.comorbidities),
      medications: meds,
      advice: s(r.advice),
    },
    warnings: Array.isArray(r.warnings) ? r.warnings.map(s).filter(Boolean) : [],
  };
}

/** Resize to max 1600px on the long edge and re-encode as JPEG 0.82, so phone photos upload quickly. */
export async function compressImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image."));
      el.src = url;
    });
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not process this image.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sleep = (ms: number, signal?: { cancelled: boolean }) =>
  new Promise<void>((resolve) => {
    const start = Date.now();
    const tick = () => {
      if ((signal && signal.cancelled) || Date.now() - start >= ms) resolve();
      else setTimeout(tick, 150);
    };
    tick();
  });

type ExtractResult =
  | { ok: true; record: ExtractedRecord; model: string }
  | { ok: false; error: string; retryable: boolean; rateLimited: boolean; authLost: boolean };

async function callExtract(photo: string, defaultDate: string): Promise<ExtractResult> {
  let res: Response;
  try {
    res = await fetch("/api/camp-extract", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: photo, mimeType: "image/jpeg", defaultDate }),
    });
  } catch {
    return { ok: false, error: "Network error. Check the internet connection.", retryable: true, rateLimited: false, authLost: false };
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; record?: ExtractedRecord; model?: string; error?: string } | null;
  if (res.ok && body?.ok && body.record) return { ok: true, record: body.record, model: body.model || "" };
  if (res.status === 401) return { ok: false, error: "Signed out. Please sign in again.", retryable: false, rateLimited: false, authLost: true };
  if (res.status === 429) return { ok: false, error: body?.error || "AI quota busy.", retryable: true, rateLimited: true, authLost: false };
  if (res.status === 400 || res.status === 413) return { ok: false, error: body?.error || "Could not read this photo.", retryable: false, rateLimited: false, authLost: false };
  return { ok: false, error: body?.error || "AI could not read this sheet (HTTP " + res.status + ").", retryable: true, rateLimited: false, authLost: false };
}

export function medsToText(meds: CampMedication[]): string {
  return meds.map((m) => [m.name, m.dose, m.frequency, m.duration].join(" | ").replace(/(\s*\|\s*)+$/, "")).join("\n");
}

export function textToMeds(text: string): CampMedication[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s*\|\s*/);
      return { name: parts[0] || "", dose: parts[1] || "", frequency: parts[2] || "", duration: parts.slice(3).join(" | ") || "" };
    });
}

/** Largest numeric token already used in the rows (0 if none). */
export function maxToken(rows: Array<{ tokenNo: string }>): number {
  let max = 0;
  for (const r of rows) {
    const m = /^\s*#?\s*(\d{1,6})\s*$/.exec(r.tokenNo || "");
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600/30";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50";

export default function CampBatch() {
  const [defaultDate, setDefaultDate] = useState(() => localDateISO());
  const [sheetStart, setSheetStart] = useState(1);
  const [sheetCount, setSheetCount] = useState(100);
  const [rows, setRows] = useState<CampRow[]>([]);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [notice, setNotice] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"" | "zip" | "combined">("");
  const [dragOver, setDragOver] = useState(false);
  const [statusLine, setStatusLine] = useState("");

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const stopRef = useRef({ cancelled: false });
  const defaultDateRef = useRef(defaultDate);
  defaultDateRef.current = defaultDate;
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    stopRef.current.cancelled = true;
  }, []);

  const updateRow = useCallback((id: string, patch: Partial<CampRow> | ((r: CampRow) => Partial<CampRow>)) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...(typeof patch === "function" ? patch(r) : patch) } : r)));
  }, []);

  const addFiles = async (files: FileList | File[] | null) => {
    if (!files) return;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!list.length) {
      setNotice("Please choose photo files (JPG, PNG or WebP).");
      return;
    }
    const room = MAX_SHEETS - rowsRef.current.filter((r) => r.photo).length;
    const take = list.slice(0, Math.max(0, room));
    setLoadingFiles(true);
    setNotice(list.length > take.length ? "Only " + MAX_SHEETS + " sheet photos can be added at once. " + (list.length - take.length) + " were skipped." : "");
    const added: CampRow[] = [];
    for (const f of take) {
      try {
        const photo = await compressImage(f);
        added.push({
          ...emptyPatient(defaultDateRef.current),
          id: newId(),
          fileName: f.name,
          photo,
          status: "queued",
          error: "",
          warnings: [],
          include: true,
          reviewed: false,
          model: "",
        });
      } catch {
        added.push({
          ...emptyPatient(defaultDateRef.current),
          id: newId(),
          fileName: f.name,
          photo: "",
          status: "failed",
          error: "Could not open " + f.name + ". Try a JPG or PNG photo.",
          warnings: [],
          include: false,
          reviewed: false,
          model: "",
        });
      }
    }
    setRows((prev) => {
      let next = maxToken(prev);
      const numbered = added.map((row) => (row.tokenNo.trim() ? row : { ...row, tokenNo: formatToken(++next) }));
      return [...prev, ...numbered];
    });
    setLoadingFiles(false);
  };

  const processQueue = async (retryFailed: boolean) => {
    if (running) return;
    setRunning(true);
    setPaused(false);
    stopRef.current = { cancelled: false };
    const stop = stopRef.current;
    if (retryFailed) {
      setRows((prev) => prev.map((r) => (r.status === "failed" && r.photo ? { ...r, status: "queued", error: "" } : r)));
      await sleep(50);
    }
    let backoff = 0;
    let first = true;
    while (!stop.cancelled) {
      while (pausedRef.current && !stop.cancelled) {
        setStatusLine("Paused");
        await sleep(300, stop);
      }
      const next = rowsRef.current.find((r) => r.status === "queued" && r.photo);
      if (!next) break;
      if (!first) await sleep(PACE_MS + backoff, stop);
      first = false;
      if (stop.cancelled) break;
      while (pausedRef.current && !stop.cancelled) await sleep(300, stop);

      updateRow(next.id, { status: "processing" });
      setStatusLine("Reading " + next.fileName + "…");
      let result = await callExtract(next.photo, defaultDateRef.current);
      // Automatic backoff on rate limits: wait, then retry the same sheet up to 3 times.
      for (let tries = 0; !result.ok && result.rateLimited && tries < 3 && !stop.cancelled; tries++) {
        const wait = 15000 * (tries + 1);
        backoff = Math.min(backoff + 2500, 10000);
        setStatusLine("AI quota busy. Waiting " + wait / 1000 + " s before retrying…");
        await sleep(wait, stop);
        result = await callExtract(next.photo, defaultDateRef.current);
      }
      if (result.ok) {
        backoff = Math.max(0, backoff - 1000);
        const { patient, warnings } = recordToPatient(result.record, defaultDateRef.current);
        updateRow(next.id, (r) =>
          // Do not overwrite edits if the doctor already typed into this row.
          r.reviewed
            ? { status: "done", error: "", model: result.ok ? result.model : "" }
            : { ...patient, tokenNo: patient.tokenNo.trim() || r.tokenNo, status: "done", error: "", warnings, model: result.ok ? result.model : "" },
        );
      } else {
        updateRow(next.id, { status: result.authLost ? "queued" : "failed", error: result.error });
        if (result.authLost) {
          setNotice("Your session has ended. Sign in again, then tap Retry Failed.");
          break;
        }
      }
    }
    setStatusLine("");
    setRunning(false);
  };

  const addManualRow = () => {
    setRows((prev) => [
      ...prev,
      { ...emptyPatient(defaultDateRef.current), tokenNo: formatToken(maxToken(prev) + 1), id: newId(), fileName: "Manual entry", photo: "", status: "done", error: "", warnings: [], include: true, reviewed: true, model: "" },
    ]);
  };

  const removeRow = (id: string) => setRows((prev) => prev.filter((r) => r.id !== id));

  const counts = useMemo(() => {
    const photos = rows.filter((r) => r.photo);
    return {
      total: photos.length,
      processed: photos.filter((r) => r.status === "done" || r.status === "failed").length,
      done: rows.filter((r) => r.status === "done").length,
      failed: rows.filter((r) => r.status === "failed").length,
      queued: rows.filter((r) => r.status === "queued").length,
      warnings: rows.filter((r) => r.warnings.length > 0).length,
    };
  }, [rows]);

  const selected = useMemo(() => rows.filter((r) => r.include && r.status === "done"), [rows]);
  const allSelected = rows.length > 0 && rows.every((r) => r.include);

  const exportDate = defaultDate || localDateISO();

  const exportZip = async () => {
    if (!selected.length || exporting) return;
    setExporting("zip");
    try {
      await downloadCampZip(selected, exportDate);
    } catch {
      setNotice("Could not build the ZIP. Please try again.");
    } finally {
      setExporting("");
    }
  };

  const exportCombined = () => {
    if (!selected.length || exporting) return;
    setExporting("combined");
    try {
      downloadCampCombinedPdf(selected, exportDate);
    } catch {
      setNotice("Could not build the combined PDF. Please try again.");
    } finally {
      setExporting("");
    }
  };

  const previewRow = rows.find((r) => r.id === previewId) || null;

  return (
    <div className="min-h-[calc(100vh-3rem)] bg-slate-50 pb-28">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        {/* Header bar */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col md:flex-row md:items-end gap-3 md:gap-5">
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Camp Batch Mode</h1>
            <p className="text-sm text-slate-500 mt-0.5">Upload photos of handwritten camp sheets, review the AI transcription, and download all consultation PDFs at once.</p>
          </div>
          <div>
            <label htmlFor="camp-default-date" className="block text-xs font-bold text-slate-600 mb-1">Default Camp Date</label>
            <div className="flex items-center gap-2">
              <input
                id="camp-default-date"
                type="date"
                value={defaultDate}
                onChange={(e) => e.target.value && setDefaultDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
              />
              <button type="button" onClick={() => setDefaultDate(localDateISO())} className="text-xs font-bold text-green-700 hover:underline whitespace-nowrap">
                Today
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="camp-sheet-start" className="block text-xs font-bold text-slate-600 mb-1">Start #</label>
              <input
                id="camp-sheet-start"
                type="number"
                min={1}
                max={9999}
                value={sheetStart}
                onChange={(e) => setSheetStart(Math.max(1, Math.min(9999, Math.floor(Number(e.target.value) || 1))))}
                className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                data-testid="sheet-start"
              />
            </div>
            <div>
              <label htmlFor="camp-sheet-count" className="block text-xs font-bold text-slate-600 mb-1">Sheets</label>
              <input
                id="camp-sheet-count"
                type="number"
                min={1}
                max={300}
                value={sheetCount}
                onChange={(e) => setSheetCount(Math.max(1, Math.min(300, Math.floor(Number(e.target.value) || 1))))}
                className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                data-testid="sheet-count"
              />
              <div className="mt-1 flex gap-1">
                {[1, 50, 100, 200].map((n) => (
                  <button key={n} type="button" onClick={() => setSheetCount(n)} className={"rounded px-1.5 py-0.5 text-[11px] font-bold " + (sheetCount === n ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadCampSheetPdf({ startToken: sheetStart, count: sheetCount })}
              className={btn + " bg-slate-900 text-white hover:bg-slate-800"}
              data-testid="download-blank-sheet"
              title={"Pre-numbered " + formatToken(sheetStart) + (sheetCount > 1 ? " to " + formatToken(sheetStart + sheetCount - 1) : "")}
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Download Blank Camp Sheet (PDF)
            </button>
          </div>
        </div>

        {/* Upload zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={"rounded-2xl border-2 border-dashed p-6 text-center transition " + (dragOver ? "border-green-600 bg-green-50" : "border-slate-300 bg-white")}
        >
          <ImagePlus className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <p className="mt-2 font-bold text-slate-800">Drop sheet photos here, or</p>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={loadingFiles} className={btn + " mt-2 bg-green-600 text-white hover:bg-green-700"}>
            {loadingFiles ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="w-4 h-4" aria-hidden="true" />}
            Choose Photos (up to {MAX_SHEETS})
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            data-testid="camp-file-input"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <p className="mt-2 text-xs text-slate-500">Photos are shrunk in your browser before AI reading. Nothing is saved on the server.</p>
        </div>

        {notice && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-sm px-3 py-2 flex justify-between gap-3">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss"><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* Queue controls */}
        {rows.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {!running ? (
                <button type="button" onClick={() => void processQueue(false)} disabled={counts.queued === 0} className={btn + " bg-green-600 text-white hover:bg-green-700"} data-testid="start-extraction">
                  <Play className="w-4 h-4" aria-hidden="true" /> Start Extraction
                </button>
              ) : (
                <button type="button" onClick={() => setPaused((p) => !p)} className={btn + " bg-amber-500 text-white hover:bg-amber-600"}>
                  {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
                  {paused ? "Resume" : "Pause"}
                </button>
              )}
              <button type="button" onClick={() => void processQueue(true)} disabled={running || counts.failed === 0} className={btn + " bg-white border border-slate-300 text-slate-800 hover:bg-slate-50"}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" /> Retry Failed{counts.failed ? " (" + counts.failed + ")" : ""}
              </button>
              <button type="button" onClick={addManualRow} className={btn + " bg-white border border-slate-300 text-slate-800 hover:bg-slate-50"} data-testid="add-manual-row">
                <Plus className="w-4 h-4" aria-hidden="true" /> Add Manual Row
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Clear all rows from this page?")) {
                    stopRef.current.cancelled = true;
                    setRows([]);
                  }
                }}
                disabled={running}
                className={btn + " ml-auto text-red-600 hover:bg-red-50"}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" /> Clear
              </button>
            </div>
            <div>
              <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                <span data-testid="progress-text">Processed {counts.processed} / {counts.total}</span>
                <span className="font-medium text-slate-500">{statusLine || (counts.warnings ? counts.warnings + " row(s) need a check" : "")}</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.processed}>
                <div className="h-full bg-green-600 transition-all" style={{ width: (counts.total ? (counts.processed / counts.total) * 100 : 0) + "%" }} />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Sheets are read one at a time with a short pause, to stay within the free AI quota.</p>
            </div>
          </div>
        )}

        {rows.length === 0 && (
          <div className="text-center">
            <button type="button" onClick={addManualRow} className={btn + " bg-white border border-slate-300 text-slate-800 hover:bg-slate-50"} data-testid="add-manual-row">
              <Plus className="w-4 h-4" aria-hidden="true" /> Add Manual Row
            </button>
          </div>
        )}

        {/* Review list: one card per patient, so every field stays readable without sideways scrolling */}
        {rows.length > 0 && (
          <div className="space-y-3" data-testid="review-table">
            <div className="flex items-center gap-2 px-1 text-sm font-bold text-slate-700">
              <input type="checkbox" id="camp-select-all" checked={allSelected} onChange={(e) => setRows((prev) => prev.map((r) => ({ ...r, include: e.target.checked })))} />
              <label htmlFor="camp-select-all">Select all ({rows.length})</label>
            </div>
            {rows.map((r, i) => {
              const edit = (patch: Partial<CampRow>) => updateRow(r.id, { ...patch, reviewed: true });
              const editVital = (k: keyof CampPatient["vitals"], val: string) => updateRow(r.id, (row) => ({ vitals: { ...row.vitals, [k]: val }, reviewed: true }));
              const busy = r.status === "queued" || r.status === "processing";
              const lbl = "block text-[11px] font-bold text-slate-500 mb-0.5";
              return (
                <div
                  key={r.id}
                  data-testid="review-row"
                  className={"bg-white rounded-2xl border shadow-sm p-3 sm:p-4 " + (r.warnings.length ? "border-amber-300" : "border-slate-200") + (r.include ? "" : " opacity-70")}
                >
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <input type="checkbox" aria-label={"Include row " + (i + 1)} checked={r.include} onChange={(e) => updateRow(r.id, { include: e.target.checked })} />
                    <span className="font-black text-slate-700">#{i + 1}</span>
                    <span className="text-xs text-slate-400 truncate max-w-[200px]" title={r.fileName}>{r.photo ? r.fileName : "Manual entry"}</span>
                    {r.status === "queued" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">Queued</span>}
                    {r.status === "processing" && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-700"><Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Reading…</span>}
                    {r.status === "done" && !r.warnings.length && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-700"><CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Ready</span>}
                    {r.status === "failed" && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600">Failed</span>}
                    {r.warnings.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-800" data-testid="warning-badge">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Check
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-1">
                      <button type="button" onClick={() => downloadCampPatientPdf(r, i, exportDate)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50" title="Download this patient's PDF" data-testid="row-pdf">
                        <FileDown className="w-3.5 h-3.5" aria-hidden="true" /> PDF
                      </button>
                      <button type="button" onClick={() => removeRow(r.id)} className="p-1.5 text-slate-400 hover:text-red-600" title="Remove row" aria-label={"Remove row " + (i + 1)}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {(r.warnings.length > 0 || (r.status === "failed" && r.error)) && (
                    <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                      {r.warnings.length > 0 && <ul className="list-disc pl-4">{r.warnings.map((w, k) => <li key={k}>{w}</li>)}</ul>}
                      {r.status === "failed" && r.error && <p className="text-red-600">{r.error}</p>}
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-[120px_minmax(0,1fr)] gap-3">
                    <div>
                      {r.photo ? (
                        <button type="button" onClick={() => setPreviewId(r.id)} title="View original sheet" className="block w-full">
                          <img src={r.photo} alt={"Sheet " + (i + 1)} className="w-full max-h-40 lg:max-h-none object-contain rounded-lg border border-slate-300 bg-slate-50 hover:ring-2 hover:ring-green-500" />
                          <span className="mt-1 block text-center text-[11px] font-bold text-green-700">View sheet</span>
                        </button>
                      ) : (
                        <div className="h-20 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">Manual</div>
                      )}
                    </div>

                    <div className="space-y-3 min-w-0">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        <div className="col-span-2">
                          <label className={lbl}>Name</label>
                          <input className={inputCls} value={r.name} placeholder={busy ? "…" : "Name"} onChange={(e) => edit({ name: e.target.value })} aria-label={"Name row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Age</label>
                          <input className={inputCls} value={r.age} onChange={(e) => edit({ age: e.target.value })} aria-label={"Age row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Sex</label>
                          <select className={inputCls} value={r.sex} onChange={(e) => edit({ sex: e.target.value })} aria-label={"Sex row " + (i + 1)}>
                            <option value="">-</option>
                            <option>Male</option>
                            <option>Female</option>
                            <option>Other</option>
                          </select>
                        </div>
                        <div>
                          <label className={lbl}>Date</label>
                          <input type="date" className={inputCls} value={r.date} onChange={(e) => edit({ date: e.target.value })} aria-label={"Date row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Phone / Token #</label>
                          <div className="flex gap-1">
                            <input className={inputCls} value={r.phone} placeholder="Phone" onChange={(e) => edit({ phone: e.target.value })} aria-label={"Phone row " + (i + 1)} />
                            <input className={inputCls + " !w-16"} value={r.tokenNo} placeholder="#" onChange={(e) => edit({ tokenNo: e.target.value })} aria-label={"Token row " + (i + 1)} />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 lg:grid-cols-8 gap-2">
                        {([
                          ["bp", "BP"],
                          ["pulse", "Pulse"],
                          ["spo2", "SpO2"],
                          ["temp", "Temp"],
                          ["sugar", "Sugar"],
                          ["heightCm", "Height cm"],
                          ["weightKg", "Weight kg"],
                          ["bmi", "BMI"],
                        ] as Array<[keyof CampPatient["vitals"], string]>).map(([k, label]) => (
                          <div key={k}>
                            <label className={lbl}>{label}</label>
                            <input className={inputCls} value={r.vitals[k]} onChange={(e) => editVital(k, e.target.value)} aria-label={label + " row " + (i + 1)} />
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
                        <div>
                          <label className={lbl}>Presenting Complaints</label>
                          <textarea className={inputCls} rows={3} value={r.complaints} onChange={(e) => edit({ complaints: e.target.value })} aria-label={"Complaints row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Comorbidities</label>
                          <textarea className={inputCls} rows={3} value={r.comorbidities} onChange={(e) => edit({ comorbidities: e.target.value })} aria-label={"Comorbidities row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Medications (Name | Dose | Timing | Duration)</label>
                          <textarea className={inputCls + " font-mono text-xs"} rows={3} value={medsToText(r.medications)} placeholder="Tab Metformin 500 | 1 tab | 1-0-1 | 30 days" onChange={(e) => edit({ medications: textToMeds(e.target.value) })} aria-label={"Medications row " + (i + 1)} />
                        </div>
                        <div>
                          <label className={lbl}>Advice / Follow-up</label>
                          <textarea className={inputCls} rows={3} value={r.advice} onChange={(e) => edit({ advice: e.target.value })} aria-label={"Advice row " + (i + 1)} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sticky export bar */}
      {rows.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] z-30">
          <div className="max-w-7xl mx-auto px-3 sm:px-5 py-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-700 mr-auto" data-testid="selected-count">{selected.length} selected for export</span>
            <button type="button" onClick={() => void exportZip()} disabled={!selected.length || !!exporting} className={btn + " bg-green-600 text-white hover:bg-green-700"} data-testid="export-zip">
              {exporting === "zip" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileArchive className="w-4 h-4" aria-hidden="true" />}
              Download All as ZIP ({selected.length} PDFs)
            </button>
            <button type="button" onClick={exportCombined} disabled={!selected.length || !!exporting} className={btn + " bg-slate-900 text-white hover:bg-slate-800"} data-testid="export-combined">
              {exporting === "combined" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" aria-hidden="true" />}
              Download Combined Print PDF ({selected.length} pages)
            </button>
          </div>
        </div>
      )}

      {/* Photo preview */}
      {previewRow && (
        <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-3" onClick={() => setPreviewId(null)} role="dialog" aria-modal="true" aria-label="Original sheet photo">
          <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200">
              <p className="font-bold text-slate-800 truncate">Original sheet: {previewRow.fileName}{previewRow.name ? "  ·  " + previewRow.name : ""}</p>
              <button type="button" onClick={() => setPreviewId(null)} aria-label="Close preview" className="p-1 rounded hover:bg-slate-100"><X className="w-5 h-5" /></button>
            </div>
            <div className="overflow-auto bg-slate-100 p-2">
              <img src={previewRow.photo} alt="Original handwritten sheet" className="mx-auto max-w-full" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
