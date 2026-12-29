/**
 * Optional offline copy of consultation PDFs in a folder on this computer (File System Access API).
 * Only the folder handle is kept, in this browser's IndexedDB. Nothing here is sent to any server.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** Safe for Windows file names; keeps letters of any script. */
export function sanitizeFilePart(s: string, fallback: string, max = 60): string {
  let out = (s || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}.-]+/gu, '-').replace(/-{2,}/g, '-').replace(/\.{2,}/g, '.');
  out = Array.from(out).slice(0, max).join('').replace(/^[-.]+|[-.]+$/g, '');
  if (!out) return fallback;
  return RESERVED.test(out) ? out + '-' + fallback : out;
}

export function buildArchivePath(o: { date: string; patientName: string; id: string }): { dirs: string[]; file: string } {
  let date = o.date;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m || +m[2] < 1 || +m[2] > 12) {
    const d = new Date();
    date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const [y, mo] = date.split('-');
  const name = sanitizeFilePart(o.patientName, 'Patient');
  const shortId = sanitizeFilePart((o.id || '').slice(-12), 'record', 12);
  return { dirs: [y, mo + '-' + MONTHS[+mo - 1]], file: date + '_' + name + '_' + shortId + '.pdf' };
}

type Perm = 'granted' | 'denied' | 'prompt';
export type DirHandle = {
  name: string;
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<Perm>;
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<Perm>;
  getDirectoryHandle(n: string, o: { create: boolean }): Promise<DirHandle>;
  getFileHandle(n: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
};
const RW = { mode: 'readwrite' } as const;

export function folderSupported(): boolean {
  if (typeof window === 'undefined' || typeof (window as any).showDirectoryPicker !== 'function') return false;
  return !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
}

export async function writeToFolder(root: DirHandle, path: { dirs: string[]; file: string }, blob: Blob) {
  let dir = root;
  for (const d of path.dirs) dir = await dir.getDirectoryHandle(d, { create: true });
  const w = await (await dir.getFileHandle(path.file, { create: true })).createWritable();
  await w.write(blob);
  await w.close();
}

// ---------- IndexedDB ----------
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('xzecure-offline-folder', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('kv', mode);
      const r = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); resolve(r.result as T); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

// ---------- small shared store ----------
export type FolderState = {
  loaded: boolean;
  supported: boolean;
  showPrompt: boolean;
  folder: string | null;
  needsPermission: boolean;
  notice: null | { kind: 'saving' | 'saved' | 'blocked' | 'error'; text: string };
};

const CHOICE = 'xzecure_folder_prompt_done';
let handle: DirHandle | null = null;
let pending: Array<{ path: { dirs: string[]; file: string }; blob: Blob }> = [];
let state: FolderState = { loaded: false, supported: false, showPrompt: false, folder: null, needsPermission: false, notice: null };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
function set(p: Partial<FolderState>) { state = { ...state, ...p }; subs.forEach((f) => f()); }
export const subscribeFolder = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const getFolderState = () => state;

function remember() { try { localStorage.setItem(CHOICE, '1'); } catch { /* ignore */ } }
function remembered() { try { return localStorage.getItem(CHOICE) === '1'; } catch { return true; } }
const allowed = async (h: DirHandle) => !h.queryPermission || (await h.queryPermission(RW)) === 'granted';

export async function loadFolder() {
  if (!folderSupported()) return set({ loaded: true, supported: false });
  try { handle = (await idb<DirHandle | undefined>('readonly', (s) => s.get('dir'))) || null; } catch { handle = null; }
  const ok = handle ? await allowed(handle).catch(() => false) : true;
  set({ loaded: true, supported: true, folder: handle?.name ?? null, needsPermission: !ok, showPrompt: !handle && !remembered() });
}

export function dismissFolderPrompt() { remember(); set({ showPrompt: false }); }
export function clearFolderNotice() { set({ notice: null }); }

export async function chooseFolder() {
  try {
    const h = (await (window as any).showDirectoryPicker({ id: 'xzecure-records', mode: 'readwrite', startIn: 'desktop' })) as DirHandle;
    if (!(await allowed(h)) && (await h.requestPermission?.(RW)) !== 'granted') return;
    await idb('readwrite', (s) => s.put(h, 'dir'));
    handle = h; remember();
    set({ folder: h.name, needsPermission: false, showPrompt: false, notice: null });
    if (pending.length) await flush();
    else saved('Consultation PDFs will be saved to ' + h.name);
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') set({ notice: { kind: 'error', text: 'Could not use that folder. Please try another one.' } });
  }
}

export async function stopFolder() {
  handle = null; pending = [];
  await idb('readwrite', (s) => s.delete('dir')).catch(() => undefined);
  set({ folder: null, needsPermission: false, notice: null });
}

function saved(text: string) {
  set({ notice: { kind: 'saved', text } });
  clearTimeout(timer);
  timer = setTimeout(() => { if (state.notice?.kind === 'saved') set({ notice: null }); }, 6000);
}

/** Must be called from a click. */
export async function reallowFolder() {
  if (!handle) return;
  try {
    const p = handle.requestPermission ? await handle.requestPermission(RW) : 'granted';
    if (p !== 'granted') { set({ needsPermission: true, notice: { kind: 'blocked', text: 'Folder access was not allowed. The PDF copy is not saved yet.' } }); return; }
  } catch {
    set({ notice: { kind: 'error', text: 'That folder is not available. Choose the folder again.' } });
    return;
  }
  set({ needsPermission: false, notice: null });
  if (pending.length) await flush();
}

async function flush() {
  const h = handle;
  if (!h) return;
  try {
    while (pending.length) {
      const job = pending[0];
      await writeToFolder(h, job.path, job.blob);
      pending = pending.filter((j) => j !== job);
    }
    saved('Saved to ' + h.name);
  } catch (e) {
    if ((e as Error)?.name === 'NotAllowedError') set({ needsPermission: true, notice: { kind: 'blocked', text: 'Allow access to save this PDF in ' + h.name + '.' } });
    else set({ notice: { kind: 'error', text: 'Could not save the PDF in ' + h.name + '. Check that the folder still exists, or choose it again.' } });
  }
}

export const hasFolder = () => !!handle;

/** Saves a copy when a folder is set. The same record saved again replaces its earlier copy. */
export async function archivePdf(meta: { date: string; patientName: string; id: string }, make: () => Promise<Blob>) {
  const h = handle;
  if (!h) return;
  set({ notice: { kind: 'saving', text: 'Saving a copy to ' + h.name + '…' } });
  let blob: Blob;
  try { blob = await make(); } catch {
    set({ notice: { kind: 'error', text: 'Could not create the PDF copy for ' + h.name + '. Please try again.' } });
    return;
  }
  const path = buildArchivePath(meta);
  pending = [...pending.filter((j) => j.path.file !== path.file), { path, blob }];
  if (await allowed(h).catch(() => false)) await flush();
  else set({ needsPermission: true, notice: { kind: 'blocked', text: 'Allow access to save this PDF in ' + h.name + '.' } });
}
