/**
 * QR phone capture relay. No database: state lives in Vercel Runtime Cache for at most 30 minutes.
 * Files normally travel phone -> PC over an encrypted WebRTC link, and this relay only carries the
 * handshake. When no direct link is possible, files pass through here as AES-GCM ciphertext that only
 * the phone and the PC can open, and are deleted as soon as the PC has them.
 * Nothing in this file is logged.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  MAX_RELAY_SESSION_BYTES, MAX_SESSION_ITEMS, RELAY_CHUNK_BYTES, RELAY_OVERHEAD_BYTES, SESSION_TTL_MS,
  validateCaptureFile, type CaptureKind,
} from './captureRules.js';

export type KV = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
};

export function memoryKV(now: () => number = Date.now): KV & { keys(): string[] } {
  const m = new Map<string, { v: string; exp: number }>();
  return {
    async get(k) { const e = m.get(k); if (!e) return null; if (e.exp <= now()) { m.delete(k); return null; } return JSON.parse(e.v); },
    async set(k, v, ttl) { m.set(k, { v: JSON.stringify(v), exp: now() + ttl * 1000 }); },
    async del(k) { m.delete(k); },
    keys: () => [...m.keys()],
  };
}

// ---------- tokens ----------
// <192-bit random>.<expiry seconds>.<mac>
// The MAC lets malformed or expired tokens be refused cheaply. Authority comes from the session record,
// which only a signed-in staff request can create.
const TOKEN_RE = /^([A-Za-z0-9_-]{32})\.(\d{9,11})\.([A-Za-z0-9_-]{22})$/;
const mac = (key: string, body: string) => createHmac('sha256', key).update('xzc1.' + body).digest('base64url').slice(0, 22);

export function generateCaptureToken(key: string, now = Date.now()): { token: string; expiresAt: number } {
  const exp = Math.floor((now + SESSION_TTL_MS) / 1000);
  const body = randomBytes(24).toString('base64url') + '.' + exp;
  return { token: body + '.' + mac(key, body), expiresAt: exp * 1000 };
}

export type TokenCheck = { ok: true; id: string; expiresAt: number } | { ok: false; reason: 'invalid' | 'expired' };

export function checkCaptureToken(token: string | null | undefined, key: string, now = Date.now()): TokenCheck {
  const m = TOKEN_RE.exec(token || '');
  if (!m) return { ok: false, reason: 'invalid' };
  const want = Buffer.from(mac(key, m[1] + '.' + m[2]));
  if (!timingSafeEqual(want, Buffer.from(m[3]))) return { ok: false, reason: 'invalid' };
  const expiresAt = Number(m[2]) * 1000;
  if (expiresAt <= now) return { ok: false, reason: 'expired' };
  return { ok: true, id: createHash('sha256').update(token!).digest('base64url'), expiresAt };
}

// ---------- state ----------
type Signal = { gen: string; sdp: string };
type RelayItem = { id: string; kind: CaptureKind; mime: string; size: number; chunks: number; meta: string; ready: boolean };
/** Written by the phone. */
type PhoneSide = { exp: number; joined: boolean; offer?: Signal; items: RelayItem[]; bytes: number };
/** Written by the PC. Doubles as the session record. */
type PcSide = { exp: number; closed?: boolean; answer?: Signal };

const chunkCount = (size: number) => Math.ceil(size / RELAY_CHUNK_BYTES);
const MAX_CHUNK_CHARS = Math.ceil((RELAY_CHUNK_BYTES + RELAY_OVERHEAD_BYTES) / 3) * 4;
const ID_RE = /^[A-Za-z0-9_-]{8,32}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const fail = (error: string, status = 400) => json({ ok: false, error }, status);
const gone = () => json({ ok: false, expired: true, error: 'Session expired.' }, 410);

export function createLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; end: number }>();
  return (k: string, now: number, cost = 1) => {
    if (hits.size > 5000) for (const [key, h] of hits) if (h.end <= now) hits.delete(key);
    let h = hits.get(k);
    if (!h || h.end <= now) { h = { n: 0, end: now + windowMs }; hits.set(k, h); }
    h.n += cost;
    return h.n > max;
  };
}

export type RelayDeps = {
  kv: KV;
  tokenKey: string;
  isStaff(req: Request): boolean;
  sameOrigin(req: Request): boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const STAFF_ACTIONS = new Set(['create', 'poll', 'answer', 'get', 'ack', 'close']);
const PHONE_ACTIONS = new Set(['join', 'offer', 'wait', 'status', 'begin', 'chunk', 'done', 'abort']);

export function createRelay(deps: RelayDeps) {
  const { kv } = deps;
  const now = deps.now || Date.now;
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ipLimit = createLimiter(900, 60_000);
  const createLimit = createLimiter(15, 60_000);
  const badLimit = createLimiter(30, 60_000);
  const itemLimit = createLimiter(30, 60_000);

  const get = async <T,>(k: string): Promise<T | null> => {
    const v = await kv.get(k);
    return v && typeof v === 'object' ? (v as T) : null;
  };
  const put = async (k: string, v: unknown, exp: number, maxTtl = Infinity) => {
    const ttl = Math.max(1, Math.min(maxTtl, Math.ceil((exp - now()) / 1000)));
    await kv.set(k, v, ttl);
  };
  const dropChunks = (id: string, it: RelayItem) => Promise.all(Array.from({ length: it.chunks }, (_, i) => kv.del(id + ':d:' + it.id + ':' + i)));

  /** Long poll: wait on the server so new items show up within about a second. */
  async function hold<T>(first: T, read: () => Promise<T | null>, changed: (v: T | null) => boolean, waitMs: number): Promise<T | null> {
    let cur: T | null = first;
    const end = now() + waitMs;
    let misses = 0;
    const step = waitMs > 11000 ? 4000 : 1500;
    while (!changed(cur) && now() + step <= end) {
      await sleep(step);
      const next = await read();
      // 12 s waits mean "a direct link is up, poll gently".
      // The cache reports a timeout as a miss, so one miss is not treated as the end of the session.
      if (next === null && misses++ < 1) continue;
      cur = next;
    }
    return cur;
  }

  const signal = (b: any): Signal | null =>
    typeof b.gen === 'string' && ID_RE.test(b.gen) && typeof b.sdp === 'string' && b.sdp.length > 0 && b.sdp.length <= 16000 ? { gen: b.gen, sdp: b.sdp } : null;
  const sig = (p: PhoneSide) => (p.joined ? '1' : '0') + ':' + (p.offer?.gen || '') + ':' + p.items.filter((i) => i.ready).map((i) => i.id).join(',');

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') return fail('Method not allowed.', 405);
    if (!deps.sameOrigin(req)) return fail('Request not allowed.', 403);
    const action = new URL(req.url).searchParams.get('a') || '';
    const staff = STAFF_ACTIONS.has(action);
    if (!staff && !PHONE_ACTIONS.has(action)) return fail('Unknown action.', 404);
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    if (ipLimit(ip, now())) return fail('Too many requests. Wait a minute and try again.', 429);
    if (staff && !deps.isStaff(req)) return fail('Please sign in again.', 401);
    if (badLimit(ip, now(), 0)) return fail('Too many invalid links. Wait a minute and try again.', 429);

    if (action === 'create') {
      if (createLimit(ip, now())) return fail('Too many new connections. Wait a minute and try again.', 429);
      const { token, expiresAt } = generateCaptureToken(deps.tokenKey, now());
      const c = checkCaptureToken(token, deps.tokenKey, now());
      if (!c.ok) return fail('Could not start.', 500);
      await put(c.id + ':c', { exp: expiresAt } satisfies PcSide, expiresAt);
      await put(c.id + ':p', { exp: expiresAt, joined: false, items: [], bytes: 0 } satisfies PhoneSide, expiresAt);
      if (!(await get(c.id + ':c')) || !(await get(c.id + ':p'))) return fail('Phone connection is unavailable right now. Please try again later.', 503);
      return json({ ok: true, token, expiresAt });
    }

    const t = checkCaptureToken(req.headers.get('x-capture-token'), deps.tokenKey, now());
    if (!t.ok) {
      if (t.reason === 'invalid') badLimit(ip, now());
      return gone();
    }
    const { id, expiresAt: exp } = t;
    const C = id + ':c', P = id + ':p';
    const readTwice = async <T,>(k: string) => (await get<T>(k)) ?? (await get<T>(k));

    const text = await req.text();
    if (text.length > (action === 'chunk' ? MAX_CHUNK_CHARS + 400 : 24000)) return fail('Request too large.', 413);
    let b: any;
    try { b = text ? JSON.parse(text) : {}; } catch { return fail('Invalid request.'); }
    if (!b || typeof b !== 'object') return fail('Invalid request.');
    const waitMs = Math.max(0, Math.min(Number(b.wait) || 0, 12000));

    // ----- data chunks: keyed by the hash of the token, so they are unreachable without it -----
    if (action === 'chunk') {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id) || !Number.isInteger(b.i) || typeof b.d !== 'string' || !b.d || b.d.length > MAX_CHUNK_CHARS) return fail('Invalid chunk.');
      const it = await get<RelayItem>(id + ':m:' + b.id);
      if (!it) return fail('This upload is no longer active.', 409);
      if (b.i < 0 || b.i >= it.chunks) return fail('Invalid chunk.');
      await put(id + ':d:' + it.id + ':' + b.i, { d: b.d }, exp, 600);
      return json({ ok: true });
    }
    if (action === 'get') {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id) || !Number.isInteger(b.i) || b.i < 0) return fail('Invalid chunk.');
      const v = await readTwice<{ d: string }>(id + ':d:' + b.id + ':' + b.i);
      return v ? json({ ok: true, d: v.d }) : fail('This upload expired.', 404);
    }
    if (action === 'ack' || action === 'abort') {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id)) return fail('Invalid item.');
      const it = await readTwice<RelayItem>(id + ':m:' + b.id);
      if (it) {
        await put(id + ':k:' + it.id, { done: true }, exp, 600);
        await dropChunks(id, it);
        await kv.del(id + ':m:' + it.id);
      }
      return json({ ok: true });
    }
    if (action === 'status') {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id)) return fail('Invalid item.');
      const k = id + ':k:' + b.id;
      const r = await hold<{ done?: boolean }>((await get(k)) || {}, async () => (await get(k)) || {}, (v) => !!v?.done, waitMs);
      return json({ ok: true, received: !!r?.done });
    }

    // ----- PC -----
    if (action === 'poll') {
      const first = await readTwice<PhoneSide>(P);
      if (!first) return gone();
      const known = typeof b.known === 'string' ? b.known : '';
      let p = await hold(first, () => get<PhoneSide>(P), (v) => !v || sig(v) !== known, waitMs);
      if (!p) p = await get<PhoneSide>(P);
      if (!p) return gone();
      const skip = new Set<string>(Array.isArray(b.skip) ? b.skip : []);
      return json({ ok: true, known: sig(p), joined: p.joined, offer: p.offer || null, items: p.items.filter((i) => i.ready && !skip.has(i.id)) });
    }
    if (action === 'answer') {
      const s = signal(b);
      if (!s) return fail('Invalid handshake.');
      const c = await readTwice<PcSide>(C);
      if (!c || c.closed) return gone();
      await put(C, { ...c, answer: s }, exp);
      return json({ ok: true });
    }
    if (action === 'close') {
      const p = await readTwice<PhoneSide>(P);
      for (const it of p?.items || []) {
        await Promise.all([dropChunks(id, it), kv.del(id + ':m:' + it.id), kv.del(id + ':k:' + it.id)]);
      }
      await Promise.all([kv.del(C), kv.del(P)]);
      return json({ ok: true });
    }

    // ----- phone -----
    const c = await readTwice<PcSide>(C);
    if (!c || c.closed) return gone();
    if (action === 'wait') {
      const r = await hold<PcSide>(c, () => get<PcSide>(C), (v) => !v || v.answer?.gen === b.gen, waitMs);
      if (!r) return gone();
      return json({ ok: true, answer: r.answer && r.answer.gen === b.gen ? r.answer : null });
    }
    const p = await readTwice<PhoneSide>(P);
    if (!p) return gone();
    if (action === 'join') {
      if (!p.joined) await put(P, { ...p, joined: true }, exp);
      return json({ ok: true, expiresAt: exp, used: p.items.length });
    }
    if (action === 'offer') {
      const s = signal(b);
      if (!s) return fail('Invalid handshake.');
      if (itemLimit(id + ':o', now())) return fail('Too many reconnections. Wait a minute.', 429);
      await put(P, { ...p, joined: true, offer: s }, exp);
      return json({ ok: true });
    }
    if (action === 'begin') {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id) || typeof b.meta !== 'string' || b.meta.length > 1200) return fail('Invalid item.');
      const v = validateCaptureFile(b.kind, b.mime, b.size);
      if (!v.ok) return fail(v.error, 415);
      if (p.items.some((i) => i.id === b.id)) return json({ ok: true, chunks: chunkCount(b.size) });
      if (itemLimit(id, now())) return fail('Too many files at once. Wait a minute and retry.', 429);
      if (p.items.length >= MAX_SESSION_ITEMS) return fail('This connection has reached its limit of ' + MAX_SESSION_ITEMS + ' files. Connect again from the PC.', 429);
      if (p.bytes + b.size > MAX_RELAY_SESSION_BYTES) return fail('This file is too large to send without a direct connection. Put the phone on the same Wi-Fi as the PC and reconnect.', 413);
      const it: RelayItem = { id: b.id, kind: b.kind, mime: b.mime, size: b.size, chunks: chunkCount(b.size), meta: b.meta, ready: false };
      await put(id + ':m:' + it.id, it, exp, 600);
      await put(P, { ...p, items: [...p.items, it], bytes: p.bytes + it.size }, exp);
      return json({ ok: true, chunks: it.chunks });
    }
    // done
    const it = p.items.find((i) => i.id === b.id);
    if (!it) return fail('Unknown item.', 404);
    // The cache client can fail silently, so confirm the last chunk landed.
    if (!(await readTwice(id + ':d:' + it.id + ':' + (it.chunks - 1)))) return fail('Upload did not complete. Please retry.', 502);
    it.ready = true;
    await put(P, p, exp);
    return json({ ok: true });
  };
}
