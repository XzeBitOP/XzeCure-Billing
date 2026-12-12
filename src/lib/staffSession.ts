/**
 * Client helpers for the staff login. The session itself lives in an HttpOnly cookie set by
 * /api/staff-auth, so no password or token is ever stored in the browser by this code.
 */

export type SessionState = { authenticated: boolean; username?: string };

const ENDPOINT = '/api/staff-auth';

export async function checkSession(): Promise<SessionState> {
  try {
    const res = await fetch(ENDPOINT, { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return { authenticated: false };
    const body = (await res.json().catch(() => null)) as SessionState | null;
    return { authenticated: !!body?.authenticated, username: body?.username };
  } catch {
    return { authenticated: false };
  }
}

export async function login(username: string, password: string): Promise<{ ok: true; username: string } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  } catch {
    return { ok: false, error: 'Could not reach the server. Check the internet connection and try again.' };
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; username?: string; error?: string } | null;
  if (res.ok && body?.ok) return { ok: true, username: body.username || username.trim() };
  if (res.status === 404) return { ok: false, error: 'Login is not available on this deployment yet.' };
  return { ok: false, error: body?.error || 'Login failed. Please try again.' };
}

export async function logout(): Promise<void> {
  try {
    await fetch(ENDPOINT, { method: 'DELETE', credentials: 'same-origin' });
  } catch {
    /* even if the request fails, the page returns to the login screen */
  }
}
