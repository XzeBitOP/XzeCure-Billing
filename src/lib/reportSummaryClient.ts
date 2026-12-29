/** Client for POST /api/report-summary. Sends only scrubbed report text or scrubbed scanned page images. */
import { compressImageFile } from './consultMedia';
import type { ExtractedReport } from '../utils/pdfReportExtractor';
import type { ReportAttachment } from '../components/emr/types';

export type ReportSummaryResponse = {
  reportTitle: string;
  importantFindings: string[];
  summaryText: string;
  isLargeReport: boolean;
  normalNote?: string;
};

export class ReportSummaryError extends Error {}

/** A photo of a paper report, read by AI the same way as a scanned one-page PDF. The original file name is not sent. */
export async function extractReportImage(file: File): Promise<ExtractedReport> {
  const base64 = await compressImageFile(file, 1600, 0.8);
  return { fileName: 'Report photo', pageCount: 1, text: '', condensed: false, keptPages: [], scanned: true, images: [{ base64, mimeType: 'image/jpeg' }] };
}

export async function requestReportSummary(
  report: ExtractedReport,
  ctx: { patientAge?: string; patientSex?: string; chiefComplaints?: string },
  signal?: AbortSignal,
): Promise<ReportSummaryResponse> {
  let res: Response;
  try {
    res = await fetch('/api/report-summary', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        fileName: report.fileName,
        pageCount: report.pageCount,
        text: report.text || undefined,
        images: report.images.length ? report.images : undefined,
        patientAge: ctx.patientAge || undefined,
        patientSex: ctx.patientSex || undefined,
        chiefComplaints: ctx.chiefComplaints || undefined,
      }),
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new ReportSummaryError('Could not reach the AI service. Check the internet connection and retry.');
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: ReportSummaryResponse; error?: string } | null;
  if (res.status === 401) throw new ReportSummaryError('Please sign in again to analyse reports.');
  if (!res.ok || !data?.ok || !data.result) throw new ReportSummaryError(data?.error || 'AI could not summarise this report just now. Retry, or type the key findings yourself.');
  return data.result;
}

/** Reports that are ticked for the consultation PDF and have summary text. */
export function includedReports(reports: ReportAttachment[] | undefined): ReportAttachment[] {
  return (reports || []).filter((r) => r.include && r.summaryText.trim());
}

/** Anonymized key findings text for the Live AI assistant (summaries are built from scrubbed report text). */
export function reportFindingsForAi(reports: ReportAttachment[] | undefined): string {
  return (reports || [])
    .filter((r) => r.status === 'ready' || r.summaryText.trim())
    .map((r) => {
      const body = [r.summaryText.trim(), r.normalNote?.trim() || ''].filter(Boolean).join(' ');
      return body ? (r.reportTitle.trim() ? r.reportTitle.trim() + ': ' : '') + body : '';
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);
}
