import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Camera, CheckCircle2, Clock, FileText, Images, Loader2, RefreshCw, Upload, Video, XCircle } from 'lucide-react';
import { LOGO_URL } from './constants';
import { compressImageFile, fromDataUrl, readVideoDuration } from './lib/capturePrepare';
import { importSecret, LinkError, MAX_SESSION_ITEMS, normalizeMime, parseCaptureHash, PhoneLink, randomId, validateCaptureFile, type CaptureKind, type PhoneLinkStatus } from './lib/captureLink';

type Entry = { uid: string; label: string; kind: CaptureKind; pct: number; state: 'queued' | 'sending' | 'sent' | 'error'; error?: string; canRetry?: boolean };
const KIND_LABEL: Record<CaptureKind, string> = { clinical: 'Clinical photo', report: 'Report photo', video: 'Video', pdf: 'PDF' };

function Pick({ icon, title, hint, accept, capture, multiple, onFiles, primary, testId }: {
  icon: ReactNode; title: string; hint: string; accept: string; capture?: boolean; multiple?: boolean; primary?: boolean; testId: string; onFiles: (f: File[]) => void;
}) {
  return (
    <label className={'relative flex items-center gap-3 rounded-2xl border p-4 min-h-[76px] cursor-pointer active:scale-[0.98] transition-transform focus-within:ring-2 focus-within:ring-teal-700 ' + (primary ? 'col-span-2 bg-teal-800 border-teal-800 text-white min-h-[96px]' : 'bg-white border-slate-300 text-slate-900 flex-col justify-center text-center gap-1.5')}>
      <span className={primary ? 'rounded-full bg-white/15 p-3' : 'text-teal-800'} aria-hidden="true">{icon}</span>
      <span>
        <span className={'block font-bold ' + (primary ? 'text-lg' : 'text-sm')}>{title}</span>
        <span className={'block text-xs ' + (primary ? 'text-teal-50' : 'text-slate-600')}>{hint}</span>
      </span>
      <input type="file" className="sr-only" accept={accept} multiple={multiple} capture={capture ? 'environment' : undefined} data-testid={testId} aria-label={title}
        onChange={(e: ChangeEvent<HTMLInputElement>) => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) onFiles(f); }} />
    </label>
  );
}

/** Public phone page opened from the QR code on the PC. It never sees patient details from the PC. */
export default function CapturePage() {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'expired' | 'offline'>('loading');
  const [link, setLink] = useState<PhoneLinkStatus>('connecting');
  const [mode, setMode] = useState<'clinical' | 'report'>('clinical');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [expiresAt, setExpiresAt] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const client = useRef<PhoneLink | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const files = useRef(new Map<string, { file: File; kind: CaptureKind }>());
  const count = useRef(0);
  const photoNo = useRef(0);

  useEffect(() => {
    document.title = 'XzeCure | Send to PC';
    const meta = document.createElement('meta'); meta.name = 'referrer'; meta.content = 'no-referrer';
    document.head.appendChild(meta);
    const onHash = () => window.location.reload();
    window.addEventListener('hashchange', onHash);
    return () => { meta.remove(); window.removeEventListener('hashchange', onHash); };
  }, []);

  useEffect(() => {
    const parsed = parseCaptureHash(window.location.hash);
    if (!parsed) { setPhase('expired'); return; }
    let dead = false;
    let c: PhoneLink | null = null;
    setPhase('loading');
    (async () => {
      try {
        const key = await importSecret(parsed.key);
        if (dead) return;
        c = new PhoneLink(parsed.token, key, (s) => { if (dead) return; setLink(s); if (s === 'ended') setPhase('expired'); });
        client.current = c;
        const r = await c.join();
        if (dead) return;
        count.current = Math.max(count.current, r.used);
        setExpiresAt(r.expiresAt);
        setPhase('ready');
      } catch (e) {
        if (!dead) setPhase(e instanceof LinkError && !e.expired ? 'offline' : 'expired');
      }
    })();
    const onVis = () => { if (document.visibilityState === 'visible') client.current?.resume(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { dead = true; c?.dispose(); client.current = null; document.removeEventListener('visibilitychange', onVis); };
  }, [attempt]);

  const patch = (uid: string, p: Partial<Entry>) => setEntries((all) => all.map((e) => (e.uid === uid ? { ...e, ...p } : e)));

  const run = (uid: string, label: string) => {
    patch(uid, { state: 'queued', pct: 0, error: undefined });
    queue.current = queue.current.then(async () => {
      const job = files.current.get(uid);
      if (!job || !client.current) return;
      const { file, kind } = job;
      patch(uid, { state: 'sending' });
      let mime = normalizeMime(file.type, file.name);
      let blob: Blob = file;
      let name = file.name;
      try {
        if (kind === 'clinical' || kind === 'report') {
          if (!mime.startsWith('image/')) throw new Error('Only photos can be sent here.');
          blob = fromDataUrl(await compressImageFile(file, 1600, 0.8));
          mime = 'image/jpeg';
          name = label + '.jpg';
        } else {
          const pre = validateCaptureFile(kind, mime, file.size);
          if (!pre.ok) throw new Error(pre.error);
          if (kind === 'video') await readVideoDuration(file);
        }
        const v = validateCaptureFile(kind, mime, blob.size);
        if (!v.ok) throw new Error(v.error);
      } catch (e) {
        files.current.delete(uid); count.current--;
        patch(uid, { state: 'error', error: (e as Error).message, canRetry: false });
        return;
      }
      try {
        let last = -10;
        await client.current.send({ id: uid, kind, mime, size: blob.size, name }, blob, (pct) => { if (pct - last >= 5 || pct < last || pct === 100) { last = pct; patch(uid, { pct }); } });
        files.current.delete(uid);
        patch(uid, { state: 'sent', pct: 100 });
      } catch (e) {
        patch(uid, { state: 'error', error: e instanceof LinkError ? e.message : 'Could not send this file.', canRetry: true });
      }
    });
  };

  const add = (list: File[], kind: CaptureKind) => {
    for (const file of list) {
      const uid = randomId();
      const label = kind === 'clinical' || kind === 'report' ? (kind === 'report' ? 'Report photo ' : 'Photo ') + ++photoNo.current : file.name;
      if (count.current >= MAX_SESSION_ITEMS) {
        setEntries((all) => [{ uid, label, kind, pct: 0, state: 'error', error: 'Limit of ' + MAX_SESSION_ITEMS + ' files reached. Connect again from the PC.' }, ...all]);
        continue;
      }
      count.current++;
      files.current.set(uid, { file, kind });
      setEntries((all) => [{ uid, label, kind, pct: 0, state: 'queued' }, ...all]);
      run(uid, label);
    }
  };

  const sent = entries.filter((e) => e.state === 'sent').length;
  const status = link === 'direct' ? 'Connected to PC' : link === 'relay' ? 'Connected to PC (secure relay)' : 'Connecting to PC…';

  return (
    <div className="glass-page min-h-screen pb-10">
      <header className="glass-header text-white">
        <div className="max-w-md mx-auto px-4 h-14 flex items-center gap-2.5">
          <img src={LOGO_URL} alt="" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full bg-white/15 p-0.5" />
          <span className="font-black tracking-tight">XzeCure</span>
          <span className="ml-auto text-sm font-semibold text-white/90">Send to PC</span>
        </div>
      </header>
      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {phase === 'loading' && <p className="flex items-center justify-center gap-2 py-20 text-slate-700 font-semibold"><Loader2 className="w-5 h-5 animate-spin" /> Connecting…</p>}
        {phase === 'expired' && (
          <section className="glass-card p-8 mt-10 text-center" data-testid="capture-expired">
            <Clock className="w-10 h-10 mx-auto text-slate-600" />
            <h1 className="mt-3 text-xl font-black">Session expired</h1>
            <p className="mt-2 text-sm text-slate-700">This link has ended. Click <b>Connect phone</b> on the PC and scan the new QR code.</p>
            {sent > 0 && <p className="mt-3 text-sm font-semibold text-teal-900">{sent} file{sent === 1 ? '' : 's'} reached the PC.</p>}
          </section>
        )}
        {phase === 'offline' && (
          <section className="glass-card p-8 mt-10 text-center">
            <h1 className="text-xl font-black">Can't connect</h1>
            <p className="mt-2 text-sm text-slate-700">Check the internet connection on this phone.</p>
            <button type="button" onClick={() => setAttempt((a) => a + 1)} className="mt-4 rounded-full bg-teal-800 px-6 py-3 font-bold text-white">Try again</button>
          </section>
        )}
        {phase === 'ready' && (
          <>
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700" role="status" data-testid="phone-status">
              <span className="flex items-center gap-2 text-sm font-bold text-slate-900"><span className={'w-2.5 h-2.5 rounded-full ' + (link === 'connecting' ? 'bg-amber-500 animate-pulse' : 'bg-green-600')} />{status}</span>
              <span>Until {new Date(expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
            </div>

            <fieldset className="glass-card p-3">
              <legend className="sr-only">Send photos as</legend>
              <p className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-700">Send photos as</p>
              <div className="grid grid-cols-2 gap-1 rounded-full bg-slate-200/80 p-1">
                {(['clinical', 'report'] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                    className={'rounded-full py-2.5 text-sm font-bold ' + (mode === m ? 'bg-slate-900 text-white shadow' : 'text-slate-800')}>
                    {m === 'clinical' ? 'Clinical photos' : 'Report photos'}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
              <Pick primary testId="cap-photo" icon={<Camera className="w-8 h-8" />} title="Take photo" hint="Each photo is sent right away. Tap again for more." accept="image/*" capture onFiles={(f) => add(f, mode)} />
              <Pick testId="cap-gallery" icon={<Images className="w-7 h-7" />} title="Gallery" hint="Pick many at once" accept="image/*" multiple onFiles={(f) => add(f, mode)} />
              <Pick testId="cap-pdf" icon={<FileText className="w-7 h-7" />} title="PDF files" hint="Reports, up to 15 MB" accept="application/pdf,.pdf" multiple onFiles={(f) => add(f, 'pdf')} />
              <Pick testId="cap-record" icon={<Video className="w-7 h-7" />} title="Record video" hint="10 seconds or less" accept="video/*" capture onFiles={(f) => add(f, 'video')} />
              <Pick testId="cap-video" icon={<Upload className="w-7 h-7" />} title="Upload video" hint="10 seconds or less" accept="video/mp4,video/quicktime,video/webm,video/*" onFiles={(f) => add(f, 'video')} />
            </div>

            {entries.length > 0 && (
              <section className="glass-card p-3" aria-live="polite">
                <h2 className="px-1 pb-2 text-xs font-bold uppercase tracking-wider text-slate-700">{sent} sent to PC</h2>
                <ul className="space-y-2">
                  {entries.map((e) => (
                    <li key={e.uid} data-testid="cap-entry" data-state={e.state} className="rounded-xl bg-white border border-slate-200 px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {e.state === 'sent' ? <CheckCircle2 className="w-5 h-5 shrink-0 text-green-700" /> : e.state === 'error' ? <XCircle className="w-5 h-5 shrink-0 text-red-700" /> : <Loader2 className="w-5 h-5 shrink-0 animate-spin text-teal-800" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{e.label}</p>
                          <p className="text-xs text-slate-600">{KIND_LABEL[e.kind]} · {e.state === 'sent' ? 'Sent' : e.state === 'queued' ? 'Waiting' : e.state === 'sending' ? 'Sending ' + e.pct + '%' : 'Not sent'}</p>
                        </div>
                        {e.state === 'error' && e.canRetry && <button type="button" onClick={() => run(e.uid, e.label)} className="flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-bold"><RefreshCw className="w-3.5 h-3.5" />Retry</button>}
                      </div>
                      {e.state === 'sending' && <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-teal-700 transition-all" style={{ width: Math.max(4, e.pct) + '%' }} /></div>}
                      {e.error && <p className="mt-1.5 text-xs font-semibold text-red-800">{e.error}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="text-center text-xs text-slate-600 px-4">Files are encrypted and go only to this PC session.</p>
          </>
        )}
      </main>
    </div>
  );
}
