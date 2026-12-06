import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOFTWARE_FACTORY_SKILLS,
  evaluateSoftwareFactorySwarmAudit,
  generateReusableImprovementPlanMarkdown,
  getSoftwareFactorySkillById,
  getSoftwareFactorySkillsByProvider,
  matchSoftwareFactorySkillsForPurpose,
} from './softwareFactorySkills';

test('SOFTWARE_FACTORY_SKILLS covers Google and all top providers with non-empty invariants and verification commands', () => {
  assert.equal(SOFTWARE_FACTORY_SKILLS.length, 12);

  const providers = new Set(SOFTWARE_FACTORY_SKILLS.map((s) => s.provider));
  assert.ok(providers.has('Google'));
  assert.ok(providers.has('Anthropic'));
  assert.ok(providers.has('OpenAI'));
  assert.ok(providers.has('Vercel & 21st.dev'));
  assert.ok(providers.has('Cursor & Windsurf'));
  assert.ok(providers.has('Microsoft & Playwright'));
  assert.ok(providers.has('Cloud-Native SaaS'));

  for (const skill of SOFTWARE_FACTORY_SKILLS) {
    assert.ok(skill.id.length > 3);
    assert.ok(skill.name.length > 5);
    assert.ok(skill.purposes.length >= 1);
    assert.ok(skill.coreInvariants.length >= 2);
    assert.ok(skill.verificationCommands.length >= 1);
    assert.ok(skill.qualityGateChecklist.length >= 2);
  }
});

test('getSoftwareFactorySkillsByProvider filters accurately by provider', () => {
  const googleSkills = getSoftwareFactorySkillsByProvider('Google');
  assert.equal(googleSkills.length, 4);
  assert.ok(googleSkills.every((s) => s.provider === 'Google'));

  const anthropicSkills = getSoftwareFactorySkillsByProvider('Anthropic');
  assert.equal(anthropicSkills.length, 2);

  const allSkills = getSoftwareFactorySkillsByProvider();
  assert.equal(allSkills.length, 12);
});

test('getSoftwareFactorySkillById resolves known skills and returns undefined for unknown IDs', () => {
  const antigravity = getSoftwareFactorySkillById('google-antigravity-factory');
  assert.ok(antigravity);
  assert.equal(antigravity.provider, 'Google');

  const unknown = getSoftwareFactorySkillById('non-existent-skill');
  assert.equal(unknown, undefined);
});

test('matchSoftwareFactorySkillsForPurpose matches exact purposes and free-text queries', () => {
  const uiSkills = matchSoftwareFactorySkillsForPurpose('ui-ux-craft');
  assert.ok(uiSkills.length >= 2);
  assert.ok(uiSkills.some((s) => s.id === 'google-unslop-cobalt-design'));
  assert.ok(uiSkills.some((s) => s.id === 'vercel-21st-hairline-ui-craft'));

  const securitySkills = matchSoftwareFactorySkillsForPurpose('security-zero-secret');
  assert.ok(securitySkills.some((s) => s.id === 'openai-structured-verdict-contracts'));

  const keywordSkills = matchSoftwareFactorySkillsForPurpose('playwright');
  assert.ok(keywordSkills.some((s) => s.id === 'playwright-hermetic-browser-swarm'));

  const allSkills = matchSoftwareFactorySkillsForPurpose('all');
  assert.equal(allSkills.length, 12);
});

test('evaluateSoftwareFactorySwarmAudit produces a 100/100 8-subagent swarm report when all checks pass', () => {
  const report = evaluateSoftwareFactorySwarmAudit({
    monitoredSitesCount: 14,
    managedRunnersCount: 42,
    unitTestSuitesCount: 14,
    unitTestsPassingCount: 142,
    consoleErrorsCount: 0,
  });

  assert.equal(report.architectureMode, 'Fully Managed Multi-Tenant SaaS');
  assert.equal(report.overallScore, 100);
  assert.equal(report.subagentReports.length, 8);
  assert.equal(report.providerSkillCount, 12);
  assert.ok(report.improvements.length >= 5);
  assert.ok(report.totalControlsAudited >= 250);
  assert.equal(report.totalControlsAudited, report.totalChecksPassed);
});

test('generateReusableImprovementPlanMarkdown renders complete single-file Markdown blueprint', () => {
  const report = evaluateSoftwareFactorySwarmAudit();
  const md = generateReusableImprovementPlanMarkdown(report);

  assert.ok(md.includes('# SWARM_IMPROVEMENT_PLAN.md'));
  assert.ok(md.includes('Fully Managed Multi-Tenant SaaS'));
  assert.ok(md.includes('Agent 01 · Landing Gate & Multi-Tenant Auth Auditor'));
  assert.ok(md.includes('Agent 08 · Hermetic Playwright Chromium E2E Swarm Runner'));
  assert.ok(md.includes('google-antigravity-factory'));
  assert.ok(md.includes('anthropic-mcp-jsonrpc-governance'));
  assert.ok(md.includes('openai-codex-eval-flywheel'));
  assert.ok(md.includes('vercel-21st-hairline-ui-craft'));
  assert.ok(md.includes('playwright-hermetic-browser-swarm'));
  assert.ok(md.includes('IMP-01'));
  assert.ok(md.includes('npm test && npm run lint && npm run ruflo:audit'));
});
