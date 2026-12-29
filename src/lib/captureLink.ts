/** Transport for QR phone capture: end-to-end encryption, direct WebRTC link, encrypted relay fallback. */
import { RELAY_CHUNK_BYTES, validateCaptureFile, type CaptureKind } from '../../api/_lib/captureRules';
export * from '../../api/_lib/captureRules';

export type ItemMeta = { id: string; kind: CaptureKind; mime: string; size: number; name: string };
export type Received = { meta: ItemMeta; file: File };
type Signal = { gen: string; sdp: string };
type RelayItem = Omit<ItemMeta, 'name'> & { chunks: number; meta: string };

export class LinkError extends Error {
  expired: boolean;
  status: number;
  constructor(message: string, status = 0, expired = false) { super(message); this.status = status; this.expired = expired; }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64url = (b: Uint8Array) => toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/'));
export const randomId = () => b64url(crypto.getRandomValues(new Uint8Array(12)));

/** The link keeps both secrets after '#', which browsers never send to any server. */
export const buildCaptureUrl = (origin: string, token: string, key: string) => origin + '/capture#' + token + '~' + key;
export function parseCaptureHash(hash: string): { token: string; key: string } | null {
  const m = /^#?([A-Za-z0-9_-]{32}\.\d{9,11}\.[A-Za-z0-9_-]{22})~([A-Za-z0-9_-]{43})$/.exec(hash || '');
  return m ? { token: m[1], key: m[2] } : null;
}
export const newSecret = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const importSecret = (key: string) => crypto.subtle.importKey('raw', unb64url(key), 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function seal(key: CryptoKey, data: Uint8Array<ArrayBuffer>, label: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(label) }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return toB64(out);
}
export async function open(key: CryptoKey, sealed: string, label: string): Promise<Uint8Array<ArrayBuffer>> {
  const all = fromB64(sealed);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: new TextEncoder().encode(label) }, key, all.subarray(12)));
}
const sealText = (k: CryptoKey, s: string, l: string) => seal(k, new TextEncoder().encode(s), l);
const openText = async (k: CryptoKey, s: string, l: string) => new TextDecoder().decode(await open(k, s, l));

export async function api<T = Record<string, unknown>>(action: string, body: unknown = {}, opts: { token?: string; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/capture?a=' + action, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: opts.signal, keepalive: opts.keepalive,
      headers: { 'Content-Type': 'application/json', ...(opts.token ? { 'x-capture-token': opts.token } : {}) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new LinkError('No internet connection. Check the network and retry.');
  }
  const data = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string; expired?: boolean }) | null;
  if (!res.ok || !data?.ok) throw new LinkError(data?.error || 'Phone connection is unavailable right now.', res.status, !!data?.expired);
  return data;
}

async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof LinkError) || e.expired || (e.status >= 400 && e.status < 500 && e.status !== 404) || i >= tries) throw e;
      await sleep(600 * i);
    }
  }
}

async function pool(n: number, width: number, fn: (i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, n) }, async () => { while (next < n) await fn(next++); }));
}

// ---------- WebRTC ----------
const RTC: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const rtcAvailable = () => typeof RTCPeerConnection !== 'undefined';

function gathered(pc: RTCPeerConnection): Promise<string> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', check); resolve(pc.localDescription?.sdp || ''); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const t = setTimeout(done, 2500);
    pc.addEventListener('icegatheringstatechange', check);
    check();
  });
}

function toFile(meta: Omit<ItemMeta, 'name'>, parts: BlobPart[], name: string): Received {
  const clean = (String(name || 'file').split(/[\\/]/).pop() || 'file').slice(0, 120);
  const m = { id: meta.id, kind: meta.kind, mime: meta.mime, size: meta.size, name: clean };
  return { meta: m, file: new File(parts, clean, { type: meta.mime }) };
}

export type PcLinkStatus = 'waiting' | 'connected' | 'direct' | 'ended';

export class PcLink {
  private ctrl = new AbortController();
  private pc: RTCPeerConnection | null = null;
  private gen = '';
  private seen = new Set<string>();

  constructor(readonly token: string, private key: CryptoKey, readonly expiresAt: number,
    private on: { status: (s: PcLinkStatus) => void; item: (r: Received) => void; error: (m: string) => void }) {}

  static async create(on: ConstructorParameters<typeof PcLink>[3]) {
    const secret = newSecret();
    const key = await importSecret(secret);
    const { token, expiresAt } = await api<{ token: string; expiresAt: number }>('create');
    const link = new PcLink(token, key, expiresAt, on);
    return { link, url: buildCaptureUrl(window.location.origin, token, secret) };
  }

  private call<T>(a: string, b: unknown = {}) { return api<T>(a, b, { token: this.token, signal: this.ctrl.signal }); }
  private deliver(r: Received) { if (!this.ctrl.signal.aborted) this.on.item(r); }
  private direct = false;

  async start() {
    let known = '', fails = 0;
    while (!this.ctrl.signal.aborted) {
      if (Date.now() >= this.expiresAt) { this.end(); return; }
      try {
        const r = await this.call<{ known: string; joined: boolean; offer: Signal | null; items: RelayItem[] }>('poll', { known, wait: this.direct ? 12000 : 10000, skip: [...this.seen] });
        fails = 0; known = r.known;
        if (r.joined) this.on.status(this.direct ? 'direct' : 'connected');
        if (r.offer && r.offer.gen !== this.gen) { this.gen = r.offer.gen; void this.answer(r.offer).catch(() => undefined); }
        for (const it of r.items) {
          if (this.seen.has(it.id)) continue;
          this.seen.add(it.id);
          await this.fetchRelayed(it);
        }
      } catch (e) {
        if (this.ctrl.signal.aborted) return;
        if (e instanceof LinkError && (e.expired || e.status === 401)) { if (e.status === 401) this.on.error(e.message); this.end(); return; }
        if (++fails === 4) this.on.error('Having trouble reaching the phone connection. Still retrying…');
        await sleep(Math.min(1500 * fails, 6000));
      }
    }
  }

  private async fetchRelayed(it: RelayItem) {
    try {
      const v = validateCaptureFile(it.kind, it.mime, it.size);
      if (!v.ok) throw new Error(v.error);
      const info = JSON.parse(await openText(this.key, it.meta, it.id + ':meta')) as { name: string; id: string };
      const parts: BlobPart[] = new Array(it.chunks);
      await pool(it.chunks, 3, async (i) => {
        const { d } = await retry(() => this.call<{ d: string }>('get', { id: it.id, i }));
        parts[i] = await open(this.key, d, it.id + ':' + i);
      });
      const r = toFile({ ...it, id: String(info.id) }, parts, info.name);
      if (r.file.size !== it.size) throw new Error('size');
      await retry(() => api('ack', { id: it.id }, { token: this.token }));
      if (!this.seen.has(r.meta.id)) { this.seen.add(r.meta.id); this.deliver(r); }
    } catch {
      if (this.ctrl.signal.aborted) return;
      this.on.error('One file from the phone did not arrive completely. Please send it again.');
    }
  }

  private async answer(offer: Signal) {
    if (!rtcAvailable()) return;
    const sdp = await openText(this.key, offer.sdp, 'offer:' + offer.gen);
    this.pc?.close();
    this.direct = false;
    this.on.status('connected');
    const pc = new RTCPeerConnection(RTC);
    this.pc = pc;
    const lost = () => { if (this.pc === pc) { this.direct = false; if (!this.ctrl.signal.aborted) this.on.status('connected'); } };
    pc.onconnectionstatechange = () => { if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) lost(); };
    pc.ondatachannel = ({ channel }) => {
      channel.binaryType = 'arraybuffer';
      let cur: { meta: ItemMeta; parts: ArrayBuffer[]; got: number } | null = null;
      const up = () => { if (this.pc === pc) { this.direct = true; this.on.status('direct'); } };
      if (channel.readyState === 'open') up();
      channel.onopen = up;
      channel.onclose = lost;
      channel.onmessage = ({ data }) => {
        if (typeof data !== 'string') {
          if (cur) { cur.got += (data as ArrayBuffer).byteLength; if (cur.got > cur.meta.size) cur = null; else cur.parts.push(data); }
          return;
        }
        let msg: { t: string; meta?: ItemMeta };
        try { msg = JSON.parse(data); } catch { return; }
        if (msg.t === 'start' && msg.meta) {
          cur = validateCaptureFile(msg.meta.kind, msg.meta.mime, msg.meta.size).ok ? { meta: msg.meta, parts: [], got: 0 } : null;
        } else if (msg.t === 'end' && cur && cur.got === cur.meta.size) {
          const { meta, parts } = cur; cur = null;
          channel.send(JSON.stringify({ t: 'ack', id: meta.id }));
          if (!this.seen.has(meta.id)) { this.seen.add(meta.id); this.deliver(toFile(meta, parts, meta.name)); }
        }
      };
    };
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    const answer = await gathered(pc);
    if (this.pc !== pc || this.ctrl.signal.aborted) return;
    await this.call('answer', { gen: offer.gen, sdp: await sealText(this.key, answer, 'answer:' + offer.gen) });
  }

  private end() { this.ctrl.abort(); this.pc?.close(); this.on.status('ended'); }
  close() {
    if (this.ctrl.signal.aborted) return;
    this.ctrl.abort(); this.pc?.close(); this.pc = null;
    void api('close', {}, { token: this.token, keepalive: true }).catch(() => undefined);
  }
}

export type PhoneLinkStatus = 'connecting' | 'direct' | 'relay' | 'ended';

export class PhoneLink {
  private ctrl = new AbortController();
  private pc: RTCPeerConnection | null = null;
  private ch: RTCDataChannel | null = null;
  private connecting: Promise<void> | null = null;
  private lastTry = 0;
  private everDirect = false;
  expiresAt = Infinity;

  constructor(private token: string, private key: CryptoKey, private onStatus: (s: PhoneLinkStatus) => void) {}
  private async call<T>(a: string, b: unknown = {}): Promise<T> {
    try { return await api<T>(a, b, { token: this.token, signal: this.ctrl.signal }); }
    catch (e) { if (e instanceof LinkError && e.expired) this.end(); throw e; }
  }

  async join() {
    const r = await retry(() => this.call<{ expiresAt: number; used: number }>('join'));
    this.expiresAt = r.expiresAt;
    void this.connect();
    void this.watch();
    return r;
  }

  /** Notices a disconnect from the PC even while idle. */
  private async watch() {
    while (!this.ctrl.signal.aborted) {
      await sleep(this.isDirect() ? 15000 : 8000);
      if (this.ctrl.signal.aborted) return;
      if (Date.now() >= this.expiresAt) return this.end();
      if (document.visibilityState === 'hidden') continue;
      await this.call('wait', { gen: '' }).catch(() => undefined);
    }
  }

  private isDirect() { return this.ch?.readyState === 'open' && this.pc?.connectionState !== 'disconnected'; }

  connect(): Promise<void> {
    if (this.isDirect()) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.lastTry = Date.now();
    this.connecting = this.negotiate().catch(() => undefined).finally(() => {
      this.connecting = null;
      if (!this.ctrl.signal.aborted) this.onStatus(this.isDirect() ? 'direct' : 'relay');
    });
    return this.connecting;
  }

  private async negotiate() {
    if (!rtcAvailable()) return;
    this.pc?.close(); this.ch = null;
    const pc = new RTCPeerConnection(RTC);
    this.pc = pc;
    const ch = pc.createDataChannel('files', { ordered: true });
    ch.bufferedAmountLowThreshold = 256 * 1024;
    const opened = new Promise<boolean>((res) => { ch.onopen = () => res(true); ch.onclose = () => res(false); });
    ch.addEventListener('close', () => { if (this.pc === pc && !this.ctrl.signal.aborted) this.onStatus('relay'); });
    try {
      const gen = randomId();
      await pc.setLocalDescription(await pc.createOffer());
      await this.call('offer', { gen, sdp: await sealText(this.key, await gathered(pc), 'offer:' + gen) });
      const { answer } = await this.call<{ answer: Signal | null }>('wait', { gen, wait: 10000 });
      if (!answer) throw new Error('no answer');
      await pc.setRemoteDescription({ type: 'answer', sdp: await openText(this.key, answer.sdp, 'answer:' + gen) });
      if (!(await Promise.race([opened, sleep(7000).then(() => false)]))) throw new Error('no link');
      if (this.ctrl.signal.aborted) throw new Error('closed');
      this.ch = ch;
      this.everDirect = true;
    } catch (e) { pc.close(); throw e; }
  }

  /** Coming back from the camera app: restore a direct link that dropped. */
  resume() {
    if (this.expiresAt === Infinity || this.ctrl.signal.aborted) return;
    if (Date.now() >= this.expiresAt) return this.end();
    if (this.everDirect) void this.connect();
    else void this.call('wait', { gen: '' }).catch(() => undefined);
  }

  /** Sends one file and resolves once the PC confirms it arrived. Call one at a time. */
  async send(meta: ItemMeta, blob: Blob, progress: (pct: number) => void): Promise<void> {
    if (Date.now() >= this.expiresAt) { this.end(); throw new LinkError('Session expired.', 410, true); }
    if (!this.isDirect() && (this.connecting || (this.everDirect && Date.now() - this.lastTry > 20000))) await this.connect();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (this.isDirect() && this.ch) {
      try { await this.sendDirect(this.ch, meta, bytes, progress); return; } catch { this.pc?.close(); this.ch = null; }
      if (this.ctrl.signal.aborted) throw new LinkError('Session expired.', 410, true);
      progress(0);
    }
    await this.sendRelay(meta, bytes, progress);
  }

  private async sendDirect(ch: RTCDataChannel, meta: ItemMeta, bytes: Uint8Array<ArrayBuffer>, progress: (n: number) => void) {
    let last = Date.now();
    let acked = false;
    const onMsg = (e: MessageEvent) => { try { const m = JSON.parse(e.data); if (m.t === 'ack' && m.id === meta.id) acked = true; } catch { /* ignore */ } };
    ch.addEventListener('message', onMsg);
    try {
      ch.send(JSON.stringify({ t: 'start', meta }));
      const size = 32 * 1024;
      const total = bytes.length;
      let prev = -1;
      const tick = async () => {
        await sleep(40);
        if (ch.readyState !== 'open' || Date.now() - last > 15000) throw new Error('link lost');
        if (ch.bufferedAmount !== prev) { prev = ch.bufferedAmount; last = Date.now(); }
      };
      for (let o = 0; o < total; o += size) {
        while (ch.bufferedAmount > 1024 * 1024) await tick();
        ch.send(bytes.subarray(o, Math.min(total, o + size)));
        progress(Math.max(0, Math.min(99, Math.round(((o - ch.bufferedAmount) / total) * 100))));
      }
      ch.send(JSON.stringify({ t: 'end' }));
      last = Date.now();
      while (!acked) { await tick(); progress(Math.max(0, Math.min(99, Math.round(((total - ch.bufferedAmount) / total) * 100)))); }
      progress(100);
    } finally { ch.removeEventListener('message', onMsg); }
  }

  private async sendRelay(meta: ItemMeta, bytes: Uint8Array<ArrayBuffer>, progress: (n: number) => void) {
    const { kind, mime, size, name } = meta;
    const id = randomId(); // fresh transport id per attempt
    const sealedMeta = await sealText(this.key, JSON.stringify({ id: meta.id, name: name.slice(0, 80) }), id + ':meta');
    const { chunks } = await retry(() => this.call<{ chunks: number }>('begin', { id, kind, mime, size, meta: sealedMeta }));
    let done = 0;
    try {
      await pool(chunks, 3, async (i) => {
        const d = await seal(this.key, bytes.slice(i * RELAY_CHUNK_BYTES, (i + 1) * RELAY_CHUNK_BYTES), id + ':' + i);
        await retry(() => this.call('chunk', { id, i, d }));
        progress(Math.round((++done / chunks) * 90));
      });
      await retry(() => this.call('done', { id }));
      const until = Date.now() + 60000 + chunks * 2000;
      while (Date.now() < until) {
        const r = await retry(() => this.call<{ received: boolean }>('status', { id, wait: 8000 }));
        if (r.received) { progress(100); return; }
        await this.call('wait', { gen: '' });
      }
      throw new LinkError('The PC did not confirm this file. Check that the consultation page is open, then retry.');
    } catch (e) {
      void api('abort', { id }, { token: this.token }).catch(() => undefined);
      throw e;
    }
  }

  private end() { this.dispose(); this.onStatus('ended'); }
  dispose() { this.ctrl.abort(); this.pc?.close(); }
}
