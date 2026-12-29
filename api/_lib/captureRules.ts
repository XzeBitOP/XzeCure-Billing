/** Rules shared by the QR phone capture server, the PC panel and the phone page. */

export const SESSION_TTL_MS = 30 * 60 * 1000;
export const MAX_SESSION_ITEMS = 40;
const MB = 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * MB;
export const MAX_PDF_BYTES = 15 * MB;
export const MAX_VIDEO_BYTES = 60 * MB;
/** Total bytes one session may push through the encrypted fallback relay (protects the free monthly quota). */
export const MAX_RELAY_SESSION_BYTES = 40 * MB;
/** Plain bytes per relay chunk. Base64 keeps each cache entry near 700 KB. */
export const RELAY_CHUNK_BYTES = 512 * 1024;
export const RELAY_OVERHEAD_BYTES = 64;

export type CaptureKind = 'clinical' | 'report' | 'video' | 'pdf';

const TYPES: Record<CaptureKind, string[]> = {
  clinical: ['image/jpeg', 'image/png', 'image/webp'],
  report: ['image/jpeg', 'image/png', 'image/webp'],
  video: ['video/mp4', 'video/quicktime', 'video/webm'],
  pdf: ['application/pdf'],
};

const LIMITS: Record<CaptureKind, number> = {
  clinical: MAX_IMAGE_BYTES,
  report: MAX_IMAGE_BYTES,
  video: MAX_VIDEO_BYTES,
  pdf: MAX_PDF_BYTES,
};

export function isCaptureKind(k: unknown): k is CaptureKind {
  return typeof k === 'string' && Object.prototype.hasOwnProperty.call(TYPES, k);
}

/** Some phones report an empty MIME type; fill it in from the extension. */
export function normalizeMime(mime: string, name = ''): string {
  const m = (mime || '').toLowerCase().split(';')[0].trim();
  if (m && m !== 'application/octet-stream') return m === 'image/jpg' ? 'image/jpeg' : m;
  const ext = name.toLowerCase().split('.').pop() || '';
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf',
  };
  return byExt[ext] || m;
}

export function validateCaptureFile(kind: unknown, mime: unknown, size: unknown): { ok: true } | { ok: false; error: string } {
  if (!isCaptureKind(kind)) return { ok: false, error: 'Unknown file type.' };
  const m = typeof mime === 'string' ? normalizeMime(mime) : '';
  if (!TYPES[kind].includes(m)) {
    if (m === 'image/heic' || m === 'image/heif') return { ok: false, error: 'This HEIC photo could not be converted. Please send a JPEG or PNG.' };
    const want = kind === 'video' ? 'MP4, MOV or WebM videos' : kind === 'pdf' ? 'PDF files' : 'JPEG, PNG or WebP photos';
    return { ok: false, error: 'Only ' + want + ' can be sent here.' };
  }
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return { ok: false, error: 'This file is empty or unreadable.' };
  if (size > LIMITS[kind]) return { ok: false, error: 'This file is too large. The limit is ' + LIMITS[kind] / MB + ' MB.' };
  return { ok: true };
}

export function extensionFor(mime: string): string {
  return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'application/pdf': 'pdf' } as Record<string, string>)[mime] || 'bin';
}
