import { describe, expect, it } from 'vitest';
import { createInitialPrescription } from '../components/emr/types';
import { emptyKeySections, hasClinicalDetails, liveContextFrom } from './liveClinical';

describe('manual interpretation helpers', () => {
  it('does not treat a blank record as ready to interpret', () => {
    const ctx = liveContextFrom(createInitialPrescription());
    expect(hasClinicalDetails(ctx)).toBe(false);
    expect(emptyKeySections(createInitialPrescription())).toEqual([
      'Vitals',
      'Systemic exam (chest, CVS, CNS / sensorium, abdomen)',
      'Local exam',
    ]);
  });

  it('allows interpretation from vitals or exam without complaints', () => {
    const data = createInitialPrescription();
    data.vitals.bp = '90/60';
    expect(hasClinicalDetails(liveContextFrom(data))).toBe(true);
    data.vitals.bp = '';
    data.examination.rs = 'B/L crepts';
    expect(hasClinicalDetails(liveContextFrom(data))).toBe(true);
    expect(emptyKeySections(data)).toEqual(['Vitals', 'Local exam']);
  });
});
