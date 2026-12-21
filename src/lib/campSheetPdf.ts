import { jsPDF } from "jspdf";

/**
 * Printable 1-page A4 "XzeCure Medical Camp Intake Sheet".
 * Black-and-white, ink-friendly, with generous boxes for handwriting.
 * All coordinates are in millimetres.
 */

const PAGE_W = 210;
const PAGE_H = 297;
const M = 12; // side margin

function sectionTitle(doc: jsPDF, title: string, y: number): number {
  doc.setFillColor(235, 235, 235);
  doc.rect(M, y, PAGE_W - 2 * M, 7, "F");
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(M, y, PAGE_W - 2 * M, 7);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  doc.text(title.toUpperCase(), M + 2.5, y + 4.9);
  return y + 7;
}

function label(doc: jsPDF, text: string, x: number, y: number, size = 9.5) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(size);
  doc.setTextColor(0, 0, 0);
  doc.text(text, x, y);
}

export type CampSheetOptions = {
  /** First token number (default 1). */
  startToken?: number;
  /** Number of pre-numbered sheets / pages (default 1; the /camp batch control uses 100). */
  count?: number;
};

/** 1 -> "001", 100 -> "100", 1000 -> "1000". */
export function formatToken(n: number): string {
  const v = Math.max(0, Math.floor(n));
  return String(v).padStart(v >= 1000 ? 4 : 3, "0");
}

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function drawSheetPage(doc: jsPDF, token: string): void {
  const right = PAGE_W - M;
  const innerW = PAGE_W - 2 * M;

  doc.setProperties({ title: "XzeCure Medical Camp Intake Sheet", subject: "Printable camp intake sheet", creator: "XzeCure" });

  // Outer border
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.6);
  doc.rect(7, 7, PAGE_W - 14, PAGE_H - 14);

  // Top bar
  let y = 12;
  doc.setFillColor(0, 0, 0);
  doc.rect(M, y, innerW, 11, "F");
  doc.setTextColor(255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("XZECURE  -  MEDICAL CAMP SHEET", M + 4, y + 7.4);
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text("Doctor Home Visit & Emergency Services", right - 4, y + 7.2, { align: "right" });
  doc.setTextColor(0, 0, 0);

  // Date + token row
  y = 28;
  doc.setLineWidth(0.3);
  label(doc, "Date:", M, y + 5, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  const dateSlots: Array<[number, number]> = [
    [M + 16, 14],
    [M + 36, 14],
    [M + 56, 18],
  ];
  doc.line(dateSlots[0][0], y + 6, dateSlots[0][0] + dateSlots[0][1], y + 6);
  doc.text("/", M + 32, y + 5);
  doc.line(dateSlots[1][0], y + 6, dateSlots[1][0] + dateSlots[1][1], y + 6);
  doc.text("/  20", M + 51.5, y + 5);
  doc.line(M + 62, y + 6, M + 76, y + 6);

  label(doc, "Camp / Token #:", M + 100, y + 5, 11);
  doc.line(M + 134, y + 6, right, y + 6);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(token, M + 134 + (right - (M + 134)) / 2, y + 4.8, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);

  // Patient details
  y = 36;
  y = sectionTitle(doc, "Patient Details", y);
  const pdTop = y;
  const pdH = 22;
  doc.rect(M, pdTop, innerW, pdH);
  // Row 1: Full name
  label(doc, "Full Name:", M + 3, pdTop + 9.5);
  doc.line(M + 25, pdTop + 10.5, right - 3, pdTop + 10.5);
  // Row 2: Age, Sex, Phone
  const r2 = pdTop + 21;
  label(doc, "Age:", M + 3, r2);
  doc.line(M + 13, r2 + 1, M + 38, r2 + 1);
  label(doc, "Sex (M / F / O):", M + 46, r2);
  doc.rect(M + 75, r2 - 5.5, 12, 7.5);
  label(doc, "Phone (optional):", M + 96, r2);
  doc.line(M + 128, r2 + 1, right - 3, r2 + 1);
  y = pdTop + pdH + 3;

  // Vitals grid, 2 rows x 4
  y = sectionTitle(doc, "Vitals & Measurements", y);
  const vitals: Array<[string, string]> = [
    ["BP", "mmHg"],
    ["Pulse", "/min"],
    ["SpO2", "%"],
    ["Temp", "°F"],
    ["Sugar", "RBS / FBS  mg/dL"],
    ["Height", "cm"],
    ["Weight", "kg"],
    ["BMI", "kg/m²"],
  ];
  const cellW = innerW / 4;
  const cellH = 14.5;
  for (let i = 0; i < 8; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = M + col * cellW;
    const cy = y + row * cellH;
    doc.setLineWidth(0.3);
    doc.rect(x, cy, cellW, cellH);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(vitals[i][0], x + 2.5, cy + 5.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(70, 70, 70);
    doc.text(vitals[i][1], x + cellW - 2.5, cy + 5.5, { align: "right" });
    doc.setTextColor(0, 0, 0);
  }
  y = y + 2 * cellH + 3;

  // Presenting complaints: 4 ruled lines
  y = sectionTitle(doc, "Presenting Complaints", y);
  const lineGap = 8;
  const complaintsLines = 3;
  const cH = complaintsLines * lineGap + 2;
  doc.rect(M, y, innerW, cH);
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.2);
  for (let i = 1; i <= complaintsLines; i++) doc.line(M + 3, y + i * lineGap, right - 3, y + i * lineGap);
  doc.setDrawColor(0, 0, 0);
  y = y + cH + 3;

  // Comorbidities
  y = sectionTitle(doc, "Comorbidities", y);
  const coH = 19;
  doc.setLineWidth(0.3);
  doc.rect(M, y, innerW, coH);
  const boxes = ["Diabetes (DM)", "Hypertension (HTN)", "Thyroid", "Asthma / COPD", "Heart / IHD", "None"];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  let bx = M + 3;
  boxes.forEach((b) => {
    doc.setLineWidth(0.35);
    doc.rect(bx, y + 4, 4.5, 4.5);
    doc.text(b, bx + 6.2, y + 7.6);
    bx += 6.2 + doc.getTextWidth(b) + 8;
  });
  label(doc, "Other:", M + 3, y + 17);
  doc.setLineWidth(0.25);
  doc.line(M + 16, y + 18, right - 3, y + 18);
  y = y + coH + 3;

  // Medications table: header + 5 rows
  y = sectionTitle(doc, "Advised Medications (Rx)", y);
  const cols: Array<[string, number]> = [
    ["#", 9],
    ["Medicine Name", 87],
    ["Dose", 28],
    ["Timing (1-0-1)", 34],
    ["Duration", innerW - 9 - 87 - 28 - 34],
  ];
  const headH = 8;
  const rowH = 8.5;
  doc.setLineWidth(0.3);
  doc.setFillColor(245, 245, 245);
  doc.rect(M, y, innerW, headH, "FD");
  let x = M;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  cols.forEach(([t, w], i) => {
    if (i > 0) doc.line(x, y, x, y + headH + 5 * rowH);
    doc.text(t, x + w / 2, y + 5.4, { align: "center" });
    x += w;
  });
  doc.rect(M, y, innerW, headH + 5 * rowH);
  for (let r = 0; r < 5; r++) {
    const ry = y + headH + r * rowH;
    if (r > 0) doc.line(M, ry, right, ry);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(90, 90, 90);
    doc.text(String(r + 1), M + 4.5, ry + 5.8, { align: "center" });
    doc.setTextColor(0, 0, 0);
  }
  y = y + headH + 5 * rowH + 3;

  // Advice / follow-up: 3 ruled lines
  y = sectionTitle(doc, "Advice / Follow-up", y);
  const aLines = 3;
  const aGap = 7.5;
  const aH = aLines * aGap + 2;
  doc.rect(M, y, innerW, aH);
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.2);
  for (let i = 1; i <= aLines; i++) doc.line(M + 3, y + i * aGap, right - 3, y + i * aGap);
  doc.setDrawColor(0, 0, 0);

  // Footer: website bottom-left; blank space for manual pen signature + stamp, line, name, label bottom-right.
  const sigRight = right - 4;
  const sigLeft = sigRight - 58;
  const sigMid = (sigLeft + sigRight) / 2;
  const lineY = PAGE_H - 17;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("www.xzecure.com", M + 2, lineY + 4.6);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(sigLeft, lineY, sigRight, lineY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text("Dr. Kenil Shah", sigMid, lineY + 4.6, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Signature", sigMid, lineY + 8.4, { align: "center" });
}

/** Build pre-numbered camp sheets, one A4 page per sheet. */
export function buildCampSheetPdf(options: CampSheetOptions = {}): jsPDF {
  const startToken = clampInt(options.startToken, 1, 1, 99999);
  const count = clampInt(options.count, 1, 1, 300);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({ title: "XzeCure Medical Camp Intake Sheet", subject: "Printable camp intake sheet", creator: "XzeCure" });
  for (let i = 0; i < count; i++) {
    if (i > 0) doc.addPage();
    drawSheetPage(doc, formatToken(startToken + i));
  }
  return doc;
}

export const CAMP_SHEET_FILENAME = "XzeCure_Camp_Intake_Sheet.pdf";

export function campSheetPdfBytes(options: CampSheetOptions = {}): Uint8Array {
  return new Uint8Array(buildCampSheetPdf(options).output("arraybuffer"));
}

/** e.g. XzeCure_Camp_Sheets_001-100.pdf, or XzeCure_Camp_Sheet_007.pdf for a single sheet. */
export function campSheetFilename(options: CampSheetOptions = {}): string {
  const start = clampInt(options.startToken, 1, 1, 99999);
  const count = clampInt(options.count, 1, 1, 300);
  if (count === 1) return "XzeCure_Camp_Sheet_" + formatToken(start) + ".pdf";
  return "XzeCure_Camp_Sheets_" + formatToken(start) + "-" + formatToken(start + count - 1) + ".pdf";
}

export function downloadCampSheetPdf(options: CampSheetOptions = {}): void {
  buildCampSheetPdf(options).save(campSheetFilename(options));
}
