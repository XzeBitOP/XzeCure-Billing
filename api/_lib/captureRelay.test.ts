import { describe, expect, it } from 'vitest';
import { checkCaptureToken, createRelay, generateCaptureToken, memoryKV } from './captureRelay';
import { MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_SESSION_ITEMS, MAX_VIDEO_BYTES, SESSION_TTL_MS, normalizeMime, validateCaptureFile } from './captureRules';

const KEY = 'test-key';
const item = (n: number) => ({ id: 'item0000' + n, kind: 'clinical', mime: 'image/jpeg', size: 1000, meta: 'sealed' });

function setup() {
  let t = 1_800_000_000_000;
  const kv = memoryKV(() => t);
  const relay = createRelay({ kv, tokenKey: KEY, now: () => t, sleep: async (ms) => { t += ms; },
    isStaff: (r) => r.headers.get('x-staff') === '1', sameOrigin: (r) => r.headers.get('x-origin') !== 'bad' });
  const call = async (a: string, token = '', body: unknown = {}, staff = false, headers: Record<string, string> = {}) => {
    const res = await relay(new Request('https://x.test/api/capture?a=' + a, { method: 'POST', body: JSON.stringify(body), headers: { 'x-capture-token': token, ...(staff ? { 'x-staff': '1' } : {}), ...headers } }));
    return { status: res.status, body: await res.json() };
  };
  return { kv, call, tick: (ms: number) => { t += ms; }, staff: (a: string, tok: string, b: unknown = {}) => call(a, tok, b, true) };
}

describe('capture tokens', () => {
  it('are unique, carry 192 random bits and validate', () => {
    const now = Date.now();
    const a = generateCaptureToken(KEY, now), b = generateCaptureToken(KEY, now);
    expect(a.token).not.toBe(b.token);
    expect(Buffer.from(a.token.split('.')[0], 'base64url').length).toBeGreaterThanOrEqual(16);
    expect(checkCaptureToken(a.token, KEY, now).ok).toBe(true);
  });
  it('reject tampered, foreign and malformed tokens', () => {
    const { token, expiresAt } = generateCaptureToken(KEY);
    const [r, e, m] = token.split('.');
    expect(checkCaptureToken([r, Number(e) + 600, m].join('.'), KEY)).toEqual({ ok: false, reason: 'invalid' });
    expect(checkCaptureToken(token, 'other').ok).toBe(false);
    for (const bad of ['', '../x', null, 'a.b.c']) expect(checkCaptureToken(bad, KEY).ok).toBe(false);
    expect(checkCaptureToken(token, KEY, expiresAt)).toEqual({ ok: false, reason: 'expired' });
  });
});

describe('capture file rules', () => {
  it('accepts allowed types and limits', () => {
    expect(validateCaptureFile('clinical', 'image/jpeg', MAX_IMAGE_BYTES).ok).toBe(true);
    expect(validateCaptureFile('report', 'image/webp', 10).ok).toBe(true);
    expect(validateCaptureFile('video', 'video/quicktime', MAX_VIDEO_BYTES).ok).toBe(true);
    expect(validateCaptureFile('pdf', 'application/pdf', MAX_PDF_BYTES).ok).toBe(true);
    expect(normalizeMime('', 'clip.MOV')).toBe('video/quicktime');
  });
  it('rejects wrong types, sizes and kinds', () => {
    for (const [k, m, s] of [['clinical', 'image/jpeg', MAX_IMAGE_BYTES + 1], ['pdf', 'application/pdf', MAX_PDF_BYTES + 1], ['video', 'video/mp4', MAX_VIDEO_BYTES + 1],
      ['clinical', 'image/svg+xml', 10], ['clinical', 'image/heic', 10], ['pdf', 'text/html', 10], ['video', 'video/mp4', 0], ['toString', 'image/png', 5], ['pdf', 'application/pdf', '5']])
      expect(validateCaptureFile(k, m, s).ok).toBe(false);
  });
});

describe('capture relay', () => {
  it('needs staff auth for PC actions and same origin for all', async () => {
    const s = setup();
    const { token } = (await s.staff('create', '')).body;
    for (const a of ['create', 'poll', 'get', 'ack', 'close', 'answer']) expect((await s.call(a, token)).status).toBe(401);
    expect((await s.call('join', token, {}, false, { 'x-origin': 'bad' })).status).toBe(403);
  });
  it('relays a file and deletes it on receipt', async () => {
    const s = setup();
    const { token } = (await s.staff('create', '')).body;
    expect((await s.call('join', token)).status).toBe(200);
    const it0 = item(1);
    await s.call('begin', token, it0);
    expect((await s.call('done', token, { id: it0.id })).status).toBe(502);
    await s.call('chunk', token, { id: it0.id, i: 0, d: 'AAAA' });
    expect((await s.call('chunk', token, { id: it0.id, i: 1, d: 'AAAA' })).status).toBe(400);
    await s.call('done', token, { id: it0.id });
    const p = (await s.staff('poll', token)).body;
    expect(p.joined).toBe(true);
    expect(p.items).toHaveLength(1);
    expect((await s.staff('get', token, { id: it0.id, i: 0 })).body.d).toBe('AAAA');
    await s.staff('ack', token, { id: it0.id });
    expect(s.kv.keys().some((k) => k.includes(':d:'))).toBe(false);
    expect((await s.call('status', token, { id: it0.id })).body.received).toBe(true);
    await s.staff('close', token);
    expect(s.kv.keys()).toHaveLength(0);
    expect((await s.call('join', token)).status).toBe(410);
  });
  it('keeps sessions apart and expires them after 30 minutes', async () => {
    const s = setup();
    const a = (await s.staff('create', '')).body.token, b = (await s.staff('create', '')).body.token;
    await s.call('begin', a, item(1));
    await s.call('chunk', a, { id: item(1).id, i: 0, d: 'AAAA' });
    expect((await s.staff('get', b, { id: item(1).id, i: 0 })).status).toBe(404);
    s.tick(SESSION_TTL_MS + 1000);
    expect((await s.call('join', a)).body.expired).toBe(true);
    expect((await s.staff('poll', a)).status).toBe(410);
  });
  it('caps the number of files', async () => {
    const s = setup();
    const { token } = (await s.staff('create', '')).body;
    expect((await s.call('begin', token, { ...item(0), mime: 'text/html' })).status).toBe(415);
    for (let i = 0; i < MAX_SESSION_ITEMS; i++) { if (i % 20 === 19) s.tick(61_000); expect((await s.call('begin', token, item(i))).status).toBe(200); }
    expect((await s.call('begin', token, item(99))).status).toBe(429);
  });
});
