import { describe, expect, it } from 'vitest';
import { createInitialPrescription } from '../components/emr/types';
import { hasClinicalDetails, liveContextFrom } from './liveClinical';

describe('manual interpretation helpers', () => {
  it('does not treat a blank record as ready to interpret', () => {
    expect(hasClinicalDetails(liveContextFrom(createInitialPrescription()))).toBe(false);
  });

  it('allows interpretation from vitals or exam without complaints', () => {
    const data = createInitialPrescription();
    data.vitals.bp = '90/60';
    expect(hasClinicalDetails(liveContextFrom(data))).toBe(true);
    data.vitals.bp = '';
    data.examination.rs = 'B/L crepts';
    expect(hasClinicalDetails(liveContextFrom(data))).toBe(true);
  });
});
