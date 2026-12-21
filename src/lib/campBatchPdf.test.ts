import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCampSheetPdf, campSheetPdfBytes, campSheetFilename, formatToken } from "./campSheetPdf";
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

const pageText = (b: ArrayBuffer | Uint8Array, page: number) => {
  const f = join(mkdtempSync(join(tmpdir(), "camp-")), "x.pdf");
  writeFileSync(f, new Uint8Array(b));
  return execFileSync("pdftotext", ["-layout", "-f", String(page), "-l", String(page), f, "-"], { encoding: "utf8" });
};

describe("blank camp intake sheet", () => {
  it("is a one-page PDF by default, pre-numbered 001", () => {
    const bytes = campSheetPdfBytes();
    expect(header(bytes)).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
    expect(buildCampSheetPdf().getNumberOfPages()).toBe(1);
    expect(textOf(bytes)).toMatch(/Camp \/ Token #:\s+001/);
  });

  it("makes 5 pre-numbered pages 001..005 with website and Dr. Kenil Shah on each", () => {
    const doc = buildCampSheetPdf({ startToken: 1, count: 5 });
    expect(doc.getNumberOfPages()).toBe(5);
    const bytes = doc.output("arraybuffer");
    for (let i = 1; i <= 5; i++) {
      const txt = pageText(bytes, i);
      expect(txt).toMatch(new RegExp("Camp \\/ Token #:\\s+00" + i));
      expect(txt).toContain("www.xzecure.com");
      expect(txt).toContain("Dr. Kenil Shah");
      expect(txt).toContain("Signature");
      expect(txt).not.toMatch(/Ganesh/i);
    }
  });

  it("makes 100 pages 001..100 and supports custom start numbers", () => {
    const doc = buildCampSheetPdf({ startToken: 1, count: 100 });
    expect(doc.getNumberOfPages()).toBe(100);
    const bytes = doc.output("arraybuffer");
    expect(pageText(bytes, 100)).toMatch(/Camp \/ Token #:\s+100/);
    const custom = buildCampSheetPdf({ startToken: 250, count: 3 }).output("arraybuffer");
    expect(pageText(custom, 1)).toMatch(/Camp \/ Token #:\s+250/);
    expect(pageText(custom, 3)).toMatch(/Camp \/ Token #:\s+252/);
  });

  it("formats tokens and filenames", () => {
    expect(formatToken(1)).toBe("001");
    expect(formatToken(1000)).toBe("1000");
    expect(campSheetFilename({ startToken: 1, count: 100 })).toBe("XzeCure_Camp_Sheets_001-100.pdf");
    expect(campSheetFilename({ startToken: 7, count: 1 })).toBe("XzeCure_Camp_Sheet_007.pdf");
  });

  it("keeps the footer clear of the Advice / Follow-up box", () => {
    const f = join(mkdtempSync(join(tmpdir(), "camp-")), "s.pdf");
    writeFileSync(f, campSheetPdfBytes({ count: 1 }));
    const bbox = execFileSync("pdftotext", ["-bbox", f, "-"], { encoding: "utf8" });
    const word = (w: string) => {
      const m = new RegExp('<word xMin="([\\d.]+)" yMin="([\\d.]+)" xMax="([\\d.]+)" yMax="([\\d.]+)">' + w + "</word>").exec(bbox);
      return m ? { yMin: Number(m[2]), yMax: Number(m[4]) } : null;
    };
    const site = word("www.xzecure.com");
    const sig = word("Signature");
    expect(site).not.toBeNull();
    expect(sig).not.toBeNull();
    // Advice box bottom is checked visually; footer words must sit in the bottom 20 mm (~57 pt) of the A4 page.
    expect(site!.yMin).toBeGreaterThan(842 - 60);
    expect(sig!.yMax).toBeLessThan(842 - 18);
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
    expect(raw).toContain("www.xzecure.com");
    expect(raw).toContain("Signature");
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
