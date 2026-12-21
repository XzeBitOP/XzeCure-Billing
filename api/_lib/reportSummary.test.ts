import { describe, expect, it } from 'vitest';
import {
  buildReportMessages,
  extractJsonObject,
  normalizeReportSummary,
  sanitizeReportInput,
  scrubIdentifiers,
} from './reportSummary';
import { handleReportSummary, openRouterChain, runReportSummary } from '../report-summary';

const input = { fileName: 'Lab report', pageCount: 12, images: [] as Array<{ base64: string; mimeType: string }> };

describe('report summary: input', () => {
  it('scrubs identifiers again on the server', () => {
    const s = scrubIdentifiers('Patient Name: Ramesh Patel   Age: 54\nMobile: 9876543210\nHbA1c 8.4 % High');
    expect(s).not.toContain('Ramesh');
    expect(s).not.toContain('9876543210');
    expect(s).toContain('HbA1c 8.4 % High');
    expect(s).toContain('Age: 54');
  });

  it('rejects empty reports and accepts text or scanned images', () => {
    expect('error' in sanitizeReportInput({})).toBe(true);
    expect('error' in sanitizeReportInput({ text: 'short' })).toBe(true);
    const ok = sanitizeReportInput({ fileName: 'x.pdf', pageCount: 2, text: 'HbA1c 8.4 % High, Creatinine 1.9 mg/dL elevated' });
    expect('error' in ok).toBe(false);
    const img = sanitizeReportInput({ images: [{ base64: 'data:image/jpeg;base64,' + 'A'.repeat(100), mimeType: 'image/jpeg' }] });
    expect('error' in img).toBe(false);
    if (!('error' in img)) expect(img.images[0].base64).toBe('A'.repeat(100));
  });

  it('uses images only when there is no text', () => {
    const r = sanitizeReportInput({
      text: 'HbA1c 8.4 % High and creatinine 1.9',
      images: Array.from({ length: 6 }, () => ({ base64: 'AAAA', mimeType: 'image/jpeg' })),
    });
    if ('error' in r) throw new Error('unexpected');
    expect(r.images).toHaveLength(0);
  });
});

describe('report summary: normalization', () => {
  it('normalizes a well-formed reply', () => {
    const r = normalizeReportSummary(
      {
        reportTitle: 'Comprehensive Metabolic & HbA1c Panel (14 Dec 2026)',
        importantFindings: ['- HbA1c: 8.4% (High)', 'Serum Creatinine: 1.9 mg/dL (Elevated)', 'HbA1c: 8.4% (High)'],
        summaryText: 'HbA1c 8.4% (High). Creatinine 1.9 mg/dL (Elevated).',
        isLargeReport: true,
        normalNote: 'CBC otherwise unremarkable',
      },
      input,
    );
    expect(r).not.toBeNull();
    expect(r!.importantFindings).toEqual(['HbA1c: 8.4% (High)', 'Serum Creatinine: 1.9 mg/dL (Elevated)']);
    expect(r!.isLargeReport).toBe(true);
    expect(r!.normalNote).toBe('CBC otherwise unremarkable');
  });

  it('builds summaryText from findings when missing and falls back to the file name for the title', () => {
    const r = normalizeReportSummary({ importantFindings: ['Hb: 9.2 g/dL (Low)'] }, { ...input, pageCount: 1 });
    expect(r!.summaryText).toBe('Hb: 9.2 g/dL (Low)');
    expect(r!.reportTitle).toBe('Lab report');
    expect(r!.isLargeReport).toBe(false);
  });

  it('accepts an all-normal report that only has a note', () => {
    const r = normalizeReportSummary({ normalNote: 'All tested parameters within normal limits' }, input);
    expect(r!.summaryText).toBe('All tested parameters within normal limits');
  });

  it('rejects unusable replies', () => {
    expect(normalizeReportSummary(null, input)).toBeNull();
    expect(normalizeReportSummary([1], input)).toBeNull();
    expect(normalizeReportSummary({ reportTitle: 'x' }, input)).toBeNull();
  });

  it('parses JSON in code fences', () => {
    const f = String.fromCharCode(96, 96, 96);
    expect(extractJsonObject(f + 'json\n{"summaryText":"ok"}\n' + f)).toEqual({ summaryText: 'ok' });
    expect(extractJsonObject('Result: {"summaryText":"ok"} thanks')).toEqual({ summaryText: 'ok' });
    expect(extractJsonObject('nope')).toBeNull();
  });
});

describe('report summary: model chain and fallback', () => {
  it('includes Nemotron only for text-only reports', () => {
    expect(openRouterChain(false).some((m) => /nemotron/.test(m))).toBe(true);
    expect(openRouterChain(true).some((m) => /nemotron/.test(m))).toBe(false);
    expect(openRouterChain(false).at(-1)).toBe('nvidia/nemotron-3.5-super-vl:free');
  });

  it('builds multimodal messages for scanned reports', () => {
    const msgs = buildReportMessages({
      fileName: 'scan', pageCount: 6, text: '', images: [{ base64: 'AAAA', mimeType: 'image/jpeg' }],
      patientAge: '54', patientSex: 'Male', chiefComplaints: '',
    });
    const content = msgs[1].content as Array<Record<string, unknown>>;
    expect(content.some((p) => p.type === 'image_url')).toBe(true);
  });

  const base = { fileName: 'Lab', pageCount: 2, text: 'HbA1c 8.4 % High', images: [], patientAge: '', patientSex: '', chiefComplaints: '' };

  it('falls through Google models to OpenRouter when replies are unusable', async () => {
    const googleTried: string[] = [];
    const orTried: string[] = [];
    const out = await runReportSummary(
      { google: 'g', openrouter: 'o' },
      base,
      new AbortController().signal,
      {
        google: async (_k, model) => {
          googleTried.push(model);
          return { text: 'garbage', status: 200 };
        },
        openrouter: async (_k, model) => {
          orTried.push(model);
          return model.startsWith('google/gemma-4-26b')
            ? { text: JSON.stringify({ summaryText: 'HbA1c 8.4% (High)', importantFindings: ['HbA1c: 8.4% (High)'] }), status: 200 }
            : { text: null, status: 429 };
        },
      },
    );
    expect(googleTried).toEqual(['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemma-4-31b-it', 'gemma-4-26b-a4b-it']);
    expect(orTried).toEqual(['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free']);
    expect(out.ok).toBe(true);
  });

  it('never sends scanned image requests to Nemotron', async () => {
    const orTried: string[] = [];
    const out = await runReportSummary(
      { google: '', openrouter: 'o' },
      { ...base, text: '', images: [{ base64: 'AAAA', mimeType: 'image/jpeg' }] },
      new AbortController().signal,
      { openrouter: async (_k, model) => { orTried.push(model); return { text: null, status: 500 }; } },
    );
    expect(orTried.some((m) => /nemotron/.test(m))).toBe(false);
    expect(out.ok).toBe(false);
  });
});

describe('report summary: auth', () => {
  it('returns 401 without the staff session cookie', async () => {
    const res = await handleReportSummary(new Request('https://staff.xzecure.com/api/report-summary', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(401);
  });
  it('returns 405 for GET', async () => {
    const res = await handleReportSummary(new Request('https://staff.xzecure.com/api/report-summary', { method: 'GET' }));
    expect(res.status).toBe(405);
  });
});
