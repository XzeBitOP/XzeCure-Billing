/**
 * Import patient details from an existing PDF, 100% in the browser.
 *
 * The PDF is read with pdfjs-dist on the device. Nothing (file, text, name,
 * phone, address) is uploaded or sent to any server or AI provider.
 *
 * Handles XzeCure Consultation Notes PDFs (browser "Save as PDF" text layout),
 * XzeCure bill / invoice PDFs (jsPDF), and generic hospital / lab / discharge PDFs.
 */

export type PdfKind = "xzecure-consultation" | "xzecure-bill" | "generic" | "empty";

export type ImportedMedication = {
  name: string;
  strength: string;
  dose: string;
  frequency: string;
  timing: string;
  duration: string;
  instructions: string;
};

export type ImportedBillItem = { name: string; price: number; qty: number };

export type ParsedPatientPdf = {
  kind: PdfKind;
  /** True when the PDF has no usable selectable text (likely a scan / photo). */
  scanned: boolean;
  name: string;
  age: string;
  sex: "" | "Male" | "Female" | "Other";
  phone: string;
  address: string;
  dob: string;
  heightFeet: string;
  heightInches: string;
  weightKg: string;
  /** Date printed on the PDF, as YYYY-MM-DD. */
  date: string;
  /** Time printed on the PDF, as HH:MM (24-hour). */
  time: string;
  vitals: Partial<Record<"bp" | "pulse" | "rr" | "temp" | "spo2" | "rbs" | "pain" | "gcs", string>>;
  complaints: string;
  historyConditions: string[];
  historyAdditional: string;
  examination: Partial<Record<"general" | "cvs" | "rs" | "cns" | "abdomen" | "local", string>>;
  diagnosisPrimary: string;
  diagnosisSecondary: string;
  diagnosisDifferential: string;
  investigations: string;
  medications: ImportedMedication[];
  advice: string;
  management: string;
  billItems: ImportedBillItem[];
};

export const SCANNED_PDF_MESSAGE =
  "This PDF appears to be a scanned image without selectable text — please upload a text-based PDF or enter details below.";

export function emptyParsed(kind: PdfKind = "empty"): ParsedPatientPdf {
  return {
    kind,
    scanned: kind === "empty",
    name: "",
    age: "",
    sex: "",
    phone: "",
    address: "",
    dob: "",
    heightFeet: "",
    heightInches: "",
    weightKg: "",
    date: "",
    time: "",
    vitals: {},
    complaints: "",
    historyConditions: [],
    historyAdditional: "",
    examination: {},
    diagnosisPrimary: "",
    diagnosisSecondary: "",
    diagnosisDifferential: "",
    investigations: "",
    medications: [],
    advice: "",
    management: "",
    billItems: [],
  };
}

/* ------------------------------------------------------------------ */
/* Text extraction (browser)                                           */
/* ------------------------------------------------------------------ */

export type PositionedItem = { str: string; x: number; y: number; w: number; h: number };

/**
 * Rebuild reading-order lines from positioned text pieces: pieces whose baseline
 * is within ~3 pt are one line (sorted left to right); a wide horizontal gap
 * between pieces becomes a column separator ("  |  ") so table columns and
 * side-by-side labels stay distinguishable.
 */
export function itemsToLines(items: PositionedItem[]): string[] {
  const usable = items.filter((i) => i.str && i.str.trim());
  const sorted = [...usable].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; h: number; items: PositionedItem[] }[] = [];
  for (const it of sorted) {
    const tol = Math.max(2.5, Math.min(4, (it.h || 10) * 0.4));
    const line = lines.find((l) => Math.abs(l.y - it.y) <= tol);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, h: it.h || 10, items: [it] });
  }
  return lines
    .map((l) => {
      const parts = l.items.sort((a, b) => a.x - b.x);
      let out = "";
      let prevEnd: number | null = null;
      for (const p of parts) {
        const text = p.str.replace(/\s+/g, " ");
        if (prevEnd !== null) {
          const gap = p.x - prevEnd;
          const em = Math.max(4, p.h || l.h || 10);
          if (gap > em * 1.6) out += "  |  ";
          else if (gap > em * 0.15 && !/\s$/.test(out) && !/^\s/.test(text)) out += " ";
        }
        out += text;
        const end = p.x + (p.w || 0);
        prevEnd = prevEnd === null ? end : Math.max(prevEnd, end);
      }
      return out.replace(/[ \t]+$/g, "").replace(/^[ \t]+/g, "");
    })
    .filter((s) => s.trim());
}

let workerConfigured = false;

/** Reads a PDF File/Blob in the browser and returns its text, line by line. */
export async function extractPdfLines(file: Blob): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  if (!workerConfigured) {
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    workerConfigured = true;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    const all: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items: PositionedItem[] = [];
      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const t = raw.transform as number[];
        items.push({ str: raw.str, x: t[4], y: t[5], w: raw.width, h: raw.height || Math.abs(t[3]) || 10 });
      }
      all.push(...itemsToLines(items));
      page.cleanup();
    }
    return all;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Finds the first date in a string and returns YYYY-MM-DD (day-first for numeric dates, as used in India). */
export function findDate(text: string): string {
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/.exec(text);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return validYmd(y, +m[2], +m[1]);
  }
  m = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([A-Za-z]{3,9})\.?,?[\s\-]+(\d{4})\b/.exec(text);
  if (m) {
    const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) return validYmd(+m[3], mo, +m[1]);
  }
  m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(text);
  if (m) {
    const mo = MONTHS[m[1].slice(0, 4).toLowerCase()] ?? MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo) return validYmd(+m[3], mo, +m[2]);
  }
  return "";
}

/** Finds a clock time and returns HH:MM (24-hour). */
export function findTime(text: string): string {
  const m = /\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp])\.?\s*[Mm]\b/.exec(text);
  if (m) {
    let h = +m[1] % 12;
    if (m[3].toLowerCase() === "p") h += 12;
    if (+m[1] > 12 || +m[2] > 59) return "";
    return `${pad(h)}:${m[2]}`;
  }
  const m2 = /\b([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?\b/.exec(text);
  return m2 ? `${pad(+m2[1])}:${m2[2]}` : "";
}

function normSex(s: string): ParsedPatientPdf["sex"] {
  const t = s.trim().toLowerCase();
  if (/^(m|male)$/.test(t)) return "Male";
  if (/^(f|female)$/.test(t)) return "Female";
  if (/^(o|other|others|transgender|trans)$/.test(t)) return "Other";
  return "";
}

const clean = (s: string) =>
  s
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,\-–]+|[\s:;,|]+$/g, "")
    .trim();

const isBlankValue = (s: string) => !s || /^[-–—]+$/.test(s) || /^n\/?a$/i.test(s);

/** Splits a line into column cells on the "  |  " separators inserted by itemsToLines. */
const cells = (line: string) => line.split(/\s*\|\s*/).map((c) => c.trim()).filter(Boolean);

const KNOWN_LABELS =
  /^(name|patient|patient name|age|sex|gender|age\s*\/\s*(sex|gender)|mobile|phone|contact|address|dob|date of birth|height|weight|date|time|uhid|mrn|ip no|op no|reg(istration)? no|doctor|consultant|referred by|patient id|bill no|invoice)\b/i;

/** XzeCure clinic contact numbers printed in letterheads: never the patient's phone. */
const CLINIC_PHONES = new Set(["8200095782", "6355137969"]);

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  let d = digits;
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 && /^[6-9]/.test(d) && !CLINIC_PHONES.has(d)) return d;
  return "";
}

function findPhoneIn(text: string): string {
  const re = /(?:\+?91[\s\-]?)?\b[6-9]\d{4}[\s\-]?\d{5}\b|\b0[6-9]\d{9}\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const p = normalizePhone(m[0]);
    if (p) return p;
  }
  return "";
}

function detectKind(text: string): PdfKind {
  if (/home visit record/i.test(text) || (/patient information/i.test(text) && /record id/i.test(text))) return "xzecure-consultation";
  if (/invoice\s*:/i.test(text) && (/xzecure/i.test(text) || /billed to|patient information\s*:/i.test(text))) return "xzecure-bill";
  if (/xzecure/i.test(text) && /total payable/i.test(text)) return "xzecure-bill";
  return "generic";
}

/** Label/value lookup: "Label: value" on one line, "Label   value" in columns, or label on one line and value on the next. */
function labelValue(lines: string[], label: RegExp, opts: { nextLine?: boolean } = {}): string {
  for (let i = 0; i < lines.length; i++) {
    const cs = cells(lines[i]);
    for (let c = 0; c < cs.length; c++) {
      const cell = cs[c];
      const m = label.exec(cell);
      if (!m || m.index !== 0) continue;
      const rest = cell.slice(m[0].length).replace(/^\s*[:\-–]\s*|^\s+/, "").trim();
      if (rest && !isBlankValue(rest)) return rest;
      // Value in the next column, if that column is not itself a label.
      if (c + 1 < cs.length && !KNOWN_LABELS.test(cs[c + 1])) return cs[c + 1];
      if (opts.nextLine !== false) {
        const next = lines[i + 1];
        if (next) {
          const nc = cells(next);
          const cand = nc[Math.min(c, nc.length - 1)] ?? "";
          if (cand && !KNOWN_LABELS.test(cand) && !isBlankValue(cand)) return cand;
        }
      }
    }
  }
  return "";
}

function parseAgeSex(text: string): { age: string; sex: ParsedPatientPdf["sex"] } {
  let age = "";
  let sex: ParsedPatientPdf["sex"] = "";
  // "45Y / Male", "45 Y/M", "45 yrs / Female", "45/F"
  let m = /\b(\d{1,3})\s*(?:y|yrs?|years?)?\s*\/\s*(male|female|others?|m|f)\b/i.exec(text);
  if (m) {
    age = m[1];
    sex = normSex(m[2]);
    return { age, sex };
  }
  m = /\bage\s*(?:\/\s*(?:sex|gender))?\s*[:\-]?\s*(\d{1,3})\s*(?:y|yrs?|years?)?\b/i.exec(text);
  if (m) age = m[1];
  m = /\b(?:sex|gender)\s*[:\-]?\s*(male|female|others?|m|f)\b/i.exec(text);
  if (m) sex = normSex(m[1]);
  if (!age) {
    m = /\b(\d{1,3})\s*(?:yrs?|years?)\b/i.exec(text);
    if (m) age = m[1];
  }
  if (!sex) {
    m = /\b\d{1,3}\s*(?:yrs?|years?|y)\s*[,/ ]\s*(male|female)\b/i.exec(text);
    if (m) sex = normSex(m[1]);
  }
  if (age && (+age < 0 || +age > 120)) age = "";
  return { age, sex };
}

const SECTION_HEADINGS = [
  "Presenting Complaints",
  "Chief Complaints",
  "Medical History",
  "Clinical Examination Findings",
  "Clinical Examination Video",
  "Clinical Examination",
  "Diagnosis",
  "Suggested Blood Workup",
  "Investigations",
  "Procedures Performed",
  "Medications",
  "Suggested Treatment",
  "Advice",
  "Suggested Management",
  "Follow-up:",
  "Follow up:",
  "Disposition:",
  "Clinical Red Flags",
  "Patient / Attendant Signature",
  "Vital Signs",
  "Patient Information",
];

function headingOf(line: string): string | null {
  const t = clean(line).replace(/^rx\s+/i, "");
  for (const h of SECTION_HEADINGS) {
    if (t.toLowerCase() === h.toLowerCase() || (h.endsWith(":") && t.toLowerCase().startsWith(h.toLowerCase()))) return h;
  }
  return null;
}

/** Lines belonging to a section, until the next known heading. */
function sectionLines(lines: string[], headings: string[]): string[] {
  const start = lines.findIndex((l) => {
    const h = headingOf(l);
    return h !== null && headings.includes(h);
  });
  if (start < 0) return [];
  const out: string[] = [];
  const first = clean(lines[start]);
  const h = headingOf(lines[start])!;
  if (h.endsWith(":") && first.length > h.length) out.push(first.slice(h.length));
  for (let i = start + 1; i < lines.length; i++) {
    if (headingOf(lines[i])) break;
    if (/^page \d+ of \d+$/i.test(clean(lines[i]))) continue;
    out.push(lines[i]);
  }
  return out;
}

const joinSection = (ls: string[]) =>
  ls
    .map((l) => l.replace(/\s*\|\s*/g, " ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();

function parseConsultation(lines: string[], out: ParsedPatientPdf) {
  const text = lines.join("\n");
  // Running header on pages 2+: "Practice · Home Visit Record" ... "Patient · RX123 · 2026-12-18"
  const infoIdx = lines.findIndex((l) => /^patient information$/i.test(clean(l)));
  const block = infoIdx >= 0 ? lines.slice(infoIdx + 1, infoIdx + 8) : lines;

  // Patient block uses stacked label/value columns.
  for (let i = 0; i < block.length - 1; i++) {
    const labels = cells(block[i]).map((c) => c.toLowerCase());
    if (!labels.includes("name")) continue;
    const values = cells(block[i + 1]);
    labels.forEach((lab, idx) => {
      const v = values[idx] ?? "";
      if (lab === "name" && !isBlankValue(v)) out.name = clean(v);
      if (/^age\s*\/\s*(gender|sex)$/.test(lab)) {
        const a = parseAgeSex(v);
        out.age = a.age;
        out.sex = a.sex;
      }
      if (lab === "mobile" || lab === "phone") out.phone = normalizePhone(v) || findPhoneIn(v);
    });
    break;
  }
  for (let i = 0; i < block.length - 1; i++) {
    const labels = cells(block[i]).map((c) => c.toLowerCase());
    if (!labels.includes("address") && !labels.includes("height")) continue;
    const values = cells(block[i + 1]);
    labels.forEach((lab, idx) => {
      const v = values[idx] ?? "";
      if (isBlankValue(v)) return;
      if (lab === "address") out.address = clean(v);
      if (lab === "dob") out.dob = findDate(v);
      if (lab === "weight") {
        const w = /(\d+(?:\.\d+)?)/.exec(v);
        if (w) out.weightKg = w[1];
      }
      if (lab === "height") {
        const h = /(\d+)\s*'\s*(\d+)?/.exec(v);
        if (h) {
          out.heightFeet = h[1];
          out.heightInches = h[2] ?? "";
        }
      }
    });
  }
  // Fallback for single-column extraction where labels and values share a line.
  if (!out.name) {
    const v = labelValue(block, /^name\b/i);
    if (v && !/^age/i.test(v)) out.name = clean(v);
  }

  const dm = /(?:^|\s)date\s*:\s*([^\n|]+)/im.exec(text);
  if (dm) out.date = findDate(dm[1]);
  const tm = /(?:^|\s)time\s*:\s*([^\n|]+)/im.exec(text);
  if (tm) out.time = findTime(tm[1]);
  if (!out.date) {
    const run = /·\s*(\d{4}-\d{2}-\d{2})\b/.exec(text);
    if (run) out.date = run[1];
  }

  // Vitals: header row of labels, next row values.
  const vIdx = lines.findIndex((l) => /^vital signs$/i.test(clean(l)));
  if (vIdx >= 0) {
    for (let i = vIdx + 1; i < Math.min(lines.length, vIdx + 4); i++) {
      const labels = cells(lines[i]).map((c) => c.toLowerCase());
      if (!labels.includes("bp")) continue;
      const values = cells(lines[i + 1] ?? "");
      const keys = ["bp", "pulse", "rr", "temp", "spo2", "rbs", "pain", "gcs"] as const;
      labels.forEach((lab, idx) => {
        const key = keys.find((k) => k === lab.replace(/[^a-z0-9]/g, ""));
        const v = values[idx] ?? "";
        if (key && !isBlankValue(v)) out.vitals[key] = clean(v);
      });
      break;
    }
  }
  if (!out.vitals.bp) {
    const bp = /\bBP\s*[:\-]?\s*(\d{2,3}\s*\/\s*\d{2,3})/i.exec(text);
    if (bp) out.vitals.bp = bp[1].replace(/\s/g, "");
  }

  out.complaints = joinSection(sectionLines(lines, ["Presenting Complaints", "Chief Complaints"]));
  const hist = sectionLines(lines, ["Medical History"]);
  if (hist.length) {
    out.historyConditions = [];
    out.historyAdditional = joinSection(hist);
  }
  for (const l of sectionLines(lines, ["Clinical Examination"])) {
    const m = /^\s*(General|CVS|RS|CNS|Abdomen|Local)\s*:\s*(.*)$/i.exec(l.replace(/\s*\|\s*/g, "  "));
    if (m) {
      const key = m[1].toLowerCase() as keyof ParsedPatientPdf["examination"];
      // Two exam findings can share a line in two columns.
      const parts = l.split(/\s*\|\s*/);
      for (const p of parts) {
        const mm = /^\s*(General|CVS|RS|CNS|Abdomen|Local)\s*:\s*(.*)$/i.exec(p);
        if (mm) out.examination[mm[1].toLowerCase() as keyof ParsedPatientPdf["examination"]] = clean(mm[2]);
      }
      void key;
    }
  }
  for (const l of sectionLines(lines, ["Diagnosis"])) {
    for (const p of l.split(/\s*\|\s*/)) {
      const m = /^\s*(Primary|Secondary|Differential)\s*:\s*(.*)$/i.exec(p);
      if (!m) continue;
      const v = clean(m[2]);
      if (/primary/i.test(m[1])) out.diagnosisPrimary = v;
      else if (/secondary/i.test(m[1])) out.diagnosisSecondary = v;
      else out.diagnosisDifferential = v;
    }
  }
  if (!out.diagnosisPrimary) {
    const d = joinSection(sectionLines(lines, ["Diagnosis"]));
    if (d && !/^(primary|secondary|differential)\s*:/i.test(d)) out.diagnosisPrimary = d;
  }
  out.investigations = joinSection(sectionLines(lines, ["Suggested Blood Workup", "Investigations"]));
  out.advice = joinSection(sectionLines(lines, ["Suggested Treatment", "Advice"]));
  out.management = joinSection(sectionLines(lines, ["Suggested Management"]));

  // Medications table: header "Medicine | Dose | Freq | Timing | Duration".
  const meds = sectionLines(lines, ["Medications"]);
  let last: ImportedMedication | null = null;
  for (const l of meds) {
    const cs = cells(l);
    if (!cs.length) continue;
    if (/^medicine$/i.test(cs[0])) continue;
    if (/^note\s*:/i.test(cs[0])) {
      if (last) last.instructions = clean(cs.join(" ").replace(/^note\s*:\s*/i, ""));
      continue;
    }
    // Single-cell continuation lines belong to the previous medicine name.
    if (cs.length === 1 && last && !/\d/.test(cs[0]) && cs[0].length < 60) {
      last.name = `${last.name} ${clean(cs[0])}`.trim();
      continue;
    }
    let name = clean(cs[0]);
    let strength = "";
    const sm = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
    if (sm) {
      name = sm[1].trim();
      strength = sm[2].trim();
    }
    if (!name) continue;
    let timing = clean(cs[3] ?? "");
    let duration = clean(cs[4] ?? "");
    if (!duration && cs.length === 4) {
      // Timing and duration columns sit close together and can merge into one cell.
      const dm2 = /^(.*?)\s+((?:\d+|\d+\/\d+)\s*(?:days?|weeks?|months?|d|wks?)|stat|continue|sos|till[^,]*)$/i.exec(timing);
      if (dm2 && dm2[1]) {
        timing = dm2[1];
        duration = dm2[2];
      } else if (/^(\d+\s*(?:days?|weeks?|months?)|stat|continue)$/i.test(timing)) {
        duration = timing;
        timing = "";
      }
    }
    last = { name, strength, dose: clean(cs[1] ?? ""), frequency: clean(cs[2] ?? ""), timing, duration, instructions: "" };
    out.medications.push(last);
  }
}

/** Billing page "Print" layout: right column headed "BILLED TO": name, Phone:, age/sex, address. */
function parsePrintedBill(lines: string[], idx: number, out: ParsedPatientPdf) {
  const vals: string[] = [];
  for (const l of lines.slice(idx + 1)) {
    if (/description|^\s*#\b/i.test(clean(l)) || /^\s*subtotal/i.test(clean(l))) break;
    const cs = cells(l);
    if (!cs.length) continue;
    const right = cs[cs.length - 1];
    if (/^(xzecure|dr\.|service provider)/i.test(right)) continue;
    if (cs.length === 1 && /^(xzecure medical response unit|dr\.)/i.test(right)) continue;
    vals.push(right);
  }
  const addr: string[] = [];
  let stage = 0;
  for (const v of vals) {
    if (stage === 0 && !/^phone\s*:/i.test(v)) {
      if (!/^valued customer$/i.test(v)) out.name = clean(v);
      stage = 1;
    } else if (/^phone\s*:/i.test(v)) {
      out.phone = findPhoneIn(v);
      stage = 2;
    } else if (/^\d{1,3}\s*y?\s*\//i.test(v) || /^[-–]\s*\//.test(v)) {
      const a = parseAgeSex(v);
      out.age = a.age;
      out.sex = a.sex;
      stage = 3;
    } else if (stage >= 2 && !/^n\/?a$/i.test(v)) {
      addr.push(clean(v));
    }
  }
  out.address = addr.join(", ").replace(/,\s*,/g, ",");

  let inTable = false;
  for (const l of lines) {
    if (/^\s*#\s*\|\s*description/i.test(l)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (/^\s*subtotal/i.test(clean(l))) break;
    const cs = cells(l);
    if (cs.length >= 4 && /^\d+$/.test(cs[0])) {
      const price = Number((cs[2] || "").replace(/[^\d.]/g, ""));
      const qty = Number((cs[3] || "").replace(/[^\d.]/g, ""));
      if (cs[1] && Number.isFinite(price)) out.billItems.push({ name: clean(cs[1]), price, qty: qty || 1 });
    }
  }
}

function parseBill(lines: string[], out: ParsedPatientPdf) {
  const text = lines.join("\n");
  const dm = /\bDATE\s*:\s*([^\n|]+)/i.exec(text);
  if (dm) out.date = findDate(dm[1]);
  const tm = /\bTIME\s*:\s*([^\n|]+)/i.exec(text);
  if (tm) out.time = findTime(tm[1]);

  const printIdx = lines.findIndex((l) => /billed to/i.test(l));
  if (printIdx >= 0 && !lines.some((l) => /patient information\s*:/i.test(l))) {
    parsePrintedBill(lines, printIdx, out);
    return;
  }
  const idx = lines.findIndex((l) => /patient information\s*:/i.test(l));
  const block = idx >= 0 ? lines.slice(idx + 1, idx + 8) : lines;
  // The patient column is the right-hand column: "PATIENT INFORMATION:" then name, "Phone:", "Details:", "Address:".
  const rightCells = (l: string) => cells(l);
  if (idx >= 0) {
    const header = lines[idx];
    const headerCells = cells(header);
    const patientColRight = headerCells.length > 1 && /patient information/i.test(headerCells[headerCells.length - 1]);
    const pick = (l: string) => {
      const cs = rightCells(l);
      if (cs.length > 1 && patientColRight) return cs[cs.length - 1];
      return cs.find((c) => /^(phone|details|address)\s*:/i.test(c)) ?? cs[cs.length - 1] ?? "";
    };
    const nameLine = block[0] ?? "";
    const nameCs = cells(nameLine);
    const cand = nameCs.length > 1 && patientColRight ? nameCs[nameCs.length - 1] : nameCs.find((c) => !/response unit|xzecure/i.test(c)) ?? "";
    if (cand && !isBlankValue(cand) && !/^valued customer$/i.test(cand)) out.name = clean(cand);

    let addrParts: string[] = [];
    let inAddr = false;
    for (const l of block.slice(1)) {
      const c = pick(l);
      if (/^phone\s*:/i.test(c)) {
        out.phone = findPhoneIn(c) || normalizePhone(c.replace(/^phone\s*:/i, ""));
        inAddr = false;
      } else if (/^details\s*:/i.test(c)) {
        const a = parseAgeSex(c.replace(/^details\s*:/i, ""));
        out.age = a.age;
        out.sex = a.sex;
        inAddr = false;
      } else if (/^address\s*:/i.test(c)) {
        const v = clean(c.replace(/^address\s*:/i, ""));
        addrParts = isBlankValue(v) ? [] : [v];
        inAddr = true;
      } else if (inAddr) {
        if (/description of services|^#\b/i.test(l)) break;
        const cs = cells(l);
        // Continuation lines of a wrapped address sit in the patient column only.
        if (cs.length === 1 && !/^(dr\.|xzecure)/i.test(cs[0])) addrParts.push(clean(cs[0]));
        else inAddr = false;
      }
    }
    out.address = addrParts.join(", ").replace(/,\s*,/g, ",");
  }

  // Items: "1  Doctor Home Visit (Daytime)  ₹ 999  1  ₹ 999"
  let inTable = false;
  for (const l of lines) {
    if (/description of services/i.test(l)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (/^\s*subtotal/i.test(clean(l))) break;
    const cs = cells(l);
    let m: RegExpMatchArray | null = null;
    if (cs.length >= 4 && /^\d+$/.test(cs[0])) {
      const name = clean(cs[1]);
      const price = Number((cs[2] || "").replace(/[^\d.]/g, ""));
      const qty = Number((cs[3] || "").replace(/[^\d.]/g, ""));
      if (name && Number.isFinite(price) && Number.isFinite(qty)) out.billItems.push({ name, price, qty: qty || 1 });
      continue;
    }
    m = /^\s*\d+\s+(.+?)\s+(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s+(\d+)\s+(?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d+)?\s*$/i.exec(l);
    if (m) out.billItems.push({ name: clean(m[1]), price: Number(m[2].replace(/,/g, "")), qty: Number(m[3]) || 1 });
  }
}

function parseGeneric(lines: string[], out: ParsedPatientPdf) {
  const text = lines.join("\n");
  const name = labelValue(lines, /^(?:patient(?:'s)?\s*name|name\s*of\s*(?:the\s*)?patient|patient|name)\b(?!\s*of\s*(?:doctor|hospital|lab))/i);
  if (name) {
    // "Mr. Sharma  Age/Sex: 45/M" -> cut at the next label.
    const cut = name.split(/\s+(?=(?:age|sex|gender|uhid|mrn|id|date|mobile|phone)\b)/i)[0];
    const n = clean(cut);
    if (n && !/^(age|sex|gender)\b/i.test(n) && n.length <= 80) out.name = n;
  }
  const ageSexLine = lines.find((l) => /\bage\b|\bsex\b|\bgender\b|\d\s*(?:y|yrs?)\s*\/\s*[mf]/i.test(l)) ?? "";
  const a = parseAgeSex(ageSexLine.replace(/\s*\|\s*/g, "  "));
  const a2 = a.age || a.sex ? a : parseAgeSex(text.replace(/\s*\|\s*/g, "  "));
  out.age = a2.age;
  out.sex = a2.sex;

  const phoneLabel = labelValue(lines, /^(?:mobile(?:\s*(?:no|number))?|phone(?:\s*(?:no|number))?|contact(?:\s*(?:no|number))?|mob\.?)\b/i);
  out.phone = (phoneLabel && (normalizePhone(phoneLabel) || findPhoneIn(phoneLabel))) || "";
  if (!out.phone) {
    // Unlabelled phone: only accept if exactly one distinct patient-looking number exists.
    const found = new Set<string>();
    for (const l of lines) {
      const p = findPhoneIn(l);
      if (p) found.add(p);
    }
    if (found.size === 1) out.phone = [...found][0];
  }

  const addr = labelValue(lines, /^address\b/i);
  if (addr && !/^(phone|mobile)/i.test(addr)) out.address = clean(addr);
  if (!out.address) {
    const city = labelValue(lines, /^city\b/i);
    if (city) out.address = clean(city);
  }

  const dob = labelValue(lines, /^(?:dob|date of birth|birth date)\b/i, { nextLine: false });
  if (dob) out.dob = findDate(dob);

  // Report / visit date: prefer an explicit labelled date, ignore DOB lines.
  for (const l of lines) {
    if (/birth|dob/i.test(l)) continue;
    const m = /\b(?:date(?:\s*(?:&|and)\s*time)?|dated|report(?:ed)?\s*(?:date|on)|visit\s*date|admission\s*date|collection\s*date|registered\s*on|bill\s*date)\s*[:\-]?\s*(.+)$/i.exec(l.replace(/\s*\|\s*/g, "  "));
    if (!m) continue;
    const d = findDate(m[1]);
    if (d) {
      out.date = d;
      const t = findTime(m[1].replace(/(?:\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})|(?:\d{4}-\d{2}-\d{2})/, ""));
      if (t) out.time = t;
      break;
    }
  }
  if (!out.time) {
    const tl = lines.find((l) => /\btime\s*[:\-]/i.test(l));
    if (tl) out.time = findTime(tl.replace(/^.*?\btime\s*[:\-]/i, ""));
  }

  const wt = /\bweight\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:kg)?/i.exec(text);
  if (wt) out.weightKg = wt[1];
  const bp = /\b(?:bp|blood pressure)\s*[:\-]?\s*(\d{2,3}\s*\/\s*\d{2,3})/i.exec(text);
  if (bp) out.vitals.bp = bp[1].replace(/\s/g, "");
  const pulse = /\b(?:pulse|hr|heart rate)\s*[:\-]?\s*(\d{2,3})\b/i.exec(text);
  if (pulse) out.vitals.pulse = pulse[1];
  const spo2 = /\b(?:spo2|spo₂|sao2)\s*[:\-]?\s*(\d{2,3})\s*%?/i.exec(text);
  if (spo2) out.vitals.spo2 = spo2[1];
  const temp = /\btemp(?:erature)?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:°?\s*[fc])?\b/i.exec(text);
  if (temp) out.vitals.temp = temp[1];

  const dx = labelValue(lines, /^(?:final\s*)?diagnosis\b/i);
  if (dx) out.diagnosisPrimary = clean(dx);
  const cc = labelValue(lines, /^(?:chief\s*complaints?|presenting\s*complaints?|complaints?)\b/i);
  if (cc) out.complaints = clean(cc);
}

/** Parses text lines extracted from a PDF (see extractPdfLines). */
export function parsePatientPdfText(input: string[] | string): ParsedPatientPdf {
  const rawLines = (Array.isArray(input) ? input : input.split(/\r?\n/)).map((l) =>
    l
      .replace(/\u00a0/g, " ")
      // Chrome print PDFs encode hyphens as U+2212 / private-use glyphs.
      .replace(/[\u2212\u2010-\u2015\uE088]/g, "-")
      .trimEnd(),
  );
  const lines = rawLines.filter((l) => l.trim());
  const text = lines.join("\n");
  if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 12) return emptyParsed("empty");

  const kind = detectKind(text);
  const out = emptyParsed(kind);
  out.scanned = false;
  if (kind === "xzecure-consultation") parseConsultation(lines, out);
  else if (kind === "xzecure-bill") parseBill(lines, out);
  else parseGeneric(lines, out);

  // Shared fallbacks.
  if (!out.phone) {
    const labelled = labelValue(lines, /^(?:mobile|phone|contact)\b/i, { nextLine: false });
    if (labelled) out.phone = normalizePhone(labelled) || findPhoneIn(labelled);
  }
  if (out.name) {
    out.name = out.name.replace(/^(mr|mrs|ms|miss|master|dr)\.?\s+/i, (s) => (/^dr/i.test(s) ? s : "")).trim();
  }
  return out;
}

/** Human labels of the fields that hold a value, for the "Imported: ..." banner. */
export function importedFieldLabels(p: ParsedPatientPdf, scope: "billing" | "consultation"): string[] {
  const labels: string[] = [];
  if (p.name) labels.push("Name");
  if (p.age) labels.push("Age");
  if (p.sex) labels.push("Sex");
  if (p.phone) labels.push("Phone");
  if (p.address) labels.push("Address");
  if (scope === "consultation") {
    if (p.dob) labels.push("DOB");
    if (p.heightFeet) labels.push("Height");
    if (p.weightKg) labels.push("Weight");
    if (Object.keys(p.vitals).length) labels.push("Vitals");
    if (p.complaints) labels.push("Complaints");
    if (p.historyAdditional) labels.push("History");
    if (Object.keys(p.examination).length) labels.push("Examination");
    if (p.diagnosisPrimary || p.diagnosisSecondary || p.diagnosisDifferential) labels.push("Diagnosis");
    if (p.investigations) labels.push("Investigations");
    if (p.medications.length) labels.push("Medications");
    if (p.advice) labels.push("Advice");
    if (p.management) labels.push("Management");
  } else if (p.billItems.length) {
    labels.push(`${p.billItems.length} bill item${p.billItems.length === 1 ? "" : "s"}`);
  }
  return labels;
}
