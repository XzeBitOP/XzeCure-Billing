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
}

import { xzecureLogo } from './logoBase64';

export const initialPrescriptionData: PrescriptionData = {
  id: `RX${Math.floor(Math.random() * 100000)}`,
  date: new Date().toISOString().split('T')[0],
  time: new Date().toTimeString().substring(0, 5),
  organization: {
    type: 'XzeCure', name: 'XzeCure Home Healthcare', phone: '+91 82000 95782 / +91 63551 37969',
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
  diagnosis: { primary: '', secondary: '', differential: '' },
  procedures: { list: [], notes: '' },
  medications: [{ id: '1', name: '', strength: '', dose: '', frequency: '', route: '', timing: '', duration: '', instructions: '' }],
  investigations: '',
  advice: { text: '', chips: [] },
  referral: { type: 'No Referral', reason: '' },
  followUp: { type: 'As Advised', notes: '' },
  redFlags: [],
  disposition: 'Patient Stable',
  remarks: ''
};
