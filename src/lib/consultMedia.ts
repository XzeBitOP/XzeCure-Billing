/**
 * Browser helpers for clinical media on /dr: shrink photos, pull key frames out of a short clip,
 * and ask /api/consult-media-ai for a draft description. Media never leaves the browser except
 * as these small, compressed frames sent to our own API.
 */

export const MAX_IMAGES = 5;
export const MAX_VIDEO_SECONDS = 10;
/** Small tolerance for clips that report 10.1–10.5 s because of container rounding. */
export const VIDEO_TOLERANCE_SECONDS = 0.5;
export const IMAGE_MAX_SIDE = 1024;
export const FRAME_MAX_SIDE = 640;
export const VIDEO_FRAME_COUNT = 7;

export class MediaError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new MediaError('Could not read this image. Please use a JPEG or PNG photo.', 0));
    img.src = src;
  });
}

function drawScaled(source: CanvasImageSource, width: number, height: number, maxSide: number, quality: number): string {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new MediaError('This browser cannot process images.', 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

/** Resize a photo to at most 1024 px on the long side and re-encode as JPEG (strips EXIF metadata too). */
export async function compressImageFile(file: File, maxSide = IMAGE_MAX_SIDE, quality = 0.82): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    return drawScaled(img, img.naturalWidth || img.width, img.naturalHeight || img.height, maxSide, quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type VideoFrames = { duration: number; frames: Array<{ t: number; image: string }>; poster: string };

function waitEvent(target: HTMLMediaElement, event: string, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new MediaError('Could not read this video. Please try another clip (MP4 or MOV).', 0));
    }, timeoutMs);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new MediaError('Could not read this video. Please try another clip (MP4 or MOV).', 0));
    };
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(event, onOk);
      target.removeEventListener('error', onErr);
    };
    target.addEventListener(event, onOk, { once: true });
    target.addEventListener('error', onErr, { once: true });
  });
}

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      reject(new MediaError('Could not read frames from this video.', 0));
    }, 8000);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.currentTime = t;
  });
}

/**
 * Read a clip's duration and grab evenly spaced JPEG frames (default 7) across it.
 * Throws MediaError with a friendly message when the clip is longer than 10 seconds.
 */
export async function extractVideoFrames(file: File, count = VIDEO_FRAME_COUNT): Promise<VideoFrames> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;
  try {
    await waitEvent(video, 'loadedmetadata');
    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      // Some phone recordings report Infinity until played/seeked to the end.
      await seekTo(video, 1e7).catch(() => undefined);
      duration = video.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) throw new MediaError('Could not read the length of this video. Please try another clip.', 0);
    if (duration > MAX_VIDEO_SECONDS + VIDEO_TOLERANCE_SECONDS) {
      throw new MediaError(`This clip is ${Math.round(duration)} seconds long. Please upload or record a clip of 10 seconds or less.`, 0);
    }
    if (!video.videoWidth) await waitEvent(video, 'loadeddata').catch(() => undefined);
    const frames: Array<{ t: number; image: string }> = [];
    const span = Math.min(duration, MAX_VIDEO_SECONDS + VIDEO_TOLERANCE_SECONDS);
    for (let i = 0; i < count; i++) {
      // Stay just inside the clip so the last frame is not blank.
      const t = Math.min(Math.max(0, span - 0.05), (span * (i + 0.5)) / count);
      await seekTo(video, t);
      frames.push({ t: Math.round(t * 10) / 10, image: drawScaled(video, video.videoWidth, video.videoHeight, FRAME_MAX_SIDE, 0.72) });
    }
    return { duration, frames, poster: frames[0]?.image || '' };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

/** Length of a clip in seconds, without extracting frames. */
export async function readVideoDuration(file: File): Promise<number> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    const loaded = waitEvent(video, 'loadedmetadata', 12000);
    video.src = objectUrl;
    video.load();
    await loaded;
    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      await seekTo(video, 1e7).catch(() => undefined);
      duration = video.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) throw new MediaError('Could not read the length of this video. Please try another clip.', 0);
    if (duration > MAX_VIDEO_SECONDS + VIDEO_TOLERANCE_SECONDS) {
      throw new MediaError(`This video is ${Math.round(duration)} seconds long. Please send a clip of 10 seconds or less.`, 0);
    }
    return duration;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function postJson(url: string, body: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new MediaError('Could not reach the AI service. Check the internet connection, or type the description yourself.', 0);
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !data?.ok) {
    throw new MediaError((typeof data?.error === 'string' && data.error) || 'AI could not describe this media just now. Please type a short description yourself.', res.status);
  }
  return data;
}

export async function describeImage(image: string, context: string, signal?: AbortSignal): Promise<string> {
  const data = await postJson('/api/consult-media-ai', { type: 'image', image, context }, signal);
  return typeof data.description === 'string' ? data.description : '';
}

export async function describeVideoFrames(frames: Array<{ t: number; image: string }>, duration: number, context: string, signal?: AbortSignal): Promise<string> {
  const data = await postJson('/api/consult-media-ai', { type: 'video', frames, duration, context }, signal);
  return typeof data.description === 'string' ? data.description : '';
}
