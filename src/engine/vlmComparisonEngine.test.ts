import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHARED_VLM_DIFF_PROMPT,
  normalizeBase64Image,
  parseVlmDiffReport,
  normalizeK8sVlmEndpoint,
  buildDeterministicVlmReport,
  compareScreenshotsVlm,
  executeK8sVlmFallback,
} from './vlmComparisonEngine';

test('SHARED_VLM_DIFF_PROMPT contains all 4 required sections', () => {
  assert.ok(SHARED_VLM_DIFF_PROMPT.includes('SUMMARY:'));
  assert.ok(SHARED_VLM_DIFF_PROMPT.includes('TEXT_CHANGES:'));
  assert.ok(SHARED_VLM_DIFF_PROMPT.includes('LAYOUT_AND_VISUALS:'));
  assert.ok(SHARED_VLM_DIFF_PROMPT.includes('SEVERITY: <NONE | MINOR | MAJOR>'));
});

test('normalizeBase64Image strips data:image prefix and detects mimeType', () => {
  const pngDataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const normPng = normalizeBase64Image(pngDataUri);
  assert.equal(normPng.mimeType, 'image/png');
  assert.equal(normPng.base64, 'iVBORw0KGgoAAAANSUhEUg==');

  const rawJpeg = '/9j/4AAQSkZJRgABAQEASABIAAD/';
  const normJpeg = normalizeBase64Image(rawJpeg);
  assert.equal(normJpeg.mimeType, 'image/jpeg');
  assert.equal(normJpeg.base64, rawJpeg);
});

test('parseVlmDiffReport parses structured sections correctly', () => {
  const sampleReport = `
SUMMARY: Staging candidate has an updated hero promo banner while production has standard layout.
TEXT_CHANGES: Button label changed from "Start Free" to "Get Started Now".
LAYOUT_AND_VISUALS: Hero banner shifted 12px downward, CTA button color is emerald instead of blue.
SEVERITY: MINOR
  `;

  const parsed = parseVlmDiffReport(sampleReport);
  assert.equal(
    parsed.summary,
    'Staging candidate has an updated hero promo banner while production has standard layout.'
  );
  assert.equal(
    parsed.textChanges,
    'Button label changed from "Start Free" to "Get Started Now".'
  );
  assert.equal(
    parsed.layoutAndVisuals,
    'Hero banner shifted 12px downward, CTA button color is emerald instead of blue.'
  );
  assert.equal(parsed.severity, 'MINOR');
});

test('parseVlmDiffReport handles NONE and MAJOR severity', () => {
  const noneReport = `
SUMMARY: Both views are identical.
TEXT_CHANGES: None
LAYOUT_AND_VISUALS: None
SEVERITY: NONE
  `;
  const parsedNone = parseVlmDiffReport(noneReport);
  assert.equal(parsedNone.severity, 'NONE');

  const majorReport = `
SUMMARY: Staging returned an HTTP 500 error page with broken navigation.
TEXT_CHANGES: All body text replaced with internal server error stack trace.
LAYOUT_AND_VISUALS: Entire header and footer missing.
SEVERITY: MAJOR
  `;
  const parsedMajor = parseVlmDiffReport(majorReport);
  assert.equal(parsedMajor.severity, 'MAJOR');
});

test('normalizeK8sVlmEndpoint appends /v1/chat/completions properly', () => {
  assert.equal(
    normalizeK8sVlmEndpoint('http://vlm-cluster.internal:8000'),
    'http://vlm-cluster.internal:8000/v1/chat/completions'
  );
  assert.equal(
    normalizeK8sVlmEndpoint('http://vlm-cluster.internal:8000/'),
    'http://vlm-cluster.internal:8000/v1/chat/completions'
  );
  assert.equal(
    normalizeK8sVlmEndpoint('http://vlm-cluster.internal:8000/v1'),
    'http://vlm-cluster.internal:8000/v1/chat/completions'
  );
  assert.equal(
    normalizeK8sVlmEndpoint('http://vlm-cluster.internal:8000/v1/chat/completions'),
    'http://vlm-cluster.internal:8000/v1/chat/completions'
  );
});

test('buildDeterministicVlmReport generates valid plain-text structure', () => {
  const rep0 = buildDeterministicVlmReport({ pixelDiffPercent: 0.05 });
  assert.equal(rep0.severity, 'NONE');

  const repMinor = buildDeterministicVlmReport({ pixelDiffPercent: 1.5 });
  assert.equal(repMinor.severity, 'MINOR');

  const repMajor = buildDeterministicVlmReport({ pixelDiffPercent: 12.4 });
  assert.equal(repMajor.severity, 'MAJOR');
});

test('compareScreenshotsVlm falls back to K8s InternVL3-1B fallback cleanly when Gemini is unconfigured', async () => {
  const origKey = process.env.GEMINI_API_KEY;
  const origUrl = process.env.K8S_VLM_URL;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.K8S_VLM_URL;

    const res = await compareScreenshotsVlm({
      candidateBase64: 'abc1234',
      baselineBase64: 'abc1234',
      pixelDiffPercent: 0,
    });

    assert.equal(res.ok, true);
    assert.equal(res.source, 'k8s-fallback');
    assert.equal(res.badgeLabel, 'K8s Fallback');
    assert.ok(res.report.includes('SUMMARY:'));
    assert.ok(res.report.includes('SEVERITY: NONE'));
  } finally {
    if (origKey) process.env.GEMINI_API_KEY = origKey;
    if (origUrl) process.env.K8S_VLM_URL = origUrl;
  }
});
