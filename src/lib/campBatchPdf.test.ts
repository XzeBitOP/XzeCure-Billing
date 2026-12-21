import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCampSheetPdf, campSheetPdfBytes } from "./campSheetPdf";
import {
  buildCampCombinedPdf,
  buildCampPatientPdf,
  buildCampZip,
  campPatientFilename,
  pdfSafe,
  type CampPatient,
} from "./campBatchPdf";

const mk = (i: number, name: string): CampPatient => ({
  name,
  age: String(30 + i),
  sex: i % 2 ? "Female" : "Male",
  date: "2026-12-21",
  phone: "",
  tokenNo: String(i + 1),
  vitals: { bp: "130/86", pulse: "78", spo2: "98", temp: "98.4", sugar: "RBS 186", heightCm: "165", weightKg: "72", bmi: "26.4" },
  complaints: "Fever and body ache since 3 days.",
  comorbidities: "Diabetes (DM), Hypertension (HTN)",
  medications: [
    { name: "Tab Paracetamol 650", dose: "1 tab", frequency: "1-0-1", duration: "3 days" },
    { name: "Tab Metformin 500", dose: "1 tab", frequency: "1-0-1", duration: "30 days" },
  ],
  advice: "Plenty of fluids. Review in 3 days.",
});

const textOf = (b: ArrayBuffer | Uint8Array) => {
  const f = join(mkdtempSync(join(tmpdir(), "camp-")), "x.pdf");
  writeFileSync(f, new Uint8Array(b));
  return execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" });
};

const header = (b: ArrayBuffer | Uint8Array) => new TextDecoder().decode(new Uint8Array(b).slice(0, 5));

describe("blank camp intake sheet", () => {
  it("is a one-page PDF", () => {
    const bytes = campSheetPdfBytes();
    expect(header(bytes)).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
    expect(buildCampSheetPdf().getNumberOfPages()).toBe(1);
  });
});

describe("camp consultation PDFs", () => {
  const pts = [mk(0, "Ramesh Patel"), mk(1, "Sita Devi"), mk(2, "Mohan Shah")];

  it("builds one patient PDF", () => {
    const doc = buildCampPatientPdf(pts[0]);
    expect(header(doc.output("arraybuffer"))).toBe("%PDF-");
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it("prints Dr. Kenil Shah exactly once, with no Facebook", async () => {
    const raw = textOf(buildCampPatientPdf(pts[0]).output("arraybuffer"));
    const count = raw.split("Dr. Kenil Shah").length - 1;
    expect(count).toBe(1);
    expect(raw.toLowerCase()).not.toContain("facebook");
    expect(raw).toContain("XzeCure");
  });

  it("builds a combined PDF with one page per short patient", () => {
    const doc = buildCampCombinedPdf(pts);
    expect(header(doc.output("arraybuffer"))).toBe("%PDF-");
    expect(doc.getNumberOfPages()).toBe(3);
    const raw = textOf(doc.output("arraybuffer"));
    expect(raw.split("Dr. Kenil Shah").length - 1).toBe(3);
  });

  it("flows a very long record onto extra pages without losing the signature", () => {
    const big: CampPatient = {
      ...mk(3, "Long Record"),
      complaints: Array.from({ length: 70 }, (_, i) => "Complaint line " + (i + 1)).join("\n"),
      medications: Array.from({ length: 25 }, (_, i) => ({ name: "Medicine " + (i + 1), dose: "1", frequency: "1-0-1", duration: "5 d" })),
    };
    const doc = buildCampPatientPdf(big);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(textOf(doc.output("arraybuffer")).split("Dr. Kenil Shah").length - 1).toBe(1);
  });

  it("names files like 001_Ramesh_Patel_2026-12-21.pdf", () => {
    expect(campPatientFilename(pts[0], 0)).toBe("001_Ramesh_Patel_2026-12-21.pdf");
    expect(campPatientFilename({ ...pts[1], name: "" }, 11, "2026-12-22")).toBe("012_Patient_2026-12-21.pdf");
    expect(campPatientFilename({ ...pts[1], name: "A/B: C" }, 1)).toBe("002_AB_C_2026-12-21.pdf");
  });

  it("builds a ZIP with one named PDF per patient", async () => {
    const blob = await buildCampZip(pts, "2026-12-21");
    const buf = await blob.arrayBuffer();
    expect(new TextDecoder().decode(new Uint8Array(buf).slice(0, 2))).toBe("PK");
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).sort();
    expect(names).toEqual(["001_Ramesh_Patel_2026-12-21.pdf", "002_Sita_Devi_2026-12-21.pdf", "003_Mohan_Shah_2026-12-21.pdf"]);
    for (const n of names) {
      const bytes = await zip.files[n].async("uint8array");
      expect(header(bytes)).toBe("%PDF-");
    }
  });

  it("strips characters Helvetica cannot draw", () => {
    expect(pdfSafe("Mohan “Bhai” – Shah")).toBe('Mohan "Bhai" - Shah');
  });
});
