/**
 * POST /api/capture?a=<action> — relay for QR phone capture. See api/_lib/captureRelay.ts.
 * PC actions require the staff session cookie. Phone actions require the session token (header, never the URL).
 */
import { getCache } from '@vercel/functions';
import { createRelay } from './_lib/captureRelay.js';
import { hasValidStaffSession, isSameOrigin } from './staff-auth.js';

export const maxDuration = 30;

const cache = getCache({ namespace: 'xzc' });

const relay = createRelay({
  kv: {
    get: (k) => cache.get(k),
    // Fixed item name so nothing session-specific shows in the cache dashboard.
    set: (k, v, ttl) => cache.set(k, v, { ttl, name: 'xz-capture' }),
    del: (k) => cache.delete(k),
  },
  // Server-side values only. Identical on every instance of this deployment.
  tokenKey: ['xz-capture-v1', process.env.STAFF_SESSION_SECRET, process.env.GOOGLE_AI_STUDIO_API_KEY, process.env.OPENROUTER_API_KEY, process.env.VERCEL_PROJECT_ID].join('|'),
  isStaff: (req) => { try { return hasValidStaffSession(req); } catch { return false; } },
  sameOrigin: isSameOrigin,
});

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await relay(request);
    } catch {
      console.error('capture relay failed');
      return new Response(JSON.stringify({ ok: false, error: 'Phone connection had a problem. Please retry.' }), {
        status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
  },
};
