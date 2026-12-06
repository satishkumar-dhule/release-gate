import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  auditUnslopSource,
  clampPointerTilt,
  computeExplodedLayerOffsets,
  computeTerrainElevation,
  isOnFourPxGrid,
  projectIso,
} from './designSystemAudit';

test('clampPointerTilt bounds normalized pointer coordinates strictly to [-1, 1]', () => {
  assert.deepEqual(clampPointerTilt(2.5, -4), { nx: 1, ny: -1 });
  assert.deepEqual(clampPointerTilt(0.34567, -0.12345), { nx: 0.3457, ny: -0.1235 });
  assert.deepEqual(clampPointerTilt(Number.NaN, Number.POSITIVE_INFINITY), { nx: 0, ny: 0 });
});

test('projectIso projects 3D coordinates onto deterministic 2:1 isometric canvas', () => {
  const origin = projectIso(0, 0, 0, 120, 80, 14);
  assert.deepEqual(origin, { x: 120, y: 80 });

  const raised = projectIso(0, 0, 2, 120, 80, 14);
  assert.equal(raised.x, 120);
  assert.equal(raised.y, 52);

  const rightCorner = projectIso(2, 0, 0, 120, 80, 14);
  assert.ok(rightCorner.x > origin.x);
  assert.ok(rightCorner.y > origin.y);
});

test('computeTerrainElevation ripples higher near pointer focus and stays bounded', () => {
  const centerAtCenterPointer = computeTerrainElevation(2, 2, 5, 0, 0);
  const cornerAtCenterPointer = computeTerrainElevation(0, 0, 5, 0, 0);
  assert.ok(centerAtCenterPointer > cornerAtCenterPointer);
  assert.ok(centerAtCenterPointer <= 2.15);
  assert.ok(cornerAtCenterPointer >= 0.35);

  const cornerAtCornerPointer = computeTerrainElevation(0, 0, 5, -1, -1);
  assert.ok(cornerAtCornerPointer > cornerAtCenterPointer);
});

test('computeExplodedLayerOffsets separates 3 planes monotonically and boosts active layer', () => {
  const rest = computeExplodedLayerOffsets(3, 1, 0, 0);
  const tilted = computeExplodedLayerOffsets(3, 1, 0.8, 0.9);
  assert.equal(rest.length, 3);
  assert.ok(rest[0] < rest[1] && rest[1] < rest[2]);
  assert.ok(tilted[2] > rest[2]);
});

test('isOnFourPxGrid validates strict 4/8px spacing tokens', () => {
  assert.equal(isOnFourPxGrid(0), true);
  assert.equal(isOnFourPxGrid(4), true);
  assert.equal(isOnFourPxGrid(8), true);
  assert.equal(isOnFourPxGrid(32), true);
  assert.equal(isOnFourPxGrid(36), true);
  assert.equal(isOnFourPxGrid(30), false);
  assert.equal(isOnFourPxGrid(34), false);
  assert.equal(isOnFourPxGrid(-4), false);
});

test('auditUnslopSource catches AI slop glows, blur-3xl blobs, and off-grid heights', () => {
  const bad = `
    <div className="blur-3xl bg-blue-500/10" />
    <button className="h-7.5 shadow-[0_6px_22px_-6px_rgba(56,189,248,0.5)]">Go</button>
    <span className="shadow-[0_0_12px_var(--sc-accent)]" />
  `;
  const report = auditUnslopSource(bad);
  assert.equal(report.clean, false);
  assert.ok(report.violations.length >= 4);
  assert.ok(report.score < 50);

  const good = `
    <div className="sc-hairline-grid" />
    <button className="h-9 sc-btn sc-btn-primary">Run Check</button>
  `;
  const cleanReport = auditUnslopSource(good);
  assert.equal(cleanReport.clean, true);
  assert.equal(cleanReport.score, 100);
});

test('Core UI shell files pass Hallmark + Unslop cleanliness audit', () => {
  const targetFiles = [
    path.resolve('src/components/TopBar.tsx'),
    path.resolve('src/components/SyntheticsOrchestratorView.tsx'),
    path.resolve('src/components/WorkbenchToolbar.tsx'),
    path.resolve('src/components/CheckListPane.tsx'),
    path.resolve('src/components/EvidenceInspectorPane.tsx'),
    path.resolve('src/components/ConfigHubView.tsx'),
    path.resolve('src/components/SetupView.tsx'),
    path.resolve('src/components/PoliciesView.tsx'),
    path.resolve('src/components/McpStudioView.tsx'),
    path.resolve('src/components/AboutSlidesView.tsx'),
    path.resolve('src/components/SaaSAccountOrgModal.tsx'),
    path.resolve('src/components/SaaSUsageConsumptionView.tsx'),
    path.resolve('src/components/SuperAdminControlPlaneView.tsx'),
    path.resolve('src/components/ui/HairlineFigures.tsx'),
    path.resolve('src/components/ui/CobaltAsciiField.tsx'),
    path.resolve('src/index.css'),
  ];

  for (const filePath of targetFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const report = auditUnslopSource(content);
    assert.equal(
      report.clean,
      true,
      `Unslop violations in ${path.basename(filePath)}: ${report.violations
        .map((v) => `${v.ruleId} (${v.match})`)
        .join(', ')}`
    );
  }
});

test('Hallmark Cobalt & @lucasmarkes/hairline integration invariants hold across index.css and HairlineFigures', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(css.includes('Familjen Grotesk'), 'index.css must configure Familjen Grotesk display font');
  assert.ok(css.includes('--hairline-plate'), 'index.css must define official --hairline-plate token');
  assert.ok(css.includes('--hairline-hi'), 'index.css must define official --hairline-hi token');
  assert.ok(css.includes('.sc-cut-panel'), 'index.css must define Hallmark Cobalt diagonal .sc-cut-panel');

  const hairlineSrc = fs.readFileSync(
    path.resolve('src/components/ui/HairlineFigures.tsx'),
    'utf8'
  );
  assert.ok(
    hairlineSrc.includes("from '@lucasmarkes/hairline/react'"),
    'HairlineFigures.tsx must import real figures from @lucasmarkes/hairline/react'
  );

  const modalSrc = fs.readFileSync(
    path.resolve('src/components/SaaSAccountOrgModal.tsx'),
    'utf8'
  );
  assert.ok(
    modalSrc.includes('CobaltAsciiField'),
    'SaaSLoginGateView must render the Hallmark Cobalt 30fps ASCII traffic field'
  );
  assert.ok(
    modalSrc.includes('md:left-14'),
    'SaaSAccountOrgModal must dock flush next to the 56px left icon rail (md:left-14)'
  );
});

