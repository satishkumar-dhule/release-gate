import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_RULES, INITIAL_RUNS } from '../data/mockStore';
import {
  buildComparisonHistoryCatalog,
  buildRunHistoryCatalog,
  exportComparisonHistoryCsv,
  filterComparisonHistory,
  filterRunHistory,
} from './runHistoryEngine';

test('buildRunHistoryCatalog enriches seeded runs with chronological sequence numbers and predecessor keys', () => {
  const catalog = buildRunHistoryCatalog(INITIAL_RUNS);
  assert.ok(catalog.length >= 4, 'Should include seeded runs across properties');

  const wwwStgRuns = filterRunHistory(catalog, {
    appId: 'www',
    network: 'staging',
  });
  assert.ok(wwwStgRuns.length >= 2, 'www staging should have Latest and Previous run');

  const wwwProdStgRuns = wwwStgRuns.filter((r) => r.run.target === 'www.prod.staging');
  const latestStg = wwwProdStgRuns.find((r) => r.isLatestForTarget);
  assert.ok(latestStg, 'Should mark one www.prod.staging run as latest');
  assert.equal(latestStg.sequenceNumber, wwwProdStgRuns.length);
  assert.ok(
    latestStg.predecessorRunKey,
    'Latest staging run should link to its chronological predecessor for Run-over-Run diffing'
  );
  assert.ok(
    latestStg.pairedOppositeNetworkRunKey,
    'Staging run should link to a paired opposite-network prod run'
  );
});

test('buildComparisonHistoryCatalog synthesizes Cross-Env, Run-over-Run, and Custom saved comparison history', () => {
  const candRun = INITIAL_RUNS.find(
    (r) => r.target === 'www.prod.staging' && r.key.endsWith('-1')
  )!;
  const baseRun = INITIAL_RUNS.find(
    (r) => r.target === 'www.prod.prod' && r.key.endsWith('-1')
  )!;
  const prevStgRun = INITIAL_RUNS.find(
    (r) => r.target === 'www.prod.staging' && r.key.endsWith('-0')
  )!;

  const catalog = buildComparisonHistoryCatalog({
    runs: INITIAL_RUNS,
    rules: INITIAL_RULES,
    activeCandidateRunKey: candRun.key,
    activeBaselineRunKey: baseRun.key,
    savedPairs: [
      {
        id: 'cmp-custom-1',
        appId: 'www',
        candidateTarget: candRun.target,
        baselineTarget: prevStgRun.target,
        candidateRunKey: candRun.key,
        baselineRunKey: prevStgRun.key,
        comparedAt: new Date().toISOString(),
        label: 'Custom Pinned Staging Regression',
        category: 'custom-pair',
      },
    ],
  });

  assert.ok(catalog.length >= 6, 'Should synthesize multiple historical comparisons');
  assert.equal(
    catalog[0].isActiveInWorkbench,
    true,
    'Active workbench comparison should sort to top'
  );

  const wwwComparisons = filterComparisonHistory(catalog, { appId: 'www' });
  assert.ok(
    wwwComparisons.some((c) => c.category === 'cross-env'),
    'Should include Cross-Env comparisons for www'
  );
  assert.ok(
    wwwComparisons.some((c) => c.category === 'run-over-run' || c.category === 'custom-pair'),
    'Should include Run-over-Run comparisons for www'
  );

  const customSaved = wwwComparisons.find((c) => c.id === 'cmp-custom-1');
  assert.ok(customSaved, 'Should include user-saved custom comparison pair');
  assert.equal(customSaved.candidateRunKey, candRun.key);
  assert.equal(customSaved.baselineRunKey, prevStgRun.key);

  const csv = exportComparisonHistoryCsv(wwwComparisons);
  assert.ok(csv.includes('Comparison_ID,App_ID,Category,Verdict'));
  assert.ok(csv.includes(candRun.key));
});
