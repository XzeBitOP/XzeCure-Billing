import { fromB64 } from './captureLink';
export { compressImageFile, readVideoDuration } from './consultMedia';

export function fromDataUrl(url: string): Blob {
  return new Blob([fromB64(url.slice(url.indexOf(',') + 1))], { type: 'image/jpeg' });
}
