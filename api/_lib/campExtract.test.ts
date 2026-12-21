import { describe, expect, it } from 'vitest';
import {
  computeBmi,
  extractJsonObject,
  heightToCm,
  normalizeCampRecord,
  normalizeSheetDate,
  normalizeSex,
  sanitizeCampInput,
} from './campExtract';

const FENCE = String.fromCharCode(96, 96, 96);
const b64 = 'A'.repeat(400);

describe('camp extract: JSON parsing', () => {
  it('parses plain JSON', () => {
    expect(extractJsonObject('{"name":"Ramesh"}')).toEqual({ name: 'Ramesh' });
  });
  it('parses JSON inside markdown fences', () => {
    expect(extractJsonObject(FENCE + 'json\n{"name":"Sita","age":"45"}\n' + FENCE)).toEqual({ name: 'Sita', age: '45' });
  });
  it('parses JSON surrounded by prose', () => {
    expect(extractJsonObject('Here is the result: {"name":"Mohan"} thanks')).toEqual({ name: 'Mohan' });
  });
  it('returns null for garbage', () => {
    expect(extractJsonObject('not json')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
    expect(extractJsonObject(null)).toBeNull();
  });
});

describe('camp extract: normalization', () => {
  it('fills missing keys with empty strings and arrays', () => {
    const r = normalizeCampRecord({ name: 'Ramesh Patel', age: 52 }, '2026-12-21');
    expect(r.name).toBe('Ramesh Patel');
    expect(r.age).toBe('52');
    expect(r.sex).toBe('');
    expect(r.phone).toBe('');
    expect(r.vitals).toEqual({ bp: '', pulse: '', spo2: '', temp: '', sugar: '', heightCm: '', weightKg: '', bmi: '' });
    expect(r.medications).toEqual([]);
    expect(r.complaints).toBe('');
  });

  it('handles null / non-object input', () => {
    const r = normalizeCampRecord(null, '2026-12-21');
    expect(r.name).toBe('');
    expect(r.date).toBe('2026-12-21');
  });

  it('unwraps a wrapped record and accepts numeric vitals', () => {
    const r = normalizeCampRecord({ record: { name: 'A B', age: '30', vitals: { bp: '120/80', pulse: 72 } } }, '2026-12-21');
    expect(r.name).toBe('A B');
    expect(r.vitals.bp).toBe('120/80');
    expect(r.vitals.pulse).toBe('72');
  });

  it('normalizes sex values', () => {
    expect(normalizeSex('M')).toBe('Male');
    expect(normalizeSex('f')).toBe('Female');
    expect(normalizeSex('Female')).toBe('Female');
    expect(normalizeSex('O')).toBe('Other');
    expect(normalizeSex('')).toBe('');
    expect(normalizeSex('xyz')).toBe('');
  });

  it('normalizes medications from objects, strings and alternate keys', () => {
    const r = normalizeCampRecord({
      name: 'X', age: '1',
      medications: [
        { medicine: 'Tab Metformin 500', dose: '1 tab', timing: '1-0-1', duration: '30 days' },
        'Syp Cough 5 ml',
        { name: '', dose: '', frequency: '', duration: '' },
      ],
    }, '2026-12-21');
    expect(r.medications).toEqual([
      { name: 'Tab Metformin 500', dose: '1 tab', frequency: '1-0-1', duration: '30 days' },
      { name: 'Syp Cough 5 ml', dose: '', frequency: '', duration: '' },
    ]);
  });

  it('joins comorbidities arrays', () => {
    const r = normalizeCampRecord({ name: 'X', age: '1', comorbidities: ['Diabetes (DM)', 'Hypertension (HTN)'] }, '2026-12-21');
    expect(r.comorbidities).toBe('Diabetes (DM), Hypertension (HTN)');
  });
});

describe('camp extract: BMI', () => {
  it('calculates BMI when blank', () => {
    const r = normalizeCampRecord({ name: 'X', age: '40', vitals: { heightCm: '165', weightKg: '72' } }, '2026-12-21');
    expect(r.vitals.bmi).toBe('26.4');
  });
  it('keeps a BMI written on the sheet', () => {
    const r = normalizeCampRecord({ name: 'X', age: '40', vitals: { heightCm: '165', weightKg: '72', bmi: '27' } }, '2026-12-21');
    expect(r.vitals.bmi).toBe('27');
  });
  it('accepts units and feet/inches, rejects implausible values', () => {
    expect(computeBmi('170 cm', '65 kg')).toBe('22.5');
    expect(computeBmi('1.65 m', '60')).toBe('22.0');
    expect(heightToCm(`5'6"`)).toBeCloseTo(167.6, 1);
    expect(computeBmi('', '70')).toBeNull();
    expect(computeBmi('12', '70')).toBeNull();
    const r = normalizeCampRecord({ name: 'X', age: '40', vitals: { heightCm: 'abc', weightKg: '70' } }, '2026-12-21');
    expect(r.vitals.bmi).toBe('');
  });
});

describe('camp extract: dates', () => {
  it('reads Indian day-first dates', () => {
    expect(normalizeSheetDate('21/12/2026')).toBe('2026-12-21');
    expect(normalizeSheetDate('21-12-26')).toBe('2026-12-21');
    expect(normalizeSheetDate('5.1.2027')).toBe('2027-01-05');
    expect(normalizeSheetDate('21 Dec 2026')).toBe('2026-12-21');
    expect(normalizeSheetDate('2026-12-21')).toBe('2026-12-21');
    expect(normalizeSheetDate('31/02/2026')).toBe('');
    expect(normalizeSheetDate('')).toBe('');
  });
  it('falls back to defaultDate when blank', () => {
    const r = normalizeCampRecord({ name: 'X', age: '40', date: '' }, '2026-12-22');
    expect(r.date).toBe('2026-12-22');
    expect(r.warnings.some((w) => /Date on sheet/.test(w))).toBe(false);
  });
  it('falls back and warns when the sheet date is unreadable', () => {
    const r = normalizeCampRecord({ name: 'X', age: '40', date: '2?/1x' }, '2026-12-22');
    expect(r.date).toBe('2026-12-22');
    expect(r.warnings.some((w) => /Date on sheet was unclear/.test(w))).toBe(true);
  });
  it('uses the sheet date when readable', () => {
    expect(normalizeCampRecord({ name: 'X', age: '40', date: '19/12/2026' }, '2026-12-22').date).toBe('2026-12-19');
  });
});

describe('camp extract: warnings', () => {
  it('keeps model warnings', () => {
    const r = normalizeCampRecord({ name: 'X', age: '40', warnings: ['Dose of Metformin unclear', 'Illegible word in complaints'] }, '2026-12-21');
    expect(r.warnings).toEqual(['Dose of Metformin unclear', 'Illegible word in complaints']);
  });
  it('adds flags for missing name and age', () => {
    const r = normalizeCampRecord({ complaints: 'fever' }, '2026-12-21');
    expect(r.warnings).toContain('Patient name is missing or unreadable.');
    expect(r.warnings).toContain('Age is missing or unreadable.');
  });
  it('accepts warnings given as a string', () => {
    const r = normalizeCampRecord({ name: 'X', age: '4', warnings: 'Unclear drug name' }, '2026-12-21');
    expect(r.warnings).toEqual(['Unclear drug name']);
  });
});

describe('camp extract: input validation', () => {
  it('accepts raw base64 and data URLs', () => {
    const a = sanitizeCampInput({ imageBase64: b64, mimeType: 'image/jpeg', defaultDate: '2026-12-21' }, '2026-12-01');
    expect('error' in a).toBe(false);
    if (!('error' in a)) {
      expect(a.image.startsWith('data:image/jpeg;base64,')).toBe(true);
      expect(a.defaultDate).toBe('2026-12-21');
    }
    const b = sanitizeCampInput({ imageBase64: 'data:image/png;base64,' + b64, mimeType: '' }, '2026-12-01');
    expect('error' in b).toBe(false);
    if (!('error' in b)) {
      expect(b.mimeType).toBe('image/png');
      expect(b.defaultDate).toBe('2026-12-01');
    }
  });
  it('rejects SVG, PDF, bad base64 and empty uploads', () => {
    expect('error' in sanitizeCampInput({ imageBase64: b64, mimeType: 'image/svg+xml' }, '2026-12-01')).toBe(true);
    expect('error' in sanitizeCampInput({ imageBase64: b64, mimeType: 'application/pdf' }, '2026-12-01')).toBe(true);
    expect('error' in sanitizeCampInput({ imageBase64: '!!!' + b64, mimeType: 'image/jpeg' }, '2026-12-01')).toBe(true);
    expect('error' in sanitizeCampInput({}, '2026-12-01')).toBe(true);
    expect('error' in sanitizeCampInput(null, '2026-12-01')).toBe(true);
  });
  it('rejects oversized images', () => {
    expect('error' in sanitizeCampInput({ imageBase64: 'A'.repeat(4_300_000), mimeType: 'image/jpeg' }, '2026-12-01')).toBe(true);
  });
  it('ignores an invalid defaultDate', () => {
    const a = sanitizeCampInput({ imageBase64: b64, mimeType: 'image/jpeg', defaultDate: 'yesterday' }, '2026-12-01');
    if (!('error' in a)) expect(a.defaultDate).toBe('2026-12-01');
  });
});
