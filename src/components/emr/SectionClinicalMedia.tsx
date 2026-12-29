import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Film, Image as ImageIcon, Loader2, RefreshCw, Trash2, Upload, Video } from 'lucide-react';
import { PrescriptionData, ClinicalImage } from './types';
import { Card, textareaCls } from './ui';
import type { IntakeResult, MediaIntakeRef } from './phoneIntake';
import {
  MAX_IMAGES,
  MediaError,
  compressImageFile,
  describeImage,
  describeVideoFrames,
  extractVideoFrames,
} from '../../lib/consultMedia';

type Props = { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void; intakeRef?: MediaIntakeRef };

type MediaStatus = { state: 'idle' | 'analyzing' | 'error'; message?: string };

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const btnCls =
  'relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-green-200';

/** Short anonymized context for the vision model: complaints and local exam only. */
function mediaContext(data: PrescriptionData): string {
  return [data.complaints.trim(), data.examination.local.trim() ? `Local exam: ${data.examination.local.trim()}` : ''].filter(Boolean).join('\n').slice(0, 600);
}

export default function SectionClinicalMedia({ data, update, intakeRef }: Props) {
  const [imageStatus, setImageStatus] = useState<Record<string, MediaStatus>>({});
  const [videoStatus, setVideoStatus] = useState<MediaStatus>({ state: 'idle' });
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [videoFrames, setVideoFrames] = useState<Array<{ t: number; image: string }>>([]);
  const [notice, setNotice] = useState<string>('');

  // Always read the latest record inside async callbacks.
  const dataRef = useRef(data);
  dataRef.current = data;
  const imageAborts = useRef<Record<string, AbortController>>({});
  const videoAbort = useRef<AbortController | null>(null);

  useEffect(() => () => {
    Object.values(imageAborts.current).forEach((c) => c.abort());
    videoAbort.current?.abort();
  }, []);
  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  const setImgStatus = (id: string, status: MediaStatus) => setImageStatus((s) => ({ ...s, [id]: status }));

  const patchImage = (id: string, patch: Partial<ClinicalImage>) => {
    dataRef.current = { ...dataRef.current, images: dataRef.current.images.map((img) => (img.id === id ? { ...img, ...patch } : img)) };
    update({ images: dataRef.current.images });
  };

  const analyzeImage = async (id: string, url: string) => {
    imageAborts.current[id]?.abort();
    const ctrl = new AbortController();
    imageAborts.current[id] = ctrl;
    setImgStatus(id, { state: 'analyzing' });
    try {
      const description = await describeImage(url, mediaContext(dataRef.current), ctrl.signal);
      // A fresh AI draft replaces the box; the doctor can edit it afterwards.
      if (dataRef.current.images.some((i) => i.id === id)) patchImage(id, { description });
      setImgStatus(id, { state: 'idle' });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setImgStatus(id, { state: 'error', message: err instanceof MediaError ? err.message : 'AI could not describe this image. Please type a short description.' });
    }
  };

  const onImagesPicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setNotice('');
    const room = MAX_IMAGES - dataRef.current.images.length;
    if (room <= 0) {
      setNotice(`Maximum ${MAX_IMAGES} images. Remove one to add another.`);
      return;
    }
    const picked = files.slice(0, room);
    if (files.length > room) setNotice(`Only ${MAX_IMAGES} images are allowed, so ${picked.length} of ${files.length} were added.`);
    const added: ClinicalImage[] = [];
    for (const file of picked) {
      try {
        const url = await compressImageFile(file);
        added.push({ id: newId(), url, caption: '', site: '', notes: '', description: '' });
      } catch (err) {
        setNotice(err instanceof MediaError ? err.message : 'Could not read one of the photos.');
      }
    }
    if (!added.length) return;
    update({ images: [...dataRef.current.images, ...added] });
    // Analyze in parallel; each image gets its own draft.
    added.forEach((img) => void analyzeImage(img.id, img.url));
  };

  const removeImage = (id: string) => {
    imageAborts.current[id]?.abort();
    delete imageAborts.current[id];
    update({ images: dataRef.current.images.filter((i) => i.id !== id) });
    setImageStatus((s) => {
      const next = { ...s };
      delete next[id];
      return next;
    });
  };

  const analyzeVideo = async (frames: Array<{ t: number; image: string }>, duration: number) => {
    videoAbort.current?.abort();
    const ctrl = new AbortController();
    videoAbort.current = ctrl;
    setVideoStatus({ state: 'analyzing' });
    try {
      const description = await describeVideoFrames(frames, duration, mediaContext(dataRef.current), ctrl.signal);
      update({ videoNote: { description, durationSec: Math.round(duration * 10) / 10 } });
      setVideoStatus({ state: 'idle' });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setVideoStatus({ state: 'error', message: err instanceof MediaError ? err.message : 'AI could not describe this clip. Please type a short description.' });
    }
  };

  const onVideoPicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice('');
    setVideoStatus({ state: 'analyzing' });
    try {
      const { duration, frames } = await extractVideoFrames(file);
      setVideoUrl(URL.createObjectURL(file));
      setVideoDuration(duration);
      setVideoFrames(frames);
      update({ videoNote: { description: '', durationSec: Math.round(duration * 10) / 10 } });
      await analyzeVideo(frames, duration);
    } catch (err) {
      setVideoStatus({ state: 'idle' });
      setNotice(err instanceof MediaError ? err.message : 'Could not read this video.');
    }
  };

  const removeVideo = () => {
    videoAbort.current?.abort();
    setVideoUrl('');
    setVideoDuration(0);
    setVideoFrames([]);
    setVideoStatus({ state: 'idle' });
    update({ videoNote: { description: '', durationSec: 0 } });
  };

  const full = data.images.length >= MAX_IMAGES;
  const hasVideo = !!videoUrl || !!data.videoNote.description.trim();

  // Files arriving from a connected phone go through the same steps as files picked here.
  const setImages = (images: ClinicalImage[]) => {
    dataRef.current = { ...dataRef.current, images };
    update({ images });
  };
  const takeImage = async (file: File, replaceId?: string): Promise<IntakeResult & { replaced?: ClinicalImage }> => {
    let url: string;
    try {
      url = await compressImageFile(file);
    } catch (err) {
      return { ok: false, error: err instanceof MediaError ? err.message : 'Could not read this photo.' };
    }
    const cur = dataRef.current.images;
    const img: ClinicalImage = { id: newId(), url, caption: '', site: '', notes: '', description: '' };
    const replaced = cur.length >= MAX_IMAGES ? cur.find((i) => i.id === replaceId) : undefined;
    if (replaced) {
      imageAborts.current[replaced.id]?.abort();
      setImages(cur.map((i) => (i.id === replaced.id ? img : i)));
    } else if (cur.length >= MAX_IMAGES) {
      return { ok: false, full: true, error: `All ${MAX_IMAGES} image slots are full.` };
    } else setImages([...cur, img]);
    setNotice('');
    void analyzeImage(img.id, img.url);
    return { ok: true, replaced };
  };
  const videoBusy = useRef(false);
  const takeVideo = async (file: File, replace: boolean): Promise<IntakeResult> => {
    if (!replace && (videoBusy.current || videoUrl || dataRef.current.videoNote.description.trim())) return { ok: false, full: true, error: 'A video is already attached.' };
    videoBusy.current = true;
    try {
      const { duration, frames } = await extractVideoFrames(file);
      setNotice('');
      setVideoUrl(URL.createObjectURL(file));
      setVideoDuration(duration);
      setVideoFrames(frames);
      update({ videoNote: { description: '', durationSec: Math.round(duration * 10) / 10 } });
      void analyzeVideo(frames, duration);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof MediaError ? err.message : 'Could not read this video.' };
    } finally {
      videoBusy.current = false;
    }
  };
  if (intakeRef) intakeRef.current = { addImage: (f) => takeImage(f), addVideo: (f) => takeVideo(f, false), swapImage: (f, id) => takeImage(f, id), replaceVideo: (f) => takeVideo(f, true) };

  return (
    <Card
      title="Clinical images & video"
      icon={<ImageIcon className="w-4 h-4 text-green-600" />}
      subtitle="Up to 5 photos and one clip of 10 seconds or less. AI drafts a short description; edit it as you see fit. Photos print on the record with your description; for video only the description prints."
    >
      {notice && (
        <p role="alert" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {notice}
        </p>
      )}

      {/* Images */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs font-black uppercase tracking-wider text-slate-600">
          Images <span className="ml-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{data.images.length} / {MAX_IMAGES} images</span>
        </span>
        <label className={`${btnCls} ${full ? 'pointer-events-none opacity-40' : ''}`}>
          <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Upload from computer / gallery
          <input type="file" accept="image/*" multiple disabled={full} onChange={onImagesPicked} className="sr-only" aria-label="Upload images from computer or gallery" />
        </label>
        <label className={`${btnCls} ${full ? 'pointer-events-none opacity-40' : ''}`}>
          <Camera className="w-3.5 h-3.5" aria-hidden="true" /> Take photo
          <input type="file" accept="image/*" capture="environment" disabled={full} onChange={onImagesPicked} className="sr-only" aria-label="Take a photo with the camera" />
        </label>
      </div>

      {data.images.length === 0 ? (
        <p className="mt-3 text-xs text-slate-400">No images added.</p>
      ) : (
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.images.map((img, idx) => {
            const st = imageStatus[img.id] || { state: 'idle' };
            return (
              <div key={img.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex gap-3">
                  <img src={img.url} alt={`Clinical image ${idx + 1}`} className="h-24 w-24 shrink-0 rounded-lg border border-slate-200 bg-white object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label htmlFor={`img-desc-${img.id}`} className="text-[11px] font-bold text-slate-600">
                        Image {idx + 1} description
                      </label>
                      <button type="button" aria-label={`Remove image ${idx + 1}`} onClick={() => removeImage(img.id)} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {st.state === 'analyzing' ? (
                      <div className="flex min-h-[64px] items-center gap-2 rounded-lg border border-dashed border-violet-300 bg-violet-50 px-3 text-xs font-semibold text-violet-800" aria-live="polite">
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Analyzing with AI...
                      </div>
                    ) : (
                      <textarea
                        id={`img-desc-${img.id}`}
                        rows={5}
                        placeholder="Short description of what is seen…"
                        className={`${textareaCls} field-sizing-content min-h-24 text-xs`}
                        value={img.description ?? ''}
                        onChange={(e) => patchImage(img.id, { description: e.target.value })}
                      />
                    )}
                    {st.state === 'error' && !img.description?.trim() && <p className="mt-1 text-[11px] font-semibold text-red-700">{st.message}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        onClick={() => analyzeImage(img.id, img.url)}
                        disabled={st.state === 'analyzing'}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-violet-200 bg-white px-2 py-1 text-[11px] font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" /> Re-analyze
                      </button>
                      <span className="text-[11px] text-slate-400">Editable. Prints with the photo.</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Video */}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto text-xs font-black uppercase tracking-wider text-slate-600">
            Video <span className="ml-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{hasVideo ? 1 : 0} / 1</span>
          </span>
          <label className={`${btnCls} ${hasVideo ? 'pointer-events-none opacity-40' : ''}`}>
            <Film className="w-3.5 h-3.5" aria-hidden="true" /> Upload video (≤10s)
            <input type="file" accept="video/*" disabled={hasVideo} onChange={onVideoPicked} className="sr-only" aria-label="Upload a video of 10 seconds or less" />
          </label>
          <label className={`${btnCls} ${hasVideo ? 'pointer-events-none opacity-40' : ''}`}>
            <Video className="w-3.5 h-3.5" aria-hidden="true" /> Record video (≤10s)
            <input type="file" accept="video/*" capture="environment" disabled={hasVideo} onChange={onVideoPicked} className="sr-only" aria-label="Record a video of 10 seconds or less" />
          </label>
        </div>

        {!hasVideo ? (
          <p className="mt-3 text-xs text-slate-400">No video added. Useful for gait, tremor, breathing effort or joint movement.</p>
        ) : (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              {videoUrl ? (
                <video src={videoUrl} controls playsInline muted className="max-h-72 w-full max-w-[260px] rounded-lg border border-slate-200 bg-black object-contain sm:w-56" />
              ) : (
                <div className="flex h-28 w-full max-w-[260px] items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400 sm:w-56">Clip not kept</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <label htmlFor="video-desc" className="text-[11px] font-bold text-slate-600">
                    Video description {videoDuration ? <span className="font-normal text-slate-400">({videoDuration.toFixed(1)} s clip)</span> : null}
                  </label>
                  <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">Description only — video is not attached to PDF</span>
                  <button type="button" aria-label="Remove video" onClick={removeVideo} className="ml-auto text-slate-400 hover:text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {videoStatus.state === 'analyzing' ? (
                  <div className="flex min-h-[64px] items-center gap-2 rounded-lg border border-dashed border-violet-300 bg-violet-50 px-3 text-xs font-semibold text-violet-800" aria-live="polite">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Analyzing 10s clip...
                  </div>
                ) : (
                  <textarea
                    id="video-desc"
                    rows={5}
                    placeholder="Short description of the movement or finding seen in the clip…"
                    className={`${textareaCls} field-sizing-content min-h-24 text-xs`}
                    value={data.videoNote.description}
                    onChange={(e) => update({ videoNote: { ...data.videoNote, description: e.target.value } })}
                  />
                )}
                {videoStatus.state === 'error' && !data.videoNote.description.trim() && <p className="mt-1 text-[11px] font-semibold text-red-700">{videoStatus.message}</p>}
                {videoFrames.length > 0 && (
                  <div className="mt-1.5">
                    <button
                      type="button"
                      onClick={() => analyzeVideo(videoFrames, videoDuration)}
                      disabled={videoStatus.state === 'analyzing'}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-violet-200 bg-white px-2 py-1 text-[11px] font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-40"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" /> Re-analyze
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
