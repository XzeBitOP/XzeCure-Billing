import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { xzecureLogo } from "../components/emr/logoBase64";

/**
 * Camp Batch Mode: client-side XzeCure Consultation Paper PDFs for camp patients,
 * plus ZIP and combined-PDF bulk exports. Nothing leaves the browser.
 */

export type CampMedication = { name: string; dose: string; frequency: string; duration: string };

export type CampPatient = {
  name: string;
  age: string;
  sex: string;
  /** YYYY-MM-DD */
  date: string;
  phone: string;
  tokenNo: string;
  vitals: {
    bp: string;
    pulse: string;
    spo2: string;
    temp: string;
    sugar: string;
    heightCm: string;
    weightKg: string;
    bmi: string;
  };
  complaints: string;
  comorbidities: string;
  medications: CampMedication[];
  advice: string;
};

export const CAMP_DOCTOR_NAME = "Dr. Kenil Shah";

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15;
const BLUE: [number, number, number] = [30, 64, 175];
const DARK: [number, number, number] = [17, 24, 39];
const GREY: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [209, 213, 219];
const HEAD_BG: [number, number, number] = [243, 244, 246];
const TOP = 38;
const BOTTOM = PAGE_H - 44;
const TEXT_LINE_H = 4.8;

/** Helvetica only supports WinAnsi; replace characters it cannot draw. */
export function pdfSafe(text: string): string {
  return String(text ?? "")
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2022]/g, "")
    .replace(/\t/g, " ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** YYYY-MM-DD -> DD Mon YYYY */
export function formatCampDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "-";
  return m[3] + " " + (MONTHS[Number(m[2]) - 1] || m[2]) + " " + m[1];
}

function drawHeader(doc: jsPDF, p: CampPatient, pageNo: number, pageCount: number) {
  try {
    doc.addImage(xzecureLogo, "PNG", M, 9, 20, 18.6);
  } catch {
    /* logo optional */
  }
  doc.setTextColor(...BLUE);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text("XzeCure", M + 24, 18.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text("Ahmedabad, Gujarat", M + 24, 23.3);
  doc.text("Phone: +91 82000 95782 / +91 63551 37969", M + 24, 27.4);
  doc.text("xzecure2022@gmail.com   |   www.xzecure.com", M + 24, 31.2);

  doc.setTextColor(...DARK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Consultation Paper", PAGE_W - M, 17, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Medical Camp", PAGE_W - M, 22.5, { align: "right" });
  doc.text("Date: " + formatCampDate(p.date), PAGE_W - M, 27.2, { align: "right" });
  if (pageCount > 1) doc.text("Page " + pageNo + " of " + pageCount, PAGE_W - M, 31.5, { align: "right" });

  doc.setDrawColor(...BLUE);
  doc.setLineWidth(0.7);
  doc.line(M, 33.5, PAGE_W - M, 33.5);
}

function drawFooter(doc: jsPDF, lastPageOfPatient: boolean) {
  doc.setDrawColor(...BLUE);
  doc.setLineWidth(0.5);
  doc.line(M, PAGE_H - 15, PAGE_W - M, PAGE_H - 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text("www.xzecure.com", M, PAGE_H - 10);

  if (!lastPageOfPatient) return;
  // Bottom-right: blank space above the line for the manual pen signature and stamp.
  const sigRight = PAGE_W - M;
  const sigLeft = sigRight - 60;
  const sigMid = (sigLeft + sigRight) / 2;
  const lineY = PAGE_H - 27;
  doc.setDrawColor(120, 120, 120);
  doc.setLineWidth(0.3);
  doc.line(sigLeft, lineY, sigRight, lineY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...DARK);
  doc.text(CAMP_DOCTOR_NAME, sigMid, lineY + 5, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text("Signature", sigMid, lineY + 9, { align: "center" });
}

function sectionHeading(doc: jsPDF, title: string, y: number) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...BLUE);
  doc.text(title, M, y + 4);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(M, y + 5.8, PAGE_W - M, y + 5.8);
}

type Cursor = { y: number };

function ensureRoom(doc: jsPDF, c: Cursor, needed: number) {
  if (c.y + needed > BOTTOM && c.y > TOP) {
    doc.addPage();
    c.y = TOP;
  }
}

function drawPatient(doc: jsPDF, p: CampPatient, c: Cursor) {
  const h = 24;
  ensureRoom(doc, c, h + 4);
  const y = c.y;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.rect(M, y, PAGE_W - 2 * M, h);
  doc.setFillColor(...HEAD_BG);
  doc.rect(M, y, PAGE_W - 2 * M, 6.5, "F");
  doc.line(M, y + 6.5, PAGE_W - M, y + 6.5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...DARK);
  doc.text("Patient Information", M + 2.5, y + 4.6);

  const cols = [M + 2.5, M + 92, M + 128];
  const small = (t: string, x: number, yy: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...GREY);
    doc.text(t, x, yy);
  };
  const val = (t: string, x: number, yy: number, bold = true, maxW = 60) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(10);
    doc.setTextColor(...DARK);
    const lines = doc.splitTextToSize(pdfSafe(t || "-"), maxW) as string[];
    doc.text(lines[0] ?? "-", x, yy);
  };
  const ageSex = [p.age ? p.age + " Y" : "", p.sex].filter(Boolean).join(" / ") || "-";
  small("Name", cols[0], y + 11);
  val(p.name, cols[0], y + 15.5, true, 86);
  small("Age / Sex", cols[1], y + 11);
  val(ageSex, cols[1], y + 15.5, false, 34);
  small("Phone", cols[2], y + 11);
  val(p.phone, cols[2], y + 15.5, false, 50);
  small("Date", cols[0], y + 19.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...DARK);
  doc.text(formatCampDate(p.date), cols[0] + 9, y + 19.7);
  if (p.tokenNo) {
    small("Camp / Token #", cols[2], y + 19.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...DARK);
    doc.text(pdfSafe(p.tokenNo), cols[2] + 24, y + 19.7);
  }
  c.y = y + h + 4;
}

function drawVitals(doc: jsPDF, p: CampPatient, c: Cursor) {
  const v = p.vitals;
  const cells: Array<[string, string]> = [
    ["BP (mmHg)", v.bp],
    ["Pulse (/min)", v.pulse],
    ["SpO2 (%)", v.spo2],
    ["Temp (°F)", v.temp],
    ["Sugar (mg/dL)", v.sugar],
    ["Height (cm)", v.heightCm],
    ["Weight (kg)", v.weightKg],
    ["BMI", v.bmi],
  ];
  const headH = 6.5;
  const rowH = 12;
  const h = headH + rowH;
  ensureRoom(doc, c, h + 4);
  const y = c.y;
  const w = (PAGE_W - 2 * M) / 8;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.rect(M, y, PAGE_W - 2 * M, h);
  doc.setFillColor(...HEAD_BG);
  doc.rect(M, y, PAGE_W - 2 * M, headH, "F");
  doc.line(M, y + headH, PAGE_W - M, y + headH);
  cells.forEach(([label, value], i) => {
    const x = M + i * w;
    if (i > 0) doc.line(x, y, x, y + h);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.3);
    doc.setTextColor(...GREY);
    doc.text(label, x + w / 2, y + 4.4, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...DARK);
    const lines = doc.splitTextToSize(pdfSafe(value || "-"), w - 2) as string[];
    doc.text(lines.slice(0, 2), x + w / 2, y + headH + 5.2, { align: "center" });
  });
  c.y = y + h + 4;
}

/** Text section that flows across pages, filling whatever space is left on the current page. */
function drawTextSection(doc: jsPDF, title: string, text: string, c: Cursor) {
  const body = pdfSafe((text || "").trim()) || "-";
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const lines = doc.splitTextToSize(body, PAGE_W - 2 * M - 2) as string[];
  let idx = 0;
  let first = true;
  do {
    if (BOTTOM - c.y < 8 + 2 * TEXT_LINE_H && c.y > TOP) {
      doc.addPage();
      c.y = TOP;
    }
    const fit = Math.max(1, Math.floor((BOTTOM - c.y - 11) / TEXT_LINE_H));
    const chunk = lines.slice(idx, idx + fit);
    const y = c.y;
    sectionHeading(doc, first ? title : title + " (continued)", y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...DARK);
    if (chunk.length) doc.text(chunk, M + 1, y + 11);
    c.y = y + 8 + chunk.length * TEXT_LINE_H + 3;
    idx += chunk.length;
    first = false;
  } while (idx < lines.length);
}

function drawMeds(doc: jsPDF, p: CampPatient, c: Cursor) {
  const meds = p.medications.filter((m) => (m.name || "").trim() || (m.dose || "").trim() || (m.frequency || "").trim() || (m.duration || "").trim());
  const rows = meds.length ? meds : [{ name: "-", dose: "", frequency: "", duration: "" }];
  const cols = [
    { title: "#", w: 9 },
    { title: "Medicine", w: 85 },
    { title: "Dose", w: 28 },
    { title: "Timing", w: 30 },
    { title: "Duration", w: PAGE_W - 2 * M - 9 - 85 - 28 - 30 },
  ];
  const headH = 7;
  const titleH = 9;
  const rowLines = rows.map((m) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    return cols.map((col, i) => {
      const t = i === 0 ? "" : pdfSafe([m.name, m.dose, m.frequency, m.duration][i - 1] || "");
      return doc.splitTextToSize(t, col.w - 4) as string[];
    });
  });
  const heights = rowLines.map((ls) => Math.max(7.5, Math.max(...ls.map((l) => l.length)) * 4.4 + 3));

  let i = 0;
  let continued = false;
  while (i < rows.length) {
    // Keep the title, table header and at least one row together.
    ensureRoom(doc, c, titleH + headH + heights[i] + 2);
    let y = c.y;
    doc.setFont("times", "bolditalic");
    doc.setFontSize(14);
    doc.setTextColor(...BLUE);
    doc.text("Rx", M, y + 4.6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(continued ? "Advised Medications (continued)" : "Advised Medications", M + 8, y + 4.2);
    y += titleH;
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.setFillColor(...HEAD_BG);
    doc.rect(M, y, PAGE_W - 2 * M, headH, "FD");
    let x = M;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...DARK);
    cols.forEach((col) => {
      doc.text(col.title, x + 2, y + 4.8);
      x += col.w;
    });
    y += headH;
    while (i < rows.length && y + heights[i] <= BOTTOM) {
      const rh = heights[i];
      doc.setDrawColor(...LINE);
      doc.rect(M, y, PAGE_W - 2 * M, rh);
      let cx = M;
      cols.forEach((col, k) => {
        if (k > 0) doc.line(cx, y, cx, y + rh);
        doc.setFont("helvetica", k === 1 ? "bold" : "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(...DARK);
        if (k === 0) doc.text(String(i + 1), cx + 2, y + 5);
        else if (rowLines[i][k].length) doc.text(rowLines[i][k], cx + 2, y + 5);
        cx += col.w;
      });
      y += rh;
      i++;
    }
    c.y = y + 4;
    if (i < rows.length) {
      doc.addPage();
      c.y = TOP;
      continued = true;
    }
  }
}

function drawSignature(doc: jsPDF, c: Cursor) {
  const h = 30;
  ensureRoom(doc, c, h);
  const y = c.y;
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.3);
  doc.line(M, y + 20, M + 55, y + 20);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text("Patient / Attendant Signature", M + 27.5, y + 24.5, { align: "center" });
  c.y = y + h;
}

/** Render one patient onto the current page(s) of doc. Adds pages as needed. */
export function renderCampPatient(doc: jsPDF, p: CampPatient): void {
  const c: Cursor = { y: TOP };
  drawPatient(doc, p, c);
  drawVitals(doc, p, c);
  drawTextSection(doc, "Presenting Complaints", p.complaints, c);
  drawTextSection(doc, "Comorbidities", p.comorbidities, c);
  drawMeds(doc, p, c);
  drawTextSection(doc, "Advice / Follow-up", p.advice, c);
  drawSignature(doc, c);
}

function stampHeadersAndFooters(doc: jsPDF, patients: CampPatient[], pageOwner: number[]) {
  const total = doc.getNumberOfPages();
  const counts = new Map<number, number>();
  pageOwner.forEach((o) => counts.set(o, (counts.get(o) || 0) + 1));
  const seen = new Map<number, number>();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    const owner = pageOwner[i - 1] ?? 0;
    const n = (seen.get(owner) || 0) + 1;
    seen.set(owner, n);
    drawHeader(doc, patients[owner], n, counts.get(owner) || 1);
    drawFooter(doc, n === (counts.get(owner) || 1));
  }
}

function newDoc(): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({ creator: "XzeCure", title: "XzeCure Consultation Paper" });
  return doc;
}

/** One patient's consultation paper. */
export function buildCampPatientPdf(p: CampPatient): jsPDF {
  const doc = newDoc();
  renderCampPatient(doc, p);
  const owner = Array.from({ length: doc.getNumberOfPages() }, () => 0);
  stampHeadersAndFooters(doc, [p], owner);
  return doc;
}

/** All patients, one after another, each starting on a fresh page. */
export function buildCampCombinedPdf(patients: CampPatient[]): jsPDF {
  const doc = newDoc();
  const owner: number[] = [];
  patients.forEach((p, i) => {
    if (i > 0) doc.addPage();
    const before = doc.getNumberOfPages();
    renderCampPatient(doc, p);
    const after = doc.getNumberOfPages();
    for (let k = before; k <= after; k++) owner.push(i);
  });
  if (!patients.length) return doc;
  stampHeadersAndFooters(doc, patients, owner);
  return doc;
}

function safeFilePart(s: string): string {
  return (s || "")
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 50);
}

/** e.g. 001_Ramesh_Patel_2026-12-21.pdf */
export function campPatientFilename(p: CampPatient, index: number, fallbackDate = ""): string {
  const num = String(index + 1).padStart(3, "0");
  const name = safeFilePart(p.name) || "Patient";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate) ? fallbackDate : "undated";
  return num + "_" + name + "_" + date + ".pdf";
}

export async function buildCampZip(patients: CampPatient[], fallbackDate = ""): Promise<Blob> {
  const zip = new JSZip();
  const used = new Set<string>();
  patients.forEach((p, i) => {
    let name = campPatientFilename(p, i, fallbackDate);
    let n = 2;
    while (used.has(name)) name = name.replace(/\.pdf$/, "_" + n++ + ".pdf");
    used.add(name);
    zip.file(name, buildCampPatientPdf(p).output("arraybuffer"));
  });
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function downloadCampPatientPdf(p: CampPatient, index: number, fallbackDate = ""): void {
  buildCampPatientPdf(p).save(campPatientFilename(p, index, fallbackDate));
}

export async function downloadCampZip(patients: CampPatient[], date: string): Promise<void> {
  triggerDownload(await buildCampZip(patients, date), "XzeCure_Camp_PDFs_" + date + ".zip");
}

export function downloadCampCombinedPdf(patients: CampPatient[], date: string): void {
  buildCampCombinedPdf(patients).save("XzeCure_Camp_Combined_" + date + ".pdf");
}
