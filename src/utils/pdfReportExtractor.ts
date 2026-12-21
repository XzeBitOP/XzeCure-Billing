/**
 * Multi-PDF patient report reader for Consultation Notes (/dr), 100% in the browser.
 *
 * - Each attached PDF is opened with pdfjs-dist on this device. The raw PDF file is never uploaded.
 * - Text is read page by page, repeated lab headers / footers are removed, and very large reports are
 *   condensed to a text budget by keeping the pages that carry abnormal flags, values and impressions.
 * - Patient identifiers (name, phone, email, address, DOB, UHID / MRN ...) are scrubbed here BEFORE any
 *   text is sent to /api/report-summary. Age, sex, clinical values and report dates are kept.
 * - Scanned PDFs (almost no selectable text) are rendered to a few small JPEGs; identifier lines found in a
 *   hidden OCR text layer are painted over before those images are sent for AI reading.
 */

import { itemsToLines, type PositionedItem } from "./pdfPatientImport";

export const REPORT_TEXT_BUDGET = 45_000;
export const SCANNED_TEXT_MIN_CHARS = 60;
export const MAX_SCANNED_PAGES = 4;
export const SCANNED_IMAGE_MAX_PX = 1200;
export const SCANNED_IMAGE_QUALITY = 0.75;
export const MAX_REPORTS = 12;
export const MAX_REPORT_FILE_BYTES = 60 * 1024 * 1024;

export const REDACTED = "[REDACTED]";

export type ReportPatientContext = {
  name?: string;
  phone?: string;
  address?: string;
  email?: string;
  dob?: string;
};

export type ReportPage = { page: number; lines: string[] };

export type ExtractedReport = {
  fileName: string;
  pageCount: number;
  /** Scrubbed text ready to send to the AI (empty when the PDF is a scan). */
  text: string;
  /** True when the report was longer than the text budget and lower-value pages were left out. */
  condensed: boolean;
  /** Pages kept in the condensed text. */
  keptPages: number[];
  /** True when the PDF had almost no selectable text and page images were rendered instead. */
  scanned: boolean;
  /** Scrubbed JPEG data URLs for scanned PDFs (max 4 pages). */
  images: Array<{ base64: string; mimeType: string }>;
};

export class ReportPdfError extends Error {}

/* ------------------------------------------------------------------ */
/* pdfjs loading                                                       */
/* ------------------------------------------------------------------ */

let workerConfigured = false;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerConfigured) {
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    workerConfigured = true;
  }
  return pdfjs;
}

/* ------------------------------------------------------------------ */
/* Header / footer cleaning                                            */
/* ------------------------------------------------------------------ */

const KEY_SECTION = /\b(impression|conclusion|opinion|interpretation|diagnosis|summary|findings?|comments?|remarks?|advice|recommendations?)\b/i;
const FLAG_WORD = /\b(high|low|abnormal|critical|positive|reactive|detected|elevated|decreased|borderline|raised|reduced|outside|panic)\b|\*/i;
const FLAG_LETTER = /(^|[\s|(:])(H|L|HH|LL|A)(?=$|[\s|).,;])/;

function normalizeForRepeat(line: string): string {
  return line.toLowerCase().replace(/\s+/g, " ").replace(/page\s*\d+\s*(of|\/)\s*\d+/g, "page").replace(/\d+/g, "#").trim();
}

function isPageNumberLine(t: string): boolean {
  return /^page\s*\d+\s*(of|\/)\s*\d+$/i.test(t) || /^\d+\s*\/\s*\d+$/.test(t) || /^-\s*\d+\s*-$/.test(t);
}

/**
 * Remove lines that repeat on most pages near the top or bottom of the page (lab letterhead, addresses,
 * "Page X of Y", disclaimers), plus standalone page-number lines. Clinical rows are kept.
 */
export function cleanRepeatedHeadersFooters(pages: ReportPage[]): ReportPage[] {
  const n = pages.length;
  const counts = new Map<string, number>();
  if (n >= 2) {
    for (const p of pages) {
      const edge = new Set<string>();
      for (const l of [...p.lines.slice(0, 6), ...p.lines.slice(-5)]) edge.add(normalizeForRepeat(l));
      for (const k of edge) counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const threshold = Math.max(2, Math.ceil(n * 0.5));
  return pages.map((p) => ({
    page: p.page,
    lines: p.lines.filter((line, i) => {
      const t = line.trim();
      if (!t) return false;
      if (isPageNumberLine(t)) return false;
      if (n < 2) return true;
      const nearEdge = i < 6 || i >= p.lines.length - 5;
      if (!nearEdge) return true;
      const repeated = (counts.get(normalizeForRepeat(t)) || 0) >= threshold;
      // Result rows carry values/units; only drop repeated letterhead, contact and disclaimer lines.
      const looksClinical = /\d/.test(t) || KEY_SECTION.test(t) || FLAG_WORD.test(t);
      if (repeated && !looksClinical) return false;
      return true;
    }),
  }));
}

/* ------------------------------------------------------------------ */
/* Condensing large reports                                            */
/* ------------------------------------------------------------------ */

export function pageText(p: ReportPage): string {
  return "--- Page " + p.page + " ---\n" + p.lines.join("\n");
}

function lineScore(line: string): number {
  let s = 0;
  if (KEY_SECTION.test(line)) s += 6;
  if (FLAG_WORD.test(line)) s += 3;
  else if (FLAG_LETTER.test(line)) s += 2;
  if (/\d/.test(line)) s += 1;
  return s;
}

/** How clinically informative a page looks: abnormal flags, numbers with units, impressions. */
export function scorePage(p: ReportPage): number {
  let score = 0;
  for (const line of p.lines) {
    if (KEY_SECTION.test(line)) score += 6;
    if (FLAG_WORD.test(line)) score += 3;
    else if (FLAG_LETTER.test(line)) score += 2;
    const nums = line.match(/\d+(\.\d+)?/g);
    if (nums) score += Math.min(nums.length, 6) * 0.5;
    if (/\d\s*(mg\/dl|g\/dl|mmol\/l|iu\/l|u\/l|%|meq\/l|ng\/ml|pg\/ml|µiu\/ml|uiu\/ml|miu\/l|cells|lakhs?|mm\/hr|fl|µg\/dl|ug\/dl|nmol\/l|µmol\/l)/i.test(line)) score += 1.5;
  }
  if (p.page === 1) score += 2;
  return score;
}

export type CondensedText = { text: string; condensed: boolean; keptPages: number[] };

/**
 * Join pages into one text. If it is longer than the budget, keep the most informative pages
 * (abnormal flags, numeric results, impressions / conclusions) in their original order.
 */
export function condensePages(pages: ReportPage[], budget = REPORT_TEXT_BUDGET): CondensedText {
  const nonEmpty = pages.filter((p) => p.lines.some((l) => l.trim()));
  const full = nonEmpty.map(pageText).join("\n\n");
  if (full.length <= budget) return { text: full, condensed: false, keptPages: nonEmpty.map((p) => p.page) };

  const ranked = nonEmpty
    .map((p) => ({ p, score: scorePage(p) }))
    .sort((a, b) => b.score - a.score || a.p.page - b.p.page);
  const chosen = new Set<number>();
  let used = 0;
  const overhead = 160;
  for (const { p } of ranked) {
    const len = pageText(p).length + 2;
    if (used + len + overhead > budget) continue;
    chosen.add(p.page);
    used += len;
  }
  let kept = nonEmpty.filter((p) => chosen.has(p.page));
  if (!kept.length) {
    // A single page is itself larger than the budget: keep its most informative lines, in order.
    const only = ranked[0].p;
    const order = only.lines.map((l, i) => ({ l, i, s: lineScore(l) })).sort((a, b) => b.s - a.s || a.i - b.i);
    const keep = new Set<number>();
    let u = 0;
    for (const { l, i } of order) {
      if (u + l.length + 1 > budget - overhead - 40) continue;
      keep.add(i);
      u += l.length + 1;
    }
    kept = [{ page: only.page, lines: only.lines.filter((_l, i) => keep.has(i)) }];
  }
  const keptPages = kept.map((p) => p.page);
  const note =
    "[Large report condensed: " + nonEmpty.length + " pages, showing the " + keptPages.length +
    " page(s) with the most abnormal flags, results and impressions (pages " + keptPages.join(", ") + ").]";
  return { text: (note + "\n\n" + kept.map(pageText).join("\n\n")).slice(0, budget), condensed: true, keptPages };
}

/* ------------------------------------------------------------------ */
/* PII scrubbing                                                       */
/* ------------------------------------------------------------------ */

const ID_LABELS =
  "(?:patient(?:'s)?\\s*name|pt\\.?\\s*name|name\\s*of\\s*(?:the\\s*)?patient|name|mobile(?:\\s*(?:no|number))?|phone(?:\\s*(?:no|number))?|contact(?:\\s*(?:no|number|details))?|tel(?:ephone)?|cell|e-?mail(?:\\s*(?:id|address))?|address|addr|residence|dob|d\\.o\\.b\\.?|date\\s*of\\s*birth|birth\\s*date|uhid|u\\.h\\.i\\.d\\.?|mrn|mr\\.?\\s*(?:no|number)|medical\\s*record\\s*(?:no|number)|patient\\s*id|pt\\.?\\s*id|hospital\\s*(?:no|id|number)|ip\\s*(?:no|number)|opd?\\s*(?:no|number)|reg(?:istration)?\\s*(?:no|number)|aadhaa?r(?:\\s*(?:no|number))?|passport(?:\\s*(?:no|number))?|abha(?:\\s*(?:no|number|id))?|national\\s*id|guardian(?:\\s*name)?|father(?:'s)?\\s*name|mother(?:'s)?\\s*name|spouse(?:\\s*name)?|husband(?:'s)?\\s*name|s\\/o|d\\/o|w\\/o|attendant|next\\s*of\\s*kin)";

/** Identifier label followed by ":" or "-", or a bare label occupying its own column / line. */
function idLabelRe(): RegExp {
  return new RegExp("(^|[|\\n;,]\\s*|\\s{2,})(" + ID_LABELS + ")\\s*(?:[:\\-–]\\s*|$|(?=\\s*\\|))", "gi");
}

const NEXT_LABEL_RE =
  /^\s*(age|sex|gender|age\s*\/\s*(?:sex|gender)|date|report(?:ed)?\s*(?:date|on)|collected|collection|sample|received|registered|ref(?:erred)?\.?\s*(?:by|doctor|dr)|referred|doctor|dr\.?|consultant|test|bill|invoice|visit|ward|bed|lab\s*(?:no|id)|barcode|accession)\b/i;

const HEADER_WORDS = /^(age|sex|gender|age\s*\/\s*(sex|gender)|height|weight|dob|date|mobile|phone|address)$/i;

const STOP_WORDS = new Set([
  "mr", "mrs", "ms", "miss", "dr", "master", "baby", "smt", "shri", "kumar", "kumari", "singh", "the", "and", "patient", "test", "late",
]);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redactSegment(segment: string): string {
  if (!segment.trim() || segment.trim() === REDACTED) return segment;
  return segment.replace(/\S[\s\S]*\S|\S/, REDACTED);
}

/** Redact the identifier value that follows a label inside one column. */
function scrubColumn(col: string): { text: string; bareLabel: boolean } {
  const re = idLabelRe();
  const m = re.exec(col);
  if (!m) return { text: col, bareLabel: false };
  const labelEnd = m.index + m[0].length;
  const before = col.slice(0, labelEnd);
  const value = col.slice(labelEnd);
  if (!value.trim()) return { text: col, bareLabel: !/[:\-–]/.test(m[0]) };
  // "Name: Ramesh Patel    Age: 54" -> keep the Age part.
  const gap = /\s{3,}|\s+(?=(?:age|sex|gender)\s*[:\-])/i.exec(value);
  if (gap && gap.index > 0 && NEXT_LABEL_RE.test(value.slice(gap.index))) {
    return { text: before + redactSegment(value.slice(0, gap.index)) + value.slice(gap.index), bareLabel: false };
  }
  return { text: before + redactSegment(value), bareLabel: false };
}

function scrubLine(line: string): string {
  const cols = line.split("|");
  for (let c = 0; c < cols.length; c++) {
    const r = scrubColumn(cols[c]);
    cols[c] = r.text;
    if (r.bareLabel && c + 1 < cols.length) {
      const next = cols[c + 1];
      const nextIsLabel = scrubColumn(next);
      if (next.trim() && !nextIsLabel.bareLabel && !NEXT_LABEL_RE.test(next) && !HEADER_WORDS.test(next.trim())) {
        cols[c + 1] = redactSegment(next);
        c++;
      }
    }
  }
  return cols.join("|");
}

/** Column indexes of identifier labels in a header row such as "Name | Age/Gender | Mobile". */
function identifierColumns(line: string): number[] {
  if (!line.includes("|")) return [];
  const idx: number[] = [];
  line.split("|").forEach((col, i) => {
    const t = col.trim().replace(/[:\-]$/, "").trim();
    if (t && new RegExp("^" + ID_LABELS + "$", "i").test(t)) idx.push(i);
  });
  return idx;
}

/**
 * Remove patient identifiers from report text. Keeps clinical values, units, flags, age, sex and dates
 * (other than date of birth).
 */
export function scrubReportPii(text: string, patient: ReportPatientContext = {}): string {
  if (!text) return "";
  let t = text.replace(/\r/g, "");

  // Emails and phone numbers anywhere.
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, REDACTED);
  t = t.replace(/(^|[^\d.\/-])(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![\d.\/-])/g, (_m, pre: string) => pre + REDACTED);
  t = t.replace(/(^|[^\d])\+91[\s-]?\d{2,5}[\s-]?\d{5,8}(?!\d)/g, (_m, pre: string) => pre + REDACTED);
  t = t.replace(/\b\d{4}\s\d{4}\s\d{4}\b/g, REDACTED);

  // Known patient details typed in the consultation form.
  const literals: string[] = [];
  const name = (patient.name || "").replace(/^(mr|mrs|ms|miss|dr|master|baby)\.?\s+/i, "").trim();
  if (name.length >= 3) {
    literals.push(name);
    for (const tok of name.split(/[\s.,_]+/)) {
      const clean = tok.trim();
      if (clean.length >= 3 && !STOP_WORDS.has(clean.toLowerCase())) literals.push(clean);
    }
  }
  const phoneDigits = (patient.phone || "").replace(/\D/g, "");
  if (phoneDigits.length >= 7) literals.push(phoneDigits.slice(-10));
  if ((patient.address || "").trim().length >= 6) literals.push((patient.address || "").trim());
  if ((patient.email || "").trim().length >= 5) literals.push((patient.email || "").trim());
  for (const lit of literals) {
    if (/^\d+$/.test(lit)) {
      t = t.replace(new RegExp(lit.split("").join("[\\s-]?"), "g"), REDACTED);
    } else {
      const body = escapeRe(lit).replace(/\s+/g, "\\s+");
      t = t.replace(new RegExp("(^|[^A-Za-z])" + body + "(?=$|[^A-Za-z])", "gi"), (_m, pre: string) => pre + REDACTED);
    }
  }

  // Labelled identifier lines, plus table rows whose header ("Name | Age | Mobile") is on the line above.
  const lines = t.split("\n");
  let pendingCols: number[] = [];
  const out = lines.map((line) => {
    let cur = line;
    if (pendingCols.length && cur.trim()) {
      if (cur.includes("|")) {
        const cols = cur.split("|");
        for (const i of pendingCols) if (i < cols.length && cols[i].trim()) cols[i] = redactSegment(cols[i]);
        cur = cols.join("|");
      }
      pendingCols = [];
    }
    const headerCols = identifierColumns(cur);
    const scrubbed = scrubLine(cur);
    if (headerCols.length) pendingCols = headerCols;
    return scrubbed;
  });
  return out.join("\n");
}

/** True if a text line is an identifier line (used to paint it out on scanned pages with an OCR text layer). */
export function isIdentifierLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(t)) return true;
  if (/(^|[^\d])(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(t)) return true;
  return idLabelRe().test(t);
}

/* ------------------------------------------------------------------ */
/* Extraction                                                          */
/* ------------------------------------------------------------------ */

type AnyPage = {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: Record<string, unknown>) => { promise: Promise<void> };
  cleanup: () => void;
};

type TextPiece = PositionedItem & { top: number };

async function readPageLines(page: AnyPage): Promise<{ lines: string[]; pieces: TextPiece[] }> {
  const content = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  const items: PositionedItem[] = [];
  const pieces: TextPiece[] = [];
  for (const raw of content.items as Array<Record<string, unknown>>) {
    if (typeof raw.str !== "string") continue;
    const tr = raw.transform as number[];
    const h = (raw.height as number) || Math.abs(tr[3]) || 10;
    const item = { str: raw.str, x: tr[4], y: tr[5], w: (raw.width as number) || 0, h };
    items.push(item);
    pieces.push({ ...item, top: viewport.height - tr[5] - h });
  }
  return { lines: itemsToLines(items), pieces };
}

async function renderScannedPages(
  doc: { numPages: number; getPage: (n: number) => Promise<AnyPage> },
  patient: ReportPatientContext,
): Promise<Array<{ base64: string; mimeType: string }>> {
  const images: Array<{ base64: string; mimeType: string }> = [];
  const count = Math.min(doc.numPages, MAX_SCANNED_PAGES);
  const nameTokens = (patient.name || "").split(/[\s.,]+/).filter((s) => s.length >= 3).map((s) => s.toLowerCase());
  for (let n = 1; n <= count; n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, SCANNED_IMAGE_MAX_PX / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ReportPdfError("This browser could not render the scanned PDF.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;

    // Privacy: paint over identifier lines when the scan carries a hidden text layer (OCR PDFs).
    const { pieces } = await readPageLines(page);
    const idRows: number[] = [];
    for (const p of pieces) {
      if (isIdentifierLine(p.str) || nameTokens.some((tok) => p.str.toLowerCase().includes(tok))) idRows.push(p.top);
    }
    if (idRows.length) {
      ctx.fillStyle = "#000000";
      for (const p of pieces) {
        if (!idRows.some((y) => Math.abs(y - p.top) <= Math.max(3, p.h * 0.6))) continue;
        ctx.fillRect((p.x - 2) * scale, (p.top - 2) * scale, (p.w + 4) * scale, (p.h + 4) * scale);
      }
    }
    images.push({ base64: canvas.toDataURL("image/jpeg", SCANNED_IMAGE_QUALITY), mimeType: "image/jpeg" });
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
  return images;
}

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Read one PDF in the browser: text per page, cleaned, condensed, and scrubbed of identifiers. */
export async function extractReportPdf(file: File, patient: ReportPatientContext = {}): Promise<ExtractedReport> {
  if (!isPdfFile(file)) throw new ReportPdfError(file.name + " is not a PDF file.");
  if (file.size > MAX_REPORT_FILE_BYTES) throw new ReportPdfError(file.name + " is too large (over 60 MB).");
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    const pages: ReportPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = (await doc.getPage(n)) as unknown as AnyPage;
      const { lines } = await readPageLines(page);
      pages.push({ page: n, lines });
      page.cleanup();
    }
    const cleaned = cleanRepeatedHeadersFooters(pages);
    const totalChars = cleaned.reduce((s, p) => s + p.lines.join("").replace(/\s+/g, "").length, 0);
    const fileName = scrubReportPii(file.name.replace(/\.pdf$/i, ""), patient).replace(/[_]+/g, " ").trim() || "Report";
    if (totalChars < SCANNED_TEXT_MIN_CHARS) {
      const images = await renderScannedPages(doc as unknown as { numPages: number; getPage: (n: number) => Promise<AnyPage> }, patient);
      if (!images.length) throw new ReportPdfError("Could not read any pages from " + file.name + ".");
      return { fileName, pageCount: doc.numPages, text: "", condensed: doc.numPages > MAX_SCANNED_PAGES, keptPages: [], scanned: true, images };
    }
    const condensed = condensePages(cleaned);
    return {
      fileName,
      pageCount: doc.numPages,
      text: scrubReportPii(condensed.text, patient),
      condensed: condensed.condensed,
      keptPages: condensed.keptPages,
      scanned: false,
      images: [],
    };
  } catch (err) {
    if (err instanceof ReportPdfError) throw err;
    const name = (err as { name?: string })?.name || "";
    if (name === "PasswordException") throw new ReportPdfError(file.name + " is password-protected. Remove the password and attach it again.");
    throw new ReportPdfError("Could not read " + file.name + ". It may be damaged or not a valid PDF.");
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
