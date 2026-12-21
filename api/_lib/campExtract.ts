/**
 * Camp Batch Mode: pure helpers for reading a handwritten XzeCure Medical Camp Intake Sheet.
 *
 * Shared by the serverless handler (api/camp-extract.ts) and the unit tests. No network, no secrets.
 */

export type CampSex = 'Male' | 'Female' | 'Other' | '';

export type CampMedication = { name: string; dose: string; frequency: string; duration: string };

export type CampVitals = {
  bp: string;
  pulse: string;
  spo2: string;
  temp: string;
  sugar: string;
  heightCm: string;
  weightKg: string;
  bmi: string;
};

export type CampRecord = {
  name: string;
  age: string;
  sex: CampSex;
  /** YYYY-MM-DD */
  date: string;
  phone: string;
  tokenNo: string;
  vitals: CampVitals;
  complaints: string;
  comorbidities: string;
  medications: CampMedication[];
  advice: string;
  warnings: string[];
};

export type CampInput = { image: string; mimeType: string; defaultDate: string };

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
/** Base64 characters: ~3.3 MB of binary, safely under Vercel's 4.5 MB request limit. */
export const MAX_IMAGE_BASE64_CHARS = 4_200_000;

export function cleanText(value: unknown, max = 2000): string {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return '';
  return value
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, max);
}

function oneLine(value: unknown, max = 200): string {
  return cleanText(value, max).replace(/\n+/g, ' ');
}

/** YYYY-MM-DD and a real calendar date. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Read a handwritten date in Indian order (day first): 21/12/2026, 21-12-26, 21.12.2026,
 * "21 Dec 2026", "21/12/20__" style with the century filled in, or ISO YYYY-MM-DD.
 * Returns '' when unreadable.
 */
export function normalizeSheetDate(value: unknown): string {
  const raw = oneLine(value, 40).toLowerCase();
  if (!raw || /^[_\-./\s]*$/.test(raw)) return '';
  if (isIsoDate(raw)) return raw;
  const isoLoose = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(raw);
  if (isoLoose) {
    const iso = isoLoose[1] + '-' + pad2(Number(isoLoose[2])) + '-' + pad2(Number(isoLoose[3]));
    return isIsoDate(iso) ? iso : '';
  }
  const named = /^(\d{1,2})(?:st|nd|rd|th)?[\s./-]*([a-z]{3,9})\.?[\s,./-]*(\d{2,4})?$/.exec(raw);
  if (named && MONTH_NAMES[named[2].slice(0, 4)] !== undefined || (named && MONTH_NAMES[named[2].slice(0, 3)] !== undefined)) {
    const m = MONTH_NAMES[named![2]] ?? MONTH_NAMES[named![2].slice(0, 3)];
    const y = named![3] ? fullYear(named![3]) : 0;
    if (!y) return '';
    const iso = y + '-' + pad2(m) + '-' + pad2(Number(named![1]));
    return isIsoDate(iso) ? iso : '';
  }
  const numeric = /^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2,4})$/.exec(raw);
  if (numeric) {
    const iso = fullYear(numeric[3]) + '-' + pad2(Number(numeric[2])) + '-' + pad2(Number(numeric[1]));
    return isIsoDate(iso) ? iso : '';
  }
  return '';
}

function fullYear(y: string): number {
  const n = Number(y);
  if (!Number.isFinite(n)) return 0;
  return y.length <= 2 ? 2000 + n : n;
}

/** Validate the upload: { imageBase64, mimeType, defaultDate? }. imageBase64 may be raw or a data URL. */
export function sanitizeCampInput(raw: unknown, todayIso: string): CampInput | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'No image received.' };
  const r = raw as Record<string, unknown>;
  let b64 = typeof r.imageBase64 === 'string' ? r.imageBase64.trim() : '';
  let mime = typeof r.mimeType === 'string' ? r.mimeType.trim().toLowerCase() : '';
  const dataUrl = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(b64);
  if (dataUrl) {
    mime = dataUrl[1].toLowerCase();
    b64 = dataUrl[2];
  }
  b64 = b64.replace(/\s+/g, '');
  if (!b64) return { error: 'No image received.' };
  if (!ALLOWED_MIME.has(mime)) return { error: 'Please upload a JPEG, PNG or WebP photo.' };
  if (b64.length > MAX_IMAGE_BASE64_CHARS) return { error: 'This photo is too large. Please try again with a smaller photo.' };
  if (b64.length < 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return { error: 'Could not read this photo. Please try another image.' };
  const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const defaultDate = isIsoDate(r.defaultDate) ? r.defaultDate : todayIso;
  return { image: 'data:' + normalizedMime + ';base64,' + b64, mimeType: normalizedMime, defaultDate };
}

export const CAMP_SYSTEM_PROMPT = [
  'You are a careful medical scribe for XzeCure (a doctor home-visit service in Ahmedabad, India).',
  'You receive ONE photo of a handwritten "XzeCure Medical Camp Intake Sheet". Transcribe it exactly as written.',
  '',
  'The printed sheet has these sections:',
  '- Top: Date (DD / MM / 20YY) and Camp / Token #',
  '- Patient Details: Full Name, Age, Sex (M / F / O), Phone (optional)',
  '- Vitals & Measurements: BP (mmHg), Pulse (/min), SpO2 (%), Temp (F), Sugar (RBS/FBS mg/dL), Height (cm), Weight (kg), BMI',
  '- Presenting Complaints',
  '- Comorbidities: checkboxes Diabetes (DM), Hypertension (HTN), Thyroid, Asthma / COPD, Heart / IHD, None, and Other',
  '- Advised Medications (Rx) table: Medicine Name, Dose, Timing (1-0-1), Duration',
  '- Advice / Follow-up',
  '',
  'Rules:',
  '- Transcribe, do not interpret. Never invent, complete or "correct" a name, number or medicine that is not written.',
  '- If a field is blank or not on the sheet, return an empty string ("").',
  '- Keep medicine names, doses and timings exactly as written (e.g. "Tab Metformin 500", "1-0-1", "5 days").',
  '- Dates are written day first (Indian format). Return the date as YYYY-MM-DD, or "" if blank or unreadable.',
  '- sex: "Male" for M, "Female" for F, "Other" for O, "" if not marked.',
  '- comorbidities: list the ticked boxes and any "Other" text, separated by commas, e.g. "Diabetes (DM), Hypertension (HTN)". If "None" is ticked, return "None".',
  '- sugar: include RBS or FBS if it is written, e.g. "RBS 186".',
  '- Only list medication rows that have a medicine written.',
  '- warnings: short English notes for anything the doctor should double-check: illegible or doubtful handwriting,',
  '  an unclear medicine name or dose, an unusual or impossible vital value, or a missing key field (name, age).',
  '  If everything is clear, return an empty array.',
  '',
  'Reply with ONE JSON object only, no markdown, in exactly this shape:',
  '{"name":"","age":"","sex":"","date":"","phone":"","tokenNo":"","vitals":{"bp":"","pulse":"","spo2":"","temp":"","sugar":"","heightCm":"","weightKg":"","bmi":""},"complaints":"","comorbidities":"","medications":[{"name":"","dose":"","frequency":"","duration":""}],"advice":"","warnings":[]}',
].join('\n');

export function buildCampMessages(input: CampInput): Array<{ role: 'system' | 'user'; content: unknown }> {
  return [
    { role: 'system', content: CAMP_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Transcribe this handwritten camp intake sheet into the JSON format. If the sheet date is blank, the camp date is ' + input.defaultDate + ', but still return "" for a blank date.' },
        { type: 'image_url', image_url: { url: input.image } },
      ],
    },
  ];
}

/** Pull a JSON object out of model text, tolerating markdown fences and surrounding prose. */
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

export function normalizeSex(value: unknown): CampSex {
  const v = oneLine(value, 20).toLowerCase().replace(/[.\s]/g, '');
  if (!v) return '';
  if (v === 'm' || v.startsWith('male') || v === 'man' || v === 'boy') return 'Male';
  if (v === 'f' || v.startsWith('female') || v === 'woman' || v === 'girl') return 'Female';
  if (v === 'o' || v.startsWith('other') || v.startsWith('trans')) return 'Other';
  return '';
}

/** First number in a string, accepting "72 kg", "1,5" is not accepted (Indian sheets use dots). */
export function parseNumber(value: unknown): number | null {
  const s = oneLine(value, 40);
  const m = /(\d+(?:\.\d+)?)/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** Height in cm. Accepts cm, or metres like "1.65 m", or feet/inches like 5'6". */
export function heightToCm(value: unknown): number | null {
  const s = oneLine(value, 40).toLowerCase();
  if (!s) return null;
  const ft = /^(\d)\s*(?:'|ft|feet|foot)\s*(\d{1,2})?\s*(?:"|in|inch|inches)?$/.exec(s);
  if (ft) {
    const cm = Number(ft[1]) * 30.48 + Number(ft[2] || 0) * 2.54;
    return cm >= 50 && cm <= 250 ? Math.round(cm * 10) / 10 : null;
  }
  const n = parseNumber(s);
  if (n === null) return null;
  if (/\bm\b|meter|metre/.test(s) && n < 3) return n * 100;
  if (n >= 0.5 && n <= 2.5 && /\./.test(s)) return n * 100; // written in metres without a unit
  return n >= 30 && n <= 250 ? n : null;
}

/** BMI = kg / m^2, rounded to 1 decimal. Null when inputs are not plausible. */
export function computeBmi(heightCm: unknown, weightKg: unknown): string | null {
  const h = heightToCm(heightCm);
  const w = parseNumber(weightKg);
  if (h === null || w === null || w < 2 || w > 400) return null;
  const bmi = w / ((h / 100) * (h / 100));
  if (!Number.isFinite(bmi) || bmi < 5 || bmi > 120) return null;
  return (Math.round(bmi * 10) / 10).toFixed(1);
}

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return obj[k];
    const found = Object.keys(obj).find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, '') === k.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (found && obj[found] !== undefined && obj[found] !== null) return obj[found];
  }
  return undefined;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function stringList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => oneLine(x, 200)).filter(Boolean);
  const s = cleanText(v, 1000);
  return s ? s.split(/\n|;\s*/).map((x) => x.trim()).filter(Boolean) : [];
}

function normalizeMedications(v: unknown): CampMedication[] {
  const out: CampMedication[] = [];
  if (Array.isArray(v)) {
    for (const item of v.slice(0, 20)) {
      if (typeof item === 'string') {
        const name = oneLine(item, 200);
        if (name) out.push({ name, dose: '', frequency: '', duration: '' });
        continue;
      }
      const m = asRecord(item);
      const med: CampMedication = {
        name: oneLine(pick(m, ['name', 'medicine', 'medicineName', 'drug']), 200),
        dose: oneLine(pick(m, ['dose', 'dosage', 'strength']), 80),
        frequency: oneLine(pick(m, ['frequency', 'timing', 'freq', 'schedule']), 80),
        duration: oneLine(pick(m, ['duration', 'days']), 80),
      };
      if (med.name || med.dose || med.frequency || med.duration) out.push(med);
    }
  } else if (typeof v === 'string') {
    for (const line of v.split(/\n+/)) {
      const name = oneLine(line, 200);
      if (name) out.push({ name, dose: '', frequency: '', duration: '' });
    }
  }
  return out;
}

function normalizeComorbidities(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => oneLine(x, 100)).filter(Boolean).join(', ');
  return cleanText(v, 500).replace(/\n+/g, ', ');
}

/**
 * Normalize the model's JSON into a safe CampRecord.
 * - missing keys become ""
 * - BMI is calculated from height and weight when blank
 * - blank/unreadable sheet date falls back to defaultDate
 * - warnings from the model are kept, plus automatic flags for missing name / age
 */
export function normalizeCampRecord(raw: unknown, defaultDate: string): CampRecord {
  let obj = asRecord(raw);
  // Some models wrap the object, e.g. {"record": {...}} or {"patient": {...}}.
  if (!('name' in obj) && !('vitals' in obj)) {
    for (const key of ['record', 'patient', 'data', 'result']) {
      if (obj[key] && typeof obj[key] === 'object') {
        obj = asRecord(obj[key]);
        break;
      }
    }
  }
  const v = asRecord(pick(obj, ['vitals', 'vitalSigns']));
  const vitals: CampVitals = {
    bp: oneLine(pick(v, ['bp', 'bloodPressure']) ?? pick(obj, ['bp']), 30),
    pulse: oneLine(pick(v, ['pulse', 'pr', 'heartRate']) ?? pick(obj, ['pulse']), 20),
    spo2: oneLine(pick(v, ['spo2', 'spO2', 'oxygen', 'saturation']) ?? pick(obj, ['spo2']), 20),
    temp: oneLine(pick(v, ['temp', 'temperature']) ?? pick(obj, ['temp']), 20),
    sugar: oneLine(pick(v, ['sugar', 'rbs', 'fbs', 'bloodSugar', 'glucose']) ?? pick(obj, ['sugar']), 40),
    heightCm: oneLine(pick(v, ['heightCm', 'height', 'ht']) ?? pick(obj, ['heightCm', 'height']), 20),
    weightKg: oneLine(pick(v, ['weightKg', 'weight', 'wt']) ?? pick(obj, ['weightKg', 'weight']), 20),
    bmi: oneLine(pick(v, ['bmi']) ?? pick(obj, ['bmi']), 20),
  };

  const warnings = stringList(pick(obj, ['warnings', 'flags', 'notes_for_review']));

  if (!vitals.bmi) {
    const bmi = computeBmi(vitals.heightCm, vitals.weightKg);
    if (bmi) vitals.bmi = bmi;
  }

  const sheetDateRaw = pick(obj, ['date', 'sheetDate', 'visitDate']);
  let date = normalizeSheetDate(sheetDateRaw);
  if (!date) {
    date = isIsoDate(defaultDate) ? defaultDate : '';
    if (oneLine(sheetDateRaw, 40) && !/^[_\-./\s]*$/.test(oneLine(sheetDateRaw, 40))) {
      warnings.push('Date on sheet was unclear ("' + oneLine(sheetDateRaw, 40) + '"); default camp date used.');
    }
  }

  const name = oneLine(pick(obj, ['name', 'fullName', 'patientName']), 120);
  const age = oneLine(pick(obj, ['age']), 20).replace(/\s*(years?|yrs?|y)\.?$/i, '');

  if (!name && !warnings.some((w) => /name/i.test(w))) warnings.push('Patient name is missing or unreadable.');
  if (!age && !warnings.some((w) => /\bage\b/i.test(w))) warnings.push('Age is missing or unreadable.');

  return {
    name,
    age,
    sex: normalizeSex(pick(obj, ['sex', 'gender'])),
    date,
    phone: oneLine(pick(obj, ['phone', 'mobile', 'contact']), 30),
    tokenNo: oneLine(pick(obj, ['tokenNo', 'token', 'tokenNumber', 'campToken']), 30),
    vitals,
    complaints: cleanText(pick(obj, ['complaints', 'presentingComplaints', 'chiefComplaints']), 2000),
    comorbidities: normalizeComorbidities(pick(obj, ['comorbidities', 'coMorbidities', 'pastHistory'])),
    medications: normalizeMedications(pick(obj, ['medications', 'medicines', 'rx', 'advisedMedications'])),
    advice: cleanText(pick(obj, ['advice', 'adviceFollowUp', 'followUp']), 2000),
    warnings: Array.from(new Set(warnings)).slice(0, 12),
  };
}

/** True when the model returned something usable (at least one field filled). */
export function recordHasContent(r: CampRecord): boolean {
  return Boolean(
    r.name || r.age || r.complaints || r.comorbidities || r.advice || r.medications.length ||
    Object.values(r.vitals).some(Boolean),
  );
}
