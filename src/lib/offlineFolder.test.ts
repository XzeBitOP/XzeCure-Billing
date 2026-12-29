import { describe, expect, it } from 'vitest';
import { buildArchivePath, sanitizeFilePart, writeToFolder, type DirHandle } from './offlineFolder';
import { paginate } from './archivePdf';
import { buildCaptureUrl, importSecret, newSecret, open, parseCaptureHash, seal } from './captureLink';

describe('offline archive paths', () => {
  it('builds year/month/file', () => {
    expect(buildArchivePath({ date: '2026-12-29', patientName: 'Asha Patel', id: 'RX12345' })).toEqual({ dirs: ['2026', '12-Dec'], file: '2026-12-29_Asha-Patel_RX12345.pdf' });
  });
  it('sanitizes names', () => {
    expect(sanitizeFilePart('..\\../a:b*c?', 'Patient')).toBe('a-b-c');
    expect(sanitizeFilePart('  ', 'Patient')).toBe('Patient');
    expect(sanitizeFilePart('CON', 'Patient')).toBe('CON-Patient');
    expect(sanitizeFilePart('राहुल', 'Patient')).toBe('राहुल');
    expect(buildArchivePath({ date: '', patientName: '', id: 'RX1' }).file).toMatch(/^\d{4}-\d{2}-\d{2}_Patient_RX1\.pdf$/);
  });
  it('creates subfolders and writes the file', async () => {
    const written: string[] = [];
    const dir = (p: string): DirHandle => ({ name: p,
      getDirectoryHandle: async (n, o) => { expect(o.create).toBe(true); return dir(p + '/' + n); },
      getFileHandle: async (n) => ({ createWritable: async () => ({ write: async () => { written.push(p + '/' + n); }, close: async () => undefined }) }) });
    await writeToFolder(dir('R'), buildArchivePath({ date: '2026-01-05', patientName: 'B', id: 'RX9' }), new Blob(['x']));
    expect(written).toEqual(['R/2026/01-Jan/2026-01-05_B_RX9.pdf']);
  });
  it('paginates without cutting blocks', () => {
    expect(paginate(1000, [])).toHaveLength(1);
    expect(paginate(1500, [{ top: 900, bottom: 1200 }])).toEqual([{ top: 0, bottom: 900 }, { top: 900, bottom: 1500 }]);
  });
});

describe('capture link', () => {
  it('round-trips the link and rejects tampering', async () => {
    const token = 'a'.repeat(32) + '.1800000000.' + 'b'.repeat(22), key = newSecret();
    const url = new URL(buildCaptureUrl('https://x.test', token, key));
    expect(url.pathname + url.search).toBe('/capture');
    expect(parseCaptureHash(url.hash)).toEqual({ token, key });
    expect(parseCaptureHash('#nope')).toBeNull();
    const k = await importSecret(key);
    const sealed = await seal(k, new Uint8Array([1, 2, 3]), 'a:0');
    expect([...await open(k, sealed, 'a:0')]).toEqual([1, 2, 3]);
    await expect(open(k, sealed, 'a:1')).rejects.toThrow();
  });
});
