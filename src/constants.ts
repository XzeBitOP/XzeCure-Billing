export const LOGO_URL = "https://raw.githubusercontent.com/XzeBitOP/SorenAssets/4045adfb36c572eba0c0dd418866d8ddb077a298/Website%20images/IMG_7123.png";
export const QR_URL = "https://raw.githubusercontent.com/XzeBitOP/SorenAssets/98a796cfcf418ae8d1c5cd2802f171175625dfad/XzeCure%20assets/Untitled%20design.png";
export const REVIEW_LINK = "https://share.google/AwVHrXApkOqDDM7KT";
export const REG_NO = "UDYAM-GJ-01-0185229";

export const CONTACT = {
  email: "xzecure2022@gmail.com",
  primaryPhone: "+91 82000 95782",
  secondaryPhone: "+91 63551 37969",
  website: "www.xzecure.com",
  websiteUrl: "https://www.xzecure.com",
};

export const SERVICES_DATA = [
  {
    category: "Doctor Services",
    items: [
      { name: "Doctor Home Visit (Daytime)", price: 999 },
      { name: "Emergency / Night Visit (10pm-7am)", price: 1499 },
      { name: "Tele / Video Consultation", price: 499 },
    ],
  },
  {
    category: "Nursing Services",
    items: [
      { name: "Nursing Visit (Inj/Dressing/IV)", price: 400 },
      { name: "12-hour Nursing Shift", price: 1200 },
      { name: "24-hour Nursing Care", price: 2200 },
      { name: "ICU-trained Nurse (Shift)", price: 1500 },
    ],
  },
  {
    category: "Physiotherapy",
    items: [
      { name: "Physiotherapy Consultation", price: 400 },
      { name: "Follow-up Physio Session", price: 600 },
      { name: "Physio Package (10 sessions)", price: 3999 },
    ],
  },
  {
    category: "Procedures & Tests",
    items: [
      { name: "Nebulisation at Home", price: 99 },
      { name: "ECG at Home", price: 199 },
      { name: "IV / Injection at Home", price: 99 },
      { name: "Wound Dressing", price: 199 },
      { name: "Blood Sample Collection", price: 149 },
    ],
  },
];

export function newInvoiceNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
  return `INV-${y}${m}${d}-${rand}`;
}
