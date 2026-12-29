import type { MutableRefObject } from 'react';
import type { ClinicalImage } from './types';

export type IntakeResult = { ok: true } | { ok: false; full?: boolean; error: string };

export type MediaIntake = {
  addImage: (file: File) => Promise<IntakeResult>;
  addVideo: (file: File) => Promise<IntakeResult>;
  /** Put a waiting photo in place of an existing one (or just add it when there is room). */
  swapImage: (file: File, replaceId: string) => Promise<IntakeResult & { replaced?: ClinicalImage }>;
  replaceVideo: (file: File) => Promise<IntakeResult>;
};
export type MediaIntakeRef = MutableRefObject<MediaIntake | null>;
export type ReportIntakeRef = MutableRefObject<((file: File) => IntakeResult) | null>;
