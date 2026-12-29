/**
 * Builds a PDF file of the consultation record for the offline folder, from the same HTML that is printed.
 * The browser's own print dialog cannot hand a file back to the page, so this copy is a high-resolution
 * rendering of that layout with an invisible text layer, which keeps it searchable.
 */

const W = 794, H = 1123, TOP = 45, BOTTOM = 38; // A4 at 96 dpi; 12 mm and 10 mm margins

type Span = { top: number; bottom: number };

/** Chooses where to cut a tall layout so that blocks stay whole whenever they fit on a page. */
export function paginate(total: number, spans: Span[], first = H - BOTTOM, rest = H - TOP - BOTTOM): Span[] {
  const pages: Span[] = [];
  let y = 0;
  while (y < total - 1) {
    const room = pages.length ? rest : first;
    let cut = y + room;
    if (cut < total) {
      for (let i = 0; i < 6; i++) {
        const hit = spans.filter((s) => s.top < cut - 1 && s.bottom > cut + 1 && s.bottom - s.top <= room && s.top > y + 60);
        if (!hit.length) break;
        cut = Math.min(...hit.map((s) => s.top));
      }
    } else cut = total;
    pages.push({ top: y, bottom: cut });
    y = cut;
  }
  return pages;
}

const latin = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₹/g, 'Rs.').replace(/•/g, '*').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

type Run = { text: string; x: number; y: number; w: number; h: number; size: number };

function textRuns(root: HTMLElement): Run[] {
  const base = root.getBoundingClientRect();
  const runs: Run[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const s = n.nodeValue || '';
    const el = n.parentElement;
    if (!el || !s.trim()) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize) || 12;
    let cur: Run | null = null;
    for (const m of s.matchAll(/\S+/g)) {
      range.setStart(n, m.index!); range.setEnd(n, m.index! + m[0].length);
      const r = range.getBoundingClientRect();
      if (!r.width) continue;
      const word = latin(style.textTransform === 'uppercase' ? m[0].toUpperCase() : m[0]);
      const x = r.left - base.left, y = r.top - base.top;
      if (cur && Math.abs(cur.y - y) < 3) { cur.text += ' ' + word; cur.w = x + r.width - cur.x; }
      else { cur = { text: word, x, y, w: r.width, h: r.height, size }; runs.push(cur); }
    }
  }
  return runs.filter((r) => r.text.trim());
}

let fontCss: Promise<string> | undefined;
/** The page's web font, inlined so the copy wraps text exactly like the measured layout. */
function embeddedFont(): Promise<string> {
  fontCss ??= (async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="fonts.googleapis.com"]');
    if (!link) return '';
    const signal = AbortSignal.timeout(5000);
    const css = await (await fetch(link.href, { signal, referrerPolicy: 'no-referrer' })).text();
    const faces = css.split('/*').filter((f) => f.trim().startsWith('latin */') || f.trim().startsWith('latin-ext */'));
    const files = new Map<string, string>();
    let out = '';
    for (const face of faces) {
      const url = /url\((https:[^)]+)\)/.exec(face)?.[1];
      if (!url) continue;
      if (!files.has(url)) {
        const blob = await (await fetch(url, { signal, referrerPolicy: 'no-referrer' })).blob();
        files.set(url, await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); }));
      }
      out += face.slice(face.indexOf('*/') + 2).replace(url, files.get(url)!);
    }
    return out;
  })().catch(() => { fontCss = undefined; return ''; });
  return fontCss;
}

export type ArchiveJob = Promise<Blob>;

/** Snapshot is taken synchronously, before the returned promise does any slow work. */
export function renderArchivePdf(source: HTMLElement, info: { fit: number; left: string; right: string; title: string }): ArchiveJob {
  const runs = textRuns(source);
  const base = source.getBoundingClientRect();
  const span = (el: Element): Span => { const r = el.getBoundingClientRect(); return { top: r.top - base.top, bottom: r.bottom - base.top }; };
  const body = source.querySelector('.rx-body');
  const spans: Span[] = [span(source.lastElementChild!)];
  for (const c of Array.from(body?.children || [])) {
    if (c.matches('.rx-meds') || c.querySelector('.rx-media-item')) {
      const inner = Array.from(c.querySelectorAll('tr, .rx-media-item')).map(span).sort((a, b) => a.top - b.top);
      spans.push(...inner);
      if (inner[0]) spans.push({ top: span(c).top, bottom: inner[0].bottom }); // keep the heading with its first row
    } else spans.push(span(c));
  }
  for (const r of runs) spans.push({ top: r.y, bottom: r.y + r.h });
  // The print layout trims page 1 to 286 mm; move the pinned footer up to match.
  const bodyBottom = body ? span(body).bottom + (parseFloat(getComputedStyle(body).marginBottom) || 0) : H;
  const footH = spans[0].bottom - spans[0].top;
  const total = Math.ceil(Math.max(H - BOTTOM, bodyBottom + footH));
  const shift = total < spans[0].bottom ? spans[0].bottom - total : 0;
  for (const r of runs) if (r.y >= spans[0].top) r.y -= shift;
  spans.splice(0, Infinity, ...spans.map((s) => (s.top >= spans[0].top - 0.5 ? { top: s.top - shift, bottom: s.bottom - shift } : s)));

  const holder = document.createElement('div');
  holder.className = 'print:hidden';
  holder.style.cssText = 'position:fixed;left:-20000px;top:0;width:794px;background:#fff;';
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.style.minHeight = total + 'px';
  clone.style.margin = '0';
  holder.appendChild(clone);
  document.body.appendChild(holder);

  return (async () => {
    try {
      const [{ toCanvas }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
      const ratio = Math.max(1, Math.min(2, 16000 / total));
      const fontEmbedCSS = await embeddedFont();
      const canvas = await toCanvas(clone, { ...(fontEmbedCSS ? { fontEmbedCSS } : { skipFonts: true }), width: W, height: total, pixelRatio: ratio, backgroundColor: '#fff', style: { margin: '0' } });
      const k = canvas.width / W;
      const fitted = info.fit < 1 && total > H - BOTTOM && total * info.fit <= H - BOTTOM + 4;
      const pages = fitted ? [{ top: 0, bottom: total }] : paginate(total, spans);
      const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
      doc.setProperties({ title: info.title });
      const u = 595.28 / W;
      pages.forEach((p, i) => {
        if (i) doc.addPage();
        const sc = fitted ? info.fit : 1;
        const off = i ? TOP : 0;
        const part = document.createElement('canvas');
        part.width = canvas.width; part.height = Math.max(1, Math.round((p.bottom - p.top) * k));
        part.getContext('2d')!.drawImage(canvas, 0, Math.round(p.top * k), part.width, part.height, 0, 0, part.width, part.height);
        doc.addImage(part.toDataURL('image/jpeg', 0.88), 'JPEG', 0, off * u, W * sc * u, (p.bottom - p.top) * sc * u, undefined, 'FAST');
        doc.setFont('helvetica', 'normal');
        for (const r of runs) {
          if (r.y < p.top || r.y >= p.bottom) continue;
          const fs = r.size * sc * u;
          doc.setFontSize(fs);
          const natural = doc.getTextWidth(r.text);
          doc.text(r.text, r.x * sc * u, (off + (r.y - p.top) * sc) * u, { baseline: 'top', renderingMode: 'invisible', horizontalScale: natural ? (r.w * sc * u) / natural : 1 });
        }
        doc.setFontSize(8);
        if (i) {
          doc.setTextColor(30, 58, 138); doc.setFont('helvetica', 'bold');
          doc.text(latin(info.left), 24, 22);
          doc.setTextColor(71, 85, 105); doc.setFont('helvetica', 'normal');
          doc.text(latin(info.right), 571, 22, { align: 'right' });
          doc.setDrawColor(30, 64, 175); doc.setLineWidth(0.6); doc.line(24, 27, 571, 27);
        }
        doc.setTextColor(71, 85, 105);
        doc.text('Page ' + (i + 1) + ' of ' + pages.length, 297.6, 830, { align: 'center' });
      });
      canvas.width = 0;
      return doc.output('blob');
    } finally { holder.remove(); }
  })();
}
