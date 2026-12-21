import { describe, expect, it } from 'vitest';
import {
  cleanRepeatedHeadersFooters,
  condensePages,
  isIdentifierLine,
  scorePage,
  scrubReportPii,
  type ReportPage,
} from './pdfReportExtractor';

const labReport = [
  'Apollo Diagnostics Pvt Ltd',
  'Patient Name: Ramesh Patel    Age: 54 yrs   Sex: Male',
  'Mobile: 98765 43210',
  'Email: ramesh.patel@example.com',
  'Address: 12, Satellite Road, Ahmedabad',
  'DOB: 12/03/1972',
  'UHID: APL-00231',
  'Report Date: 14/12/2026',
  'Name  |  Age/Gender  |  Mobile',
  'Ramesh Patel  |  54Y / Male  |  9876543210',
  'HbA1c  |  8.4 %  |  High  |  4.0 - 5.6',
  'Serum Creatinine  |  1.9 mg/dL  |  H',
  'Haemoglobin  |  9.2 g/dL  |  Low',
  'Test Name: Lipid Profile',
  'CXR Impression: Mild cardiomegaly',
].join('\n');

describe('scrubReportPii', () => {
  const out = scrubReportPii(labReport, { name: 'Ramesh Patel', phone: '9876543210', address: '12, Satellite Road, Ahmedabad' });

  it('removes the patient name, phone, email, address, DOB and UHID', () => {
    expect(out).not.toMatch(/Ramesh/i);
    expect(out).not.toMatch(/Patel/i);
    expect(out).not.toContain('98765');
    expect(out).not.toContain('ramesh.patel@example.com');
    expect(out).not.toContain('Satellite Road');
    expect(out).not.toContain('12/03/1972');
    expect(out).not.toContain('APL-00231');
    expect(out).toContain('[REDACTED]');
  });

  it('keeps clinical values, flags, age, sex and the report date', () => {
    expect(out).toContain('HbA1c  |  8.4 %  |  High');
    expect(out).toContain('Serum Creatinine  |  1.9 mg/dL  |  H');
    expect(out).toContain('Haemoglobin  |  9.2 g/dL  |  Low');
    expect(out).toContain('CXR Impression: Mild cardiomegaly');
    expect(out).toContain('Report Date: 14/12/2026');
    expect(out).toContain('Age: 54 yrs   Sex: Male');
    expect(out).toContain('54Y / Male');
    expect(out).toContain('Test Name: Lipid Profile');
  });

  it('redacts labelled identifiers even when the name is not typed in the form', () => {
    const o = scrubReportPii('Patient Name : Sita Devi\nPhone No: 9123456780\nMRN: 778812\nSodium 132 mmol/L (Low)');
    expect(o).not.toContain('Sita');
    expect(o).not.toContain('9123456780');
    expect(o).not.toContain('778812');
    expect(o).toContain('Sodium 132 mmol/L (Low)');
  });

  it('does not damage numeric lab values that look like long numbers', () => {
    const o = scrubReportPii('Platelet Count 250000 /cumm\nWBC 11200 /cumm\nVitamin D 18.4 ng/mL');
    expect(o).toContain('250000');
    expect(o).toContain('11200');
    expect(o).toContain('18.4');
  });

  it('detects identifier lines for scanned-page masking', () => {
    expect(isIdentifierLine('Patient Name: Ramesh')).toBe(true);
    expect(isIdentifierLine('Mobile: 9876543210')).toBe(true);
    expect(isIdentifierLine('HbA1c 8.4 % High')).toBe(false);
  });
});

describe('header/footer cleaning', () => {
  it('drops repeated letterheads, footers and page numbers but keeps results', () => {
    const pages: ReportPage[] = [1, 2, 3, 4].map((n) => ({
      page: n,
      lines: ['City Lab, CG Road', 'NABL accredited', 'Glucose ' + (100 + n) + ' mg/dL', 'Footer disclaimer text', 'Page ' + n + ' of 4'],
    }));
    const cleaned = cleanRepeatedHeadersFooters(pages);
    for (const p of cleaned) {
      expect(p.lines).not.toContain('City Lab, CG Road');
      expect(p.lines.some((l) => /^Page/.test(l))).toBe(false);
      expect(p.lines.some((l) => l.startsWith('Glucose'))).toBe(true);
    }
  });
});

describe('large report condensation', () => {
  const filler = (n: number) => Array.from({ length: 40 }, (_, i) => 'Routine descriptive paragraph line ' + i + ' about sample handling and methodology for page ' + n + '.');
  const pages: ReportPage[] = Array.from({ length: 60 }, (_, i) => ({ page: i + 1, lines: filler(i + 1) }));
  pages[20] = { page: 21, lines: [...filler(21), 'Serum Creatinine 1.9 mg/dL H', 'Potassium 5.8 mmol/L High'] };
  pages[44] = { page: 45, lines: [...filler(45), 'IMPRESSION: Bilateral pleural effusion', 'Hb 9.2 g/dL Low'] };

  it('keeps abnormal / impression pages within the budget and preserves page order', () => {
    const budget = 30_000;
    const total = pages.reduce((s, p) => s + p.lines.join('\n').length, 0);
    expect(total).toBeGreaterThan(budget);
    const c = condensePages(pages, budget);
    expect(c.condensed).toBe(true);
    expect(c.text.length).toBeLessThanOrEqual(budget);
    expect(c.keptPages).toContain(21);
    expect(c.keptPages).toContain(45);
    expect([...c.keptPages].sort((a, b) => a - b)).toEqual(c.keptPages);
    expect(c.text).toContain('Serum Creatinine 1.9 mg/dL H');
    expect(c.text).toContain('IMPRESSION: Bilateral pleural effusion');
    expect(c.text).toMatch(/Large report condensed/);
  });

  it('leaves short reports unchanged', () => {
    const c = condensePages([{ page: 1, lines: ['HbA1c 8.4 % High'] }]);
    expect(c.condensed).toBe(false);
    expect(c.text).toContain('HbA1c 8.4 % High');
  });

  it('scores abnormal pages above plain filler pages', () => {
    expect(scorePage(pages[20])).toBeGreaterThan(scorePage(pages[5]));
  });

  it('handles one huge page by keeping its informative lines', () => {
    const huge: ReportPage = { page: 1, lines: [...filler(1), ...filler(2), ...filler(3), 'IMPRESSION: Pneumonia', 'WBC 18000 High'] };
    const c = condensePages([huge], 1500);
    expect(c.condensed).toBe(true);
    expect(c.text.length).toBeLessThanOrEqual(1500);
    expect(c.text).toContain('IMPRESSION: Pneumonia');
  });
});
