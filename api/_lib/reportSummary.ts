/**
 * Pure helpers for POST /api/report-summary (Patient Reports on staff.xzecure.com/dr):
 * input validation, prompt building, JSON parsing and result normalization.
 *
 * The browser scrubs patient identifiers before sending; as defence in depth the text is scrubbed
 * again here before it goes to any AI provider.
 */

export const MAX_TEXT_CHARS = 48_000;
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BASE64_CHARS = 1_400_000;

export type ReportImage = { base64: string; mimeType: string };

export type ReportSummaryInput = {
  fileName: string;
  pageCount: number;
  text: string;
  images: ReportImage[];
  patientAge: string;
  patientSex: string;
  chiefComplaints: string;
};

export type ReportSummaryResult = {
  reportTitle: string;
  importantFindings: string[];
  summaryText: string;
  isLargeReport: boolean;
  normalNote?: string;
};

const REDACTED = '[REDACTED]';

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '';
}

function multiline(value: unknown, max: number): string {
  return typeof value === 'string'
    ? value.replace(/\u0000/g, '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim().slice(0, max)
    : '';
}

/** Server-side identifier scrub (defence in depth; the browser already scrubs). */
export function scrubIdentifiers(text: string): string {
  let t = text;
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, REDACTED);
  t = t.replace(/(^|[^\d.\/-])(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![\d.\/-])/g, (_m, pre: string) => pre + REDACTED);
  const labels =
    "(?:patient(?:'s)?\\s*name|pt\\.?\\s*name|name\\s*of\\s*(?:the\\s*)?patient|mobile(?:\\s*(?:no|number))?|phone(?:\\s*(?:no|number))?|contact\\s*(?:no|number)|e-?mail(?:\\s*id)?|address|dob|d\\.o\\.b\\.?|date\\s*of\\s*birth|uhid|mrn|patient\\s*id|aadhaa?r(?:\\s*no)?)";
  const re = new RegExp('(^|[|\\n]\\s*|\\s{2,})(' + labels + ')\\s*[:\\-–]\\s*([^|\\n]*)', 'gi');
  t = t.replace(re, (_m, pre: string, label: string, value: string) => {
    // Keep an age/sex that follows on the same line.
    const keep = /(\s{2,}|\s)((?:age|sex|gender)\s*[:\-].*)$/i.exec(value);
    const tail = keep ? keep[0] : '';
    const v = keep ? value.slice(0, keep.index) : value;
    return pre + label + ': ' + (v.trim() && v.trim() !== REDACTED ? REDACTED : v.trim()) + tail;
  });
  return t;
}

export function sanitizeReportInput(raw: unknown): ReportSummaryInput | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'No report data received.' };
  const r = raw as Record<string, unknown>;
  const text = scrubIdentifiers(multiline(r.text, MAX_TEXT_CHARS));
  const images: ReportImage[] = [];
  if (Array.isArray(r.images)) {
    for (const im of r.images.slice(0, MAX_IMAGES)) {
      if (!im || typeof im !== 'object') continue;
      const o = im as Record<string, unknown>;
      let b64 = typeof o.base64 === 'string' ? o.base64.trim() : '';
      let mime = typeof o.mimeType === 'string' ? o.mimeType.toLowerCase().trim() : '';
      const dataUrl = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([\s\S]+)$/i.exec(b64);
      if (dataUrl) {
        mime = dataUrl[1].toLowerCase();
        b64 = dataUrl[2];
      }
      b64 = b64.replace(/\s+/g, '');
      if (mime === 'image/jpg') mime = 'image/jpeg';
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) continue;
      if (!b64 || b64.length > MAX_IMAGE_BASE64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
      images.push({ base64: b64, mimeType: mime });
    }
  }
  if (text.replace(/\s+/g, '').length < 20 && !images.length) return { error: 'This report has no readable text or pages to analyse.' };
  const pageCountRaw = Number(r.pageCount);
  const pageCount = Number.isFinite(pageCountRaw) ? Math.max(0, Math.min(5000, Math.round(pageCountRaw))) : 0;
  return {
    fileName: scrubIdentifiers(str(r.fileName, 160)).replace(/\.pdf$/i, '') || 'Report',
    pageCount,
    text: text.replace(/\s+/g, '').length >= 20 ? text : '',
    images: text.replace(/\s+/g, '').length >= 20 ? [] : images,
    patientAge: str(r.patientAge, 20),
    patientSex: str(r.patientSex, 20),
    chiefComplaints: multiline(r.chiefComplaints, 800),
  };
}

export const REPORT_SYSTEM_PROMPT = `You are a senior critical care and internal medicine consultant reviewing a patient's investigation report (laboratory panel, imaging, ECG, echo, hospital discharge summary, etc.) for a doctor doing home visits in India.

Your job: read the attached report and report ONLY the clinically important, abnormal, borderline-significant or directly actionable findings.

Rules:
- Include abnormal labs with their exact value and unit, plus the flag or direction, e.g. "HbA1c: 8.4% (High)", "Serum Creatinine: 1.9 mg/dL (Elevated)", "Hb: 9.2 g/dL (Low)". Mark borderline values as "(Borderline)".
- Include key positive or significant imaging / ECG / Echo / discharge-summary impressions and conclusions, briefly.
- Include the report date if it is present.
- OMIT routine normal parameters. Do NOT list normal CBC, LFT, KFT rows. Do not invent values that are not in the report.
- If most parameters are normal, you may add one short closing note such as "Other tested parameters within normal limits".
- The report text has had patient identifiers removed ([REDACTED]); never try to guess or add names, phone numbers or addresses.
- The doctor reviews and edits everything; be precise and concise.
- If the pages are unreadable, say so in summaryText.

Reply with ONE valid JSON object only, no markdown, in exactly this shape:
{
  "reportTitle": "short title, e.g. Comprehensive Metabolic & HbA1c Panel (14 Dec 2026)",
  "importantFindings": ["crisp bullet strings of ONLY important/abnormal findings"],
  "summaryText": "clean 2-5 line clinical summary for the consultation record",
  "isLargeReport": true or false,
  "normalNote": "optional brief note, e.g. CBC and LFTs otherwise unremarkable"
}`;

type Message = { role: 'system' | 'user'; content: unknown };

export function buildReportMessages(input: ReportSummaryInput): Message[] {
  const ctx: string[] = [];
  ctx.push('Report file: ' + input.fileName);
  if (input.pageCount) ctx.push('Pages in PDF: ' + input.pageCount);
  if (input.patientAge) ctx.push('Patient age: ' + input.patientAge);
  if (input.patientSex) ctx.push('Patient sex: ' + input.patientSex);
  if (input.chiefComplaints) ctx.push('Presenting complaints (for context): ' + input.chiefComplaints);
  if (input.text) {
    ctx.push('\nReport text (identifiers removed):\n"""\n' + input.text + '\n"""');
    return [
      { role: 'system', content: REPORT_SYSTEM_PROMPT },
      { role: 'user', content: ctx.join('\n') },
    ];
  }
  ctx.push('\nThis is a scanned report. The page images follow' + (input.pageCount > MAX_IMAGES ? ' (first ' + MAX_IMAGES + ' of ' + input.pageCount + ' pages)' : '') + '.');
  return [
    { role: 'system', content: REPORT_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: ctx.join('\n') },
        ...input.images.map((im) => ({ type: 'image_url', image_url: { url: 'data:' + im.mimeType + ';base64,' + im.base64 } })),
      ],
    },
  ];
}

export function extractJsonObject(text: string | null | undefined): unknown {
  if (!text) return null;
  let t = text.trim();
  const fence = new RegExp(String.fromCharCode(96, 96, 96) + '(?:json|JSON)?\\s*([\\s\\S]*?)' + String.fromCharCode(96, 96, 96)).exec(t);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function cleanLine(value: unknown, max: number): string {
  if (typeof value === 'number') value = String(value);
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s+/, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Turn the model's JSON into a clean result, or null when nothing usable came back. */
export function normalizeReportSummary(raw: unknown, input: Pick<ReportSummaryInput, 'fileName' | 'pageCount' | 'images'>): ReportSummaryResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const findingsRaw = Array.isArray(o.importantFindings)
    ? o.importantFindings
    : Array.isArray(o.findings)
      ? o.findings
      : typeof o.importantFindings === 'string'
        ? o.importantFindings.split(/\n+/)
        : [];
  const seen = new Set<string>();
  const importantFindings: string[] = [];
  for (const f of findingsRaw) {
    const line = cleanLine(typeof f === 'object' && f ? ((f as Record<string, unknown>).finding ?? (f as Record<string, unknown>).text ?? '') : f, 240);
    if (!line) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    importantFindings.push(line);
    if (importantFindings.length >= 25) break;
  }
  let summaryText = multiline(o.summaryText ?? o.summary, 2000);
  if (!summaryText && importantFindings.length) summaryText = importantFindings.join('\n');
  const normalNote = cleanLine(o.normalNote, 240);
  if (!summaryText && !normalNote) return null;
  if (!summaryText && normalNote) summaryText = normalNote;
  const title = cleanLine(o.reportTitle ?? o.title, 160) || input.fileName || 'Report';
  const large = typeof o.isLargeReport === 'boolean' ? o.isLargeReport : input.pageCount > 3;
  const result: ReportSummaryResult = {
    reportTitle: title,
    importantFindings,
    summaryText: summaryText.slice(0, 2000),
    isLargeReport: large || input.pageCount > 6,
  };
  if (normalNote) result.normalNote = normalNote;
  return result;
}
