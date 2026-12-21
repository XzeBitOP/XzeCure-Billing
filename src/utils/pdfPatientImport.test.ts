import { describe, expect, it } from "vitest";
import { findDate, findTime, importedFieldLabels, itemsToLines, parsePatientPdfText } from "./pdfPatientImport";

// Lines as rebuilt by itemsToLines from a Chrome "Save as PDF" XzeCure consultation note.
const consultation = [
  "XzeCure",
  "Ahmedabad, Gujarat",
  "📞 +91 82000 95782 / +91 63551 37969  |  ✉️ xzecure2022@gmail.com  |  🌐 www.xzecure.com  |  Home Visit Record",
  "Record ID: RX34958",
  "Date: 2026-12-18",
  "Time: 18:30",
  "Initial Home Visit",
  "Doctor  |  Treating Consultant",
  "Dr Kenil Shah  |  Dr Arth Shah",
  "Patient Information",
  "Name  |  Age/Gender  |  Mobile",
  "Ramesh Sharma  |  45Y / Male  |  9876543210",
  "Address  |  Height  |  Weight  |  DOB",
  "12, Satellite Road, Ahmedabad  |  5'8\"  |  72 kg  |  1981-03-04",
  "Vital Signs",
  "BP  |  Pulse  |  RR  |  Temp  |  SpO2  |  RBS  |  Pain  |  GCS",
  "130/80  |  88  |  18  |  99.1  |  97  |  142  |  -  |  15",
  "Presenting Complaints",
  "Fever for 3 days with chills",
  "Cough since yesterday",
  "Medical History",
  "Diabetes, Hypertension",
  "Clinical Examination",
  "General: Conscious, oriented  |  CVS: S1 S2 normal",
  "RS: Bilateral air entry equal",
  "Diagnosis",
  "Primary: Acute viral fever",
  "Secondary: Type 2 DM",
  "Rx Medications",
  "Medicine  |  Dose  |  Freq  |  Timing  |  Duration",
  "Paracetamol (650 mg)  |  1 tab  |  TDS  |  After food  |  3 days",
  "Note: If fever > 100F",
  "Azithromycin (500 mg)  |  1 tab  |  OD  |  After food  |  3 days",
  "Suggested Treatment",
  "Drink plenty of fluids. Rest.",
  "Suggested Management",
  "Review after 3 days",
  "Follow-up:  |  Disposition:",
  "As Advised  |  Patient Stable",
  "Patient / Attendant Signature  |  Doctor’s Stamp & Signature",
];

// Lines from an XzeCure jsPDF bill.
const bill = [
  "XzeCure",
  "QUALITY HOME HEALTHCARE",
  "INVOICE: INV-20261215-123  |  DATE: 2026-12-15",
  "SERVICE PROVIDER:  |  PATIENT INFORMATION:",
  "XzeCure Medical Response Unit  |  Meena Patel",
  "Dr. Kenil Shah  |  Phone: 9123456780",
  "Details: 62Y / Female",
  "Address: B-204, Shivalik Heights, Prahladnagar,",
  "Ahmedabad",
  "#  |  Description of Services  |  Price  |  Qty  |  Amount",
  "1  |  Doctor Home Visit (Daytime)  |  ₹ 999  |  1  |  ₹ 999",
  "2  |  Blood Sample Collection  |  ₹ 149  |  2  |  ₹ 298",
  "Subtotal:  |  1,297",
  "TOTAL PAYABLE:  |  1,297",
];

const lab = [
  "Sunrise Multispeciality Hospital",
  "Discharge Summary",
  "Patient Name : Mr. Kiran Desai  |  UHID: 445566",
  "Age/Sex : 58 Yrs / M",
  "Mobile No : +91 99887 76655",
  "Address : 7 Navrangpura, Ahmedabad",
  "Date of Admission : 10/12/2026 09:15 AM",
  "Diagnosis : Community acquired pneumonia",
];

// What pdf.js gives for the consultation layout when labels sit above values in columns.
const consultationColumns = consultation;

describe("parsePatientPdfText", () => {
  it("reads an XzeCure consultation PDF including clinical details", () => {
    const p = parsePatientPdfText(consultationColumns);
    expect(p.kind).toBe("xzecure-consultation");
    expect(p.name).toBe("Ramesh Sharma");
    expect(p.age).toBe("45");
    expect(p.sex).toBe("Male");
    expect(p.phone).toBe("9876543210");
    expect(p.address).toBe("12, Satellite Road, Ahmedabad");
    expect(p.dob).toBe("1981-03-04");
    expect(p.heightFeet).toBe("5");
    expect(p.heightInches).toBe("8");
    expect(p.weightKg).toBe("72");
    expect(p.date).toBe("2026-12-18");
    expect(p.time).toBe("18:30");
    expect(p.vitals).toMatchObject({ bp: "130/80", pulse: "88", rr: "18", temp: "99.1", spo2: "97", rbs: "142", gcs: "15" });
    expect(p.vitals.pain).toBeUndefined();
    expect(p.complaints).toBe("Fever for 3 days with chills\nCough since yesterday");
    expect(p.examination).toMatchObject({ general: "Conscious, oriented", cvs: "S1 S2 normal", rs: "Bilateral air entry equal" });
    expect(p.diagnosisPrimary).toBe("Acute viral fever");
    expect(p.diagnosisSecondary).toBe("Type 2 DM");
    expect(p.medications.map((m) => [m.name, m.strength, m.dose, m.frequency, m.duration, m.instructions])).toEqual([
      ["Paracetamol", "650 mg", "1 tab", "TDS", "3 days", "If fever > 100F"],
      ["Azithromycin", "500 mg", "1 tab", "OD", "3 days", ""],
    ]);
    expect(p.advice).toBe("Drink plenty of fluids. Rest.");
    expect(p.management).toBe("Review after 3 days");
    expect(importedFieldLabels(p, "consultation")).toContain("Medications");
  });

  it("reads an XzeCure bill PDF including items", () => {
    const p = parsePatientPdfText(bill);
    expect(p.kind).toBe("xzecure-bill");
    expect(p.name).toBe("Meena Patel");
    expect(p.phone).toBe("9123456780");
    expect(p.age).toBe("62");
    expect(p.sex).toBe("Female");
    expect(p.address).toBe("B-204, Shivalik Heights, Prahladnagar, Ahmedabad");
    expect(p.date).toBe("2026-12-15");
    expect(p.billItems).toEqual([
      { name: "Doctor Home Visit (Daytime)", price: 999, qty: 1 },
      { name: "Blood Sample Collection", price: 149, qty: 2 },
    ]);
  });

  it("reads a generic hospital discharge / lab PDF", () => {
    const p = parsePatientPdfText(lab);
    expect(p.kind).toBe("generic");
    expect(p.name).toBe("Kiran Desai");
    expect(p.age).toBe("58");
    expect(p.sex).toBe("Male");
    expect(p.phone).toBe("9988776655");
    expect(p.address).toBe("7 Navrangpura, Ahmedabad");
    expect(p.date).toBe("2026-12-10");
    expect(p.time).toBe("09:15");
    expect(p.diagnosisPrimary).toBe("Community acquired pneumonia");
  });

  it("flags empty / scanned PDFs", () => {
    expect(parsePatientPdfText([]).scanned).toBe(true);
    expect(parsePatientPdfText([" ", "-"]).scanned).toBe(true);
  });
});

describe("line rebuilding and dates", () => {
  it("groups pieces on the same baseline and separates columns", () => {
    const lines = itemsToLines([
      { str: "45Y / Male", x: 200, y: 500, w: 50, h: 10 },
      { str: "Name", x: 40, y: 514, w: 25, h: 8 },
      { str: "Ramesh", x: 40, y: 500.5, w: 35, h: 10 },
      { str: "Sharma", x: 78, y: 500, w: 35, h: 10 },
      { str: "Age/Gender", x: 200, y: 514, w: 45, h: 8 },
    ]);
    expect(lines).toEqual(["Name  |  Age/Gender", "Ramesh Sharma  |  45Y / Male"]);
  });

  it("parses Indian date formats day-first", () => {
    expect(findDate("18/12/2026")).toBe("2026-12-18");
    expect(findDate("18 Dec 2026")).toBe("2026-12-18");
    expect(findDate("2026-12-18")).toBe("2026-12-18");
    expect(findTime("06:30 PM")).toBe("18:30");
    expect(findTime("12:10 am")).toBe("00:10");
  });
});
