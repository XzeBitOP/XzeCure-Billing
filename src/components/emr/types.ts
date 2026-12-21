export interface Medication {
  id: string;
  name: string;
  strength: string;
  dose: string;
  frequency: string;
  route: string;
  timing: string;
  duration: string;
  instructions: string;
}

export interface ClinicalImage {
  id: string;
  url: string;
  caption: string;
  site: string;
  notes: string;
  /** Doctor-finalized short description (drafted by AI, editable). Printed under the photo. */
  description?: string;
}

/** Clinical video: only the doctor-finalized description is kept. The video itself is never stored or printed. */
export interface ClinicalVideoNote {
  description: string;
  /** Clip length in seconds, for the on-screen label only. */
  durationSec: number;
}

/** One attached patient report PDF and its AI key-findings summary (kept only in memory on this page). */
export interface ReportAttachment {
  id: string;
  /** Display name (identifiers scrubbed). */
  fileName: string;
  pageCount: number;
  status: 'extracting' | 'analyzing' | 'ready' | 'error';
  error?: string;
  /** Large report whose text was condensed before AI analysis. */
  condensed: boolean;
  /** Scanned PDF read from page images. */
  scanned: boolean;
  reportTitle: string;
  importantFindings: string[];
  /** Editable summary printed on the consultation PDF when included. */
  summaryText: string;
  normalNote?: string;
  include: boolean;
}

export interface PrescriptionData {
  id: string;
  date: string;
  time: string;
  organization: {
    type: 'XzeCure' | 'DocHome' | 'ThirdParty' | 'Custom';
    name: string;
    phone: string;
    email: string;
    website: string;
    address: string;
    logoUrl: string | null;
  };
  doctor: {
    visitingName: string;
    visitingDesignation: string;
    treatingName: string;
    treatingDesignation: string;
    treatingHospital: string;
    referredByName: string;
    referredByDesignation: string;
  };
  visitInfo: { type: string; };
  patient: {
    name: string;
    age: string;
    gender: string;
    dob: string;
    mobile: string;
    address: string;
    heightFeet: string;
    heightInches: string;
    weightKg: string;
  };
  vitals: {
    bp: string; pulse: string; rr: string; temp: string;
    spo2: string; rbs: string; pain: string; gcs: string;
  };
  complaints: string;
  history: { conditions: string[]; additional: string; };
  examination: {
    general: string; cvs: string; rs: string; cns: string; abdomen: string; local: string;
  };
  images: ClinicalImage[];
  videoNote: ClinicalVideoNote;
  diagnosis: { primary: string; secondary: string; differential: string; };
  procedures: { list: string[]; notes: string; };
  medications: Medication[];
  investigations: string;
  advice: { text: string; chips: string[]; };
  referral: { type: string; reason: string; };
  followUp: { type: string; notes: string; };
  redFlags: string[];
  disposition: string;
  remarks: string;
  /** Suggested management: monitoring, referrals, follow-up plan. */
  management: string;
  /** Attached patient report PDFs with AI key findings. */
  reports: ReportAttachment[];
}

import { xzecureLogo } from './logoBase64';

/** A blank record with a fresh ID, today's date and the current time. */
export function createInitialPrescription(): PrescriptionData {
  const now = new Date();
  return {
  id: `RX${Math.floor(10000 + Math.random() * 90000)}`,
  date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
  time: now.toTimeString().substring(0, 5),
  organization: {
    type: 'XzeCure', name: 'XzeCure', phone: '+91 82000 95782 / +91 63551 37969',
    email: 'xzecure2022@gmail.com', website: 'www.xzecure.com', address: 'Ahmedabad, Gujarat', logoUrl: xzecureLogo
  },
  doctor: { visitingName: '', visitingDesignation: '', treatingName: '', treatingDesignation: '', treatingHospital: '', referredByName: '', referredByDesignation: '' },
  visitInfo: { type: 'Initial Home Visit' },
  patient: { name: '', age: '', gender: 'Male', dob: '', mobile: '', address: '', heightFeet: '', heightInches: '', weightKg: '' },
  vitals: { bp: '', pulse: '', rr: '', temp: '', spo2: '', rbs: '', pain: '', gcs: '' },
  complaints: '',
  history: { conditions: [], additional: '' },
  examination: { general: '', cvs: '', rs: '', cns: '', abdomen: '', local: '' },
  images: [],
  videoNote: { description: '', durationSec: 0 },
  diagnosis: { primary: '', secondary: '', differential: '' },
  procedures: { list: [], notes: '' },
  medications: [{ id: '1', name: '', strength: '', dose: '', frequency: '', route: '', timing: '', duration: '', instructions: '' }],
  investigations: '',
  advice: { text: '', chips: [] },
  referral: { type: 'No Referral', reason: '' },
  followUp: { type: 'As Advised', notes: '' },
  redFlags: [],
  disposition: 'Patient Stable',
  remarks: '',
  management: '',
  reports: []
  };
}

/**
 * Next patient: clear every patient and clinical field, but keep the practice (organization)
 * and doctor details so the doctor does not retype them between patients.
 * Nothing is saved anywhere: this only resets what is on screen.
 */
export function nextPatientFrom(prev: PrescriptionData): PrescriptionData {
  const fresh = createInitialPrescription();
  return { ...fresh, organization: prev.organization, doctor: prev.doctor };
}

/** True when any patient or clinical field has content (used to ask before clearing). */
export function hasPatientContent(d: PrescriptionData): boolean {
  const blank = createInitialPrescription();
  const strip = (x: PrescriptionData) => ({ ...x, id: '', date: '', time: '', organization: null, doctor: null });
  return JSON.stringify(strip(d)) !== JSON.stringify(strip(blank));
}
