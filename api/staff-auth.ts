/**
 * /api/staff-auth — simple staff login for staff.xzecure.com (replaces Firebase Auth).
 *
 *   GET    -> { ok: true, authenticated: boolean, username?: string }   session check
 *   POST   -> body { username, password }. On success sets the signed session cookie.
 *   DELETE -> clears the session cookie (sign out)
 *
 * Security:
 * - Only a salted scrypt hash of the password is stored here (override with env STAFF_PASSWORD_HASH,
 *   format scrypt$N$r$p$saltB64$hashB64). The plaintext password is never stored or logged.
 * - Session = "<exp>.<hmac>" in an HttpOnly; Secure; SameSite=Lax; Path=/ cookie, 30 days.
 *   Signed with HMAC-SHA256 using env STAFF_SESSION_SECRET, or a server-side key derived from the
 *   password hash when that env is not set. Changing the password invalidates old sessions.
 * - Login attempts are rate limited per IP. State-changing calls must be same-origin.
 *
 * Self-contained on purpose (no local imports). api/clinical-assist.ts repeats the cookie check;
 * keep the two in sync.
 */

import { createHmac, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

declare const process: { env: Record<string, string | undefined> };

export const maxDuration = 15;

const STAFF_USERNAME = 'kenil';
const STAFF_DISPLAY_NAME = 'Kenil';
/** Salted scrypt hash of the staff password. Never the password itself. */
const DEFAULT_PASSWORD_HASH = 'scrypt$16384$8$1$ZFKNwYRSVTrMm68/8IbNuw==$Q2j+vyDj6mIOlsA1WekeOaWnjI72DbjWcE/Mi1DQvXKwZOP1y9PEjjhdOsV4ViCK9LH+Eho6qT5AS/5kSf1kOQ==';

export const SESSION_COOKIE = 'xzs_session';
const SESSION_TTL_S = 30 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const MAX_BODY_CHARS = 2000;

// ---------- crypto ----------

function passwordHash(): string {
  return (process.env.STAFF_PASSWORD_HASH || '').trim() || DEFAULT_PASSWORD_HASH;
}

function scrypt(password: string, salt: Buffer, keylen: number, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize('NFC'), salt, keylen, { N, r, p, maxmem: 256 * N * r * 2 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

async function verifyPassword(password: string): Promise<boolean> {
  const parts = passwordHash().split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts;
  const N = Number(nStr), r = Number(rStr), p = Number(pStr);
  const expected = Buffer.from(hashB64, 'base64');
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || expected.length === 0) return false;
  try {
    const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, N, r, p);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function sessionKey(): Buffer {
  const secret = (process.env.STAFF_SESSION_SECRET || '').trim();
  if (secret) return createHmac('sha256', 'xzecure-staff-session-key').update(secret).digest();
  return createHmac('sha256', 'xzecure-staff-session-fallback').update(passwordHash()).digest();
}

function sign(payload: string): string {
  return createHmac('sha256', sessionKey()).update(`v1.${payload}`).digest('base64url');
}

export function createSessionToken(nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_S;
  const payload = `${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null, nowMs = Date.now()): boolean {
  if (!token || token.length > 200) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d{1,12}$/.test(payload)) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(payload) * 1000 > nowMs;
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return undefined;
}

export function hasValidStaffSession(request: Request): boolean {
  return verifySessionToken(readCookie(request, SESSION_COOKIE));
}

function cookie(value: string, maxAge: number, request: Request): string {
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(':')[0];
  const local = host === 'localhost' || host === '127.0.0.1';
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${local ? '' : '; Secure'}`;
}

// ---------- http helpers ----------

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

export function isSameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return !site ? false : true;
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  return originHost === host;
}

function clientIp(request: Request): string {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
}

const failures = new Map<string, number[]>();

function tooManyFailures(ip: string): boolean {
  const now = Date.now();
  const list = (failures.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  failures.set(ip, list);
  return list.length >= LOGIN_MAX_FAILURES;
}

function recordFailure(ip: string) {
  const list = failures.get(ip) || [];
  list.push(Date.now());
  failures.set(ip, list);
}

// ---------- handler ----------

export async function handleStaffAuth(request: Request): Promise<Response> {
  const method = request.method.toUpperCase();

  if (method === 'GET') {
    const ok = hasValidStaffSession(request);
    return json(ok ? { ok: true, authenticated: true, username: STAFF_DISPLAY_NAME } : { ok: true, authenticated: false });
  }

  if (method === 'DELETE') {
    if (!isSameOrigin(request)) return json({ ok: false, error: 'Request not allowed.' }, 403);
    return json({ ok: true, authenticated: false }, 200, { 'Set-Cookie': cookie('', 0, request) });
  }

  if (method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405);
  if (!isSameOrigin(request)) return json({ ok: false, error: 'Request not allowed.' }, 403);

  const ip = clientIp(request);
  if (tooManyFailures(ip)) return json({ ok: false, error: 'Too many failed attempts. Wait 15 minutes and try again.' }, 429);

  let body: { username?: unknown; password?: unknown } | null = null;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return json({ ok: false, error: 'Request too large.' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ ok: false, error: 'Invalid request.' }, 400);
  }
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!username || !password || password.length > 256) return json({ ok: false, error: 'Enter your username and password.' }, 400);

  // Always run the hash so a wrong username costs the same time as a wrong password.
  const passwordOk = await verifyPassword(password);
  const userOk = username === STAFF_USERNAME;
  if (!passwordOk || !userOk) {
    recordFailure(ip);
    return json({ ok: false, error: 'Incorrect username or password.' }, 401);
  }
  failures.delete(ip);
  return json({ ok: true, authenticated: true, username: STAFF_DISPLAY_NAME }, 200, { 'Set-Cookie': cookie(createSessionToken(), SESSION_TTL_S, request) });
}

export default { fetch: handleStaffAuth };
