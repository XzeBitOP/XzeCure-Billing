import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Film, Loader2, QrCode, Unplug, X } from 'lucide-react';
import type { ClinicalImage } from './types';
import { Card } from './ui';
import type { IntakeResult, MediaIntakeRef, ReportIntakeRef } from './phoneIntake';
import { MAX_IMAGES } from '../../lib/consultMedia';
import type { CaptureKind, PcLink, PcLinkStatus, Received } from '../../lib/captureLink';

const LABEL: Record<CaptureKind, string> = { clinical: 'Clinical photo', report: 'Report photo', video: 'Video', pdf: 'PDF report' };
type Held = Received & { url: string };

export default function PhoneConnect({ images, mediaRef, reportRef }: { images: ClinicalImage[]; mediaRef: MediaIntakeRef; reportRef: ReportIntakeRef }) {
  const [status, setStatus] = useState<'idle' | 'starting' | PcLinkStatus>('idle');
  const [url, setUrl] = useState('');
  const [qr, setQr] = useState('');
  const [expiresAt, setExpiresAt] = useState(0);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [log, setLog] = useState<Array<{ id: string; text: string; ok: boolean }>>([]);
  const [held, setHeld] = useState<Held[]>([]);
  const [toasts, setToasts] = useState<Array<{ id: string; text: string; ok: boolean }>>([]);
  const link = useRef<PcLink | null>(null);
  const alive = useRef(true);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const urls = useRef<string[]>([]);

  useEffect(() => {
    alive.current = true;
    const bye = () => link.current?.close();
    window.addEventListener('pagehide', bye);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', bye);
      bye();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const toast = (text: string, ok = true) => {
    const id = Math.random().toString(36);
    setToasts((t) => [...t.slice(-3), { id, text, ok }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  };

  const hold = (r: Received) => {
    const u = r.meta.kind === 'clinical' ? URL.createObjectURL(r.file) : '';
    if (u) urls.current.push(u);
    setHeld((h) => [...h, { ...r, url: u }]);
  };
  const drop = (id: string) => setHeld((h) => h.filter((x) => x.meta.id !== id));

  const receive = async (r: Received) => {
    const { kind, id, name } = r.meta;
    const m = mediaRef.current;
    let res: IntakeResult = { ok: false, error: 'The form is not ready.' };
    if (kind === 'clinical' && m) res = await m.addImage(r.file);
    else if (kind === 'video' && m) res = await m.addVideo(r.file);
    else if ((kind === 'report' || kind === 'pdf') && reportRef.current) res = reportRef.current(r.file);
    if (!alive.current) return;
    const label = kind === 'pdf' ? 'PDF: ' + name : LABEL[kind];
    let text = label + ' received from phone';
    if (!res.ok) {
      if (res.full && (kind === 'clinical' || kind === 'video')) { hold(r); text = res.error + ' Kept under "Received, not added".'; }
      else text = label + ' not added. ' + res.error;
    }
    setLog((l) => [{ id, text: res.ok ? label + ' added' : text, ok: res.ok }, ...l]);
    toast(text, res.ok);
  };

  const connect = async () => {
    setStatus('starting'); setError(''); setLog([]); setCopied(false);
    try {
      const [{ PcLink }, QR] = await Promise.all([import('../../lib/captureLink'), import('qrcode')]);
      const made = await PcLink.create({
        status: setStatus,
        item: (r) => { chain.current = chain.current.then(() => receive(r)).catch(() => toast('Could not add a file from the phone.', false)); },
        error: setError,
      });
      if (!alive.current) { made.link.close(); return; }
      link.current = made.link;
      setQr(await (QR.default || QR).toDataURL(made.url, { width: 480, margin: 2, errorCorrectionLevel: 'M' }));
      setUrl(made.url); setExpiresAt(made.link.expiresAt); setStatus('waiting');
      void made.link.start();
    } catch (e) {
      link.current?.close(); link.current = null;
      setStatus('idle');
      setError(e instanceof Error ? e.message : 'Could not start the phone connection.');
    }
  };
  const disconnect = () => { link.current?.close(); link.current = null; setUrl(''); setQr(''); setError(''); setStatus('idle'); };

  const place = async (h: Held, replaceId?: string) => {
    const m = mediaRef.current;
    if (!m) return;
    if (h.meta.kind === 'video') {
      const res = await m.replaceVideo(h.file);
      if (res.ok) { drop(h.meta.id); toast('Video replaced'); } else toast(res.error, false);
      return;
    }
    const res = replaceId ? await m.swapImage(h.file, replaceId) : await m.addImage(h.file);
    if (!res.ok) { toast(res.error, false); return; }
    drop(h.meta.id);
    const out = 'replaced' in res ? (res.replaced as ClinicalImage | undefined) : undefined;
    if (out) {
      const blob = await (await fetch(out.url)).blob();
      hold({ meta: { id: out.id, kind: 'clinical', mime: blob.type, size: blob.size, name: 'photo.jpg' }, file: new File([blob], 'photo.jpg', { type: blob.type }) });
    }
    toast(out ? 'Photo swapped' : 'Photo added');
  };

  const active = status === 'waiting' || status === 'connected' || status === 'direct';
  const btn = 'glass-pill inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold';
  const room = images.length < MAX_IMAGES;

  return (
    <>
      <Card title="Phone camera" icon={<QrCode className="w-4 h-4 text-green-600" />}
        subtitle="Scan a QR code to send photos, a short video and PDF reports from your phone straight into this consultation."
        actions={active
          ? <button type="button" onClick={disconnect} className={btn + ' border border-slate-300 bg-white text-slate-800'}><Unplug className="w-3.5 h-3.5" /> Disconnect</button>
          : <button type="button" onClick={connect} disabled={status === 'starting'} className={btn + ' bg-teal-800 text-white hover:bg-teal-900 disabled:opacity-60'}>
              {status === 'starting' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />} {status === 'ended' ? 'Connect again' : 'Connect phone'}
            </button>}>
        {status === 'ended' && <p className="text-xs font-semibold text-slate-700">The phone session ended. Files already received stay here.</p>}
        {error && <p role="alert" className="mb-2 text-xs font-semibold text-red-800">{error}</p>}
        {active && (
          <div className="flex flex-col sm:flex-row gap-4" data-testid="connect-panel">
            <div className={'shrink-0 self-start rounded-xl border border-slate-200 bg-white p-1 ' + (status === 'waiting' ? '' : 'opacity-90')}>
              <img src={qr} alt="QR code to connect your phone" className={status === 'waiting' ? 'w-48 h-48' : 'w-28 h-28'} />
            </div>
            <div className="min-w-0 flex-1 space-y-2 text-xs text-slate-700">
              <p role="status" data-testid="connect-status" className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <span className={'w-2.5 h-2.5 rounded-full ' + (status === 'waiting' ? 'bg-amber-500 animate-pulse' : 'bg-green-600')} />
                {status === 'waiting' ? 'Waiting for phone…' : status === 'direct' ? 'Phone connected' : 'Phone connected (secure relay)'}
              </p>
              <p>Point your phone camera at the code. Works only for this patient, until {new Date(expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>
              <div className="flex items-center gap-2">
                <input readOnly value={url} aria-label="Phone capture link" data-testid="capture-link" onFocus={(e) => e.target.select()} className="glass-input min-w-0 flex-1 px-2.5 py-1.5 text-xs text-slate-800" />
                <button type="button" className={btn + ' border border-slate-300 bg-white text-slate-800 py-1.5'} onClick={() => { void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>
                  <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy link'}
                </button>
              </div>
              {log.length > 0 && (
                <ul className="max-h-36 overflow-auto space-y-1" data-testid="received-log">
                  {log.map((l) => <li key={l.id} className={'font-semibold ' + (l.ok ? 'text-green-800' : 'text-amber-800')}>{l.ok ? '✓ ' : '! '}{l.text}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
        {held.length > 0 && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3" data-testid="held-tray">
            <p className="text-xs font-bold text-amber-900">Received, not added ({held.length})</p>
            <p className="text-xs text-amber-900">Up to {MAX_IMAGES} photos and one video per patient. Swap these in or discard them.</p>
            <ul className="mt-2 space-y-2">
              {held.map((h) => (
                <li key={h.meta.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2">
                  {h.url ? <img src={h.url} alt="Received photo" className="w-14 h-14 rounded object-cover" /> : <span className="flex items-center gap-1.5 text-xs font-semibold"><Film className="w-4 h-4" />{h.meta.name}</span>}
                  {h.meta.kind === 'video' ? <button type="button" onClick={() => place(h)} className={btn + ' bg-teal-800 text-white'}>Use this video</button>
                    : room ? <button type="button" onClick={() => place(h)} className={btn + ' bg-teal-800 text-white'}>Add</button>
                    : <label className="text-xs font-semibold text-slate-800">Replace{' '}
                        <select value="" onChange={(e) => e.target.value && place(h, e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                          <option value="">choose…</option>
                          {images.map((im, i) => <option key={im.id} value={im.id}>Image {i + 1}</option>)}
                        </select>
                      </label>}
                  <button type="button" aria-label="Discard" onClick={() => drop(h.meta.id)} className="ml-auto p-1.5 text-slate-600 hover:text-red-700"><X className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      {createPortal(
        <div className="fixed top-16 right-4 z-50 flex flex-col gap-2 w-80 max-w-[90vw] pointer-events-none print:hidden" aria-live="polite">
          {toasts.map((t) => <div key={t.id} data-testid="toast" className={'rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg ' + (t.ok ? 'bg-slate-900' : 'bg-amber-800')}>{t.ok ? '✓ ' : ''}{t.text}</div>)}
        </div>, document.body)}
    </>
  );
}
