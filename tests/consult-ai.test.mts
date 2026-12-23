import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeMediaInput, cleanDescription, buildMessages } from '../api/consult-media-ai.ts';
import { sanitizeClinicalInput, normalizeClinicalResult, refinedWith } from '../api/consult-clinical-ai.ts';

const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(400);
const FENCE = String.fromCharCode(96, 96, 96);

test('media: accepts a JPEG image and trims context', () => {
  const out = sanitizeMediaInput({ type: 'image', image: jpeg, context: '  shoulder pain ' });
  assert.ok(!('error' in out));
  if (!('error' in out) && out.type === 'image') assert.equal(out.context, 'shoulder pain');
});

test('media: rejects non-image data and SVG', () => {
  assert.ok('error' in sanitizeMediaInput({ type: 'image', image: 'data:image/svg+xml;base64,' + 'A'.repeat(400) }));
  assert.ok('error' in sanitizeMediaInput({ type: 'image', image: 'https://example.com/a.jpg' }));
});

test('media: video needs at least 2 frames and sorts them by time', () => {
  assert.ok('error' in sanitizeMediaInput({ type: 'video', frames: [{ t: 0, image: jpeg }] }));
  const out = sanitizeMediaInput({ type: 'video', duration: 8, frames: [{ t: 4, image: jpeg }, { t: 1, image: jpeg }, { t: 7, image: jpeg }] });
  assert.ok(!('error' in out));
  if (!('error' in out) && out.type === 'video') assert.deepEqual(out.frames.map((f) => f.t), [1, 4, 7]);
});

test('media: video frames are capped at 8 and labelled in order in the prompt', () => {
  const frames = Array.from({ length: 12 }, (_, i) => ({ t: i, image: jpeg }));
  const out = sanitizeMediaInput({ type: 'video', frames, duration: 10 });
  assert.ok(!('error' in out));
  if (!('error' in out)) {
    assert.equal(out.type === 'video' && out.frames.length, 8);
    const msgs = buildMessages(out);
    const parts = msgs[1].content as Array<{ type: string; text?: string }>;
    assert.equal(parts.filter((p) => p.type === 'image_url').length, 8);
    assert.match(parts[1].text || '', /Frame 1 at 0\.0 s/);
  }
});

test('media: cleans JSON and fenced descriptions', () => {
  assert.equal(cleanDescription('{"description":"Swelling over the right shoulder."}'), 'Swelling over the right shoulder.');
  assert.equal(cleanDescription(FENCE + 'json\n{"description":"Flat shoulder contour."}\n' + FENCE), 'Flat shoulder contour.');
  assert.equal(cleanDescription(''), '');
});

test('clinical: differentials need some clinical detail, not only complaints', () => {
  assert.ok('error' in sanitizeClinicalInput({ mode: 'differentials' }));
  assert.ok(!('error' in sanitizeClinicalInput({ mode: 'differentials', mediaFindings: ['Photo 1: swollen knee'] })));
  assert.ok(!('error' in sanitizeClinicalInput({ mode: 'differentials', vitals: { bp: '90/60' } })));
  assert.ok(!('error' in sanitizeClinicalInput({ mode: 'differentials', examNotes: 'RS: crepts' })));
});

test('clinical: workup needs a selected diagnosis', () => {
  assert.ok('error' in sanitizeClinicalInput({ mode: 'workup_and_plan', complaints: 'chest pain' }));
  assert.ok(!('error' in sanitizeClinicalInput({ mode: 'workup_and_plan', complaints: 'chest pain', selectedDiagnoses: ['ACS'] })));
});

test('clinical: unknown fields (possible identifiers) are dropped', () => {
  const out = sanitizeClinicalInput({ mode: 'differentials', complaints: 'fever', name: 'X', mobile: '999', address: 'Y', patient: { name: 'Z' } });
  assert.ok(!('error' in out));
  assert.equal(JSON.stringify(out).includes('999'), false);
  assert.equal('name' in (out as object), false);
});

test('clinical: refinedWith lists the signals used', () => {
  const out = sanitizeClinicalInput({ mode: 'differentials', complaints: 'fever', vitals: { bp: '90/60', pulse: '' }, examNotes: 'crepts', mediaFindings: ['Video clip: laboured breathing'] });
  assert.ok(!('error' in out));
  if (!('error' in out)) assert.deepEqual(refinedWith(out), ['Complaints', 'Vitals', 'Examination', 'Clinical Media']);
});

test('clinical: normalizes differentials and likelihood labels', () => {
  const input = sanitizeClinicalInput({ mode: 'differentials', complaints: 'fever' });
  assert.ok(!('error' in input));
  if ('error' in input) return;
  const res = normalizeClinicalResult({ differentials: [{ name: 'Dengue', likelihood: 'high', rationale: 'x' }, { name: 'dengue' }, { name: 'Typhoid', likelihood: 'low' }, 'Malaria'] }, input) as { differentials: Array<{ name: string; likelihood: string }> };
  assert.deepEqual(res.differentials.map((d) => d.name), ['Dengue', 'Typhoid', 'Malaria']);
  assert.equal(res.differentials[0].likelihood, 'High');
  assert.equal(res.differentials[1].likelihood, 'Consider');
  assert.equal(normalizeClinicalResult({ differentials: [] }, input), null);
});

test('clinical: normalizes workup output', () => {
  const input = sanitizeClinicalInput({ mode: 'workup_and_plan', complaints: 'chest pain', selectedDiagnoses: ['ACS'] });
  if ('error' in input) throw new Error('bad input');
  const res = normalizeClinicalResult({ bloodInvestigations: [{ name: 'Troponin I', reason: 'r' }, 'CBC'], imaging: ['12-lead ECG'], medications: [{ drug: 'Aspirin', dose: '300 mg', frequency: 'stat', duration: 'once', guidelineNote: 'ESC', caution: '' }] }, input) as { bloodInvestigations: unknown[]; medications: Array<{ drug: string }> };
  assert.equal(res.bloodInvestigations.length, 2);
  assert.equal(res.medications[0].drug, 'Aspirin');
});

