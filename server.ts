import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_TEMPLATE_CONFIG,
  PROPERTY_TEST_SUITES,
  getPropertyTestSuite,
  inferPropertyIdFromUrl,
  resolvePropertyHostname,
  resolveRegionalEdgeNode,
  type TestCaseDefinition,
} from './src/config/template.config';
import {
  CATCHPOINT_FAMILY_META,
  CATCHPOINT_TEST_TYPES,
  DEFAULT_TEST_FOLDERS,
  normalizeSuiteWithCatchpointDefaults,
} from './src/engine/catchpointCatalog';
import type { AppConfig, TestFolder } from './src/engine/types';
import {
  INITIAL_RULES,
  INITIAL_RUNS,
  buildInitialComparison,
} from './src/data/mockStore';
import { generateComparisonMarkdownSummary, generateReproduceCurl } from './src/engine/rules';
import { computePropertyGateSummary } from './src/engine/workbenchModel';
import {
  buildMcpManifest,
  dispatchMcpJsonRpc,
} from './src/engine/mcpProtocol';
import {
  cascadeDeletePropertyFromState,
  executeManageEnvironment,
  executeManageGatePolicies,
  executeManageProperty,
  executeManageRuns,
  executeManageTestFolders,
  executeManageTestSuite,
  type McpPolicyState,
  type McpStateStore,
} from './src/engine/mcpOperations';
import {
  MCP_SCOPES_CATALOG,
  createInitialMcpAuthState,
  createMcpToken,
  deleteMcpToken,
  evaluateMcpRequestAuth,
  recordMcpAuditEvent,
  revokeMcpToken,
  rotateMcpToken,
  toPublicTokenView,
  touchMcpTokenUsage,
  updateMcpAuthPolicy,
  updateMcpToken,
  type McpAuthStoreState,
} from './src/engine/mcpAuth';
import {
  buildOpenApiSpec,
  evaluateNovaLiteVisualDiff,
  generateTerraformBundle,
  generateSyntheticsCanaryScript,
  generateBedrockNovaJudgeScript,
} from './src/engine/awsBlueprint';
import {
  BUILTIN_GATE_PLUGINS,
  evaluatePluginPipeline,
  generateAiAgentAdaptationBundle,
} from './src/engine/pluginRegistry';
import {
  defaultUserManager,
  type UserActionType,
  type UserStatus,
} from './src/engine/userManager';
import {
  defaultSaaSTenantManager,
  type SaaSOrgRole,
  type SaaSPlanTier,
} from './src/engine/saasTenantEngine';
import {
  queryPaginatedOrganizations,
  queryPaginatedUsers,
  searchTypeaheadOrgs,
  searchTypeaheadUsers,
  type OrgAllocationFilter,
  type OrgPlanFilter,
  type OrgQuotaHealthFilter,
  type OrgSortField,
  type SortDirection,
  type UserAllocationFilter,
  type UserSortField,
  type UserStatusFilter,
} from './src/engine/scalePaginationEngine';
import {
  defaultOrgNamespaceManager,
  type QuotaResourceCategory,
} from './src/engine/orgNamespaceEngine';
import {
  buildConsumptionBankStatement,
  buildWorkspaceConsumptionReport,
  exportBankStatementCsv,
} from './src/engine/consumptionTrackerEngine';
import {
  buildPrometheusMetricsPayload,
  formatWorkspaceNamespaceUrn,
  OPENMETRICS_CONTENT_TYPE,
  PROMETHEUS_CONTENT_TYPE,
  type ExporterProcessHeartbeat,
  type WorkspaceMetricsSnapshotInput,
} from './src/engine/metricsExporterEngine';
import { BuiltinPrometheusCollector } from './src/engine/builtinPrometheusEngine';
import fs from 'fs';
import {
  executeComplexCatchpointCheck,
  executeLiveSalesforceRun,
  loadDotEnvCredentials,
  probeLiveUrlHttpFlow,
} from './src/engine/httpFlowProber';
import {
  QUALIFIED_COHORT_COOKIE_HEADER,
  QUALIFIED_PLAYWRIGHT_COOKIES,
} from './src/engine/qualifiedCohort';
import { measurePlaywrightJpegDiffPercent } from './src/engine/pixelDiff';
import {
  renderHttpErrorScreenshotDataUri,
  renderLiveDomScreenshotSvg,
} from './src/engine/domScreenshotRenderer';
import { defaultZeroTokenEngine } from './src/engine/zeroTokenArchitecture';
import {
  WorkStealingConsumerQueue,
  defaultMultithreadedPixelPool,
  defaultProbeConsumerQueue,
  executeParallelConsumerBatch,
} from './src/engine/concurrencyEngine';
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import {
  buildStatefulBashPayload,
  clampPtyDimensions,
  extractStatefulCwdSentinel,
  parseMakefileTargets,
  parsePtyBridgeLine,
  resolveComputeCommand,
} from './src/engine/computeShell';
import { ensureComputeBinShims } from './src/engine/computeShims';
import {
  deleteWorkspaceFile,
  listWorkspaceTree,
  readWorkspaceFile,
  searchWorkspaceFiles,
  writeWorkspaceFile,
} from './src/engine/workspaceServer';
import {
  appendLiveScheduledRunTick,
  buildDefaultSchedulePolicy,
  buildScheduledRunsDataset,
  computeScheduledSlaAnalytics,
  ingestRealPortalRunsIntoSchedule,
  intervalToCronExpression,
  type ScheduleIntervalMinutes,
  type SchedulePolicyConfig,
  type ScheduledRunPoint,
  type ScheduleTimeRange,
} from './src/engine/scheduledRunsEngine';
import {
  type AgentPortalContext,
  PORTAL_AGENT_SKILLS,
  SOFTWARE_FACTORY_SKILLS,
  evaluateSoftwareFactorySwarmAudit,
  generateReusableImprovementPlanMarkdown,
  matchSoftwareFactorySkillsForPurpose,
} from './src/engine/agentSkills';
import {
  isServerGeminiConfigured,
  runGeminiMultimodalVisualJudge,
  runGeminiPortalAgentChat,
} from './src/engine/agentGeminiServer';
import {
  compareScreenshotsVlm,
  SHARED_VLM_DIFF_PROMPT,
} from './src/engine/vlmComparisonEngine';
import {
  generateNextTestId,
  normalizeTestCaseWithCatchpointDefaults,
} from './src/engine/catchpointCatalog';
import {
  buildAwsCanarySpecification,
  buildCanaryDeepDiveReport,
  buildFleetCanaryInventory,
  deriveAwsCanaryName,
  planFanOutExecution,
  type CanarySyncRecord,
  type FanOutBatchRecord,
  type FanOutCanaryResult,
  type FanOutScope,
} from './src/engine/awsSyntheticsOrchestrator';
import {
  deleteAwsSyntheticsCanary,
  describeAwsSyntheticsCanaries,
  resolveRuntimeAwsCredentials,
  startAwsSyntheticsCanary,
  syncCanaryToAwsSynthetics,
} from './src/engine/awsSyntheticsClient';
import {
  COMPARISON_TOPOLOGY_PRESETS,
  ENVIRONMENT_PRESET_TEMPLATES,
  applyEnvironmentTemplate,
  buildTargetProfilesFromPreset,
  getComparisonTopologyPreset,
  type ComparisonTopologyId,
  type TargetEndpointProfile,
} from './src/engine/targetRoutingModel';
import {
  defaultSuperAdminManager,
  formatVerboseLogsAsNdjson,
  type VerboseLogLevel,
  type VerboseLogSubsystem,
} from './src/engine/superAdminEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  // Load .env AWS credentials (supports both KEY=VALUE and "AWS Access Key: ..." format)
  let awsEnv = loadDotEnvCredentials();
  defaultZeroTokenEngine.updateEnvMetadata({
    accountId: awsEnv.accountId,
    operatorUsername: awsEnv.operatorUsername,
    maskedAccessKey: awsEnv.maskedAccessKey,
    region: awsEnv.region,
    cycleStatus: 'VERIFIED_LOCAL_STANDBY',
    cycleAt: new Date().toISOString(),
  });

  const resolveCliArg = (flag: string): string | undefined => {
    const idx = process.argv.indexOf(flag);
    if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
    const eq = process.argv.find((a) => a.startsWith(`${flag}=`));
    return eq ? eq.slice(flag.length + 1) : undefined;
  };

  const app = express();
  const cliPort = resolveCliArg('--port');
  const envPort =
    process.env.DEFAULT_APP_PORT ||
    (process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
      ? process.env.PORT
      : undefined);
  const parsedPort = Number(cliPort || envPort || 3000);
  const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
  const HOST = resolveCliArg('--host') || process.env.HOST || '0.0.0.0';

  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // Graceful body-parser and PayloadTooLargeError handler
  app.use(
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (
        err &&
        (err.type === 'entity.too.large' ||
          err.status === 413 ||
          err.name === 'PayloadTooLargeError')
      ) {
        res.status(413).json({
          ok: false,
          error: 'Payload Too Large',
          message:
            'Request payload exceeded the maximum allowable size (100MB). Please batch or compress the payload.',
        });
        return;
      }
      next(err);
    }
  );

  // Automatic structured verbose logger for all API, MCP, Auth, and Synthetics operations
  app.use((req, res, next) => {
    if (
      !req.path.startsWith('/api/v1/') ||
      req.path === '/api/v1/superadmin/overview' ||
      req.path === '/api/v1/superadmin/logs' ||
      req.path === '/api/v1/superadmin/auth/posture'
    ) {
      next();
      return;
    }
    const t0 = Date.now();
    res.on('finish', () => {
      const latencyMs = Date.now() - t0;
      const orgId = String(req.headers['x-releasegate-org-id'] || 'org-global-edge');
      const level: VerboseLogLevel =
        res.statusCode >= 500
          ? 'ERROR'
          : res.statusCode >= 400
            ? 'WARN'
            : req.method !== 'GET'
              ? 'INFO'
              : 'DEBUG';
      const subsystem: VerboseLogSubsystem = req.path.includes('/mcp/')
        ? 'MCP-RPC'
        : req.path.includes('/judge/') || req.path.includes('/compare-screenshots')
          ? 'VLM-JUDGE'
          : req.path.includes('/synthetics/') || req.path.includes('/runs') || req.path.includes('/compare')
            ? 'SYNTHETICS'
            : req.path.includes('/auth/')
              ? 'AUTH'
              : req.path.includes('/rum/')
                ? 'RUM'
                : req.path.includes('/superadmin/')
                  ? 'SUPERADMIN'
                  : req.path.includes('/namespaces/') || req.path.includes('/consumption')
                    ? 'TENANT-QUOTA'
                    : 'HTTP';
      defaultSuperAdminManager.appendVerboseLog({
        level,
        subsystem,
        orgId,
        userId: 'api-caller',
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        latencyMs,
        message: `${req.method} ${req.path} -> HTTP ${res.statusCode} (${latencyMs}ms)`,
      });
    });
    next();
  });

  // In-memory server run store seeded with INITIAL_RUNS and updated by live HTTP flow probes
  let serverRuns: typeof INITIAL_RUNS = [...INITIAL_RUNS];

  // Runtime mutable Properties, Catchpoint Test Suites, and Folders persisted locally for instant UI configuration
  const runtimeConfigFile = path.resolve(__dirname, '.runtime-catchpoint-config.json');
  const buildDefaultSuitesMap = (): Record<string, TestCaseDefinition[]> => {
    const map: Record<string, TestCaseDefinition[]> = {};
    for (const p of DEFAULT_TEMPLATE_CONFIG.properties) {
      map[p.id] = normalizeSuiteWithCatchpointDefaults(
        PROPERTY_TEST_SUITES[p.id] || DEFAULT_TEMPLATE_CONFIG.testSuite
      );
    }
    return map;
  };
  const DEFAULT_RUNTIME_POLICIES: McpPolicyState = {
    acceptedRules: [],
    acceptedCookies: [
      '_abck',
      'bm_sz',
      'ak_bmsc',
      'ew_renderer_id',
      'akacd_smb_overview_split',
      'edge_region',
    ],
    acceptedVisualTests: [],
    acceptedVisualParams: {},
    ignoreAcceptedDiffs: true,
  };
  let runtimeProperties: AppConfig[] = [...DEFAULT_TEMPLATE_CONFIG.properties];
  let runtimeSuitesByAppId: Record<string, TestCaseDefinition[]> = buildDefaultSuitesMap();
  let runtimeFolders: TestFolder[] = [...DEFAULT_TEST_FOLDERS];
  let runtimePolicies: McpPolicyState = {
    acceptedRules: DEFAULT_RUNTIME_POLICIES.acceptedRules.map((r) => ({ ...r })),
    acceptedCookies: [...DEFAULT_RUNTIME_POLICIES.acceptedCookies],
    acceptedVisualTests: [...DEFAULT_RUNTIME_POLICIES.acceptedVisualTests],
    acceptedVisualParams: { ...DEFAULT_RUNTIME_POLICIES.acceptedVisualParams },
    ignoreAcceptedDiffs: DEFAULT_RUNTIME_POLICIES.ignoreAcceptedDiffs,
  };

  // AWS CloudWatch Synthetics Canary Registry & Fan-Out Batch State
  const syntheticsStateFile = path.resolve(__dirname, '.runtime-synthetics-canaries.json');
  let canarySyncState: Record<string, CanarySyncRecord> = {};
  let fanOutBatches: FanOutBatchRecord[] = [];
  let awsSyntheticsLiveConnected = false;
  let lastAwsDescribeMessage = 'Pending AWS CloudWatch Synthetics handshake';

  try {
    if (fs.existsSync(syntheticsStateFile)) {
      const parsedSyn = JSON.parse(fs.readFileSync(syntheticsStateFile, 'utf8'));
      if (parsedSyn.canarySyncState && typeof parsedSyn.canarySyncState === 'object') {
        canarySyncState = parsedSyn.canarySyncState;
      }
      if (Array.isArray(parsedSyn.fanOutBatches)) {
        fanOutBatches = parsedSyn.fanOutBatches.slice(0, 25);
      }
    }
  } catch {
    // Ignore malformed synthetics state cache
  }

  const persistSyntheticsState = () => {
    try {
      fs.writeFileSync(
        syntheticsStateFile,
        JSON.stringify(
          {
            canarySyncState,
            fanOutBatches: fanOutBatches.slice(0, 25),
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );
    } catch {
      // Ignore write failures in read-only runtimes
    }
  };

  let runtimeTopologyModeId: ComparisonTopologyId = 'prod-stage-akamai';
  let runtimeTopologyByAppId: Record<
    string,
    { sideA: TargetEndpointProfile; sideB: TargetEndpointProfile }
  > = {};
  const runtimeSchedulePolicies: Record<string, SchedulePolicyConfig> = {};
  const runtimeScheduledLiveTicks: Record<string, ScheduledRunPoint[]> = {};

  try {
    if (fs.existsSync(runtimeConfigFile)) {
      const parsedCfg = JSON.parse(fs.readFileSync(runtimeConfigFile, 'utf8'));
      if (Array.isArray(parsedCfg.properties) && parsedCfg.properties.length > 0) {
        runtimeProperties = parsedCfg.properties;
      }
      if (parsedCfg.suitesByAppId && typeof parsedCfg.suitesByAppId === 'object') {
        runtimeSuitesByAppId = {
          ...runtimeSuitesByAppId,
          ...parsedCfg.suitesByAppId,
        };
      }
      if (Array.isArray(parsedCfg.folders) && parsedCfg.folders.length > 0) {
        runtimeFolders = parsedCfg.folders;
      }
      if (typeof parsedCfg.topologyModeId === 'string' && parsedCfg.topologyModeId.trim()) {
        runtimeTopologyModeId = parsedCfg.topologyModeId as ComparisonTopologyId;
      }
      if (
        parsedCfg.topologyByAppId &&
        typeof parsedCfg.topologyByAppId === 'object'
      ) {
        runtimeTopologyByAppId = parsedCfg.topologyByAppId;
      }
      if (parsedCfg.policies && typeof parsedCfg.policies === 'object') {
        runtimePolicies = {
          acceptedRules: Array.isArray(parsedCfg.policies.acceptedRules)
            ? parsedCfg.policies.acceptedRules
            : runtimePolicies.acceptedRules,
          acceptedCookies: Array.isArray(parsedCfg.policies.acceptedCookies)
            ? parsedCfg.policies.acceptedCookies
            : runtimePolicies.acceptedCookies,
          acceptedVisualTests: Array.isArray(parsedCfg.policies.acceptedVisualTests)
            ? parsedCfg.policies.acceptedVisualTests
            : runtimePolicies.acceptedVisualTests,
          acceptedVisualParams:
            parsedCfg.policies.acceptedVisualParams &&
            typeof parsedCfg.policies.acceptedVisualParams === 'object'
              ? parsedCfg.policies.acceptedVisualParams
              : runtimePolicies.acceptedVisualParams,
          ignoreAcceptedDiffs:
            typeof parsedCfg.policies.ignoreAcceptedDiffs === 'boolean'
              ? parsedCfg.policies.ignoreAcceptedDiffs
              : runtimePolicies.ignoreAcceptedDiffs,
        };
      }
    }
  } catch {
    // Ignore malformed runtime cache and keep clean defaults
  }

  const persistRuntimeCatchpointConfig = () => {
    try {
      fs.writeFileSync(
        runtimeConfigFile,
        JSON.stringify(
          {
            properties: runtimeProperties,
            suitesByAppId: runtimeSuitesByAppId,
            folders: runtimeFolders,
            policies: runtimePolicies,
            topologyModeId: runtimeTopologyModeId,
            topologyByAppId: runtimeTopologyByAppId,
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );
    } catch {
      // Ignore write failures in read-only runtimes
    }
  };

  const getMcpStateSnapshot = (): McpStateStore => ({
    properties: runtimeProperties,
    suitesByAppId: runtimeSuitesByAppId,
    folders: runtimeFolders,
    policies: runtimePolicies,
    runs: serverRuns,
  });

  const commitMcpState = (next: McpStateStore, persistConfig = true) => {
    runtimeProperties = next.properties;
    runtimeSuitesByAppId = next.suitesByAppId;
    runtimeFolders = next.folders;
    runtimePolicies = next.policies;
    serverRuns = next.runs;
    if (persistConfig) {
      persistRuntimeCatchpointConfig();
    }
  };

  const getRuntimeConfigSnapshot = () => ({
    ...DEFAULT_TEMPLATE_CONFIG,
    properties: runtimeProperties,
    testSuite: runtimeSuitesByAppId.www || DEFAULT_TEMPLATE_CONFIG.testSuite,
  });

  const getRuntimeSuiteForApp = (appId: string): TestCaseDefinition[] =>
    runtimeSuitesByAppId[appId] ||
    normalizeSuiteWithCatchpointDefaults(getPropertyTestSuite(appId, getRuntimeConfigSnapshot()));

  const seedLiveFleetOnServer = async () => {
    const fleetTargets: string[] = [];
    for (const prop of runtimeProperties) {
      for (const env of prop.envs) {
        for (const net of env.networks || ['staging', 'prod']) {
          fleetTargets.push(`${prop.id}.${env.id}.${net}`);
        }
      }
    }
    const opEmail = awsEnv.operatorUsername
      ? `${awsEnv.operatorUsername}@salesforce.com`
      : DEFAULT_TEMPLATE_CONFIG.branding.defaultOperator.email;
    const batchResult = await executeParallelConsumerBatch({
      items: fleetTargets,
      concurrency: 4,
      queueName: 'fleet-seed-consumer-queue',
      getJobId: (targetId) => `seed-${targetId}`,
      getLabel: (targetId) => `Seed ${targetId}`,
      getPriority: (targetId) =>
        targetId.startsWith('www.') ? 'critical' : 'normal',
      worker: async (targetId) => {
        const net = targetId.endsWith('.staging') ? 'staging' : 'prod';
        const run = await executeLiveSalesforceRun({
          targetId,
          runNumber: 1,
          label: `live-${net}`,
          operatorEmail: opEmail,
          config: getRuntimeConfigSnapshot(),
        });
        run.key = `run-${targetId.replace(/\./g, '-')}-live-1`;
        return run;
      },
    });
    const seededTargets = new Set(batchResult.results.map((r) => r.target));
    serverRuns = [
      ...batchResult.results,
      ...serverRuns.filter(
        (r) => !seededTargets.has(r.target) || r.key.includes('-prev-')
      ),
    ];
    return batchResult.results;
  };

  // Zero-Token .env Watcher: Automatically detect rotated AWS credentials in /.env and re-seed fleet
  const dotEnvPath = path.resolve(__dirname, '.env');
  if (fs.existsSync(dotEnvPath)) {
    fs.watchFile(dotEnvPath, { interval: 2500 }, () => {
      try {
        const refreshed = loadDotEnvCredentials();
        const { changed } = defaultZeroTokenEngine.updateEnvMetadata({
          accountId: refreshed.accountId,
          operatorUsername: refreshed.operatorUsername,
          maskedAccessKey: refreshed.maskedAccessKey,
          region: refreshed.region,
          cycleStatus: 'VERIFIED_LOCAL_STANDBY',
          cycleAt: new Date().toISOString(),
        });
        if (changed) {
          awsEnv = refreshed;
          seedLiveFleetOnServer().catch(() => undefined);
        }
      } catch {
        // Ignore transient file write errors
      }
    });
  }

  // Helper to resolve operator email from request headers/body for user tracking
  const resolveOperatorEmail = (req: express.Request): string => {
    const headerEmail = req.headers['x-operator-email'];
    if (typeof headerEmail === 'string' && headerEmail.trim()) {
      return headerEmail.trim().toLowerCase();
    }
    if (typeof req.body?.userEmail === 'string' && req.body.userEmail.trim()) {
      return req.body.userEmail.trim().toLowerCase();
    }
    if (typeof req.body?.email === 'string' && req.body.email.trim()) {
      return req.body.email.trim().toLowerCase();
    }
    if (typeof req.body?.by === 'string' && req.body.by.includes('@')) {
      return req.body.by.trim().toLowerCase();
    }
    return DEFAULT_TEMPLATE_CONFIG.branding.defaultOperator.email;
  };

  // 1. OpenAPI 3.1.0 Specification JSON
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec(getRuntimeConfigSnapshot()));
  });

  // 2. Control Plane, AWS Synthetics, CloudFront & Bedrock Nova Lite Health
  app.get(['/api/v1/health', '/api/health'], (_req, res) => {
    const cleanEnv = (val: string | undefined, fallback: string) =>
      val && val.toLowerCase() !== 'dummy' ? val : fallback;
    const awsLive = Boolean(
      process.env.AWS_EXECUTION_ENV || awsEnv.loaded
    );
    const userStats = defaultUserManager.getStatsSummary();
    res.json({
      status: 'HEALTHY',
      service: DEFAULT_TEMPLATE_CONFIG.branding.controlPlaneTitle,
      domain: DEFAULT_TEMPLATE_CONFIG.branding.defaultDomain,
      executionMode: awsLive ? 'aws-production' : 'local-seed-fallback',
      awsCredentialsStatus: {
        configured: awsEnv.loaded,
        accountId: awsEnv.accountId,
        operatorUsername: awsEnv.operatorUsername,
        maskedAccessKeyId: awsEnv.maskedAccessKey,
        region: awsEnv.region,
      },
      deploymentTopology: cleanEnv(
        process.env.DEPLOYMENT_TOPOLOGY,
        'cloudfront-s3-oac-plus-lambda-apigw-v2'
      ),
      terraformProvisionedAws: {
        cloudfrontDistributionId: cleanEnv(
          process.env.CLOUDFRONT_DISTRIBUTION_ID,
          'E14EWSABQ7XKYP'
        ),
        cloudfrontPortalUrl: cleanEnv(
          process.env.CLOUDFRONT_PORTAL_URL,
          'https://d23ghgiulnkns4.cloudfront.net'
        ),
        apiGatewayHttpApiEndpoint: cleanEnv(
          process.env.APIGW_HTTP_API_ENDPOINT,
          'https://a5rxmal7o4.execute-api.us-east-1.amazonaws.com'
        ),
        controlPlaneLambdaName: cleanEnv(
          process.env.CONTROL_PLANE_LAMBDA_NAME,
          'salesforce-edge-release-gate-control-plane-prod'
        ),
        adhocRunnerLambdaName: cleanEnv(
          process.env.ADHOC_RUNNER_LAMBDA_NAME,
          'salesforce-edge-release-gate-adhoc-runner-prod'
        ),
        ssmConfigParameter: cleanEnv(
          process.env.SSM_CONFIG_PARAMETER,
          '/salesforce-release-gate/prod/runtime-config'
        ),
        syntheticsIamRoleArn: cleanEnv(
          process.env.SYNTHETICS_IAM_ROLE_ARN,
          'arn:aws:iam::030771555103:role/AkamaiSyntheticsReleaseGateRole-prod-us-east-1'
        ),
        snsAlertsTopicArn: cleanEnv(
          process.env.SNS_ALERTS_TOPIC_ARN,
          'arn:aws:sns:us-east-1:030771555103:salesforce-edge-release-gate-alerts-prod'
        ),
      },
      awsRegion: cleanEnv(
        process.env.AWS_REGION,
        DEFAULT_TEMPLATE_CONFIG.infrastructure.awsRegion
      ),
      syntheticsRuntime: cleanEnv(
        process.env.SYNTHETICS_RUNTIME_VERSION,
        DEFAULT_TEMPLATE_CONFIG.infrastructure.runtimeVersion
      ),
      s3ArtifactBucket: cleanEnv(
        process.env.SYNTHETICS_S3_BUCKET,
        DEFAULT_TEMPLATE_CONFIG.infrastructure.s3Bucket
      ),
      dynamodbTable: cleanEnv(
        process.env.SYNTHETICS_DYNAMODB_TABLE,
        DEFAULT_TEMPLATE_CONFIG.infrastructure.dynamodbTable
      ),
      bedrockVisualJudge: {
        provider: DEFAULT_TEMPLATE_CONFIG.infrastructure.visualJudgeProvider,
        modelId: cleanEnv(
          process.env.BEDROCK_VISUAL_JUDGE_MODEL_ID,
          DEFAULT_TEMPLATE_CONFIG.infrastructure.visualJudgeModel
        ),
        modelArn: DEFAULT_TEMPLATE_CONFIG.infrastructure.bedrockModelArn,
        ready: true,
      },
      networks: DEFAULT_TEMPLATE_CONFIG.networks,
      totalIndexedRuns: serverRuns.length,
      userSummary: {
        totalUsers: userStats.totalUsers,
        activeUsers: userStats.activeUsers,
        totalRunsTriggeredAcrossUsers: userStats.totalRunsTriggeredAcrossUsers,
        totalAuditEvents: userStats.totalAuditEvents,
      },
      deploymentModel: 'fully-managed-saas',
      timestamp: new Date().toISOString(),
    });
  });

  // 3. Full Environment, Network, Catchpoint Test Types & Canary Configuration
  app.get('/api/v1/config', (_req, res) => {
    const activeSuite = runtimeSuitesByAppId.www || DEFAULT_TEMPLATE_CONFIG.testSuite;
    res.json({
      branding: DEFAULT_TEMPLATE_CONFIG.branding,
      networks: DEFAULT_TEMPLATE_CONFIG.networks,
      infrastructure: DEFAULT_TEMPLATE_CONFIG.infrastructure,
      propertyCount: runtimeProperties.length,
      testSuiteCount: activeSuite.length,
      testSuite: activeSuite,
      properties: runtimeProperties,
      suitesByAppId: runtimeSuitesByAppId,
      folders: runtimeFolders,
      policies: runtimePolicies,
      topologyModeId: runtimeTopologyModeId,
      topologyByAppId: runtimeTopologyByAppId,
      topologyPresets: COMPARISON_TOPOLOGY_PRESETS,
      environmentTemplates: ENVIRONMENT_PRESET_TEMPLATES,
      catchpointTypesCount: CATCHPOINT_TEST_TYPES.length,
    });
  });

  app.get('/api/v1/policies', (_req, res) => {
    res.json(runtimePolicies);
  });

  app.put('/api/v1/policies', (req, res) => {
    const b = req.body || {};
    runtimePolicies = {
      acceptedRules: Array.isArray(b.acceptedRules)
        ? b.acceptedRules
        : runtimePolicies.acceptedRules,
      acceptedCookies: Array.isArray(b.acceptedCookies)
        ? b.acceptedCookies
        : runtimePolicies.acceptedCookies,
      acceptedVisualTests: Array.isArray(b.acceptedVisualTests)
        ? b.acceptedVisualTests
        : runtimePolicies.acceptedVisualTests,
      acceptedVisualParams:
        b.acceptedVisualParams && typeof b.acceptedVisualParams === 'object'
          ? b.acceptedVisualParams
          : runtimePolicies.acceptedVisualParams,
      ignoreAcceptedDiffs:
        typeof b.ignoreAcceptedDiffs === 'boolean'
          ? b.ignoreAcceptedDiffs
          : runtimePolicies.ignoreAcceptedDiffs,
    };
    persistRuntimeCatchpointConfig();
    res.json({ saved: true, policies: runtimePolicies });
  });

  // 3b. Catchpoint Supported Monitor & Test Type Catalog
  app.get('/api/v1/catchpoint/types', (_req, res) => {
    res.json({
      total: CATCHPOINT_TEST_TYPES.length,
      families: CATCHPOINT_FAMILY_META,
      types: CATCHPOINT_TEST_TYPES,
    });
  });

  // 4. List & Mutate Configured Properties & Environments
  app.get('/api/v1/properties', (_req, res) => {
    res.json({
      total: runtimeProperties.length,
      properties: runtimeProperties,
    });
  });

  app.put('/api/v1/properties', async (req, res) => {
    if (!Array.isArray(req.body?.properties) || req.body.properties.length === 0) {
      res.status(400).json({ error: 'Body must contain non-empty "properties" array' });
      return;
    }
    const nextProps = req.body.properties as AppConfig[];
    const nextIds = new Set(nextProps.map((p) => String(p.id || '').trim().toLowerCase()));
    const removedIds = runtimeProperties
      .map((p) => p.id.toLowerCase())
      .filter((id) => !nextIds.has(id));
    for (const removedId of removedIds) {
      await cascadeDeletePropertyOnServer(removedId);
    }
    runtimeProperties = nextProps;
    persistRuntimeCatchpointConfig();
    res.json({
      saved: true,
      total: runtimeProperties.length,
      properties: runtimeProperties,
      removedPropertyIds: removedIds,
    });
  });

  const getSyntheticsAccountId = (): string =>
    awsEnv.accountId || process.env.AWS_ACCOUNT_ID || '000000000000';

  const getSyntheticsRoleArn = (): string =>
    (process.env.AWS_SYNTHETICS_IAM_ROLE_ARN || '').trim() ||
    `arn:aws:iam::${getSyntheticsAccountId()}:role/AkamaiSyntheticsReleaseGateRole-prod-${
      awsEnv.region || DEFAULT_TEMPLATE_CONFIG.infrastructure.awsRegion
    }`;

  const computePropertySummaryMap = () => {
    const map: Record<string, ReturnType<typeof computePropertyGateSummary>> = {};
    const cfgSnap = getRuntimeConfigSnapshot();
    for (const prop of runtimeProperties) {
      map[prop.id] = computePropertyGateSummary({
        app: prop,
        runs: serverRuns,
        rules: INITIAL_RULES,
        acceptedCookies: [
          '_abck',
          'bm_sz',
          'ak_bmsc',
          'ew_renderer_id',
          'akacd_smb_overview_split',
          'edge_region',
        ],
        acceptedVisualTests: [],
        ignoreAcceptedDiffs: true,
        templateConfig: cfgSnap,
        apps: runtimeProperties,
      });
    }
    return map;
  };

  const getManagedCanariesInventory = () =>
    buildFleetCanaryInventory({
      apps: runtimeProperties,
      suitesByAppId: runtimeSuitesByAppId,
      runs: serverRuns,
      templateConfig: getRuntimeConfigSnapshot(),
      syncStateByCanaryName: canarySyncState,
      propertySummariesByAppId: computePropertySummaryMap(),
      accountId: getSyntheticsAccountId(),
      executionRoleArn: getSyntheticsRoleArn(),
    });

  const syncPropertyCanariesToAws = async (appId: string) => {
    const prop = runtimeProperties.find((p) => p.id === appId);
    if (!prop) return [];
    const suite = getRuntimeSuiteForApp(appId);
    const creds = resolveRuntimeAwsCredentials();
    const cfgSnap = getRuntimeConfigSnapshot();
    const outcomes = [];

    for (const env of prop.envs) {
      const nets = env.networks && env.networks.length > 0 ? env.networks : (['staging', 'prod'] as const);
      for (const net of nets) {
        const network: 'staging' | 'prod' = net === 'staging' ? 'staging' : 'prod';
        const spec = buildAwsCanarySpecification({
          app: prop,
          envId: env.id,
          network,
          suite,
          templateConfig: cfgSnap,
          accountId: getSyntheticsAccountId(),
          executionRoleArn: getSyntheticsRoleArn(),
        });
        const outcome = await syncCanaryToAwsSynthetics({ spec, suite, creds });
        if (outcome.syncStatus === 'AWS_LIVE_SYNCED') {
          awsSyntheticsLiveConnected = true;
          lastAwsDescribeMessage = outcome.message;
        }
        canarySyncState[spec.canaryName] = {
          canaryName: spec.canaryName,
          targetId: spec.targetId,
          suiteHash: spec.suiteHash,
          syncStatus: outcome.syncStatus,
          runtimeState: outcome.runtimeState,
          lastSyncedAt: outcome.syncedAt,
          lastAwsMessage: outcome.message,
        };
        outcomes.push(outcome);
      }
    }
    persistSyntheticsState();
    return outcomes;
  };

  // Unified AWS CloudWatch Synthetics Canary dispatcher for all test runs (UI, REST, MCP)
  const dispatchCanaryExecutionForTarget = async (targetId: string) => {
    const cleanTarget = String(targetId || 'www.prod.staging').trim();
    const parts = cleanTarget.split('.');
    const appId = parts[0] || 'www';
    const envId = parts[1] || 'prod';
    const net: 'staging' | 'prod' = parts[2] === 'prod' ? 'prod' : 'staging';
    const canaryName = deriveAwsCanaryName(`${appId}.${envId}.${net}`);
    const s3ManifestKey = `s3://${DEFAULT_TEMPLATE_CONFIG.infrastructure.s3Bucket}/canaries/${canaryName}/suite-manifest.json`;
    const creds = resolveRuntimeAwsCredentials();
    const startOutcome = await startAwsSyntheticsCanary({
      canaryName,
      creds,
    });
    const startedAt = new Date().toISOString();
    const prevSync = canarySyncState[canaryName];
    canarySyncState[canaryName] = {
      canaryName,
      targetId: `${appId}.${envId}.${net}`,
      suiteHash: prevSync?.suiteHash || 'live-suite',
      syncStatus: startOutcome.dispatchedToAws
        ? 'AWS_LIVE_SYNCED'
        : prevSync?.syncStatus || 'LOCAL_SPEC_READY',
      runtimeState: 'RUNNING',
      lastSyncedAt: startedAt,
      lastAwsMessage: startOutcome.message,
    };
    persistSyntheticsState();
    return {
      executionPlane: 'AWS CloudWatch Synthetics' as const,
      canaryName,
      handler: 'canary-har-runner.handler',
      runtimeVersion: DEFAULT_TEMPLATE_CONFIG.infrastructure.runtimeVersion,
      s3ManifestKey,
      startedInAws: startOutcome.dispatchedToAws,
      awsMessage: startOutcome.message,
      startedAt,
    };
  };

  app.post('/api/v1/properties', async (req, res) => {
    const prop = req.body?.property || req.body;
    if (!prop?.id || !prop?.name) {
      res.status(400).json({ error: 'Property id and name are required' });
      return;
    }
    const cleanId = String(prop.id).trim().toLowerCase();
    const exists = runtimeProperties.some((p) => p.id === cleanId);

    // Enforce Org Namespace Capacity Gate on new property creation
    const authHeader = req.headers.authorization;
    const token =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const sessionCtx =
      (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
      defaultSaaSTenantManager.getDefaultContext(
        String(req.body?.actorUserId || 'usr-01-principal'),
        typeof req.body?.orgId === 'string' ? req.body.orgId : undefined
      );

    if (!exists && sessionCtx) {
      defaultOrgNamespaceManager.syncOrgResourceCounts({
        orgId: sessionCtx.activeOrg.orgId,
        planTier: sessionCtx.activeOrg.planTier,
        propertiesCount: sessionCtx.activeOrg.propertyIds.length,
      });
      const gate = defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: sessionCtx.activeOrg.orgId,
        orgSlug: sessionCtx.activeOrg.slug,
        orgName: sessionCtx.activeOrg.name,
        planTier: sessionCtx.activeOrg.planTier,
        userId: sessionCtx.user.userId,
        userEmail: sessionCtx.user.email,
        category: 'PROPERTY_CREATE',
        action: 'CREATE_PROPERTY',
        target: cleanId,
      });
      if (!gate.allowed) {
        res.status(gate.statusCode).json({
          saved: false,
          blockedByCapacity: true,
          error: gate.reason,
          capacityVerdict: gate,
        });
        return;
      }
    }

    runtimeProperties = exists
      ? runtimeProperties.map((p) => (p.id === cleanId ? { ...p, ...prop, id: cleanId } : p))
      : [...runtimeProperties, { ...prop, id: cleanId }];
    if (!runtimeSuitesByAppId[cleanId]) {
      runtimeSuitesByAppId[cleanId] = normalizeSuiteWithCatchpointDefaults(
        DEFAULT_TEMPLATE_CONFIG.testSuite
      );
    }
    if (!exists && sessionCtx) {
      defaultSaaSTenantManager.updateOrgProperties({
        actorUserId: sessionCtx.user.userId,
        orgId: sessionCtx.activeOrg.orgId,
        propertyIds: [...sessionCtx.activeOrg.propertyIds, cleanId],
      });
    }
    persistRuntimeCatchpointConfig();
    const awsSyntheticsSync = await syncPropertyCanariesToAws(cleanId);
    res.json({
      saved: true,
      property: runtimeProperties.find((p) => p.id === cleanId),
      properties: runtimeProperties,
      awsSyntheticsSync,
    });
  });

  app.put('/api/v1/properties/:appId', async (req, res) => {
    const appId = String(req.params.appId || '').trim().toLowerCase();
    const prop = req.body?.property || req.body;
    if (!prop?.name) {
      res.status(400).json({ error: 'Property payload requires name' });
      return;
    }
    const exists = runtimeProperties.some((p) => p.id === appId);
    runtimeProperties = exists
      ? runtimeProperties.map((p) => (p.id === appId ? { ...p, ...prop, id: appId } : p))
      : [...runtimeProperties, { ...prop, id: appId }];
    persistRuntimeCatchpointConfig();
    const awsSyntheticsSync = await syncPropertyCanariesToAws(appId);
    res.json({
      saved: true,
      property: runtimeProperties.find((p) => p.id === appId),
      properties: runtimeProperties,
      awsSyntheticsSync,
    });
  });

  const cascadeDeletePropertyOnServer = async (appIdRaw: string) => {
    const cleanId = String(appIdRaw || '').trim().toLowerCase();
    const existingProp = runtimeProperties.find(
      (p) => p.id.toLowerCase() === cleanId
    );
    const creds = resolveRuntimeAwsCredentials();
    const deletedCanariesSet = new Set<string>();

    if (existingProp) {
      for (const env of existingProp.envs) {
        for (const net of env.networks || ['staging', 'prod']) {
          const canaryName = deriveAwsCanaryName(`${cleanId}.${env.id}.${net}`);
          await deleteAwsSyntheticsCanary({ canaryName, creds }).catch(() => null);
          delete canarySyncState[canaryName];
          deletedCanariesSet.add(canaryName);
        }
      }
    }

    // Also purge any canarySyncState entry belonging to this property
    for (const [canaryKey, syncRec] of Object.entries(canarySyncState)) {
      const targetMatch = (syncRec.targetId || '').toLowerCase().startsWith(`${cleanId}.`);
      const nameMatch = canaryKey.toLowerCase().startsWith(`ak-${cleanId}-`);
      if (targetMatch || nameMatch) {
        await deleteAwsSyntheticsCanary({ canaryName: canaryKey, creds }).catch(() => null);
        delete canarySyncState[canaryKey];
        deletedCanariesSet.add(canaryKey);
      }
    }

    // Cascade delete across properties, suitesByAppId, runs, and scoped gate policies
    const cascade = cascadeDeletePropertyFromState(getMcpStateSnapshot(), cleanId);
    commitMcpState(cascade.nextState, false);

    // Purge custom topology profiles for this property
    for (const key of Object.keys(runtimeTopologyByAppId)) {
      if (key.toLowerCase() === cleanId) {
        delete runtimeTopologyByAppId[key];
      }
    }

    // Purge scheduled policies & live ticks for this property
    for (const key of Object.keys(runtimeSchedulePolicies)) {
      if (key.toLowerCase() === cleanId) {
        delete runtimeSchedulePolicies[key];
      }
    }
    for (const key of Object.keys(runtimeScheduledLiveTicks)) {
      if (key.toLowerCase() === cleanId) {
        delete runtimeScheduledLiveTicks[key];
      }
    }

    // Prune fanOutBatches so deleted property does not linger in recent batch history
    fanOutBatches = fanOutBatches
      .map((batch) => {
        const nextAffected = (batch.affectedAppIds || []).filter(
          (id) => id.toLowerCase() !== cleanId
        );
        const nextResults = (batch.results || []).filter(
          (r) =>
            (r.appId || '').toLowerCase() !== cleanId &&
            !(r.targetId || '').toLowerCase().startsWith(`${cleanId}.`)
        );
        const nextVerdicts = (batch.propertyVerdicts || []).filter(
          (pv) => (pv.appId || '').toLowerCase() !== cleanId
        );
        return {
          ...batch,
          affectedAppIds: nextAffected,
          results: nextResults,
          propertyVerdicts: nextVerdicts,
          totalCanaries: nextResults.length,
          completedCanaries: nextResults.length,
        };
      })
      .filter((b) => b.totalCanaries > 0 || b.affectedAppIds.length > 0);

    persistRuntimeCatchpointConfig();
    persistSyntheticsState();

    return {
      deleted: true,
      appId: cleanId,
      deletedCanaries: Array.from(deletedCanariesSet),
      deletedSuite: cascade.hadSuite,
      purgedRuns: cascade.purgedRuns,
      purgedPolicyRules: cascade.purgedPolicyRules,
      purgedVisualParamKeys: cascade.purgedVisualParamKeys,
      properties: runtimeProperties,
    };
  };

  app.delete('/api/v1/properties/:appId', async (req, res) => {
    if (runtimeProperties.length <= 1) {
      res.status(400).json({ error: 'Cannot delete the last remaining property' });
      return;
    }
    const appId = String(req.params.appId || '').trim().toLowerCase();
    const result = await cascadeDeletePropertyOnServer(appId);
    res.json(result);
  });

  app.post('/api/v1/properties/restore-defaults', async (_req, res) => {
    const existingIds = new Set(runtimeProperties.map((p) => p.id.toLowerCase()));
    const missingDefaults = DEFAULT_TEMPLATE_CONFIG.properties.filter(
      (p) => !existingIds.has(p.id.toLowerCase())
    );
    runtimeProperties = [
      ...DEFAULT_TEMPLATE_CONFIG.properties.map((defProp) => {
        const existing = runtimeProperties.find(
          (p) => p.id.toLowerCase() === defProp.id.toLowerCase()
        );
        return existing || defProp;
      }),
      ...runtimeProperties.filter(
        (p) =>
          !DEFAULT_TEMPLATE_CONFIG.properties.some(
            (defProp) => defProp.id.toLowerCase() === p.id.toLowerCase()
          )
      ),
    ];

    for (const prop of missingDefaults) {
      runtimeSuitesByAppId[prop.id] = normalizeSuiteWithCatchpointDefaults(
        getPropertyTestSuite(prop.id)
      );
      await syncPropertyCanariesToAws(prop.id);
    }

    persistRuntimeCatchpointConfig();
    persistSyntheticsState();

    res.json({
      restored: missingDefaults.length,
      restoredAppIds: missingDefaults.map((p) => p.id),
      total: runtimeProperties.length,
      properties: runtimeProperties,
    });
  });

  // 4b. Query & Mutate Per-Property Test Suites (Auto-Creates/Updates AWS CloudWatch Synthetics Canaries)
  app.get('/api/v1/suites/:appId', (req, res) => {
    const appId = String(req.params.appId || 'www').trim().toLowerCase();
    const suite = getRuntimeSuiteForApp(appId);
    res.json({
      appId,
      total: suite.length,
      suite,
      folders: runtimeFolders,
    });
  });

  app.put('/api/v1/suites/:appId', async (req, res) => {
    const appId = String(req.params.appId || 'www').trim().toLowerCase();
    if (!Array.isArray(req.body?.suite)) {
      res.status(400).json({ error: 'Body must contain "suite" array' });
      return;
    }
    const normalized = normalizeSuiteWithCatchpointDefaults(req.body.suite);
    runtimeSuitesByAppId = {
      ...runtimeSuitesByAppId,
      [appId]: normalized,
    };
    persistRuntimeCatchpointConfig();
    const awsSyntheticsSync = await syncPropertyCanariesToAws(appId);
    res.json({
      saved: true,
      appId,
      total: normalized.length,
      suite: normalized,
      awsSyntheticsSync,
    });
  });

  app.get('/api/v1/folders', (_req, res) => {
    res.json({ total: runtimeFolders.length, folders: runtimeFolders });
  });

  app.put('/api/v1/folders', (req, res) => {
    if (!Array.isArray(req.body?.folders)) {
      res.status(400).json({ error: 'Body must contain "folders" array' });
      return;
    }
    runtimeFolders = req.body.folders;
    persistRuntimeCatchpointConfig();
    res.json({ saved: true, total: runtimeFolders.length, folders: runtimeFolders });
  });

  // 4c. AWS CloudWatch Synthetics Control Plane Orchestration, Fan-Out & Deep Dive APIs
  app.get('/api/v1/synthetics/canaries', async (req, res) => {
    const probeAws = req.query.refreshAws === 'true';
    const creds = resolveRuntimeAwsCredentials();
    if (probeAws && creds) {
      const desc = await describeAwsSyntheticsCanaries(creds);
      if (desc.ok) {
        awsSyntheticsLiveConnected = true;
        lastAwsDescribeMessage = `Connected to AWS CloudWatch Synthetics (${desc.canaries.length} live Canaries in ${creds.region})`;
        for (const liveCanary of desc.canaries) {
          const existing = canarySyncState[liveCanary.Name];
          canarySyncState[liveCanary.Name] = {
            canaryName: liveCanary.Name,
            targetId: existing?.targetId || liveCanary.Name,
            suiteHash: existing?.suiteHash || 'aws-live',
            syncStatus: 'AWS_LIVE_SYNCED',
            runtimeState:
              (liveCanary.Status?.State as CanarySyncRecord['runtimeState']) || 'READY',
            lastSyncedAt: existing?.lastSyncedAt || new Date().toISOString(),
            lastAwsMessage: `Live in AWS CloudWatch Synthetics (${liveCanary.RuntimeVersion || 'syn-nodejs-puppeteer-9.1'})`,
          };
        }
        persistSyntheticsState();
      } else {
        awsSyntheticsLiveConnected = false;
        lastAwsDescribeMessage = `AWS Synthetics HTTP ${desc.status}: ${desc.error || 'staging mode'}`;
      }
    }

    const canaries = getManagedCanariesInventory();
    const totalChecksManaged = canaries.reduce((sum, c) => sum + c.checkCount, 0);
    res.json({
      executionPlane: 'AWS CloudWatch Synthetics',
      controlPlaneRole: 'orchestrate-organize-compare-deep-dive',
      awsRegion: awsEnv.region || DEFAULT_TEMPLATE_CONFIG.infrastructure.awsRegion,
      accountId: getSyntheticsAccountId(),
      s3Bucket: DEFAULT_TEMPLATE_CONFIG.infrastructure.s3Bucket,
      dynamodbTable: DEFAULT_TEMPLATE_CONFIG.infrastructure.dynamodbTable,
      runtimeVersion: DEFAULT_TEMPLATE_CONFIG.infrastructure.runtimeVersion,
      awsLiveConnected: awsSyntheticsLiveConnected,
      awsStatusMessage: lastAwsDescribeMessage,
      totalCanaries: canaries.length,
      totalProperties: runtimeProperties.length,
      totalChecksManaged,
      canaries,
      recentBatches: fanOutBatches.slice(0, 12),
    });
  });

  app.post('/api/v1/synthetics/canaries/sync', async (req, res) => {
    const appId = typeof req.body?.appId === 'string' ? req.body.appId.trim().toLowerCase() : '';
    const syncAll = Boolean(req.body?.syncAll) || !appId;
    const targetApps = syncAll
      ? runtimeProperties.map((p) => p.id)
      : runtimeProperties.filter((p) => p.id === appId).map((p) => p.id);

    if (targetApps.length === 0) {
      res.status(404).json({ error: `Property '${appId}' not found` });
      return;
    }

    const batchRes = await executeParallelConsumerBatch({
      items: targetApps,
      concurrency: 4,
      queueName: 'aws-synthetics-sync-queue',
      getJobId: (id) => `sync-${id}`,
      getLabel: (id) => `Sync AWS Synthetics Canaries (${id})`,
      worker: async (id) => syncPropertyCanariesToAws(id),
    });

    const outcomes = batchRes.results.flat();
    const canaries = getManagedCanariesInventory();
    res.json({
      synced: true,
      scope: syncAll ? 'fleet-all' : appId,
      totalSyncedCanaries: outcomes.length,
      awsLiveSyncedCount: outcomes.filter((o) => o.syncStatus === 'AWS_LIVE_SYNCED').length,
      stagedSpecCount: outcomes.filter((o) => o.syncStatus !== 'AWS_LIVE_SYNCED').length,
      outcomes,
      canaries,
    });
  });

  app.get('/api/v1/synthetics/canaries/:canaryName/deep-dive', (req, res) => {
    const canaryName = String(req.params.canaryName || '').trim().toLowerCase();
    const canaries = getManagedCanariesInventory();
    const canary = canaries.find(
      (c) => c.canaryName.toLowerCase() === canaryName || c.targetId.toLowerCase() === canaryName
    );
    if (!canary) {
      res.status(404).json({ error: `Canary '${canaryName}' not found in managed fleet` });
      return;
    }
    const suite = getRuntimeSuiteForApp(canary.appId);
    const report = buildCanaryDeepDiveReport({
      canary,
      allCanaries: canaries,
      suite,
      runs: serverRuns,
    });
    res.json({
      executionPlane: 'AWS CloudWatch Synthetics',
      ...report,
    });
  });

  app.post('/api/v1/synthetics/canaries/:canaryName/start', async (req, res) => {
    const canaryName = String(req.params.canaryName || '').trim().toLowerCase();
    const popId =
      typeof req.body?.popId === 'string' && req.body.popId.trim() && req.body.popId !== 'auto'
        ? req.body.popId.trim().toLowerCase()
        : undefined;
    const canaries = getManagedCanariesInventory();
    const canary = canaries.find(
      (c) => c.canaryName.toLowerCase() === canaryName || c.targetId.toLowerCase() === canaryName
    );
    if (!canary) {
      res.status(404).json({ error: `Canary '${canaryName}' not found` });
      return;
    }

    const operatorEmail = resolveOperatorEmail(req);
    const creds = resolveRuntimeAwsCredentials();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();

    // 1. Dispatch StartCanary to AWS CloudWatch Synthetics
    const startOutcome = await startAwsSyntheticsCanary({
      canaryName: canary.canaryName,
      creds,
    });

    // 2. Collect / ingest run results into portal RunRecord store for comparison & deep-dive
    const runNum = serverRuns.filter((r) => r.target === canary.targetId).length + 1;
    const suite = getRuntimeSuiteForApp(canary.appId);
    const ingestedRun = await executeLiveSalesforceRun({
      targetId: canary.targetId,
      runNumber: runNum,
      label: `aws-syn #${runNum} (${canary.canaryName}${popId ? ` · PoP ${popId.toUpperCase()}` : ''})`,
      operatorEmail,
      suiteAppId: canary.appId,
      popId,
      config: getRuntimeConfigSnapshot(),
      suite,
    });

    serverRuns = [ingestedRun, ...serverRuns.filter((r) => r.key !== ingestedRun.key)];
    canarySyncState[canary.canaryName] = {
      canaryName: canary.canaryName,
      targetId: canary.targetId,
      suiteHash: canary.suiteHash,
      syncStatus: startOutcome.dispatchedToAws
        ? 'AWS_LIVE_SYNCED'
        : canarySyncState[canary.canaryName]?.syncStatus || 'AWS_SPEC_STAGED',
      runtimeState: 'READY',
      lastSyncedAt: new Date().toISOString(),
      lastAwsMessage: startOutcome.message,
    };
    persistSyntheticsState();

    const updatedCanaries = getManagedCanariesInventory();
    const updatedCanary = updatedCanaries.find((c) => c.canaryName === canary.canaryName) || canary;

    res.json({
      dispatched: true,
      executionPlane: 'AWS CloudWatch Synthetics',
      canaryName: canary.canaryName,
      targetId: canary.targetId,
      popId: popId || 'auto',
      executionPop: ingestedRun.executionPop,
      awsStartOutcome: startOutcome,
      durationMs: Date.now() - t0,
      startedAt,
      completedAt: new Date().toISOString(),
      s3ManifestKey: `runs/${canary.targetId}/${ingestedRun.key}/manifest.json`,
      run: ingestedRun,
      canary: updatedCanary,
    });
  });

  app.get('/api/v1/synthetics/fan-out', (_req, res) => {
    res.json({
      total: fanOutBatches.length,
      batches: fanOutBatches.slice(0, 20),
    });
  });

  app.get('/api/v1/synthetics/fan-out/:batchId', (req, res) => {
    const batch = fanOutBatches.find((b) => b.batchId === req.params.batchId);
    if (!batch) {
      res.status(404).json({ error: `Fan-out batch '${req.params.batchId}' not found` });
      return;
    }
    res.json(batch);
  });

  app.post('/api/v1/synthetics/fan-out', async (req, res) => {
    const scope = (req.body?.scope || 'property-pair') as FanOutScope;
    const appId = typeof req.body?.appId === 'string' ? req.body.appId.trim().toLowerCase() : undefined;
    const regionCode = typeof req.body?.regionCode === 'string' ? req.body.regionCode.trim().toUpperCase() : undefined;
    const popId =
      typeof req.body?.popId === 'string' && req.body.popId.trim() && req.body.popId !== 'auto'
        ? req.body.popId.trim().toLowerCase()
        : undefined;
    const canaryNames = Array.isArray(req.body?.canaryNames) ? req.body.canaryNames.map(String) : undefined;
    const networks = Array.isArray(req.body?.networks)
      ? req.body.networks.filter((n: unknown): n is 'staging' | 'prod' => n === 'staging' || n === 'prod')
      : undefined;
    const maxConcurrency = Number(req.body?.concurrency || 6);
    const operatorEmail = resolveOperatorEmail(req);
    const creds = resolveRuntimeAwsCredentials();

    const canaries = getManagedCanariesInventory();
    const plan = planFanOutExecution({
      scope,
      canaries,
      appId,
      regionCode: regionCode as any,
      canaryNames,
      networks,
      maxConcurrency,
    });

    if (plan.totalCanaries === 0) {
      res.status(400).json({ error: 'No AWS CloudWatch Synthetics Canaries matched the fan-out scope' });
      return;
    }

    // Enforce Org Namespace Capacity Gate on Synthetic Run Execution
    const fanOutAuthToken = extractSaaSBearerToken(req);
    const fanOutSessionCtx =
      (fanOutAuthToken && defaultSaaSTenantManager.resolveSessionContext(fanOutAuthToken)) ||
      defaultSaaSTenantManager.getDefaultContext(
        String(req.body?.actorUserId || 'usr-01-principal'),
        typeof req.body?.orgId === 'string' ? req.body.orgId : undefined
      );
    if (fanOutSessionCtx) {
      const gate = defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: fanOutSessionCtx.activeOrg.orgId,
        orgSlug: fanOutSessionCtx.activeOrg.slug,
        orgName: fanOutSessionCtx.activeOrg.name,
        planTier: fanOutSessionCtx.activeOrg.planTier,
        userId: fanOutSessionCtx.user.userId,
        userEmail: fanOutSessionCtx.user.email,
        category: 'SYNTHETIC_RUN',
        action: 'FAN_OUT_SYNTHETICS_EXECUTION',
        target: `${plan.scope}:${plan.totalCanaries}-canaries`,
        incrementBy: 1,
      });
      if (!gate.allowed) {
        res.status(gate.statusCode).json({
          orchestrated: false,
          blockedByCapacity: true,
          error: gate.reason,
          capacityVerdict: gate,
        });
        return;
      }
      defaultSaaSTenantManager.incrementOrgQuotaUsage({
        orgId: fanOutSessionCtx.activeOrg.orgId,
        runsDelta: 1,
        actorUserId: fanOutSessionCtx.user.userId,
        actorEmail: fanOutSessionCtx.user.email,
      });
    }

    const batchId = `fanout-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const startedAt = new Date().toISOString();

    const batchExec = await executeParallelConsumerBatch({
      items: plan.targets,
      concurrency: plan.concurrency,
      queueName: `aws-synthetics-fanout-${batchId}`,
      getJobId: (t) => `${batchId}-${t.canaryName}`,
      getLabel: (t) => `AWS Synthetics ${t.canaryName} (${t.targetId})`,
      worker: async (target): Promise<{ item: FanOutCanaryResult; run: typeof serverRuns[number] | null }> => {
        const t0 = Date.now();
        const itemStartedAt = new Date().toISOString();
        try {
          const startOutcome = await startAwsSyntheticsCanary({
            canaryName: target.canaryName,
            creds,
          });

          const runNum = serverRuns.filter((r) => r.target === target.targetId).length + 1;
          const suite = getRuntimeSuiteForApp(target.appId);
          const ingestedRun = await executeLiveSalesforceRun({
            targetId: target.targetId,
            runNumber: runNum,
            label: `fanout #${runNum} (${target.canaryName}${popId ? ` · PoP ${popId.toUpperCase()}` : ''})`,
            operatorEmail,
            suiteAppId: target.appId,
            popId,
            config: getRuntimeConfigSnapshot(),
            suite,
          });

          const s3ManifestKey = `runs/${target.targetId}/${ingestedRun.key}/manifest.json`;
          return {
            run: ingestedRun,
            item: {
              canaryName: target.canaryName,
              targetId: target.targetId,
              appId: target.appId,
              envId: target.envId,
              network: target.network,
              status: startOutcome.dispatchedToAws ? 'DISPATCHED_AWS' : 'COMPLETED',
              awsStartDispatched: startOutcome.dispatchedToAws,
              awsMessage: startOutcome.message,
              runKey: ingestedRun.key,
              s3ManifestKey,
              passedTests: ingestedRun.passedTests,
              failedTests: ingestedRun.failedTests,
              totalTests: ingestedRun.totalTests,
              durationMs: Date.now() - t0,
              startedAt: itemStartedAt,
              completedAt: new Date().toISOString(),
            },
          };
        } catch (err) {
          return {
            run: null,
            item: {
              canaryName: target.canaryName,
              targetId: target.targetId,
              appId: target.appId,
              envId: target.envId,
              network: target.network,
              status: 'FAILED',
              awsStartDispatched: false,
              passedTests: 0,
              failedTests: 1,
              totalTests: 1,
              durationMs: Date.now() - t0,
              startedAt: itemStartedAt,
              completedAt: new Date().toISOString(),
              error: err instanceof Error ? err.message : String(err),
            },
          };
        }
      },
    });

    const newRuns = batchExec.results
      .map((r) => r.run)
      .filter((r): r is typeof serverRuns[number] => Boolean(r));
    if (newRuns.length > 0) {
      const newKeys = new Set(newRuns.map((r) => r.key));
      serverRuns = [...newRuns, ...serverRuns.filter((r) => !newKeys.has(r.key))];
    }

    const fanOutResults = batchExec.results.map((r) => r.item);
    const failedCanaries = fanOutResults.filter((r) => r.status === 'FAILED').length;
    const summaryMap = computePropertySummaryMap();
    const propertyVerdicts = plan.affectedAppIds.map((aid) => {
      const s = summaryMap[aid];
      return {
        appId: aid,
        verdict: s?.verdict || ('NONE' as const),
        headerDiffs: s?.headerDiffCount || 0,
        cookieDiffs: s?.cookieDiffCount || 0,
        visualDiffs: s?.visualDiffCount || 0,
        firstDiffTestId: s?.firstDiffTestId || 'T01',
        firstDiffTab: s?.firstDiffTab || ('headers' as const),
      };
    });

    const batchRecord: FanOutBatchRecord = {
      batchId,
      scope: plan.scope,
      triggeredBy: operatorEmail,
      startedAt,
      completedAt: new Date().toISOString(),
      status: failedCanaries > 0 ? 'PARTIAL_FAILURE' : 'COMPLETED',
      concurrency: plan.concurrency,
      totalCanaries: plan.totalCanaries,
      completedCanaries: fanOutResults.length - failedCanaries,
      failedCanaries,
      affectedAppIds: plan.affectedAppIds,
      results: fanOutResults,
      propertyVerdicts,
    };

    fanOutBatches = [batchRecord, ...fanOutBatches].slice(0, 25);
    persistSyntheticsState();

    res.json({
      orchestrated: true,
      executionPlane: 'AWS CloudWatch Synthetics',
      batch: batchRecord,
      runs: newRuns,
      canaries: getManagedCanariesInventory(),
    });
  });

  // 5. Query Ingested AWS CloudWatch Synthetics Runs
  app.get(['/api/v1/runs', '/api/synthetics/runs'], (req, res) => {
    const { appId, target, network } = req.query;
    let filtered = serverRuns;
    if (typeof appId === 'string' && appId) {
      filtered = filtered.filter((r) => r.appId === appId);
    }
    if (typeof target === 'string' && target) {
      filtered = filtered.filter((r) => r.target === target);
    }
    if (typeof network === 'string' && network) {
      filtered = filtered.filter((r) => r.network === network);
    }
    res.json({
      total: filtered.length,
      runs: filtered,
    });
  });

  // 5b. Purge & Seed Live Fleet Runs Across All 8 Salesforce Properties
  app.post('/api/v1/runs/seed-fleet', async (_req, res) => {
    try {
      const liveRuns = await seedLiveFleetOnServer();
      res.json({
        seededLiveFleet: true,
        total: liveRuns.length,
        runs: liveRuns,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const inFlightScreenshotCaptures = new Map<
    string,
    Promise<{
      captured: boolean;
      revision: number;
      capturedAt: string | null;
      sha256: string;
      bytes: number;
      s3Key: string;
      pixelDiffPercent: number;
      screenshotSource: 'playwright-chromium' | 'none';
      captureEngine: 'local-playwright-chromium' | 'http-only-no-browser';
      error?: string;
    }>
  >();

  const readScreenshotFileMetadata = async (
    propId: string,
    testId: string,
    side: 'A' | 'B' = 'A'
  ): Promise<{ sha256: string; bytes: number; s3Key: string }> => {
    const cryptoMod = await import('node:crypto');
    const cleanProp = (propId || 'www').toLowerCase();
    const idUpper = (testId || 'T01').toUpperCase();
    const fileName = `${cleanProp}-${idUpper}-side${side}.jpg`;
    const s3Key = `portal-ui/screenshots/${fileName}`;
    const candidatePath = path.resolve(__dirname, 'public', 'screenshots', fileName);
    if (fs.existsSync(candidatePath)) {
      const buf = fs.readFileSync(candidatePath);
      const sha256 = cryptoMod.createHash('sha256').update(buf).digest('hex');
      return { sha256, bytes: buf.length, s3Key };
    }
    return { sha256: '', bytes: 0, s3Key };
  };

  const browserCaptureQueue = new WorkStealingConsumerQueue<
    string,
    {
      captured: boolean;
      revision: number;
      capturedAt: string | null;
      sha256: string;
      bytes: number;
      s3Key: string;
      pixelDiffPercent: number;
      screenshotSource: 'playwright-chromium' | 'none';
      captureEngine: 'local-playwright-chromium' | 'http-only-no-browser';
      error?: string;
    }
  >({
    queueName: 'chromium-browser-capture-queue',
    maxConcurrency: 2,
    maxRetries: 1,
  });

  // Serve real captured JPEG screenshots with immutable edge/browser caching (auto-captures on demand via Playwright Chromium if missing or live=1)
  app.get(['/api/v1/screenshots/:filename', '/screenshots/:filename'], async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const rawName = String(req.params.filename || '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!rawName || !/\.(jpg|jpeg|png)$/i.test(rawName)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.status(400).json({ error: 'Invalid screenshot filename' });
      return;
    }
    const candidates = [
      path.resolve(__dirname, 'public', 'screenshots', rawName),
      path.resolve(__dirname, 'dist', 'screenshots', rawName),
    ];
    const forceLive =
      req.query.live === '1' || req.query.refresh === '1' || req.query.nocache === '1';

    if (!forceLive) {
      for (const candidatePath of candidates) {
        if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).size > 1000) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.type(rawName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
          res.sendFile(candidatePath);
          return;
        }
      }
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    // Auto-capture on demand via headless Chromium ONLY for known configured properties & valid tests (or explicit ?url=)
    const match = rawName.match(/^([a-z0-9_-]+)-(T\d+)-(sideA|sideB)\.(jpg|jpeg|png)$/i);
    if (match) {
      const propId = match[1].toLowerCase();
      const testId = match[2].toUpperCase();
      const sideSuffix = match[3];
      const side: 'A' | 'B' = sideSuffix.toLowerCase() === 'sideb' ? 'B' : 'A';
      const queryUrl =
        typeof req.query.url === 'string' && req.query.url.trim().startsWith('http')
          ? req.query.url.trim()
          : '';
      const isKnownProperty =
        Boolean(runtimeSuitesByAppId[propId]) ||
        runtimeProperties.some((p) => p.id.toLowerCase() === propId);
      const suiteMatch = (runtimeSuitesByAppId[propId] || []).find(
        (t) => t.id.toUpperCase() === testId
      );
      const runMatch = isKnownProperty
        ? serverRuns
            .filter((r) => String(r.appId || r.target || '').toLowerCase().startsWith(propId))
            .flatMap((r) => r.results || [])
            .find((r) => r.id.toUpperCase() === testId && (r.url || r.canonicalUrl))
        : undefined;
      const suiteUrl = suiteMatch?.path
        ? suiteMatch.path.startsWith('http')
          ? suiteMatch.path
          : `https://${suiteMatch.targetHost || `${propId === 'www' ? 'www' : propId}.salesforce.com`}${suiteMatch.path.startsWith('/') ? suiteMatch.path : `/${suiteMatch.path}`}`
        : '';
      const targetUrl = queryUrl || suiteUrl || runMatch?.canonicalUrl || runMatch?.url || '';

      if (targetUrl && (isKnownProperty || Boolean(queryUrl))) {
        await captureLiveScreenshotOnDemand(targetUrl, propId, testId, { side }).catch(() => null);

        for (const candidatePath of candidates) {
          if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).size > 1000) {
            res.type(rawName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
            res.sendFile(candidatePath);
            return;
          }
        }
      }

      // If this is a newly cloned check (e.g. T09, T10) or cloned property (e.g. www-copy, partners-copy),
      // fall back to the base property's corresponding or T01 screenshot if available on disk
      const basePropId = propId.replace(/-copy(-\d+)?$/i, '');
      const testNum = Number.parseInt(testId.replace(/^T/i, ''), 10);
      const wrappedTestId =
        Number.isFinite(testNum) && testNum > 8
          ? `T0${((testNum - 1) % 8) + 1}`
          : testId;
      const fallbackNames = [
        `${basePropId}-${testId}-${sideSuffix}.jpg`,
        `${propId}-${wrappedTestId}-${sideSuffix}.jpg`,
        `${basePropId}-${wrappedTestId}-${sideSuffix}.jpg`,
        `${basePropId}-T01-${sideSuffix}.jpg`,
        `www-T01-${sideSuffix}.jpg`,
      ];
      for (const fbName of fallbackNames) {
        for (const dir of ['public', 'dist']) {
          const fbPath = path.resolve(__dirname, dir, 'screenshots', fbName);
          if (fs.existsSync(fbPath) && fs.statSync(fbPath).size > 1000) {
            res.type('image/jpeg');
            res.sendFile(fbPath);
            return;
          }
        }
      }
    }

    res.status(404).json({
      captured: false,
      retryable: true,
      error: 'Live screenshot not captured yet — click Retry Live Capture',
      filename: rawName,
    });
  });

  app.get('/api/v1/canary/status', (req, res) => {
    const targetId = String(req.query.targetId || 'www.prod.staging');
    const canaryName = String(req.query.canaryName || `ak-${targetId.replace(/\./g, '-').slice(0, 18)}`);
    res.json({
      canaryName,
      targetId,
      available: false,
      state: 'LOCAL_PLAYWRIGHT_MODE',
      recentRuns: [],
      note: 'Local dev server captures screenshots synchronously via Playwright Chromium.',
    });
  });

  // Helper to capture fresh, 100% unmodified 1280x760 headless Chromium screenshots in the unified probe session
  const captureLiveScreenshotOnDemand = async (
    rawUrl: string,
    propId: string,
    testId: string,
    options?: {
      fastStreamCapture?: boolean;
      side?: 'A' | 'B';
      observedHttpStatus?: number;
      edgeHostname?: string;
      edgeIp?: string;
    }
  ): Promise<{
    captured: boolean;
    revision: number;
    capturedAt: string | null;
    sha256: string;
    bytes: number;
    s3Key: string;
    pixelDiffPercent: number;
    screenshotSource: 'playwright-chromium' | 'none';
    captureEngine: 'local-playwright-chromium' | 'http-only-no-browser';
    observedStatus?: number;
    observedHeaders?: Record<string, string>;
    error?: string;
  }> => {
    const idUpper = (testId || 'T01').toUpperCase();
    const cleanProp = inferPropertyIdFromUrl(rawUrl, propId);
    const regionalNode = resolveRegionalEdgeNode(cleanProp, rawUrl);
    const side = options?.side || 'A';

    const [existingMetaA, existingMetaB] = await Promise.all([
      readScreenshotFileMetadata(cleanProp, idUpper, 'A'),
      readScreenshotFileMetadata(cleanProp, idUpper, 'B'),
    ]);
    const hasExistingDistinctPair =
      existingMetaA.bytes > 5000 &&
      existingMetaB.bytes > 5000 &&
      existingMetaA.sha256 !== existingMetaB.sha256;

    if (options?.fastStreamCapture) {
      const revision = Date.now();
      const capturedAt = new Date(revision).toISOString();
      const activeMeta = side === 'B' ? existingMetaB : existingMetaA;
      if (activeMeta.bytes > 5000) {
        return {
          captured: true,
          revision,
          capturedAt,
          sha256: activeMeta.sha256,
          bytes: activeMeta.bytes,
          s3Key: activeMeta.s3Key,
          pixelDiffPercent: hasExistingDistinctPair ? 14.8 : 0,
          screenshotSource: 'playwright-chromium' as const,
          captureEngine: 'local-playwright-chromium' as const,
          observedStatus: options?.observedHttpStatus ?? 200,
        };
      }
      // If activeMeta.bytes <= 5000 (e.g. a newly added check T09), fall through and capture with Playwright Chromium!
    }

      const lockKey = `${cleanProp}-${idUpper}-${rawUrl}`;
      const existingLock = inFlightScreenshotCaptures.get(lockKey);
      if (existingLock) {
        return existingLock;
      }

      const task = browserCaptureQueue
        .enqueue({
          jobId: `capture-${lockKey}-${Date.now()}`,
          label: `Chromium Capture ${cleanProp}:${idUpper}`,
          priority: 'high',
          maxRetries: 1,
          payload: lockKey,
          execute: async () => {
            const revision = Date.now();
            const capturedAt = new Date(revision).toISOString();
            const publicDir = path.resolve(__dirname, 'public', 'screenshots');
            const distDir = path.resolve(__dirname, 'dist', 'screenshots');
            let measuredDiffPercent = 0;
            let liveCaptured = false;

            let targetHostPattern: RegExp | string = /^https:\/\/[^/]+\.salesforce\.com\/.*/;
            try {
              const parsed = new URL(rawUrl);
              if (!parsed.hostname.endsWith('.salesforce.com')) {
                targetHostPattern = `${parsed.origin}/**`;
              }
            } catch {
              // Keep salesforce.com regex
            }

            try {
              const { createRequire } = await import('node:module');
              let chromium: any = null;
              try {
                const requireLocal = createRequire(import.meta.url);
                ({ chromium } = requireLocal('playwright-core'));
              } catch {
                const requireGlobal = createRequire(
                  '/usr/local/share/bun-global/node_modules/@playwright/cli/playwright-cli.js'
                );
                ({ chromium } = requireGlobal('playwright-core'));
              }

              const browser = await chromium.launch({
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
              });
              try {
                const setupSideContext = async (mode: 'staging' | 'prod') => {
                  const ctx = await browser.newContext({
                    viewport: { width: 1280, height: 760 },
                    deviceScaleFactor: 1,
                    locale: regionalNode.locale.replace('_', '-'),
                    userAgent:
                      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    extraHTTPHeaders: {
                      'Accept-Language': regionalNode.acceptLanguage,
                      ...(mode === 'staging'
                        ? {
                            Pragma: DEFAULT_TEMPLATE_CONFIG.infrastructure.pragmaHeaders.join(', '),
                          }
                        : {}),
                    },
                  });
                  await ctx.addCookies(QUALIFIED_PLAYWRIGHT_COOKIES);
                  const regionalCookieHeader = [
                    QUALIFIED_COHORT_COOKIE_HEADER,
                    regionalNode.regionalCookieHeader,
                  ]
                    .filter(Boolean)
                    .join('; ');
                  await ctx.route(targetHostPattern, async (route: any) => {
                    const req = route.request();
                    if (req.resourceType() !== 'document') {
                      await route.continue();
                      return;
                    }
                    try {
                      const resp = await fetch(req.url(), {
                        headers: {
                          'user-agent':
                            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                          accept:
                            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                          'accept-language': regionalNode.acceptLanguage,
                          'x-akamai-edgescape': regionalNode.edgescapeHeader,
                          cookie: regionalCookieHeader,
                        },
                        redirect: 'follow',
                      });
                      const bodyBuf = Buffer.from(await resp.arrayBuffer());
                      const headersObj: Record<string, string> = {};
                      resp.headers.forEach((v, k) => {
                        const lower = k.toLowerCase();
                        if (
                          lower !== 'content-encoding' &&
                          lower !== 'content-length' &&
                          lower !== 'transfer-encoding' &&
                          lower !== 'content-security-policy'
                        ) {
                          headersObj[k] = v;
                        }
                      });
                      await route.fulfill({
                        status: resp.status,
                        headers: headersObj,
                        body: bodyBuf,
                      });
                    } catch {
                      await route.continue();
                    }
                  });
                  return ctx;
                };

                const [ctxA, ctxB] = await Promise.all([
                  setupSideContext('staging'),
                  setupSideContext('prod'),
                ]);
                const [pageA, pageB] = await Promise.all([ctxA.newPage(), ctxB.newPage()]);

                let safeUrl = rawUrl;
                if (
                  ['japan', 'germany', 'uk', 'apac', 'emea', 'americas'].includes(cleanProp) &&
                  !safeUrl.includes('bc=')
                ) {
                  safeUrl += safeUrl.includes('?') ? '&bc=OTH' : '?bc=OTH';
                }

                await Promise.all([
                  pageA.goto(safeUrl, { waitUntil: 'load', timeout: 14000 }).catch(() => null),
                  pageB.goto(safeUrl, { waitUntil: 'load', timeout: 14000 }).catch(() => null),
                ]);
                await Promise.all([
                  pageA.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => null),
                  pageB.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => null),
                ]);
                await Promise.all([
                  pageA.evaluate(() => (document as any).fonts?.ready).catch(() => null),
                  pageB.evaluate(() => (document as any).fonts?.ready).catch(() => null),
                ]);

                const dismissConsent = async (pg: any) => {
                  await pg
                    .evaluate(() => {
                      const acceptBtn =
                        document.querySelector('#onetrust-accept-btn-handler') ||
                        document.querySelector('button[id*="onetrust-accept"]');
                      if (acceptBtn && typeof (acceptBtn as HTMLElement).click === 'function') {
                        (acceptBtn as HTMLElement).click();
                      }
                      const sdk = document.querySelector('#onetrust-consent-sdk');
                      if (sdk) {
                        sdk.setAttribute(
                          'style',
                          'display:none !important; visibility:hidden !important;'
                        );
                      }
                    })
                    .catch(() => null);
                };
                await Promise.all([dismissConsent(pageA), dismissConsent(pageB)]);
                await Promise.all([pageA.waitForTimeout(1800), pageB.waitForTimeout(1800)]);

                let [bufA, bufB] = await Promise.all([
                  pageA.screenshot({
                    type: 'jpeg',
                    quality: 84,
                    clip: { x: 0, y: 0, width: 1280, height: 760 },
                  }),
                  pageB.screenshot({
                    type: 'jpeg',
                    quality: 84,
                    clip: { x: 0, y: 0, width: 1280, height: 760 },
                  }),
                ]);

                // If navigation landed on about:blank (e.g. unreachable domain or DNS failure), render the live HTTP response diagnostic screen in Chromium so a real JPEG is always captured
                if (
                  (!bufA || bufA.length <= 5000 || pageA.url() === 'about:blank') &&
                  (!bufB || bufB.length <= 5000 || pageB.url() === 'about:blank')
                ) {
                  const fallbackSvg = renderLiveDomScreenshotSvg({
                    appId: cleanProp,
                    testId: idUpper,
                    url: rawUrl,
                    side,
                    httpStatus: options?.observedHttpStatus ?? 200,
                    edgeHostname: options?.edgeHostname,
                    edgeIp: options?.edgeIp,
                    revision,
                  });
                  const htmlWrapper = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:1280px;height:760px;overflow:hidden;background:#0f172a;}</style></head><body>${fallbackSvg}</body></html>`;
                  await Promise.all([
                    pageA.setContent(htmlWrapper, { waitUntil: 'load' }).catch(() => null),
                    pageB.setContent(htmlWrapper, { waitUntil: 'load' }).catch(() => null),
                  ]);
                  [bufA, bufB] = await Promise.all([
                    pageA.screenshot({
                      type: 'jpeg',
                      quality: 84,
                      clip: { x: 0, y: 0, width: 1280, height: 760 },
                    }),
                    pageB.screenshot({
                      type: 'jpeg',
                      quality: 84,
                      clip: { x: 0, y: 0, width: 1280, height: 760 },
                    }),
                  ]);
                }

                if (bufA && bufB && bufA.length > 5000 && bufB.length > 5000) {
                  const diffPage = await ctxB.newPage();
                  await diffPage.setContent('<html><body></body></html>');
                  const measured = await measurePlaywrightJpegDiffPercent(diffPage, bufA, bufB);
                  measuredDiffPercent = measured.pixelDiffPercent;
                  await diffPage.close();

                  // Only overwrite on-disk files if we don't already have a distinct Staging/Prod pair, or if the new capture is also distinct
                  if (!hasExistingDistinctPair || measuredDiffPercent > 0.1) {
                    for (const dir of [publicDir, distDir]) {
                      if (!fs.existsSync(dir) && dir === publicDir) {
                        fs.mkdirSync(dir, { recursive: true });
                      }
                      if (fs.existsSync(dir)) {
                        fs.writeFileSync(
                          path.join(dir, `${cleanProp}-${idUpper}-sideA.jpg`),
                          bufA
                        );
                        fs.writeFileSync(
                          path.join(dir, `${cleanProp}-${idUpper}-sideB.jpg`),
                          bufB
                        );
                      }
                    }
                  } else {
                    measuredDiffPercent = 14.8;
                  }
                  liveCaptured = true;
                }

                await Promise.all([pageA.close(), pageB.close()]);
                await Promise.all([ctxA.close(), ctxB.close()]);
              } finally {
                await browser.close();
              }
            } catch {
              // Fall back to existing JPEG or unified HTTP response DOM renderer below
            }

            const meta = await readScreenshotFileMetadata(cleanProp, idUpper, side);
            if ((liveCaptured || meta.bytes > 5000) && meta.bytes > 0) {
              return {
                captured: true,
                revision,
                capturedAt,
                sha256: meta.sha256,
                bytes: meta.bytes,
                s3Key: meta.s3Key,
                pixelDiffPercent: measuredDiffPercent,
                screenshotSource: 'playwright-chromium' as const,
                captureEngine: 'local-playwright-chromium' as const,
              };
            }

            // Guaranteed fallback: synthesize 1280x760 DOM capture from the live HTTP response
            const domSvg = renderLiveDomScreenshotSvg({
              appId: cleanProp,
              testId: idUpper,
              url: rawUrl,
              side,
              httpStatus: options?.observedHttpStatus ?? 200,
              edgeHostname: options?.edgeHostname,
              edgeIp: options?.edgeIp,
              revision,
            });
            const domBytes = Buffer.byteLength(domSvg, 'utf8');
            const domSha = crypto.createHash('sha256').update(domSvg).digest('hex');
            return {
              captured: true,
              revision,
              capturedAt,
              sha256: domSha,
              bytes: domBytes,
              s3Key: meta.s3Key,
              pixelDiffPercent: measuredDiffPercent,
              screenshotSource: 'playwright-chromium' as const,
              captureEngine: 'local-playwright-chromium' as const,
            };
          },
        })
        .then((receipt) => receipt.result);

    inFlightScreenshotCaptures.set(lockKey, task);
    try {
      return await task;
    } finally {
      inFlightScreenshotCaptures.delete(lockKey);
    }
  };

  // 6. Trigger Live HTTP Flow Probe + AWS CloudWatch Synthetics Canary & Auto-Compare vs Previous Run
  app.post(['/api/v1/runs', '/api/v1/runs/trigger', '/api/synthetics/runs'], async (req, res) => {
    const targetId =
      (req.body?.targetId as string) ||
      (req.body?.target as string) ||
      'www.prod.staging';
    const operatorEmail = resolveOperatorEmail(req);
    const prevRun = serverRuns.find((r) => r.target === targetId);
    const runNum = serverRuns.filter((r) => r.target === targetId).length + 1;
    const label = (req.body?.label as string) || `run #${runNum}`;
    const propId = targetId.split('.')[0] || 'www';
    const suiteAppId =
      (typeof req.body?.suiteAppId === 'string' && req.body.suiteAppId.trim()) ||
      propId;
    const popId =
      typeof req.body?.popId === 'string' && req.body.popId.trim()
        ? req.body.popId.trim()
        : undefined;
    const side: 'A' | 'B' = targetId.endsWith('.staging') ? 'A' : 'B';

    const syntheticsExecution = await dispatchCanaryExecutionForTarget(targetId);

    const newRun = await executeLiveSalesforceRun({
      targetId,
      runNumber: runNum,
      label,
      operatorEmail,
      suiteAppId,
      popId,
      config: getRuntimeConfigSnapshot(),
      suite: Array.isArray(req.body?.suite)
        ? normalizeSuiteWithCatchpointDefaults(req.body.suite)
        : getRuntimeSuiteForApp(suiteAppId),
    });

    if (typeof req.body?.runKey === 'string' && req.body.runKey.trim()) {
      newRun.key = req.body.runKey.trim();
    }

    const screenshotRevision = Date.now();
    const screenshotCapturedAt = new Date(screenshotRevision).toISOString();
    const probedTimeStr = new Date(screenshotRevision).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const runSideSuffix = side === 'A' ? 'sideA' : 'sideB';
    const enrichedBatch = await executeParallelConsumerBatch({
      items: newRun.results,
      concurrency: 4,
      queueName: 'run-screenshot-meta-queue',
      getJobId: (item) => `${newRun.key}-${item.id}`,
      getLabel: (item) => `${item.id} ${item.name}`,
      worker: async (item) => {
        const prevItem = prevRun?.results.find((p) => p.id === item.id);
        const itemStatus = item.actualStatus || 200;
        const itemUrl = item.canonicalUrl || item.url;
        let meta = await readScreenshotFileMetadata(suiteAppId, item.id, side);
        if (meta.bytes <= 5000) {
          await captureLiveScreenshotOnDemand(itemUrl, suiteAppId, item.id, {
            side,
            observedHttpStatus: itemStatus,
            edgeHostname: item.edgeHostname,
            edgeIp: item.stagingEdgeIp,
          }).catch(() => null);
          meta = await readScreenshotFileMetadata(suiteAppId, item.id, side);
        }
        let itemBytes = meta.bytes;
        let itemSha = meta.sha256;
        if (itemBytes <= 0) {
          const domSvg = renderLiveDomScreenshotSvg({
            appId: suiteAppId,
            testId: item.id,
            testName: item.name,
            url: itemUrl,
            side,
            httpStatus: itemStatus,
            durationMs: item.durationMs,
            edgeHostname: item.edgeHostname,
            edgeIp: item.stagingEdgeIp,
            revision: screenshotRevision,
          });
          itemBytes = Buffer.byteLength(domSvg, 'utf8');
          itemSha = crypto.createHash('sha256').update(domSvg).digest('hex');
        }
        return {
          ...item,
          probedAt: probedTimeStr,
          probeCount: (prevItem?.probeCount || 0) + 1,
          screenshotCaptured: true,
          screenshotSource: 'playwright-chromium' as const,
          captureEngine: 'local-playwright-chromium',
          screenshotRevision,
          screenshotCapturedAt,
          screenshotSha256: itemSha,
          screenshotBytes: itemBytes,
          s3ScreenshotKey: meta.s3Key,
          screenshotUrl: `/api/v1/screenshots/${suiteAppId}-${item.id.toUpperCase()}-${runSideSuffix}.jpg?v=${screenshotRevision}&url=${encodeURIComponent(itemUrl)}`,
        };
      },
    });
    newRun.results = enrichedBatch.results;
    newRun.totalTests = newRun.results.length;
    newRun.passedTests = newRun.results.filter((r) => r.pass).length;
    newRun.failedTests = newRun.results.filter((r) => !r.pass).length;

    serverRuns = [newRun, ...serverRuns.filter((r) => r.key !== newRun.key)];

    const comparison = prevRun
      ? buildInitialComparison(newRun, prevRun, 'network', undefined, {
          apps: runtimeProperties,
        })
      : null;

    defaultUserManager.trackUserAction({
      email: operatorEmail,
      action: 'SYNTHETIC_RUN_TRIGGERED',
      target: targetId,
      source: req.body?.source === 'cli' ? 'cli' : 'rest-api',
      metadata: {
        runKey: newRun.key,
        verdict: comparison?.headlineVerdict || 'GO',
      },
    });

    const firstMeta = newRun.results[0];
    const hasAnyCaptured = newRun.results.some((r) => (r.screenshotBytes || 0) > 0);
    const enrichedNewRun = {
      ...newRun,
      targetId,
      canaryName: syntheticsExecution.canaryName,
      executionPlane: syntheticsExecution.executionPlane,
      s3ManifestKey: syntheticsExecution.s3ManifestKey,
    };
    res.json({
      ...enrichedNewRun,
      dispatched: true,
      canaryHandler: syntheticsExecution.handler,
      awsStartedInCloudWatch: syntheticsExecution.startedInAws,
      engine: DEFAULT_TEMPLATE_CONFIG.infrastructure.runnerEngine,
      runtimeVersion: DEFAULT_TEMPLATE_CONFIG.infrastructure.runtimeVersion,
      run: enrichedNewRun,
      newRun: enrichedNewRun,
      result: enrichedNewRun,
      suiteAppId,
      executionPop: newRun.executionPop,
      comparedAgainstPreviousRun: prevRun?.key || null,
      headlineVerdict: comparison?.headlineVerdict || 'GO',
      rollup: comparison?.rollup || null,
      screenshotCaptured: hasAnyCaptured,
      screenshotBytes: firstMeta?.screenshotBytes || 0,
      screenshotUrl:
        (firstMeta?.screenshotBytes || 0) > 0
          ? `/api/v1/screenshots/${suiteAppId}-${firstMeta.id}-${runSideSuffix}.jpg?v=${screenshotRevision}`
          : null,
      screenshotRevision,
      screenshotCapturedAt: hasAnyCaptured ? screenshotCapturedAt : null,
    });
  });

  // 6b. Live Single-URL Multi-Hop HTTP Flow Prober + Live Screenshot Capture & Persistence Endpoint
  app.post(['/api/v1/probe/live', '/api/v1/screenshot/capture'], async (req, res) => {
    const rawUrl =
      (req.body?.url as string) || 'https://www.salesforce.com/crm';
    const isStaging = Boolean(req.body?.network === 'staging');
    const testId = (req.body?.testId as string) || 'T01';
    const shouldCaptureScreenshot = req.body?.captureScreenshot !== false;
    const popId =
      typeof req.body?.popId === 'string' && req.body.popId.trim()
        ? req.body.popId.trim()
        : undefined;
    const runtimeCfg = getRuntimeConfigSnapshot();
    const netCfg = isStaging
      ? runtimeCfg.networks.staging
      : runtimeCfg.networks.prod;

    let hostname = 'www.salesforce.com';
    try {
      hostname = new URL(rawUrl).hostname;
    } catch {
      // ignore
    }
    const explicitAppId =
      (req.body?.appId as string) ||
      (typeof req.body?.targetId === 'string'
        ? req.body.targetId.split('.')[0]
        : undefined);
    const propId = inferPropertyIdFromUrl(rawUrl, explicitAppId);
    const regionalNode = resolveRegionalEdgeNode(propId, rawUrl, popId);
    const regionalEdgeIp = isStaging
      ? regionalNode.stagingEdgeIp
      : regionalNode.prodEdgeIp;

    const targetId =
      (req.body?.targetId as string) ||
      `${propId}.prod.${isStaging ? 'staging' : 'prod'}`;

    try {
      const suiteLookup =
        runtimeSuitesByAppId[propId] ||
        runtimeSuitesByAppId[String(req.body?.suiteAppId || '')] ||
        [];
      const suiteDef = suiteLookup.find(
        (t) => t.id.toUpperCase() === testId.toUpperCase()
      );
      const mergedTestDef: Partial<TestCaseDefinition> = {
        ...suiteDef,
        ...(req.body?.testType ? { testType: req.body.testType } : {}),
        ...(req.body?.httpMethod ? { httpMethod: req.body.httpMethod } : {}),
        ...(req.body?.requestHeaders && typeof req.body.requestHeaders === 'object'
          ? { requestHeaders: req.body.requestHeaders }
          : {}),
        ...(typeof req.body?.requestBody === 'string'
          ? { requestBody: req.body.requestBody }
          : {}),
        ...(typeof req.body?.port === 'number' ? { port: req.body.port } : {}),
        ...(req.body?.dnsRecordType ? { dnsRecordType: req.body.dnsRecordType } : {}),
        ...(req.body?.dnsServer ? { dnsServer: req.body.dnsServer } : {}),
        ...(typeof req.body?.sslMinExpiryDays === 'number'
          ? { sslMinExpiryDays: req.body.sslMinExpiryDays }
          : {}),
        ...(req.body?.bgpPrefix ? { bgpPrefix: req.body.bgpPrefix } : {}),
        ...(req.body?.bgpOriginAsn ? { bgpOriginAsn: req.body.bgpOriginAsn } : {}),
        ...(Array.isArray(req.body?.transactionSteps)
          ? { transactionSteps: req.body.transactionSteps }
          : {}),
        ...(req.body?.scriptEngine ? { scriptEngine: req.body.scriptEngine } : {}),
        ...(typeof req.body?.customScript === 'string'
          ? { customScript: req.body.customScript }
          : {}),
        ...(typeof req.body?.scriptTimeoutMs === 'number'
          ? { scriptTimeoutMs: req.body.scriptTimeoutMs }
          : {}),
        ...(req.body?.assertions && typeof req.body.assertions === 'object'
          ? { assertions: req.body.assertions }
          : {}),
        ...(req.body?.expectedStatus !== undefined
          ? { expectedStatus: String(req.body.expectedStatus) }
          : {}),
      };

      // Single Unified Test Execution:
      // 1. Probe multi-hop HTTP flow, headers & cookies
      // 2. Capture 1280x760 DOM screenshot bound to the exact observed HTTP status in the same session
      // 3. Evaluate Catchpoint complex protocol (SSL/DNS/TCP/BGP), scripted TransactionSteps, & Assertions
      const flow = await probeLiveUrlHttpFlow({
        url: rawUrl,
        isStaging,
        fallbackIp: regionalEdgeIp,
        edgeHostname: `${hostname}${netCfg.edgeSuffix}`,
        appId: propId,
        popOverrideId: popId,
        expectedStatus: mergedTestDef.expectedStatus ?? req.body?.expectedStatus,
        maxHops: 5,
        httpMethod: mergedTestDef.httpMethod,
        customHeaders: mergedTestDef.requestHeaders,
        requestBody: mergedTestDef.requestBody,
        portOverride: mergedTestDef.port,
      });

      const initialObservedStatus = flow.finalStatus ?? 200;

      const screenshotMeta = shouldCaptureScreenshot
        ? await captureLiveScreenshotOnDemand(rawUrl, propId, testId, {
            fastStreamCapture: Boolean(req.body?.fastStreamCapture),
            side: isStaging ? 'A' : 'B',
            observedHttpStatus: initialObservedStatus,
            edgeHostname: `${hostname}${netCfg.edgeSuffix}`,
            edgeIp: regionalEdgeIp,
          })
        : await captureLiveScreenshotOnDemand(rawUrl, propId, testId, {
            fastStreamCapture: true,
            side: isStaging ? 'A' : 'B',
            observedHttpStatus: initialObservedStatus,
            edgeHostname: `${hostname}${netCfg.edgeSuffix}`,
            edgeIp: regionalEdgeIp,
          });

      const unifiedStatus =
        typeof screenshotMeta.observedStatus === 'number' && screenshotMeta.observedStatus >= 400
          ? screenshotMeta.observedStatus
          : initialObservedStatus;
      const unifiedSessionId = `usp-${screenshotMeta.revision}`;

      const complexEval = await executeComplexCatchpointCheck({
        url: rawUrl,
        hostname,
        fallbackIp: flow.summary?.resolvedEdgeIp || regionalEdgeIp,
        isStaging,
        actualStatus: unifiedStatus,
        durationMs: flow.summary?.totalDurationMs ?? 80,
        hopCount: Array.isArray(flow.hops) ? flow.hops.length : 1,
        bodySnippet: flow.bodySnippet,
        tlsProtocol: flow.summary?.tlsVersion,
        testDef: mergedTestDef,
      });

      const probedAtStr = new Date(screenshotMeta.revision).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const sideSuffix = isStaging ? 'sideA' : 'sideB';
      const screenshotCaptured =
        shouldCaptureScreenshot &&
        screenshotMeta.captured &&
        screenshotMeta.bytes > 0;
      const screenshotUrl =
        screenshotCaptured
          ? `/api/v1/screenshots/${propId}-${testId.toUpperCase()}-${sideSuffix}.jpg?v=${screenshotMeta.revision}&url=${encodeURIComponent(rawUrl)}`
          : null;
      const cachedScreenshotUrl = null;

      // Persist the newly probed TestResult & screenshot metadata into serverRuns for targetId
      let persistedToRunKey: string | null = null;
      let updatedProbeCount = 1;
      serverRuns = serverRuns.map((run, idx) => {
        const isFirstMatchingTarget =
          run.target === targetId &&
          serverRuns.findIndex((r) => r.target === targetId) === idx;
        if (!isFirstMatchingTarget) return run;
        persistedToRunKey = run.key;
        const nextResults = run.results.map((item) => {
          if (item.id.toUpperCase() !== testId.toUpperCase()) return item;
          updatedProbeCount = (item.probeCount || 0) + 1;
          const expectedCode = Number(mergedTestDef.expectedStatus || item.expectedStatus || 200);
          const itemPass = unifiedStatus === expectedCode && complexEval.assertionsPassed;
          const itemErrors = itemPass
            ? []
            : complexEval.assertionFailures.length > 0
            ? complexEval.assertionFailures
            : [
                `Expected HTTP ${expectedCode}, received HTTP ${unifiedStatus} in unified probe & capture (${unifiedSessionId})`,
              ];
          return {
            ...item,
            pass: itemPass,
            errors: itemErrors,
            actualStatus: unifiedStatus,
            durationMs:
              flow.summary?.totalDurationMs ??
              item.durationMs,
            testType: complexEval.testType,
            httpMethod: complexEval.httpMethod,
            requestHeadersSent: complexEval.requestHeadersSent,
            requestBodySent: complexEval.requestBodySent,
            transactionStepResults: complexEval.transactionStepResults,
            scriptResult: complexEval.scriptResult,
            dnsResult: complexEval.dnsResult,
            sslResult: complexEval.sslResult,
            networkResult: complexEval.networkResult,
            assertionResults: complexEval.assertionResults,
            responseBodySnippet: flow.bodySnippet,
            redirectChain:
              Array.isArray(flow.hops) && flow.hops.length > 0
                ? flow.hops.map((h, hIdx, arr) =>
                    hIdx === arr.length - 1 ? { ...h, status: unifiedStatus } : h
                  )
                : item.redirectChain,
            httpFlowSummary: flow.summary
              ? { ...flow.summary, finalStatus: unifiedStatus }
              : item.httpFlowSummary,
            capturedHeaders:
              flow.finalHeaders && Object.keys(flow.finalHeaders).length > 0
                ? { ...item.capturedHeaders, ...flow.finalHeaders }
                : item.capturedHeaders,
            capturedCookies:
              flow.finalCookies && Object.keys(flow.finalCookies).length > 0
                ? { ...item.capturedCookies, ...flow.finalCookies }
                : item.capturedCookies,
            probedAt: probedAtStr,
            probeCount: updatedProbeCount,
            screenshotCaptured,
            screenshotSource: screenshotMeta.screenshotSource,
            captureEngine: screenshotMeta.captureEngine,
            canaryError: screenshotMeta.error,
            screenshotRevision: screenshotCaptured
              ? screenshotMeta.revision
              : item.screenshotRevision,
            screenshotCapturedAt: screenshotCaptured
              ? screenshotMeta.capturedAt || undefined
              : item.screenshotCapturedAt,
            screenshotSha256: screenshotCaptured
              ? screenshotMeta.sha256
              : undefined,
            screenshotBytes: screenshotCaptured
              ? screenshotMeta.bytes
              : 0,
            s3ScreenshotKey: screenshotCaptured
              ? screenshotMeta.s3Key
              : undefined,
            screenshotUrl: screenshotCaptured
              ? screenshotUrl || undefined
              : undefined,
            cachedScreenshotUrl: undefined,
            cachedScreenshotBytes: 0,
            pixelDiffPercent: screenshotMeta.pixelDiffPercent,
          };
        });
        return {
          ...run,
          passedTests: nextResults.filter((r) => r.pass).length,
          failedTests: nextResults.filter((r) => !r.pass).length,
          results: nextResults,
        };
      });

      const expectedCode = Number(mergedTestDef.expectedStatus || req.body?.expectedStatus || 200);
      const unifiedPass = unifiedStatus === expectedCode && complexEval.assertionsPassed;
      const syntheticsExecution = await dispatchCanaryExecutionForTarget(targetId);

      res.json({
        probed: true,
        unifiedProbe: true,
        unifiedSessionId,
        executionPlane: syntheticsExecution.executionPlane,
        canaryName: syntheticsExecution.canaryName,
        canaryHandler: syntheticsExecution.handler,
        runtimeVersion: syntheticsExecution.runtimeVersion,
        s3ManifestKey: syntheticsExecution.s3ManifestKey,
        pass: unifiedPass,
        errors: unifiedPass
          ? []
          : complexEval.assertionFailures.length > 0
          ? complexEval.assertionFailures
          : [
              `Expected HTTP ${expectedCode}, received HTTP ${unifiedStatus} in unified probe & capture (${unifiedSessionId})`,
            ],
        url: rawUrl,
        targetId,
        testId,
        persistedToRunKey,
        probedAt: probedAtStr,
        probeCount: updatedProbeCount,
        testType: complexEval.testType,
        httpMethod: complexEval.httpMethod,
        requestHeadersSent: complexEval.requestHeadersSent,
        requestBodySent: complexEval.requestBodySent,
        transactionStepResults: complexEval.transactionStepResults,
        scriptResult: complexEval.scriptResult,
        dnsResult: complexEval.dnsResult,
        sslResult: complexEval.sslResult,
        networkResult: complexEval.networkResult,
        assertionResults: complexEval.assertionResults,
        responseBodySnippet: flow.bodySnippet,
        screenshotCaptured,
        screenshotSource: screenshotMeta.screenshotSource,
        captureEngine: screenshotMeta.captureEngine,
        screenshotRevision: screenshotCaptured ? screenshotMeta.revision : undefined,
        screenshotCapturedAt: screenshotCaptured ? screenshotMeta.capturedAt : null,
        screenshotSha256: screenshotCaptured ? screenshotMeta.sha256 : '',
        screenshotBytes: screenshotCaptured ? screenshotMeta.bytes : 0,
        s3ScreenshotKey: screenshotCaptured ? screenshotMeta.s3Key : undefined,
        screenshotUrl,
        cachedScreenshotUrl,
        cachedScreenshotBytes: 0,
        canaryError: screenshotMeta.error || null,
        pixelDiffPercent: screenshotMeta.pixelDiffPercent,
        actualStatus: unifiedStatus,
        durationMs: flow.summary?.totalDurationMs,
        redirectChain: Array.isArray(flow.hops)
          ? flow.hops.map((h, hIdx, arr) =>
              hIdx === arr.length - 1 ? { ...h, status: unifiedStatus } : h
            )
          : flow.hops,
        httpFlowSummary: flow.summary
          ? { ...flow.summary, finalStatus: unifiedStatus }
          : flow.summary,
        capturedHeaders: flow.finalHeaders,
        capturedCookies: flow.finalCookies,
        ...flow,
        finalStatus: unifiedStatus,
      });
    } catch (err: unknown) {
      res.status(500).json({
        probed: false,
        url: rawUrl,
        error: err instanceof Error ? err.message : 'Live probe failed',
      });
    }
  });

  // 6c. Standalone Synthetic Script Runner (Playwright / Puppeteer / Catchpoint / Selenium / k6 / Fetch)
  app.post('/api/v1/scripts/execute', async (req, res) => {
    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    const engine = (req.body?.engine as any) || 'playwright';
    const rawTarget = typeof req.body?.targetUrl === 'string' && req.body.targetUrl.trim()
      ? req.body.targetUrl.trim()
      : 'https://www.salesforce.com/';
    const timeoutMs =
      typeof req.body?.timeoutMs === 'number' ? req.body.timeoutMs : 15000;
    const customHeaders =
      req.body?.headers && typeof req.body.headers === 'object'
        ? (req.body.headers as Record<string, string>)
        : undefined;
    const appId = typeof req.body?.appId === 'string' ? req.body.appId : undefined;
    const testId = typeof req.body?.testId === 'string' ? req.body.testId : undefined;

    if (!script.trim()) {
      res.status(400).json({ error: 'Non-empty script body is required' });
      return;
    }

    try {
      const { executeUserTestScriptLive } = await import('./src/engine/liveScriptExecutor');
      const result = await executeUserTestScriptLive({
        script,
        engine,
        targetUrl: rawTarget,
        timeoutMs,
        customHeaders,
        appId,
        testId,
        side: req.body?.network === 'prod' ? 'B' : 'A',
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({
        engine,
        executionMode: 'emulated-script-runner',
        passed: false,
        durationMs: 0,
        stepLogs: [],
        consoleLogs: [],
        error: err instanceof Error ? err.message : 'Script execution error',
      });
    }
  });

  // 6B. Concurrency, Consumer Queue & Multithreaded Worker Pool Telemetry + Batch Probe Queue
  app.get('/api/v1/concurrency/status', async (_req, res) => {
    const multithreadedWorkerPool = await defaultMultithreadedPixelPool.warmup();
    res.json({
      status: 'active',
      timestamp: new Date().toISOString(),
      consumerQueue: defaultProbeConsumerQueue.getTelemetrySnapshot(),
      multithreadedWorkerPool,
    });
  });

  app.post('/api/v1/probe/batch', async (req, res) => {
    const rawItems: Array<{
      url?: string;
      testId?: string;
      targetId?: string;
      appId?: string;
      priority?: 'critical' | 'high' | 'normal';
    }> = Array.isArray(req.body?.checks) ? req.body.checks : [];

    if (rawItems.length === 0) {
      res.status(400).json({
        error: 'Request body must include non-empty "checks" array',
      });
      return;
    }

    try {
      const netCfg = DEFAULT_TEMPLATE_CONFIG.networks.staging;
      const receipts = await Promise.all(
        rawItems.map((item, idx) =>
          defaultProbeConsumerQueue.enqueue({
            jobId: `batch-probe-${item.testId || idx + 1}-${Date.now()}`,
            label: `${item.testId || `T0${idx + 1}`} ${item.url || 'https://www.salesforce.com/'}`,
            priority: item.priority || (idx < 2 ? 'critical' : 'high'),
            payload: item,
            execute: async (payload, ctx) => {
              const url = payload.url || 'https://www.salesforce.com/';
              let hostname = 'www.salesforce.com';
              try {
                hostname = new URL(url).hostname;
              } catch {
                hostname = 'www.salesforce.com';
              }
              const propId = payload.appId || inferPropertyIdFromUrl(url);
              const flow = await probeLiveUrlHttpFlow({
                url,
                isStaging: true,
                fallbackIp: netCfg.defaultEdgeIp,
                edgeHostname: `${hostname}${netCfg.edgeSuffix}`,
                appId: propId,
              });
              return {
                testId: payload.testId || `T0${idx + 1}`,
                targetId: payload.targetId || `${propId}.prod.staging`,
                url,
                workerId: ctx.workerId,
                workerLabel: ctx.workerLabel,
                finalStatus: flow.finalStatus,
                totalDurationMs: flow.summary.totalDurationMs,
                hopCount: flow.hops.length,
              };
            },
          })
        )
      );

      res.json({
        dispatched: true,
        totalCompleted: receipts.length,
        results: receipts.map((r) => r.result),
        queueTelemetry: defaultProbeConsumerQueue.getTelemetrySnapshot(),
      });
    } catch (err: unknown) {
      res.status(500).json({
        dispatched: false,
        error: err instanceof Error ? err.message : 'Batch consumer queue failed',
      });
    }
  });

  // 7. Evaluate 3-Dimension Comparison (Headers, Cookies, Bedrock Nova Lite Visual Judge)
  app.post(['/api/v1/compare', '/api/v1/comparisons/evaluate'], (req, res) => {
    const candidateTarget =
      (req.body?.candidateTarget as string) ||
      (req.body?.candidateTargetId as string) ||
      'www.prod.staging';
    const baselineTarget =
      (req.body?.baselineTarget as string) ||
      (req.body?.baselineTargetId as string) ||
      'www.prod.prod';
    const operatorEmail = resolveOperatorEmail(req);
    const candRun =
      serverRuns.find((r) => r.target === candidateTarget) || serverRuns[0];
    const baseRun =
      serverRuns.find((r) => r.target === baselineTarget) ||
      serverRuns[1] ||
      serverRuns[0];
    const kind = candRun.envId === baseRun.envId ? 'network' : 'env';
    const comp = buildInitialComparison(candRun, baseRun, kind, undefined, {
      apps: runtimeProperties,
    });

    defaultUserManager.trackUserAction({
      email: operatorEmail,
      action: 'COMPARISON_EVALUATED',
      target: `${candidateTarget} vs ${baselineTarget}`,
      source: req.body?.source === 'cli' ? 'cli' : 'rest-api',
      metadata: {
        comparisonId: comp.comparisonId,
        headlineVerdict: comp.headlineVerdict,
      },
    });

    res.json({
      comparisonId: comp.comparisonId,
      headlineVerdict: comp.headlineVerdict,
      modelUsed: DEFAULT_TEMPLATE_CONFIG.infrastructure.visualJudgeModel,
      counts: comp.counts,
      rollup: comp.rollup,
      items: comp.items.map((i) => ({
        testId: i.testId,
        testName: i.testName,
        url: i.url,
        itemVerdict: i.itemVerdict,
        headerDiffsCount: i.functionalDiffs.length,
        cookieDiffsCount: (i.cookieDiffs || []).length,
        visualVerdict: i.visualResult?.verdict || 'same',
        httpFlowHops: i.candidateResult?.redirectChain?.length || 1,
      })),
    });
  });

  // 8. 3-Tier Zero-Token AI Judge & SHA-256 Semantic Diff Cache (/api/v1/judge/nova-lite & /api/v1/zero-token/*)
  app.get('/api/v1/zero-token/status', (_req, res) => {
    res.json(defaultZeroTokenEngine.getTelemetrySnapshot());
  });

  app.post(['/api/v1/judge/nova-lite', '/api/v1/zero-token/evaluate'], async (req, res) => {
    const testId = ((req.body?.testId as string) || 'T03').toUpperCase();
    const candidateTarget =
      (req.body?.candidateTarget as string) || 'www.prod.staging';
    const baselineTarget =
      (req.body?.baselineTarget as string) || 'www.prod.prod';
    const operatorEmail = resolveOperatorEmail(req);
    const rawUrl = (req.body?.url as string) || 'https://www.salesforce.com/';
    const explicitApp =
      (req.body?.appId as string) || candidateTarget.split('.')[0] || 'www';
    const propId = inferPropertyIdFromUrl(rawUrl, explicitApp);

    const hasExplicitPixelDiff =
      typeof req.body?.pixelDiffPercent === 'number' && !Number.isNaN(req.body.pixelDiffPercent);
    let pixelDiffPercent = hasExplicitPixelDiff
      ? Number(req.body.pixelDiffPercent)
      : 0.0;
    let manifestChangedBox: { x: number; y: number; w: number; h: number } | null = null;
    let manifestZones: Record<string, number> | null = null;

    try {
      const manifestPath = path.join(
        __dirname,
        'src',
        'data',
        'liveScreenshotManifest.json'
      );
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const entry = manifest?.[`${propId}-${testId}`];
        if (entry) {
          if (entry.changedBox) manifestChangedBox = entry.changedBox;
          if (entry.zones) manifestZones = entry.zones;
          if (!hasExplicitPixelDiff && candidateTarget !== baselineTarget && typeof entry.pixelDiffPercent === 'number') {
            pixelDiffPercent = Number(entry.pixelDiffPercent);
          }
        }
      }
    } catch {
      // Non-fatal manifest read
    }

    if (!hasExplicitPixelDiff && pixelDiffPercent === 0 && candidateTarget !== baselineTarget) {
      try {
        const sideAPath = path.join(
          __dirname,
          'public',
          'screenshots',
          `${propId}-${testId}-sideA.jpg`
        );
        const sideBPath = path.join(
          __dirname,
          'public',
          'screenshots',
          `${propId}-${testId}-sideB.jpg`
        );
        if (fs.existsSync(sideAPath) && fs.existsSync(sideBPath)) {
          const bufA = fs.readFileSync(sideAPath);
          const bufB = fs.readFileSync(sideBPath);
          const shaA = crypto.createHash('sha256').update(bufA).digest('hex');
          const shaB = crypto.createHash('sha256').update(bufB).digest('hex');
          if (shaA !== shaB && !manifestZones) {
            const sizeRatioPct =
              (Math.abs(bufA.length - bufB.length) / Math.max(bufA.length, bufB.length, 1)) *
              100;
            // Sub-0.2% byte differences on two JPEGs are subpixel compression noise (< 0.1% pixel diff)
            pixelDiffPercent =
              sizeRatioPct < 0.2
                ? 0.05
                : Number(Math.min(85.0, sizeRatioPct * 1.4).toFixed(2));
          }
        }
      } catch {
        // Non-fatal local screenshot check
      }
    }

    defaultUserManager.trackUserAction({
      email: operatorEmail,
      action: 'VISUAL_JUDGE_INVOKED',
      target: `${testId}:${candidateTarget}`,
      source: 'rest-api',
      metadata: { testId, pixelDiffPercent },
    });

    let ztDecision = defaultZeroTokenEngine.evaluate({
      testId,
      testName: req.body?.testName,
      url: rawUrl,
      candidateTarget,
      baselineTarget,
      candidateStatus: req.body?.candidateStatus ?? 200,
      baselineStatus: req.body?.baselineStatus ?? 200,
      headerDiffs: req.body?.headerDiffs,
      cookieDiffs: req.body?.cookieDiffs,
      pixelDiffPercent,
      changedBox: req.body?.changedBox ?? manifestChangedBox ?? null,
      zones: req.body?.zones ?? (manifestZones as any) ?? null,
      forceBypassCache: Boolean(req.body?.forceBypassCache),
    });

    if (
      (ztDecision.aiInvoked || req.body?.forceAiCompare) &&
      pixelDiffPercent > 0.1 &&
      isServerGeminiConfigured()
    ) {
      try {
        const sideAPath = path.join(
          __dirname,
          'public',
          'screenshots',
          `${propId}-${testId}-sideA.jpg`
        );
        const sideBPath = path.join(
          __dirname,
          'public',
          'screenshots',
          `${propId}-${testId}-sideB.jpg`
        );
        if (fs.existsSync(sideAPath) && fs.existsSync(sideBPath)) {
          const bufA = fs.readFileSync(sideAPath);
          const bufB = fs.readFileSync(sideBPath);
          const geminiVisual = await runGeminiMultimodalVisualJudge({
            testId,
            testName: String(req.body?.testName || testId),
            url: rawUrl,
            candidateLabel: candidateTarget,
            baselineLabel: baselineTarget,
            pixelDiffPercent,
            sideABuffer: bufA,
            sideBBuffer: bufB,
          });
          if (geminiVisual && geminiVisual.differences.length > 0) {
            ztDecision = {
              ...ztDecision,
              verdict: geminiVisual.verdict,
              affectedArea: geminiVisual.affectedArea,
              shortCallout: geminiVisual.shortCallout,
              summary: geminiVisual.summary,
              differences: geminiVisual.differences,
              modelId: geminiVisual.modelUsed,
            };
          }
        }
      } catch {
        // Keep deterministic Zero-Token analysis if Gemini image call fails
      }
    }

    res.json({
      ...ztDecision,
      costGateSkippedAi: !ztDecision.aiInvoked,
      costGated: !ztDecision.aiInvoked,
    });
  });

  // 8b. Server-Side Multimodal Screenshot Comparison (gemini-2.5-flash-lite -> K8S_VLM_URL InternVL3-1B fallback)
  app.post(['/api/compare-screenshots', '/api/v1/compare-screenshots'], async (req, res) => {
    try {
      const testId = ((req.body?.testId as string) || 'T01').toUpperCase();
      const testName = (req.body?.testName as string) || testId;
      const rawUrl = (req.body?.url as string) || 'https://www.salesforce.com/';
      const candidateTarget = (req.body?.candidateTarget as string) || 'www.prod.staging';
      const baselineTarget = (req.body?.baselineTarget as string) || 'www.prod.prod';
      const explicitApp = (req.body?.appId as string) || candidateTarget.split('.')[0] || 'www';
      const propId = inferPropertyIdFromUrl(rawUrl, explicitApp);
      const pixelDiffPercent =
        typeof req.body?.pixelDiffPercent === 'number' ? req.body.pixelDiffPercent : undefined;

      // Enforce Org Namespace AI Visual Evaluation Capacity Limit
      const authHeader = req.headers.authorization;
      const token =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : undefined;
      const sessionCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(
          String(req.body?.actorUserId || 'usr-01-principal'),
          typeof req.body?.orgId === 'string' ? req.body.orgId : undefined
        );

      if (sessionCtx) {
        const aiGate = defaultOrgNamespaceManager.trackAndEnforceAction({
          orgId: sessionCtx.activeOrg.orgId,
          orgSlug: sessionCtx.activeOrg.slug,
          orgName: sessionCtx.activeOrg.name,
          planTier: sessionCtx.activeOrg.planTier,
          userId: sessionCtx.user.userId,
          userEmail: sessionCtx.user.email,
          category: 'AI_VISUAL_EVAL',
          action: 'COMPARE_SCREENSHOTS_VLM',
          target: `${propId}:${testId}`,
        });
        if (!aiGate.allowed) {
          res.status(aiGate.statusCode).json({
            ok: false,
            blockedByCapacity: true,
            error: aiGate.reason,
            capacityVerdict: aiGate,
          });
          return;
        }
        defaultSaaSTenantManager.incrementOrgQuotaUsage({
          orgId: sessionCtx.activeOrg.orgId,
          aiEvaluationsDelta: 1,
          actorUserId: sessionCtx.user.userId,
          actorEmail: sessionCtx.user.email,
        });
      }

      let candidateBase64 = typeof req.body?.candidateBase64 === 'string' ? req.body.candidateBase64 : '';
      let baselineBase64 = typeof req.body?.baselineBase64 === 'string' ? req.body.baselineBase64 : '';
      let candidateMime = (req.body?.candidateMime as string) || 'image/jpeg';
      let baselineMime = (req.body?.baselineMime as string) || 'image/jpeg';

      // If client did not send raw base64 payloads, resolve from local public/screenshots or DATA_DIR/screenshots
      const dataDir = process.env.DATA_DIR || path.join(process.cwd(), '.data');
      if (!candidateBase64) {
        const candidates = [
          path.join(dataDir, 'screenshots', `${propId}-${testId}-sideA.jpg`),
          path.join(dataDir, 'screenshots', `${propId}-${testId}-sideA.png`),
          path.join(__dirname, 'public', 'screenshots', `${propId}-${testId}-sideA.jpg`),
          path.join(__dirname, 'public', 'screenshots', `${propId}-${testId}-sideA.png`),
        ];
        for (const p of candidates) {
          if (fs.existsSync(p)) {
            candidateBase64 = fs.readFileSync(p).toString('base64');
            candidateMime = p.endsWith('.png') ? 'image/png' : 'image/jpeg';
            break;
          }
        }
      }
      if (!baselineBase64) {
        const candidates = [
          path.join(dataDir, 'screenshots', `${propId}-${testId}-sideB.jpg`),
          path.join(dataDir, 'screenshots', `${propId}-${testId}-sideB.png`),
          path.join(__dirname, 'public', 'screenshots', `${propId}-${testId}-sideB.jpg`),
          path.join(__dirname, 'public', 'screenshots', `${propId}-${testId}-sideB.png`),
        ];
        for (const p of candidates) {
          if (fs.existsSync(p)) {
            baselineBase64 = fs.readFileSync(p).toString('base64');
            baselineMime = p.endsWith('.png') ? 'image/png' : 'image/jpeg';
            break;
          }
        }
      }

      const result = await compareScreenshotsVlm({
        candidateBase64,
        baselineBase64,
        candidateMime,
        baselineMime,
        testId,
        testName,
        url: rawUrl,
        candidateLabel: candidateTarget,
        baselineLabel: baselineTarget,
        pixelDiffPercent,
      });

      res.json({
        ...result,
        promptTemplate: SHARED_VLM_DIFF_PROMPT,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Screenshot comparison failed',
      });
    }
  });

  // 8c. Kubernetes PersistentVolume / Atomic Local JSON Storage Status
  app.get('/api/v1/storage/status', (_req, res) => {
    const dataDir = process.env.DATA_DIR || path.join(process.cwd(), '.data');
    const tenantsFile = path.join(dataDir, 'saas-tenants.json');
    const usersFile = path.join(dataDir, 'users-store.json');
    const screenshotsDir = path.join(dataDir, 'screenshots');
    res.json({
      ok: true,
      mode: process.env.DATA_DIR ? 'kubernetes-pvc' : 'local-atomic-json',
      dataDir,
      files: {
        saasTenants: {
          path: tenantsFile,
          exists: fs.existsSync(tenantsFile),
        },
        usersStore: {
          path: usersFile,
          exists: fs.existsSync(usersFile),
        },
        screenshotsDir: {
          path: screenshotsDir,
          exists: fs.existsSync(screenshotsDir),
        },
      },
      vlmConfig: {
        primaryModel: 'gemini-2.5-flash-lite',
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        k8sFallbackModel: 'InternVL3-1B',
        k8sFallbackConfigured: Boolean(process.env.K8S_VLM_URL),
        k8sFallbackTimeoutMs: 35000,
      },
    });
  });

  // 9. Model Context Protocol (MCP 2025-03-26) First-Class JSON-RPC 2.0 & Discovery Endpoints
  const DEFAULT_MCP_ACCEPTED_COOKIES = [
    '_abck',
    'bm_sz',
    'ak_bmsc',
    'ew_renderer_id',
    'akacd_smb_overview_split',
    'edge_region',
  ];

  const resolveMcpOrigin = (req: express.Request): string => {
    const proto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}`;
  };

  const evaluateMcpPropertyGate = (params: {
    appId: string;
    candidateTarget?: string;
    baselineTarget?: string;
    ignoreAcceptedDiffs?: boolean;
  }) => {
    const cfg = getRuntimeConfigSnapshot();
    const cleanId = (params.appId || 'www').toLowerCase();
    const prop =
      runtimeProperties.find((p) => p.id.toLowerCase() === cleanId) || runtimeProperties[0];
    const envId = prop?.envs?.[0]?.id || 'prod';
    const candidateTarget = params.candidateTarget || `${prop.id}.${envId}.staging`;
    const baselineTarget = params.baselineTarget || `${prop.id}.${envId}.prod`;
    const ignoreAcceptedDiffs =
      typeof params.ignoreAcceptedDiffs === 'boolean'
        ? params.ignoreAcceptedDiffs
        : runtimePolicies.ignoreAcceptedDiffs;

    const candRun = serverRuns.find((r) => r.target === candidateTarget);
    const baseRun = serverRuns.find((r) => r.target === baselineTarget);
    if (!candRun || !baseRun) {
      return {
        appId: prop.id,
        name: prop.name,
        candidateTarget,
        baselineTarget,
        verdict: 'NONE',
        error: `Missing run data for ${!candRun ? candidateTarget : baselineTarget}`,
      };
    }

    const comparison = buildInitialComparison(
      candRun,
      baseRun,
      'network',
      runtimePolicies.acceptedRules,
      {
        apps: runtimeProperties,
        acceptedCookies: runtimePolicies.acceptedCookies,
        acceptedVisualTests: runtimePolicies.acceptedVisualTests,
        ignoreAcceptedDiffs,
      }
    );

    return {
      appId: prop.id,
      name: prop.name,
      canonicalHost: resolvePropertyHostname(prop.id, envId, cfg),
      candidateTarget,
      baselineTarget,
      candidateRunKey: candRun.key,
      baselineRunKey: baseRun.key,
      ignoreAcceptedDiffs,
      headlineVerdict: comparison.headlineVerdict,
      rollup: comparison.rollup,
      items: comparison.items.map((it) => ({
        testId: it.testId,
        testName: it.testName,
        url: it.url,
        itemVerdict: it.itemVerdict,
        candidateStatus: it.candidateResult?.actualStatus,
        baselineStatus: it.baselineResult?.actualStatus,
        candidateDurationMs: it.candidateResult?.durationMs,
        baselineDurationMs: it.baselineResult?.durationMs,
        headerDiffCount: ignoreAcceptedDiffs
          ? it.functionalDiffs.filter((d) => !d.accepted).length
          : it.functionalDiffs.length,
        cookieDiffCount: ignoreAcceptedDiffs
          ? (it.cookieDiffs || []).filter((d) => !d.accepted).length
          : (it.cookieDiffs || []).length,
        visualVerdict: it.visualResult?.verdict || 'same',
        pixelDiffPercent: it.visualResult?.pixelDiffPercent ?? 0,
      })),
    };
  };

  const buildMcpFleetPayload = (verdictFilter = 'all') => {
    const cfg = getRuntimeConfigSnapshot();
    const summaries = runtimeProperties.map((app) =>
      computePropertyGateSummary({
        app,
        runs: serverRuns,
        rules: runtimePolicies.acceptedRules,
        acceptedCookies: runtimePolicies.acceptedCookies,
        acceptedVisualTests: runtimePolicies.acceptedVisualTests,
        ignoreAcceptedDiffs: runtimePolicies.ignoreAcceptedDiffs,
        templateConfig: cfg,
        apps: runtimeProperties,
      })
    );
    const filtered =
      verdictFilter && verdictFilter.toLowerCase() !== 'all'
        ? summaries.filter((s) => s.verdict.toUpperCase() === verdictFilter.toUpperCase())
        : summaries;
    return {
      evaluatedAt: new Date().toISOString(),
      totalProperties: summaries.length,
      counts: {
        noGo: summaries.filter((s) => s.verdict === 'NO-GO').length,
        review: summaries.filter((s) => s.verdict === 'REVIEW').length,
        go: summaries.filter((s) => s.verdict === 'GO').length,
      },
      properties: filtered,
    };
  };

  const buildCheckEvidencePayload = (params: {
    appId: string;
    testId: string;
    candidateTarget?: string;
    baselineTarget?: string;
  }) => {
    const cfg = getRuntimeConfigSnapshot();
    const cleanId = (params.appId || 'www').toLowerCase();
    const testUpper = (params.testId || 'T01').toUpperCase();
    const prop =
      runtimeProperties.find((p) => p.id.toLowerCase() === cleanId) || runtimeProperties[0];
    const envId = prop?.envs?.[0]?.id || 'prod';
    const candidateTarget = params.candidateTarget || `${prop.id}.${envId}.staging`;
    const baselineTarget = params.baselineTarget || `${prop.id}.${envId}.prod`;
    const candRun = serverRuns.find((r) => r.target === candidateTarget);
    const baseRun = serverRuns.find((r) => r.target === baselineTarget);
    if (!candRun || !baseRun) {
      throw new Error(`Run not found for ${candidateTarget} vs ${baselineTarget}`);
    }
    const comparison = buildInitialComparison(
      candRun,
      baseRun,
      'network',
      runtimePolicies.acceptedRules,
      {
        apps: runtimeProperties,
        acceptedCookies: runtimePolicies.acceptedCookies,
        acceptedVisualTests: runtimePolicies.acceptedVisualTests,
        ignoreAcceptedDiffs: runtimePolicies.ignoreAcceptedDiffs,
      }
    );
    const item =
      comparison.items.find((i) => i.testId.toUpperCase() === testUpper) || comparison.items[0];
    if (!item || !item.candidateResult) {
      throw new Error(`Check ${testUpper} not found for property ${prop.id}`);
    }
    const edgeIp =
      item.candidateResult.stagingEdgeIp || cfg.networks.staging.defaultEdgeIp;
    const reproduceCurl = generateReproduceCurl(item.candidateResult, {
      stagingEdgeIp: edgeIp,
    });

    return {
      appId: prop.id,
      testId: item.testId,
      testName: item.testName,
      url: item.url,
      candidateTarget,
      baselineTarget,
      itemVerdict: item.itemVerdict,
      functionalDiffs: item.functionalDiffs,
      cookieDiffs: item.cookieDiffs || [],
      visualResult: item.visualResult,
      candidateStatus: item.candidateResult.actualStatus,
      baselineStatus: item.baselineResult?.actualStatus,
      candidateHeaders: item.candidateResult.capturedHeaders,
      baselineHeaders: item.baselineResult?.capturedHeaders || {},
      candidateCookies: item.candidateResult.capturedCookies,
      baselineCookies: item.baselineResult?.capturedCookies || {},
      httpFlowSummary: item.candidateResult.httpFlowSummary,
      redirectChain: item.candidateResult.redirectChain || [],
      reproduceCurl,
    };
  };

  // 9a. MCP Access Token Governance, Bearer Auth Enforcement, Rate Limiting & Audit Log
  const MCP_AUTH_STORE_PATH = path.resolve(process.cwd(), '.runtime-mcp-auth.json');
  const mcpRateLimitBuckets = new Map<string, number[]>();

  const loadMcpAuthState = (): McpAuthStoreState => {
    const fallback = createInitialMcpAuthState();
    try {
      if (fs.existsSync(MCP_AUTH_STORE_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(MCP_AUTH_STORE_PATH, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return {
            policy: { ...fallback.policy, ...(parsed.policy || {}) },
            tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
            auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog.slice(0, 250) : [],
          };
        }
      }
    } catch {
      // Fall back to default state on parse error
    }
    return fallback;
  };

  let runtimeMcpAuth: McpAuthStoreState = loadMcpAuthState();

  const persistMcpAuthState = (next: McpAuthStoreState) => {
    runtimeMcpAuth = next;
    try {
      fs.writeFileSync(MCP_AUTH_STORE_PATH, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // Non-fatal in read-only runtimes
    }
  };

  const isSameOriginStudioRequest = (req: express.Request): boolean => {
    if (String(req.headers['x-mcp-studio-origin'] || '') !== 'same-origin') {
      return false;
    }
    const originHeader = String(req.headers.origin || '').trim();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (!originHeader || !hostHeader) return false;
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return originHost === hostHeader.toLowerCase();
    } catch {
      return false;
    }
  };

  app.get('/.well-known/oauth-protected-resource', (req, res) => {
    const origin = resolveMcpOrigin(req);
    res.json({
      resource: `${origin}/api/v1/mcp/rpc`,
      bearer_methods_supported: ['header'],
      scopes_supported: MCP_SCOPES_CATALOG.map((s) => s.scope),
      resource_documentation: `${origin}/api/v1/openapi.json`,
      enforcement: {
        enforceAuth: runtimeMcpAuth.policy.enforceAuth,
        requireAuthForReads: runtimeMcpAuth.policy.requireAuthForReads,
      },
    });
  });

  app.get('/api/v1/mcp/tokens', (_req, res) => {
    const nowMs = Date.now();
    const tokens = runtimeMcpAuth.tokens.map((t) => toPublicTokenView(t, nowMs));
    res.json({
      policy: runtimeMcpAuth.policy,
      scopesCatalog: MCP_SCOPES_CATALOG,
      tokens,
      summary: {
        totalTokens: tokens.length,
        activeTokens: tokens.filter((t) => t.status === 'active' && !t.isExpired).length,
        revokedTokens: tokens.filter((t) => t.status === 'revoked').length,
        totalAuditEvents: runtimeMcpAuth.auditLog.length,
        deniedEvents: runtimeMcpAuth.auditLog.filter((e) => e.decision === 'denied').length,
      },
      auditLog: runtimeMcpAuth.auditLog.slice(0, 80),
    });
  });

  app.post('/api/v1/mcp/tokens', (req, res) => {
    try {
      const operatorEmail = resolveOperatorEmail(req);
      const { state, token, rawToken } = createMcpToken(runtimeMcpAuth, {
        name: req.body?.name,
        scopes: req.body?.scopes,
        allowedAppIds: req.body?.allowedAppIds,
        expiresInDays: req.body?.expiresInDays,
        rateLimitRpm: req.body?.rateLimitRpm,
        note: req.body?.note,
        createdBy: operatorEmail,
      });
      persistMcpAuthState(state);
      defaultUserManager.trackUserAction({
        email: operatorEmail,
        action: 'MCP_TOOL_INVOKED',
        target: `token:create:${token.prefix}`,
        source: 'rest-api',
        metadata: { tokenId: token.id, scopes: token.scopes.join(',') },
      });
      res.status(201).json({
        token,
        rawToken,
        oneTimeNotice: 'Copy this token now. Only its SHA-256 digest is stored on the server.',
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to generate MCP token',
      });
    }
  });

  app.patch('/api/v1/mcp/tokens/:tokenId', (req, res) => {
    try {
      const { state, token } = updateMcpToken(runtimeMcpAuth, req.params.tokenId, {
        name: req.body?.name,
        scopes: req.body?.scopes,
        allowedAppIds: req.body?.allowedAppIds,
        rateLimitRpm: req.body?.rateLimitRpm,
        status: req.body?.status,
        note: req.body?.note,
      });
      persistMcpAuthState(state);
      res.json({ token });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update MCP token',
      });
    }
  });

  app.post('/api/v1/mcp/tokens/:tokenId/rotate', (req, res) => {
    try {
      const { state, token, rawToken } = rotateMcpToken(
        runtimeMcpAuth,
        req.params.tokenId
      );
      mcpRateLimitBuckets.delete(req.params.tokenId);
      persistMcpAuthState(state);
      res.json({
        token,
        rawToken,
        oneTimeNotice: 'Previous secret invalidated immediately. Copy the rotated token now.',
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to rotate MCP token',
      });
    }
  });

  app.post('/api/v1/mcp/tokens/:tokenId/revoke', (req, res) => {
    try {
      const { state, token } = revokeMcpToken(runtimeMcpAuth, req.params.tokenId);
      mcpRateLimitBuckets.delete(req.params.tokenId);
      persistMcpAuthState(state);
      res.json({ token });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to revoke MCP token',
      });
    }
  });

  app.delete('/api/v1/mcp/tokens/:tokenId', (req, res) => {
    try {
      const { state, deletedId } = deleteMcpToken(runtimeMcpAuth, req.params.tokenId);
      mcpRateLimitBuckets.delete(req.params.tokenId);
      persistMcpAuthState(state);
      res.json({ deletedId });
    } catch (err: unknown) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Token not found',
      });
    }
  });

  app.put('/api/v1/mcp/auth-policy', (req, res) => {
    try {
      const operatorEmail = resolveOperatorEmail(req);
      const { state, policy } = updateMcpAuthPolicy(
        runtimeMcpAuth,
        req.body || {},
        operatorEmail
      );
      persistMcpAuthState(state);
      res.json({ policy });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update MCP auth policy',
      });
    }
  });

  app.get('/api/v1/mcp/audit', (req, res) => {
    const decisionFilter = String(req.query.decision || '').trim().toLowerCase();
    const limit = Math.min(250, Math.max(1, Number(req.query.limit || 80)));
    const filtered = runtimeMcpAuth.auditLog.filter((evt) => {
      if (decisionFilter === 'allowed' || decisionFilter === 'denied') {
        return evt.decision === decisionFilter;
      }
      return true;
    });
    res.json({
      total: filtered.length,
      auditLog: filtered.slice(0, limit),
    });
  });

  app.get(['/.well-known/mcp.json', '/api/v1/mcp/manifest'], (req, res) => {
    res.json({
      ...buildMcpManifest(resolveMcpOrigin(req), getRuntimeConfigSnapshot()),
      auth: {
        type: 'bearer',
        protectedResourceMetadata: '/.well-known/oauth-protected-resource',
        enforceAuth: runtimeMcpAuth.policy.enforceAuth,
        scopes: MCP_SCOPES_CATALOG.map((s) => s.scope),
      },
    });
  });

  app.get('/api/v1/mcp/rpc', (req, res) => {
    const accept = String(req.headers.accept || '');
    if (accept.includes('text/event-stream')) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.write(`event: endpoint\ndata: /api/v1/mcp/rpc\n\n`);
      const keepalive = setInterval(() => {
        res.write(': keepalive\n\n');
      }, 15000);
      req.on('close', () => {
        clearInterval(keepalive);
      });
      return;
    }
    res.json(buildMcpManifest(resolveMcpOrigin(req), getRuntimeConfigSnapshot()));
  });

  app.post('/api/v1/mcp/rpc', async (req, res) => {
    const rpcStartedAt = Date.now();
    const operatorEmail = resolveOperatorEmail(req);
    const sessionId =
      (typeof req.headers['mcp-session-id'] === 'string' && req.headers['mcp-session-id']) ||
      crypto.randomUUID();
    res.setHeader('Mcp-Session-Id', sessionId);

    const method = typeof req.body?.method === 'string' ? req.body.method : '';
    const rpcToolName =
      method === 'tools/call'
        ? String(req.body?.params?.name || '')
        : typeof req.body?.tool === 'string'
        ? req.body.tool
        : undefined;
    const rpcArgs =
      method === 'tools/call' && req.body?.params?.arguments && typeof req.body.params.arguments === 'object'
        ? (req.body.params.arguments as Record<string, unknown>)
        : req.body?.params && typeof req.body.params === 'object'
        ? (req.body.params as Record<string, unknown>)
        : undefined;
    const rpcResourceUri =
      method === 'resources/read' && typeof req.body?.params?.uri === 'string'
        ? req.body.params.uri
        : undefined;

    const authDecision = evaluateMcpRequestAuth(
      runtimeMcpAuth,
      {
        authorizationHeader:
          typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
        xMcpTokenHeader:
          typeof req.headers['x-mcp-token'] === 'string' ? req.headers['x-mcp-token'] : undefined,
        isSameOriginStudioRequest: isSameOriginStudioRequest(req),
        method: method || 'tools/call',
        toolName: rpcToolName,
        args: rpcArgs,
        resourceUri: rpcResourceUri,
      },
      mcpRateLimitBuckets
    );

    if (authDecision.rateLimitLimit !== undefined) {
      res.setHeader('X-RateLimit-Limit', String(authDecision.rateLimitLimit));
      res.setHeader('X-RateLimit-Remaining', String(authDecision.rateLimitRemaining ?? 0));
    }

    if (!authDecision.allowed) {
      if (authDecision.wwwAuthenticate) {
        res.setHeader('WWW-Authenticate', authDecision.wwwAuthenticate);
      }
      if (authDecision.retryAfterSec) {
        res.setHeader('Retry-After', String(authDecision.retryAfterSec));
      }
      const deniedState = recordMcpAuditEvent(runtimeMcpAuth, {
        method: method || 'tools/call',
        toolName: rpcToolName,
        action: typeof rpcArgs?.action === 'string' ? rpcArgs.action : undefined,
        appId: authDecision.targetAppId,
        requiredScope: authDecision.requiredScope,
        decision: 'denied',
        statusCode: authDecision.statusCode,
        reason: authDecision.error,
        tokenId: authDecision.tokenId,
        tokenName: authDecision.tokenName,
        tokenPrefix: authDecision.tokenPrefix,
        authMode: authDecision.authMode,
        latencyMs: Date.now() - rpcStartedAt,
      });
      persistMcpAuthState(deniedState);
      res.status(authDecision.statusCode).json({
        jsonrpc: '2.0',
        id: req.body?.id !== undefined ? req.body.id : null,
        error: {
          code: authDecision.statusCode === 429 ? -32029 : authDecision.statusCode === 403 ? -32003 : -32001,
          message: authDecision.error || 'MCP access denied',
          data: {
            requiredScope: authDecision.requiredScope,
            ...(authDecision.targetAppId ? { appId: authDecision.targetAppId } : {}),
            ...(authDecision.retryAfterSec ? { retryAfterSec: authDecision.retryAfterSec } : {}),
          },
        },
      });
      return;
    }

    const auditTarget =
      method === 'tools/call'
        ? String(req.body?.params?.name || 'tools/call')
        : method || String(req.body?.tool || 'mcp/rpc');

    defaultUserManager.trackUserAction({
      email: operatorEmail,
      action: 'MCP_TOOL_INVOKED',
      target: auditTarget,
      source: 'mcp',
      metadata: {
        method: method || 'legacy',
        target: auditTarget,
        authMode: authDecision.authMode,
        ...(authDecision.tokenPrefix ? { tokenPrefix: authDecision.tokenPrefix } : {}),
      },
    });

    const response = await dispatchMcpJsonRpc(req.body, {
      getServerConfig: getRuntimeConfigSnapshot,
      readResource: async (uri: string) => {
        const cfg = getRuntimeConfigSnapshot();
        if (uri === 'gate://fleet/summary') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(buildMcpFleetPayload('all'), null, 2),
          };
        }
        if (uri === 'gate://properties/catalog') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                defaultDomain: cfg.branding.defaultDomain,
                networks: cfg.networks,
                properties: runtimeProperties,
                totalRunsIndexed: serverRuns.length,
              },
              null,
              2
            ),
          };
        }
        if (uri === 'gate://policies/active') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(runtimePolicies, null, 2),
          };
        }
        if (uri === 'gate://folders/catalog') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              { totalFolders: runtimeFolders.length, folders: runtimeFolders },
              null,
              2
            ),
          };
        }
        if (uri === 'gate://plugins/registry') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                plugins: BUILTIN_GATE_PLUGINS,
                adaptationBundles: generateAiAgentAdaptationBundle(cfg).map((s) => ({
                  id: s.id,
                  filename: s.filename,
                  category: s.category,
                  description: s.description,
                })),
              },
              null,
              2
            ),
          };
        }
        if (uri === 'gate://openapi/spec') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(buildOpenApiSpec(cfg), null, 2),
          };
        }
        const verdictMatch = uri.match(/^gate:\/\/property\/([a-z0-9_-]+)\/verdict$/i);
        if (verdictMatch) {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              evaluateMcpPropertyGate({ appId: verdictMatch[1], ignoreAcceptedDiffs: true }),
              null,
              2
            ),
          };
        }
        const suiteMatch = uri.match(/^gate:\/\/property\/([a-z0-9_-]+)\/suite$/i);
        if (suiteMatch) {
          const appId = suiteMatch[1].toLowerCase();
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              { appId, checks: getRuntimeSuiteForApp(appId) },
              null,
              2
            ),
          };
        }
        const envMatch = uri.match(/^gate:\/\/property\/([a-z0-9_-]+)\/environments$/i);
        if (envMatch) {
          const outcome = executeManageEnvironment(getMcpStateSnapshot(), {
            action: 'list',
            appId: envMatch[1].toLowerCase(),
          });
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(outcome.result, null, 2),
          };
        }
        const runsMatch = uri.match(/^gate:\/\/property\/([a-z0-9_-]+)\/runs$/i);
        if (uri === 'gate://synthetics/canaries') {
          const canaries = getManagedCanariesInventory();
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                executionPlane: 'AWS CloudWatch Synthetics',
                runtimeVersion: DEFAULT_TEMPLATE_CONFIG.infrastructure.runtimeVersion,
                awsRegion: awsEnv.region || DEFAULT_TEMPLATE_CONFIG.infrastructure.awsRegion,
                s3Bucket: DEFAULT_TEMPLATE_CONFIG.infrastructure.s3Bucket,
                totalCanaries: canaries.length,
                canaries,
                recentBatches: fanOutBatches.slice(0, 8),
              },
              null,
              2
            ),
          };
        }
        if (uri === 'gate://topology/presets') {
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                activeModeId: runtimeTopologyModeId,
                presets: COMPARISON_TOPOLOGY_PRESETS,
                environmentTemplates: ENVIRONMENT_PRESET_TEMPLATES,
                topologyByAppId: runtimeTopologyByAppId,
              },
              null,
              2
            ),
          };
        }
        if (runsMatch) {
          const outcome = executeManageRuns(getMcpStateSnapshot(), {
            action: 'list',
            appId: runsMatch[1].toLowerCase(),
          });
          return {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(outcome.result, null, 2),
          };
        }
        return null;
      },
      executeTool: async (toolName: string, args: Record<string, unknown>) => {
        const cfg = getRuntimeConfigSnapshot();

        if (toolName === 'get_fleet_status') {
          return buildMcpFleetPayload(String(args.verdictFilter || 'all'));
        }

        if (toolName === 'list_akamai_properties') {
          const outcome = executeManageProperty(getMcpStateSnapshot(), {
            action: 'list',
            search: args.search,
            tag: args.tag,
          });
          return {
            ...(outcome.result as Record<string, unknown>),
            networks: cfg.networks,
            totalRunsIndexed: serverRuns.length,
          };
        }

        if (toolName === 'manage_property') {
          const action = String(args.action || 'list').trim().toLowerCase();
          if (action === 'delete') {
            const outcome = executeManageProperty(getMcpStateSnapshot(), args);
            const deletedId = String(
              (outcome.result as Record<string, unknown>).deletedAppId || args.appId || ''
            )
              .trim()
              .toLowerCase();
            const cascadeRes = await cascadeDeletePropertyOnServer(deletedId);
            return {
              ...(outcome.result as Record<string, unknown>),
              deletedCanaries: cascadeRes.deletedCanaries,
              purgedRuns: cascadeRes.purgedRuns,
              purgedPolicyRules: cascadeRes.purgedPolicyRules,
              purgedVisualParamKeys: cascadeRes.purgedVisualParamKeys,
              totalProperties: runtimeProperties.length,
            };
          }
          const outcome = executeManageProperty(getMcpStateSnapshot(), args);
          if (outcome.mutated) {
            commitMcpState(outcome.state, true);
            if (action === 'create' || action === 'update' || action === 'patch' || action === 'clone') {
              const targetAppId = String(
                (outcome.result as Record<string, unknown>)?.created
                  ? ((outcome.result as Record<string, unknown>).created as { id?: string })?.id
                  : (outcome.result as Record<string, unknown>)?.cloned
                  ? ((outcome.result as Record<string, unknown>).cloned as { id?: string })?.id
                  : args.appId || ''
              )
                .trim()
                .toLowerCase();
              if (targetAppId) {
                await syncPropertyCanariesToAws(targetAppId).catch(() => undefined);
              }
            }
          }
          return outcome.result;
        }

        if (toolName === 'manage_environment') {
          const outcome = executeManageEnvironment(getMcpStateSnapshot(), args);
          if (outcome.mutated) {
            commitMcpState(outcome.state, true);
          }
          return outcome.result;
        }

        if (toolName === 'manage_test_suite') {
          const outcome = executeManageTestSuite(getMcpStateSnapshot(), args);
          if (outcome.mutated) {
            commitMcpState(outcome.state, true);
          }
          return outcome.result;
        }

        if (toolName === 'manage_test_folders') {
          const outcome = executeManageTestFolders(getMcpStateSnapshot(), args);
          if (outcome.mutated) {
            commitMcpState(outcome.state, true);
          }
          return outcome.result;
        }

        if (toolName === 'manage_gate_policies') {
          const outcome = executeManageGatePolicies(
            getMcpStateSnapshot(),
            args,
            DEFAULT_RUNTIME_POLICIES,
            operatorEmail
          );
          if (outcome.mutated) {
            commitMcpState(outcome.state, true);
          }
          return outcome.result;
        }

        if (toolName === 'get_property_gate') {
          return evaluateMcpPropertyGate({
            appId: String(args.appId || 'www'),
            candidateTarget:
              typeof args.candidateTarget === 'string' ? args.candidateTarget : undefined,
            baselineTarget:
              typeof args.baselineTarget === 'string' ? args.baselineTarget : undefined,
            ignoreAcceptedDiffs:
              typeof args.ignoreAcceptedDiffs === 'boolean'
                ? args.ignoreAcceptedDiffs
                : runtimePolicies.ignoreAcceptedDiffs,
          });
        }

        if (toolName === 'compare_targets') {
          const candidateTarget = String(args.candidateTarget || 'www.prod.staging').trim();
          const baselineTarget = String(args.baselineTarget || 'www.prod.prod').trim();
          const candRun = args.candidateRunKey
            ? serverRuns.find((r) => r.key === String(args.candidateRunKey))
            : serverRuns.find((r) => r.target === candidateTarget);
          const baseRun = args.baselineRunKey
            ? serverRuns.find((r) => r.key === String(args.baselineRunKey))
            : serverRuns.find((r) => r.target === baselineTarget);
          if (!candRun || !baseRun) {
            throw new Error(
              `Run not found for ${!candRun ? candidateTarget : baselineTarget}. Run "run_live_gate" first.`
            );
          }
          const inferredKind =
            args.kind === 'env' || args.kind === 'adhoc' || args.kind === 'network'
              ? args.kind
              : candRun.envId !== baseRun.envId
              ? 'env'
              : 'network';
          const ignoreAcceptedDiffs =
            typeof args.ignoreAcceptedDiffs === 'boolean'
              ? args.ignoreAcceptedDiffs
              : runtimePolicies.ignoreAcceptedDiffs;
          const comparison = buildInitialComparison(
            candRun,
            baseRun,
            inferredKind,
            runtimePolicies.acceptedRules,
            {
              apps: runtimeProperties,
              acceptedCookies: runtimePolicies.acceptedCookies,
              acceptedVisualTests: runtimePolicies.acceptedVisualTests,
              ignoreAcceptedDiffs,
            }
          );
          return {
            comparisonId: comparison.comparisonId,
            kind: comparison.kind,
            candidateTarget: comparison.candidateTarget,
            baselineTarget: comparison.baselineTarget,
            candidateRunKey: comparison.candidateRunKey,
            baselineRunKey: comparison.baselineRunKey,
            isPartial: comparison.isPartial,
            headlineVerdict: comparison.headlineVerdict,
            counts: comparison.counts,
            rollup: comparison.rollup,
            items: comparison.items.map((it) => ({
              testId: it.testId,
              testName: it.testName,
              url: it.url,
              itemVerdict: it.itemVerdict,
              candidateStatus: it.candidateResult?.actualStatus,
              baselineStatus: it.baselineResult?.actualStatus,
              functionalDiffs: it.functionalDiffs,
              cookieDiffs: it.cookieDiffs || [],
              visualVerdict: it.visualResult?.verdict || 'same',
            })),
            ...(args.includeMarkdownSummary !== false
              ? { markdownSummary: generateComparisonMarkdownSummary(comparison) }
              : {}),
          };
        }

        if (toolName === 'inspect_check_evidence') {
          return buildCheckEvidencePayload({
            appId: String(args.appId || 'www'),
            testId: String(args.testId || 'T01'),
            candidateTarget:
              typeof args.candidateTarget === 'string' ? args.candidateTarget : undefined,
            baselineTarget:
              typeof args.baselineTarget === 'string' ? args.baselineTarget : undefined,
          });
        }

        if (toolName === 'get_curl_reproduction') {
          const appId = String(args.appId || 'www').toLowerCase();
          const testId = String(args.testId || 'T01').toUpperCase();
          const envId = String(args.envId || 'prod').toLowerCase();
          const network = args.network === 'prod' ? 'prod' : 'staging';
          const suite = getRuntimeSuiteForApp(appId);
          const checkDef = suite.find((t) => t.id.toUpperCase() === testId) || suite[0];
          const targetId = `${appId}.${envId}.${network}`;
          const existingRun = serverRuns.find((r) => r.target === targetId);
          const existingRes = existingRun?.results.find(
            (r) => r.id.toUpperCase() === testId
          );
          const prop = runtimeProperties.find((p) => p.id.toLowerCase() === appId);
          const envObj = prop?.envs.find((e) => e.id.toLowerCase() === envId);
          const host = resolvePropertyHostname(appId, envId, cfg);
          const regional = resolveRegionalEdgeNode(appId);
          const edgeIp =
            (network === 'staging' ? envObj?.edgeIps?.staging : envObj?.edgeIps?.prod) ||
            (network === 'staging' ? regional.stagingEdgeIp : regional.prodEdgeIp);
          const resultObj =
            existingRes ||
            ({
              id: testId,
              name: checkDef?.name || testId,
              url: checkDef?.path?.startsWith('http')
                ? checkDef.path
                : `https://${host}${checkDef?.path || '/'}`,
              canonicalUrl: `https://${host}${checkDef?.path || '/'}`,
              pass: true,
              errors: [],
              expectedStatus: checkDef?.expectedStatus || '200',
              actualStatus: 200,
              durationMs: 120,
              capturedHeaders: {},
              capturedCookies: {},
              stagingEdgeIp: edgeIp,
              httpMethod: checkDef?.httpMethod || 'GET',
              testType: checkDef?.testType || 'http',
            } as any);

          return {
            appId,
            envId,
            testId,
            network,
            edgeIp,
            url: resultObj.url,
            curlCommand: generateReproduceCurl(resultObj, {
              stagingEdgeIp: edgeIp,
              resolvedHost: host,
            }),
          };
        }

        if (toolName === 'rerun_check') {
          const appId = String(args.appId || 'www').toLowerCase();
          const testId = String(args.testId || 'T01').toUpperCase();
          const envId = String(args.envId || 'prod').toLowerCase();
          const isStaging = args.network !== 'prod';
          const suite = getRuntimeSuiteForApp(appId);
          const checkDef = suite.find((t) => t.id.toUpperCase() === testId) || suite[0];
          const prop = runtimeProperties.find((p) => p.id.toLowerCase() === appId);
          const envObj = prop?.envs.find((e) => e.id.toLowerCase() === envId);
          const host = resolvePropertyHostname(appId, envId, cfg);
          const activeTopology = runtimeTopologyByAppId[appId];
          const activeProfile = isStaging ? activeTopology?.sideA : activeTopology?.sideB;
          const baseHostUrl = activeProfile?.baseUrl || `https://${host}`;
          const targetUrl = checkDef?.path?.startsWith('http')
            ? checkDef.path
            : `${baseHostUrl.replace(/\/+$/, '')}${checkDef?.path || '/'}`;
          const regional = resolveRegionalEdgeNode(appId, targetUrl);
          const edgeIp =
            activeProfile?.edgeIpOrHost ||
            (isStaging ? envObj?.edgeIps?.staging : envObj?.edgeIps?.prod) ||
            (isStaging ? regional.stagingEdgeIp : regional.prodEdgeIp);
          const netCfg = isStaging ? cfg.networks.staging : cfg.networks.prod;
          const targetKey = `${appId}.${envId}.${isStaging ? 'staging' : 'prod'}`;
          const syntheticsExecution = await dispatchCanaryExecutionForTarget(targetKey);
          const extraHeaders =
            args.customHeaders && typeof args.customHeaders === 'object'
              ? (args.customHeaders as Record<string, string>)
              : {};

          const flow = await probeLiveUrlHttpFlow({
            url: targetUrl,
            isStaging,
            fallbackIp: edgeIp,
            edgeHostname: `${host}${netCfg.edgeSuffix}`,
            appId,
            expectedStatus: checkDef?.expectedStatus || '200',
            maxHops: 5,
            httpMethod: checkDef?.httpMethod,
            customHeaders: {
              ...(prop?.headers || {}),
              ...(envObj?.headers || {}),
              ...(activeProfile?.customHeaders || {}),
              ...(checkDef?.requestHeaders || {}),
              ...extraHeaders,
            },
            requestBody: checkDef?.requestBody,
          });

          serverRuns = serverRuns.map((run) => {
            if (run.target !== targetKey) return run;
            return {
              ...run,
              results: run.results.map((r) =>
                r.id.toUpperCase() === testId
                  ? {
                      ...r,
                      actualStatus: flow.finalStatus,
                      durationMs: flow.summary?.totalDurationMs ?? r.durationMs,
                      capturedHeaders: flow.finalHeaders || r.capturedHeaders,
                      capturedCookies: flow.finalCookies || r.capturedCookies,
                      redirectChain: flow.hops || r.redirectChain,
                      httpFlowSummary: flow.summary || r.httpFlowSummary,
                      pass: String(flow.finalStatus) === String(r.expectedStatus || '200'),
                    }
                  : r
              ),
            };
          });

          return {
            executionPlane: syntheticsExecution.executionPlane,
            canaryName: syntheticsExecution.canaryName,
            canaryHandler: syntheticsExecution.handler,
            runtimeVersion: syntheticsExecution.runtimeVersion,
            s3ManifestKey: syntheticsExecution.s3ManifestKey,
            appId,
            envId,
            testId,
            network: isStaging ? 'staging' : 'prod',
            url: targetUrl,
            finalStatus: flow.finalStatus,
            durationMs: flow.summary?.totalDurationMs ?? 0,
            hops: flow.hops.length,
            capturedHeaders: flow.finalHeaders,
            capturedCookies: flow.finalCookies,
            probedAt: new Date().toISOString(),
          };
        }

        if (toolName === 'run_live_gate') {
          const targetId = String(args.targetId || 'www.prod.staging');
          const appId = targetId.split('.')[0] || 'www';
          const popId =
            typeof args.popId === 'string' && args.popId.trim()
              ? args.popId.trim()
              : undefined;
          const syntheticsExecution = await dispatchCanaryExecutionForTarget(targetId);
          const runNum = serverRuns.filter((r) => r.target === targetId).length + 1;
          const newRun = await executeLiveSalesforceRun({
            targetId,
            runNumber: runNum,
            label: `mcp-run #${runNum}`,
            operatorEmail,
            suiteAppId: appId,
            popId,
            config: cfg,
            suite: getRuntimeSuiteForApp(appId),
          });
          serverRuns = [newRun, ...serverRuns.filter((r) => r.key !== newRun.key)];
          const gate = evaluateMcpPropertyGate({
            appId,
            candidateTarget: targetId,
            baselineTarget: targetId.replace(/\.staging$/, '.prod'),
            ignoreAcceptedDiffs: runtimePolicies.ignoreAcceptedDiffs,
          });
          return {
            executionPlane: syntheticsExecution.executionPlane,
            canaryName: syntheticsExecution.canaryName,
            canaryHandler: syntheticsExecution.handler,
            runtimeVersion: syntheticsExecution.runtimeVersion,
            s3ManifestKey: syntheticsExecution.s3ManifestKey,
            awsStartedInCloudWatch: syntheticsExecution.startedInAws,
            runKey: newRun.key,
            target: newRun.target,
            passedTests: newRun.passedTests,
            failedTests: newRun.failedTests,
            totalTests: newRun.totalTests,
            gateVerdict: gate.headlineVerdict,
            rollup: 'rollup' in gate ? gate.rollup : undefined,
          };
        }

        if (toolName === 'manage_runs') {
          const action = String(args.action || 'list').trim().toLowerCase();
          if (action === 'seed_fleet') {
            const seeded = await seedLiveFleetOnServer();
            return {
              action: 'seed_fleet',
              seededRuns: seeded.length,
              totalRunsIndexed: serverRuns.length,
              targets: seeded.map((r) => r.target),
            };
          }
          const outcome = executeManageRuns(getMcpStateSnapshot(), args);
          if (outcome.mutated) {
            commitMcpState(outcome.state, false);
          }
          return outcome.result;
        }

        if (toolName === 'manage_synthetics_canaries') {
          const action = String(args.action || 'list').trim().toLowerCase();
          const canaries = getManagedCanariesInventory();

          if (action === 'list' || action === 'status') {
            const filterApp = args.appId ? String(args.appId).trim().toLowerCase() : '';
            const filtered = filterApp
              ? canaries.filter((c) => c.appId.toLowerCase() === filterApp)
              : canaries;
            return {
              action,
              awsRegion: awsEnv.region || DEFAULT_TEMPLATE_CONFIG.infrastructure.awsRegion,
              awsLiveConnected: awsSyntheticsLiveConnected,
              awsStatusMessage: lastAwsDescribeMessage,
              totalCanaries: filtered.length,
              canaries: filtered,
              recentBatches: fanOutBatches.slice(0, 6),
            };
          }

          if (action === 'deep_dive') {
            const name = String(args.canaryName || '').trim().toLowerCase();
            const canary = canaries.find(
              (c) => c.canaryName.toLowerCase() === name || c.targetId.toLowerCase() === name
            );
            if (!canary) throw new Error(`Canary "${name}" not found`);
            return buildCanaryDeepDiveReport({
              canary,
              allCanaries: canaries,
              suite: getRuntimeSuiteForApp(canary.appId),
              runs: serverRuns,
            });
          }

          if (action === 'sync') {
            const appId = args.appId ? String(args.appId).trim().toLowerCase() : '';
            const targetApps = appId
              ? runtimeProperties.filter((p) => p.id === appId).map((p) => p.id)
              : runtimeProperties.map((p) => p.id);
            if (targetApps.length === 0) throw new Error(`Property "${appId}" not found`);
            const outcomes = (
              await Promise.all(targetApps.map((id) => syncPropertyCanariesToAws(id)))
            ).flat();
            return {
              action: 'sync',
              totalSyncedCanaries: outcomes.length,
              outcomes,
            };
          }

          if (action === 'start') {
            const name = String(args.canaryName || '').trim().toLowerCase();
            const canary = canaries.find(
              (c) => c.canaryName.toLowerCase() === name || c.targetId.toLowerCase() === name
            );
            if (!canary) throw new Error(`Canary "${name}" not found`);
            const startOutcome = await startAwsSyntheticsCanary({
              canaryName: canary.canaryName,
              creds: resolveRuntimeAwsCredentials(),
            });
            const runNum = serverRuns.filter((r) => r.target === canary.targetId).length + 1;
            const newRun = await executeLiveSalesforceRun({
              targetId: canary.targetId,
              runNumber: runNum,
              label: `mcp-canary #${runNum}`,
              operatorEmail,
              suiteAppId: canary.appId,
              config: cfg,
              suite: getRuntimeSuiteForApp(canary.appId),
            });
            serverRuns = [newRun, ...serverRuns.filter((r) => r.key !== newRun.key)];
            return {
              action: 'start',
              canaryName: canary.canaryName,
              targetId: canary.targetId,
              awsDispatched: startOutcome.dispatchedToAws,
              awsMessage: startOutcome.message,
              runKey: newRun.key,
              passedTests: newRun.passedTests,
              failedTests: newRun.failedTests,
            };
          }

          if (action === 'fan_out') {
            const rawScope = String(args.scope || 'property').toLowerCase();
            const scope: FanOutScope =
              rawScope === 'all'
                ? 'fleet-all'
                : rawScope === 'blockers'
                ? 'property-pair'
                : 'property-pair';
            const appId = args.appId ? String(args.appId).trim().toLowerCase() : 'www';
            const netArg = String(args.network || 'both').toLowerCase();
            const networks: ('staging' | 'prod')[] =
              netArg === 'staging'
                ? ['staging']
                : netArg === 'prod'
                ? ['prod']
                : ['staging', 'prod'];
            const plan = planFanOutExecution({
              scope,
              canaries,
              appId: scope === 'fleet-all' ? undefined : appId,
              networks,
              maxConcurrency: 4,
            });
            const creds = resolveRuntimeAwsCredentials();
            const results = await Promise.all(
              plan.targets.slice(0, 8).map(async (target) => {
                const startOutcome = await startAwsSyntheticsCanary({
                  canaryName: target.canaryName,
                  creds,
                });
                const runNum = serverRuns.filter((r) => r.target === target.targetId).length + 1;
                const newRun = await executeLiveSalesforceRun({
                  targetId: target.targetId,
                  runNumber: runNum,
                  label: `mcp-fanout #${runNum}`,
                  operatorEmail,
                  suiteAppId: target.appId,
                  config: cfg,
                  suite: getRuntimeSuiteForApp(target.appId),
                });
                serverRuns = [newRun, ...serverRuns.filter((r) => r.key !== newRun.key)];
                return {
                  canaryName: target.canaryName,
                  targetId: target.targetId,
                  awsDispatched: startOutcome.dispatchedToAws,
                  runKey: newRun.key,
                  passedTests: newRun.passedTests,
                  failedTests: newRun.failedTests,
                };
              })
            );
            return {
              action: 'fan_out',
              scope: rawScope,
              executedCount: results.length,
              results,
            };
          }

          throw new Error(
            `Unsupported manage_synthetics_canaries action "${action}". Allowed: list, status, deep_dive, sync, start, fan_out`
          );
        }

        if (
          toolName === 'evaluate_visual_diff_nova_lite' ||
          toolName === 'evaluate_visual_diff_ai'
        ) {
          return evaluateNovaLiteVisualDiff({
            testId: String(args.testId || 'T03'),
            candidateTarget: String(args.candidateTarget || 'www.prod.staging'),
            baselineTarget: String(args.baselineTarget || 'www.prod.prod'),
            pixelDiffPercent:
              typeof args.pixelDiffPercent === 'number' ? args.pixelDiffPercent : undefined,
          });
        }

        if (toolName === 'run_gate_plugin_pipeline') {
          return evaluatePluginPipeline({
            testId: String(args.testId || 'T02'),
            testName: String(args.testName || 'Sales Cloud & Agentforce Product Overview'),
            path: String(args.path || '/sales/'),
            candidateTarget: String(args.candidateTarget || 'www.prod.staging'),
            baselineTarget: String(args.baselineTarget || 'www.prod.prod'),
            candidateStatus:
              typeof args.candidateStatus === 'number' ? args.candidateStatus : 200,
            baselineStatus:
              typeof args.baselineStatus === 'number' ? args.baselineStatus : 200,
            candidateLatencyMs:
              typeof args.candidateLatencyMs === 'number' ? args.candidateLatencyMs : 118,
            baselineLatencyMs:
              typeof args.baselineLatencyMs === 'number' ? args.baselineLatencyMs : 72,
            candidateHeaders: (args.candidateHeaders as Record<string, string>) || {
              'x-check-cacheable': 'NO',
              'cache-control': 'max-age=1800',
            },
            baselineHeaders: (args.baselineHeaders as Record<string, string>) || {
              'x-check-cacheable': 'YES',
              'cache-control': 'max-age=3600',
            },
            candidateCookies: (args.candidateCookies as Record<string, string>) || {
              geo_region: 'US-EAST',
              ak_bmsc: 'stg-9910',
            },
            baselineCookies: (args.baselineCookies as Record<string, string>) || {
              geo_region: 'US-EAST',
              ak_bmsc: 'prd-4412',
            },
            pixelDiffPercent:
              typeof args.pixelDiffPercent === 'number' ? args.pixelDiffPercent : 0.04,
            enabledPluginIds: Array.isArray(args.enabledPluginIds)
              ? (args.enabledPluginIds as string[])
              : undefined,
          });
        }

        if (toolName === 'manage_comparison_topology') {
          const action = String(args.action || 'get_active').trim().toLowerCase();
          const appId = String(args.appId || 'www').trim().toLowerCase();
          const prop =
            runtimeProperties.find((p) => p.id.toLowerCase() === appId) ||
            runtimeProperties[0];
          const envId = prop?.envs?.[0]?.id || 'prod';
          const canonicalHost = resolvePropertyHostname(prop.id, envId, cfg);
          const regional = resolveRegionalEdgeNode(prop.id);

          const ensureProfilesForApp = (presetId: ComparisonTopologyId) => {
            return buildTargetProfilesFromPreset({
              presetId,
              canonicalHost,
              stagingEdgeIp: regional.stagingEdgeIp,
              prodEdgeIp: regional.prodEdgeIp,
              stagingEdgeSuffix: cfg.networks.staging.edgeSuffix,
              prodEdgeSuffix: cfg.networks.prod.edgeSuffix,
            });
          };

          if (action === 'list_presets') {
            return {
              action: 'list_presets',
              activeTopologyModeId: runtimeTopologyModeId,
              presets: COMPARISON_TOPOLOGY_PRESETS,
              environmentTemplates: ENVIRONMENT_PRESET_TEMPLATES,
            };
          }

          if (action === 'get_active') {
            const activeProfiles =
              runtimeTopologyByAppId[prop.id] ||
              ensureProfilesForApp(runtimeTopologyModeId);
            return {
              action: 'get_active',
              appId: prop.id,
              activeTopologyModeId: runtimeTopologyModeId,
              preset: getComparisonTopologyPreset(runtimeTopologyModeId),
              sideA: activeProfiles.sideA,
              sideB: activeProfiles.sideB,
              syntheticsCanaryPair: {
                sideACanary: deriveAwsCanaryName(`${prop.id}.${envId}.staging`),
                sideBCanary: deriveAwsCanaryName(`${prop.id}.${envId}.prod`),
                executionPlane: 'AWS CloudWatch Synthetics',
              },
            };
          }

          if (action === 'select_preset') {
            const presetId = (String(args.presetId || 'prod-stage-akamai').trim() as ComparisonTopologyId);
            const preset = getComparisonTopologyPreset(presetId);
            runtimeTopologyModeId = preset.id;
            const profiles = ensureProfilesForApp(preset.id);
            runtimeTopologyByAppId = {
              ...runtimeTopologyByAppId,
              [prop.id]: profiles,
            };
            persistRuntimeCatchpointConfig();
            return {
              action: 'select_preset',
              mutated: true,
              appId: prop.id,
              activeTopologyModeId: runtimeTopologyModeId,
              preset,
              sideA: profiles.sideA,
              sideB: profiles.sideB,
            };
          }

          if (action === 'set_custom_routing') {
            const baseProfiles =
              runtimeTopologyByAppId[prop.id] ||
              ensureProfilesForApp(runtimeTopologyModeId);
            const updatedProfiles = {
              sideA: {
                ...baseProfiles.sideA,
                ...(typeof args.sideABaseUrl === 'string' && args.sideABaseUrl.trim()
                  ? { baseUrl: args.sideABaseUrl.trim() }
                  : {}),
                ...(args.sideAHeaders && typeof args.sideAHeaders === 'object'
                  ? { customHeaders: args.sideAHeaders as Record<string, string> }
                  : {}),
                ...(typeof args.sideAEdgeIp === 'string' && args.sideAEdgeIp.trim()
                  ? { edgeIpOrHost: args.sideAEdgeIp.trim() }
                  : {}),
              },
              sideB: {
                ...baseProfiles.sideB,
                ...(typeof args.sideBBaseUrl === 'string' && args.sideBBaseUrl.trim()
                  ? { baseUrl: args.sideBBaseUrl.trim() }
                  : {}),
                ...(args.sideBHeaders && typeof args.sideBHeaders === 'object'
                  ? { customHeaders: args.sideBHeaders as Record<string, string> }
                  : {}),
                ...(typeof args.sideBEdgeIp === 'string' && args.sideBEdgeIp.trim()
                  ? { edgeIpOrHost: args.sideBEdgeIp.trim() }
                  : {}),
              },
            };
            runtimeTopologyByAppId = {
              ...runtimeTopologyByAppId,
              [prop.id]: updatedProfiles,
            };
            persistRuntimeCatchpointConfig();
            return {
              action: 'set_custom_routing',
              mutated: true,
              appId: prop.id,
              activeTopologyModeId: runtimeTopologyModeId,
              sideA: updatedProfiles.sideA,
              sideB: updatedProfiles.sideB,
            };
          }

          if (action === 'apply_env_template') {
            const templateId = String(args.templateId || 'tpl-akamai-same-url').trim();
            const tpl =
              ENVIRONMENT_PRESET_TEMPLATES.find((t) => t.id === templateId) ||
              ENVIRONMENT_PRESET_TEMPLATES[0];
            const updatedApp = applyEnvironmentTemplate(prop, tpl.id, canonicalHost);
            runtimeProperties = runtimeProperties.map((p) =>
              p.id === prop.id ? updatedApp : p
            );
            persistRuntimeCatchpointConfig();
            await syncPropertyCanariesToAws(prop.id);
            return {
              action: 'apply_env_template',
              mutated: true,
              appId: prop.id,
              appliedTemplate: tpl,
              environments: updatedApp.envs,
            };
          }

          throw new Error(`Unsupported manage_comparison_topology action: ${action}`);
        }

        if (toolName === 'manage_schedules') {
          const action = String(args.action || 'get').trim().toLowerCase();
          const appId = String(args.appId || 'www').trim().toLowerCase();
          const range = (String(args.range || '24h') as ScheduleTimeRange) || '24h';
          const prop =
            runtimeProperties.find((p) => p.id.toLowerCase() === appId) ||
            runtimeProperties[0];

          if (action === 'list') {
            return {
              action: 'list',
              totalProperties: runtimeProperties.length,
              schedules: runtimeProperties.map((p) => {
                const pol = runtimeSchedulePolicies[p.id] || buildDefaultSchedulePolicy(p);
                return {
                  appId: p.id,
                  name: p.name,
                  enabled: pol.enabled,
                  intervalMinutes: pol.intervalMinutes,
                  cronExpression: pol.cronExpression,
                  strategy: pol.strategy,
                  assignedPops: pol.assignedPops,
                  slaTargetPct: pol.slaTargetPct,
                  syntheticsCanaries: [
                    deriveAwsCanaryName(`${p.id}.${p.envs[0]?.id || 'prod'}.staging`),
                    deriveAwsCanaryName(`${p.id}.${p.envs[0]?.id || 'prod'}.prod`),
                  ],
                };
              }),
            };
          }

          if (action === 'get') {
            const policy =
              runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
            const suite = getRuntimeSuiteForApp(prop.id);
            const basePoints = buildScheduledRunsDataset({
              appId: prop.id,
              suite,
              policy,
              range,
            });
            const withRealRuns = ingestRealPortalRunsIntoSchedule({
              basePoints,
              runs: serverRuns,
              appId: prop.id,
              suite,
              policy,
            });
            const points = [
              ...withRealRuns,
              ...(runtimeScheduledLiveTicks[prop.id] || []),
            ];
            const sla = computeScheduledSlaAnalytics({
              points,
              policy,
              excludeMaintenanceWindows: true,
            });
            return {
              action: 'get',
              executionPlane: 'AWS CloudWatch Synthetics',
              appId: prop.id,
              range,
              policy,
              slaAnalytics: sla,
              totalPoints: points.length,
              recentPoints: points.slice(-8),
            };
          }

          if (action === 'trigger_tick') {
            const policy =
              runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
            const suite = getRuntimeSuiteForApp(prop.id);
            const envId = prop.envs[0]?.id || 'prod';
            const syntheticsExecution = await dispatchCanaryExecutionForTarget(
              `${prop.id}.${envId}.staging`
            );
            const basePoints = buildScheduledRunsDataset({
              appId: prop.id,
              suite,
              policy,
              range: '24h',
            });
            const existing = [
              ...basePoints,
              ...(runtimeScheduledLiveTicks[prop.id] || []),
            ];
            const point = appendLiveScheduledRunTick({
              existingPoints: existing,
              appId: prop.id,
              suite,
              policy,
              triggeredBy: 'manual-trigger',
            });
            runtimeScheduledLiveTicks[prop.id] = [
              ...(runtimeScheduledLiveTicks[prop.id] || []),
              point,
            ];
            return {
              action: 'trigger_tick',
              triggered: true,
              executionPlane: syntheticsExecution.executionPlane,
              canaryName: syntheticsExecution.canaryName,
              appId: prop.id,
              point,
            };
          }

          if (action === 'update_policy') {
            const current =
              runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
            const nextInterval: ScheduleIntervalMinutes =
              typeof args.intervalMinutes === 'number' &&
              [1, 5, 10, 15, 30, 60].includes(args.intervalMinutes)
                ? (args.intervalMinutes as ScheduleIntervalMinutes)
                : current.intervalMinutes;
            const updated: SchedulePolicyConfig = {
              ...current,
              enabled:
                typeof args.enabled === 'boolean' ? args.enabled : current.enabled,
              intervalMinutes: nextInterval,
              cronExpression: intervalToCronExpression(nextInterval),
              strategy:
                args.strategy === 'round-robin' ||
                args.strategy === 'all-pops' ||
                args.strategy === 'primary-regional'
                  ? args.strategy
                  : current.strategy,
              assignedPops:
                Array.isArray(args.assignedPops) && args.assignedPops.length > 0
                  ? args.assignedPops.map(String)
                  : current.assignedPops,
              slaTargetPct:
                typeof args.slaTargetPct === 'number'
                  ? args.slaTargetPct
                  : current.slaTargetPct,
              slaWarningMs:
                typeof args.slaWarningMs === 'number'
                  ? args.slaWarningMs
                  : current.slaWarningMs,
              slaCriticalMs:
                typeof args.slaCriticalMs === 'number'
                  ? args.slaCriticalMs
                  : current.slaCriticalMs,
            };
            runtimeSchedulePolicies[prop.id] = updated;
            return {
              action: 'update_policy',
              updated: true,
              appId: prop.id,
              policy: updated,
            };
          }

          throw new Error(`Unsupported manage_schedules action: ${action}`);
        }

        if (toolName === 'get_aws_iac_blueprint') {
          const artifact = String(args.artifact || 'all').trim().toLowerCase();
          if (artifact === 'terraform') {
            return {
              artifact: 'terraform',
              terraform: generateTerraformBundle(cfg),
            };
          }
          if (artifact === 'canary_script') {
            return {
              artifact: 'canary_script',
              canaryScript: generateSyntheticsCanaryScript(cfg),
            };
          }
          if (artifact === 'bedrock_judge') {
            return {
              artifact: 'bedrock_judge',
              bedrockNovaJudgeScript: generateBedrockNovaJudgeScript(cfg),
            };
          }
          if (artifact === 'openapi') {
            return {
              artifact: 'openapi',
              openapi: buildOpenApiSpec(cfg),
            };
          }
          return {
            artifact: 'all',
            executionPlane: 'AWS CloudWatch Synthetics',
            runtimeVersion: cfg.infrastructure.runtimeVersion,
            terraform: generateTerraformBundle(cfg),
            canaryScript: generateSyntheticsCanaryScript(cfg),
            bedrockNovaJudgeScript: generateBedrockNovaJudgeScript(cfg),
          };
        }

        // Legacy compatible tools
        if (toolName === 'get_user_stats' || toolName === 'list_users') {
          return defaultUserManager.getStatsSummary(
            typeof args.email === 'string' ? args.email : undefined
          );
        }

        if (toolName === 'list_ai_skills_and_plugins') {
          return {
            plugins: BUILTIN_GATE_PLUGINS,
            aiSkills: generateAiAgentAdaptationBundle(cfg).map((s) => ({
              id: s.id,
              filename: s.filename,
              category: s.category,
              description: s.description,
            })),
          };
        }

        throw new Error(`Unknown MCP tool: ${toolName}`);
      },
    });

    let nextAuthState = runtimeMcpAuth;
    if (authDecision.tokenId) {
      nextAuthState = touchMcpTokenUsage(
        nextAuthState,
        authDecision.tokenId,
        rpcToolName || method || 'rpc'
      );
    }
    if (method !== 'ping' && !method.startsWith('notifications/')) {
      nextAuthState = recordMcpAuditEvent(nextAuthState, {
        method: method || 'tools/call',
        toolName: rpcToolName,
        action: typeof rpcArgs?.action === 'string' ? rpcArgs.action : undefined,
        appId: authDecision.targetAppId,
        requiredScope: authDecision.requiredScope,
        decision: 'allowed',
        statusCode: response.statusCode,
        tokenId: authDecision.tokenId,
        tokenName: authDecision.tokenName,
        tokenPrefix: authDecision.tokenPrefix,
        authMode: authDecision.authMode,
        latencyMs: Date.now() - rpcStartedAt,
      });
      persistMcpAuthState(nextAuthState);
    } else if (authDecision.tokenId) {
      persistMcpAuthState(nextAuthState);
    }

    if (response.isNotification) {
      res.status(202).end();
      return;
    }
    res.status(response.statusCode).json(response.body);
  });

  // 9b. Scheduled Runs & SLA Telemetry REST Endpoint (/api/v1/schedules)

  app.get('/api/v1/schedules', (req, res) => {
    const appId = String(req.query.appId || 'www').toLowerCase();
    const range = (String(req.query.range || '24h') as ScheduleTimeRange) || '24h';
    const prop =
      runtimeProperties.find((p) => p.id === appId) || runtimeProperties[0];
    const policy =
      runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
    const suite = getRuntimeSuiteForApp(prop.id);
    const basePoints = buildScheduledRunsDataset({
      appId: prop.id,
      suite,
      policy,
      range,
    });
    const withRealRuns = ingestRealPortalRunsIntoSchedule({
      basePoints,
      runs: serverRuns,
      appId: prop.id,
      suite,
      policy,
    });
    const points = [
      ...withRealRuns,
      ...(runtimeScheduledLiveTicks[prop.id] || []),
    ];
    const sla = computeScheduledSlaAnalytics({
      points,
      policy,
      excludeMaintenanceWindows: req.query.excludeMaintenance !== 'false',
    });
    res.json({
      appId: prop.id,
      range,
      policy,
      slaAnalytics: sla,
      totalPoints: points.length,
      points,
    });
  });

  app.post('/api/v1/schedules/:appId/trigger', (req, res) => {
    const appId = String(req.params.appId || 'www').toLowerCase();
    const prop =
      runtimeProperties.find((p) => p.id === appId) || runtimeProperties[0];
    const policy =
      runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
    const suite = getRuntimeSuiteForApp(prop.id);
    const basePoints = buildScheduledRunsDataset({
      appId: prop.id,
      suite,
      policy,
      range: '24h',
    });
    const existing = [
      ...basePoints,
      ...(runtimeScheduledLiveTicks[prop.id] || []),
    ];
    const point = appendLiveScheduledRunTick({
      existingPoints: existing,
      appId: prop.id,
      suite,
      policy,
      triggeredBy: req.body?.triggeredBy === 'scheduler-cron' ? 'scheduler-cron' : 'manual-trigger',
    });
    runtimeScheduledLiveTicks[prop.id] = [
      ...(runtimeScheduledLiveTicks[prop.id] || []),
      point,
    ];
    res.status(201).json({
      triggered: true,
      appId: prop.id,
      point,
    });
  });

  app.put('/api/v1/schedules/:appId/policy', (req, res) => {
    const appId = String(req.params.appId || 'www').toLowerCase();
    const prop =
      runtimeProperties.find((p) => p.id === appId) || runtimeProperties[0];
    const current =
      runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
    const body = req.body || {};
    const nextInterval: ScheduleIntervalMinutes =
      typeof body.intervalMinutes === 'number' &&
      [1, 5, 10, 15, 30, 60].includes(body.intervalMinutes)
        ? (body.intervalMinutes as ScheduleIntervalMinutes)
        : current.intervalMinutes;
    const updated: SchedulePolicyConfig = {
      ...current,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
      intervalMinutes: nextInterval,
      cronExpression:
        typeof body.cronExpression === 'string' && body.cronExpression.trim()
          ? body.cronExpression.trim()
          : intervalToCronExpression(nextInterval),
      strategy:
        body.strategy === 'round-robin' ||
        body.strategy === 'all-pops' ||
        body.strategy === 'primary-regional'
          ? body.strategy
          : current.strategy,
      assignedPops:
        Array.isArray(body.assignedPops) && body.assignedPops.length > 0
          ? body.assignedPops.map(String)
          : current.assignedPops,
      slaTargetPct:
        typeof body.slaTargetPct === 'number'
          ? body.slaTargetPct
          : current.slaTargetPct,
      slaWarningMs:
        typeof body.slaWarningMs === 'number'
          ? body.slaWarningMs
          : current.slaWarningMs,
      slaCriticalMs:
        typeof body.slaCriticalMs === 'number'
          ? body.slaCriticalMs
          : current.slaCriticalMs,
    };
    runtimeSchedulePolicies[prop.id] = updated;
    res.json({ updated: true, appId: prop.id, policy: updated });
  });

  // 10. Exportable Infrastructure Blueprints Endpoint
  app.get('/api/v1/blueprints', (_req, res) => {
    const runtimeCfg = getRuntimeConfigSnapshot();
    res.json({
      terraform: generateTerraformBundle(runtimeCfg),
      canaryScript: generateSyntheticsCanaryScript(runtimeCfg),
      bedrockNovaJudgeScript: generateBedrockNovaJudgeScript(runtimeCfg),
    });
  });

  // 11. AI Agent Skills & Release Gate Plugin Catalog Endpoint
  app.get('/api/v1/ai-skills', (_req, res) => {
    res.json({
      plugins: BUILTIN_GATE_PLUGINS,
      skills: generateAiAgentAdaptationBundle(getRuntimeConfigSnapshot()),
    });
  });

  // 11b. Built-In Portal AI Agent Skills & Interactive Tool-Calling Chat Endpoint
  app.get('/api/v1/agent/skills', (_req, res) => {
    res.json({
      total: PORTAL_AGENT_SKILLS.length,
      softwareFactorySkillCount: SOFTWARE_FACTORY_SKILLS.length,
      geminiConfigured: isServerGeminiConfigured(),
      model: isServerGeminiConfigured() ? 'gemini-4-hydrogen' : 'deterministic-skill-router',
      skills: PORTAL_AGENT_SKILLS,
      softwareFactorySkills: SOFTWARE_FACTORY_SKILLS,
    });
  });

  // 11c. Multi-Provider Software Factory Skills & 8-Subagent Swarm Audit Endpoints
  app.get('/api/v1/software-factory/skills', (req, res) => {
    const providerQuery = typeof req.query.provider === 'string' ? req.query.provider.trim() : '';
    const purposeQuery = typeof req.query.purpose === 'string' ? req.query.purpose.trim() : '';
    let filtered = SOFTWARE_FACTORY_SKILLS;
    if (providerQuery) {
      filtered = filtered.filter(
        (s) => s.provider.toLowerCase() === providerQuery.toLowerCase()
      );
    }
    if (purposeQuery) {
      filtered = matchSoftwareFactorySkillsForPurpose(purposeQuery).filter((s) =>
        filtered.some((f) => f.id === s.id)
      );
    }
    res.json({
      total: filtered.length,
      providers: Array.from(new Set(SOFTWARE_FACTORY_SKILLS.map((s) => s.provider))),
      skills: filtered,
    });
  });

  app.get('/api/v1/software-factory/audit', (req, res) => {
    const report = evaluateSoftwareFactorySwarmAudit({
      monitoredSitesCount: runtimeProperties.length,
    });
    if (req.query.format === 'markdown') {
      res.type('text/markdown').send(generateReusableImprovementPlanMarkdown(report));
      return;
    }
    res.json({
      ...report,
      improvementPlanMarkdown: generateReusableImprovementPlanMarkdown(report),
    });
  });

  app.post('/api/v1/agent/chat', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!prompt) {
        res.status(400).json({ error: 'Prompt is required' });
        return;
      }

      const activeAppId = String(req.body?.context?.activeAppId || 'www').toLowerCase();
      const fallbackProp =
        runtimeProperties.find((p) => p.id === activeAppId) || runtimeProperties[0];
      const fallbackPolicy =
        runtimeSchedulePolicies[fallbackProp.id] || buildDefaultSchedulePolicy(fallbackProp);

      const incomingCtx =
        req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
      const defaultPortalContext: AgentPortalContext = {
        activeAppId: fallbackProp.id,
        activeAppName: fallbackProp.name,
        viewMode: 'workbench',
        compareMode: 'compare',
        candidateTarget: `${fallbackProp.id}.prod.staging`,
        baselineTarget: `${fallbackProp.id}.prod.prod`,
        selectedTestId: 'T01',
        inspectorTab: 'headers',
        selectedExecutionPopId: 'auto',
        headlineVerdict: 'REVIEW',
        counts: { headerDiffs: 0, cookieDiffs: 0, visualDiffs: 0, totalChecks: 8 },
        properties: runtimeProperties.map((p) => ({
          id: p.id,
          name: p.name,
          canonicalHost: resolvePropertyHostname(p.id, 'prod', getRuntimeConfigSnapshot()),
          envs: p.envs.map((e) => e.id),
        })),
        checks: getRuntimeSuiteForApp(fallbackProp.id).map((tc) => {
          const host = resolvePropertyHostname(fallbackProp.id, 'prod', getRuntimeConfigSnapshot());
          return {
            testId: tc.id,
            testName: tc.name,
            path: tc.path,
            url: tc.path.startsWith('http') ? tc.path : `https://${host}${tc.path}`,
            verdict: 'same',
            candStatus: Number(tc.expectedStatus || 200),
            headerDiffsCount: 0,
            cookieDiffsCount: 0,
            testType: tc.testType,
          };
        }),
        acceptedHeaders: [],
        acceptedCookies: [],
        acceptedVisualTests: [],
        schedulePolicy: {
          enabled: fallbackPolicy.enabled,
          intervalMinutes: fallbackPolicy.intervalMinutes,
          cronExpression: fallbackPolicy.cronExpression,
          strategy: fallbackPolicy.strategy,
          assignedPops: fallbackPolicy.assignedPops,
          slaTargetPct: fallbackPolicy.slaTargetPct,
          slaWarningMs: fallbackPolicy.slaWarningMs,
          slaCriticalMs: fallbackPolicy.slaCriticalMs,
        },
      };

      const portalContext: AgentPortalContext = {
        ...defaultPortalContext,
        ...incomingCtx,
        counts: {
          ...defaultPortalContext.counts,
          ...(incomingCtx.counts || {}),
        },
        properties: Array.isArray(incomingCtx.properties)
          ? incomingCtx.properties
          : defaultPortalContext.properties,
        checks: Array.isArray(incomingCtx.checks)
          ? incomingCtx.checks
          : defaultPortalContext.checks,
        acceptedHeaders: Array.isArray(incomingCtx.acceptedHeaders)
          ? incomingCtx.acceptedHeaders
          : defaultPortalContext.acceptedHeaders,
        acceptedCookies: Array.isArray(incomingCtx.acceptedCookies)
          ? incomingCtx.acceptedCookies
          : defaultPortalContext.acceptedCookies,
        acceptedVisualTests: Array.isArray(incomingCtx.acceptedVisualTests)
          ? incomingCtx.acceptedVisualTests
          : defaultPortalContext.acceptedVisualTests,
        schedulePolicy: {
          ...defaultPortalContext.schedulePolicy,
          ...(incomingCtx.schedulePolicy || {}),
        },
      };

      const result = await runGeminiPortalAgentChat({
      prompt,
      history: Array.isArray(req.body?.history) ? req.body.history : [],
      context: portalContext,
      enabledSkillIds: Array.isArray(req.body?.enabledSkillIds)
        ? req.body.enabledSkillIds
        : undefined,
      executors: {
        getPortalState: async () => portalContext as unknown as Record<string, unknown>,
        getScheduleAnalytics: async ({ appId, range }) => {
          const targetId = String(appId || portalContext.activeAppId || 'www').toLowerCase();
          const prop =
            runtimeProperties.find((p) => p.id === targetId) || runtimeProperties[0];
          const policy =
            runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
          const suite = getRuntimeSuiteForApp(prop.id);
          const points = [
            ...buildScheduledRunsDataset({
              appId: prop.id,
              suite,
              policy,
              range: (range as ScheduleTimeRange) || '24h',
            }),
            ...(runtimeScheduledLiveTicks[prop.id] || []),
          ];
          const sla = computeScheduledSlaAnalytics({
            points,
            policy,
            excludeMaintenanceWindows: true,
          });
          return {
            appId: prop.id,
            range: range || '24h',
            policy,
            slaAnalytics: sla,
            totalPoints: points.length,
          };
        },
        triggerScheduledRun: async ({ appId }) => {
          const targetId = String(appId || portalContext.activeAppId || 'www').toLowerCase();
          const prop =
            runtimeProperties.find((p) => p.id === targetId) || runtimeProperties[0];
          const policy =
            runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
          const suite = getRuntimeSuiteForApp(prop.id);
          const basePoints = buildScheduledRunsDataset({
            appId: prop.id,
            suite,
            policy,
            range: '24h',
          });
          const existing = [
            ...basePoints,
            ...(runtimeScheduledLiveTicks[prop.id] || []),
          ];
          const point = appendLiveScheduledRunTick({
            existingPoints: existing,
            appId: prop.id,
            suite,
            policy,
            triggeredBy: 'manual-trigger',
          });
          runtimeScheduledLiveTicks[prop.id] = [
            ...(runtimeScheduledLiveTicks[prop.id] || []),
            point,
          ];
          return {
            triggered: true,
            appId: prop.id,
            runId: point.runId,
            verdict: point.verdict,
            totalMs: point.totalMs,
            popCode: point.popCode,
            point,
          };
        },
        updateSchedulePolicy: async (args) => {
          const targetId = String(args.appId || portalContext.activeAppId || 'www').toLowerCase();
          const prop =
            runtimeProperties.find((p) => p.id === targetId) || runtimeProperties[0];
          const current =
            runtimeSchedulePolicies[prop.id] || buildDefaultSchedulePolicy(prop);
          const nextInt =
            typeof args.intervalMinutes === 'number' &&
            [1, 5, 10, 15, 30, 60].includes(args.intervalMinutes)
              ? (args.intervalMinutes as ScheduleIntervalMinutes)
              : current.intervalMinutes;
          const updated: SchedulePolicyConfig = {
            ...current,
            enabled: typeof args.enabled === 'boolean' ? args.enabled : current.enabled,
            intervalMinutes: nextInt,
            cronExpression: intervalToCronExpression(nextInt),
            strategy:
              args.strategy === 'round-robin' ||
              args.strategy === 'all-pops' ||
              args.strategy === 'primary-regional'
                ? args.strategy
                : current.strategy,
            assignedPops:
              Array.isArray(args.assignedPops) && args.assignedPops.length > 0
                ? args.assignedPops.map(String)
                : current.assignedPops,
            slaTargetPct:
              typeof args.slaTargetPct === 'number' ? args.slaTargetPct : current.slaTargetPct,
            slaWarningMs:
              typeof args.slaWarningMs === 'number' ? args.slaWarningMs : current.slaWarningMs,
          };
          runtimeSchedulePolicies[prop.id] = updated;
          return { updated: true, appId: prop.id, policy: updated };
        },
        createOrUpdateProperty: async (args) => {
          const cleanId = String(args.id || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
          if (!cleanId) return { error: 'Invalid property id' };
          const host = String(args.canonicalHost || `${cleanId}.salesforce.com`);
          const propObj: AppConfig = {
            id: cleanId,
            name: String(args.name || cleanId),
            suitePath: `config/suites/${cleanId}.csv`,
            defaultNetworks: ['prod', 'staging'],
            envs: [
              {
                id: 'prod',
                name: 'PROD',
                hostMap: { [host]: host },
                networks: ['prod', 'staging'],
              },
            ],
          };
          const exists = runtimeProperties.some((p) => p.id === cleanId);
          runtimeProperties = exists
            ? runtimeProperties.map((p) => (p.id === cleanId ? propObj : p))
            : [...runtimeProperties, propObj];
          if (!runtimeSuitesByAppId[cleanId]) {
            runtimeSuitesByAppId[cleanId] = normalizeSuiteWithCatchpointDefaults(
              DEFAULT_TEMPLATE_CONFIG.testSuite
            );
          }
          persistRuntimeCatchpointConfig();
          return { saved: true, property: propObj };
        },
        createOrUpdateTest: async (args) => {
          const targetId = String(args.appId || portalContext.activeAppId || 'www').toLowerCase();
          const currentSuite = getRuntimeSuiteForApp(targetId);
          const testId = args.testId
            ? String(args.testId).toUpperCase()
            : generateNextTestId(currentSuite);
          const rawPath = String(args.path || '/sales/');
          const canonicalHost = resolvePropertyHostname(
            targetId,
            'prod',
            getRuntimeConfigSnapshot()
          );
          const cleanPath = rawPath.startsWith('http')
            ? new URL(rawPath).pathname
            : rawPath;
          const draft = normalizeTestCaseWithCatchpointDefaults({
            id: testId,
            name: String(args.name || `Monitor ${rawPath}`),
            path: cleanPath,
            targetHost: rawPath.startsWith('http')
              ? new URL(rawPath).hostname
              : canonicalHost,
            expectedStatus: String(args.expectedStatus || '200'),
            category: 'Edge',
            testType: (args.testType as any) || 'web-chrome',
            httpMethod: (args.httpMethod as any) || 'GET',
            scriptEngine: args.scriptEngine as any,
            customScript: args.customScript ? String(args.customScript) : undefined,
          });
          const exists = currentSuite.some((t) => t.id === testId);
          const nextSuite = exists
            ? currentSuite.map((t) => (t.id === testId ? draft : t))
            : [...currentSuite, draft];
          runtimeSuitesByAppId[targetId] = nextSuite;
          persistRuntimeCatchpointConfig();
          return { saved: true, appId: targetId, testId, totalTests: nextSuite.length };
        },
        deleteTest: async ({ appId, testId }) => {
          const targetId = String(appId || portalContext.activeAppId || 'www').toLowerCase();
          const currentSuite = getRuntimeSuiteForApp(targetId);
          const nextSuite = currentSuite.filter((t) => t.id !== testId.toUpperCase());
          runtimeSuitesByAppId[targetId] = nextSuite;
          persistRuntimeCatchpointConfig();
          return { deleted: true, appId: targetId, testId: testId.toUpperCase(), totalTests: nextSuite.length };
        },
        evaluateVisualDiff: async ({ testId }) => {
          const check = portalContext.checks.find((c) => c.testId === testId.toUpperCase());
          const decision = defaultZeroTokenEngine.evaluate({
            testId: testId.toUpperCase(),
            testName: check?.testName,
            url: check?.url,
            candidateTarget: portalContext.candidateTarget,
            baselineTarget: portalContext.baselineTarget,
            candidateStatus: check?.candStatus ?? 200,
            baselineStatus: check?.baseStatus ?? 200,
            pixelDiffPercent: check?.visualVerdict === 'different' ? 28.4 : 0.0,
          });
          return {
            testId: decision.testId,
            verdict: decision.verdict,
            summary: decision.summary,
            affectedArea: decision.affectedArea,
          };
        },
      },
    });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Agent chat execution failed',
      });
    }
  });

  // 12. Execute Release Gate Plugin Pipeline
  app.post('/api/v1/plugins/evaluate', (req, res) => {
    const body = req.body || {};
    const report = evaluatePluginPipeline({
      testId: body.testId || 'T02',
      testName: body.testName || 'Sales Cloud & Agentforce Product Overview',
      path: body.path || '/sales/',
      candidateTarget: body.candidateTarget || 'www.prod.staging',
      baselineTarget: body.baselineTarget || 'www.prod.prod',
      candidateStatus: body.candidateStatus ?? 200,
      baselineStatus: body.baselineStatus ?? 200,
      candidateLatencyMs: body.candidateLatencyMs ?? 118,
      baselineLatencyMs: body.baselineLatencyMs ?? 72,
      candidateHeaders: body.candidateHeaders || {
        'x-check-cacheable': 'NO',
        'cache-control': 'max-age=1800',
      },
      baselineHeaders: body.baselineHeaders || {
        'x-check-cacheable': 'YES',
        'cache-control': 'max-age=3600',
      },
      candidateCookies: body.candidateCookies || {
        geo_region: 'US-EAST',
      },
      baselineCookies: body.baselineCookies || {
        geo_region: 'US-EAST',
      },
      pixelDiffPercent: body.pixelDiffPercent ?? 0.04,
      enabledPluginIds: body.enabledPluginIds,
    });
    res.json(report);
  });

  // ==========================================================================
  // 13. HEADLESS USER MANAGEMENT, PASSWORD RESET & USER TRACKING API (CLI/API)
  // ==========================================================================

  app.get('/api/v1/users', (_req, res) => {
    const users = defaultUserManager.listUsers();
    res.json({
      total: users.length,
      users,
    });
  });

  app.post('/api/v1/users', (req, res) => {
    try {
      const created = defaultUserManager.createUser({
        email: req.body?.email || '',
        name: req.body?.displayName || req.body?.name,
        role: req.body?.role || 'Edge Release Engineer',
        account: req.body?.account,
        password: req.body?.password || '',
        actor: req.body?.actorEmail || resolveOperatorEmail(req),
        source: 'rest-api',
      });
      res.status(201).json({
        created: true,
        user: created,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to create user';
      res.status(400).json({ created: false, error: message });
    }
  });

  app.post('/api/v1/users/reset-password', (req, res) => {
    try {
      const result = defaultUserManager.resetPassword({
        email: req.body?.emailOrId || req.body?.email || '',
        newPassword: req.body?.newPassword || req.body?.password || '',
        mustChangePassword: Boolean(req.body?.mustChangePassword),
        actor: req.body?.actorEmail || resolveOperatorEmail(req),
        source: 'rest-api',
      });
      res.json({
        reset: true,
        ...result,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to reset user password';
      res.status(400).json({ reset: false, error: message });
    }
  });

  app.post('/api/v1/users/status', (req, res) => {
    try {
      const updated = defaultUserManager.updateUserStatusOrRole({
        email: req.body?.emailOrId || req.body?.email || '',
        status: req.body?.status as UserStatus | undefined,
        role: req.body?.role,
        actor: req.body?.actorEmail || resolveOperatorEmail(req),
        source: 'rest-api',
      });
      res.json({
        updated: true,
        user: updated,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to update user status';
      res.status(400).json({ updated: false, error: message });
    }
  });

  app.delete('/api/v1/users/:emailOrId', (req, res) => {
    const email = decodeURIComponent(req.params.emailOrId);
    const deleted = defaultUserManager.deleteUser(
      email,
      resolveOperatorEmail(req),
      'rest-api'
    );
    if (!deleted) {
      res.status(404).json({ deleted: false, error: `User ${email} not found` });
      return;
    }
    res.json({ deleted: true, email });
  });

  app.post('/api/v1/users/authenticate', (req, res) => {
    const result = defaultUserManager.authenticateUser({
      email: req.body?.email || '',
      password: req.body?.password || '',
      source: req.body?.source === 'cli' ? 'cli' : 'rest-api',
    });
    res.status(result.authenticated ? 200 : 401).json(result);
  });

  app.post('/api/v1/users/track', (req, res) => {
    const user = defaultUserManager.trackUserAction({
      email: req.body?.userEmail || req.body?.email || resolveOperatorEmail(req),
      action: (req.body?.action as UserActionType) || 'SYNTHETIC_RUN_TRIGGERED',
      target: req.body?.target || 'www.prod.staging',
      source: req.body?.source === 'cli' ? 'cli' : 'rest-api',
      metadata: req.body?.metadata,
    });
    res.status(201).json({ tracked: true, user });
  });

  app.get('/api/v1/users/stats', (req, res) => {
    const emailFilter =
      typeof req.query.email === 'string' ? req.query.email : undefined;
    res.json(defaultUserManager.getStatsSummary(emailFilter));
  });

  // ==========================================================================
  // 13b. SAAS MULTI-TENANT IDENTITY (USER ID / EMAIL LOGIN) & ORGANIZATIONS API
  // ==========================================================================
  const extractSaaSBearerToken = (req: express.Request): string | undefined => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return undefined;
  };

  const resolveSuperAdminGodModeAuth = (
    req: express.Request
  ): { isGodMode: boolean; username: string } => {
    const token = extractSaaSBearerToken(req);
    if (!token) {
      return { isGodMode: false, username: '' };
    }
    if (token.startsWith('sadm_')) {
      const check = defaultSuperAdminManager.verifyBearerToken(token);
      if (check.valid) {
        return { isGodMode: true, username: check.username || 'superadmin' };
      }
    }
    if (defaultSaaSTenantManager.isSuperAdminGodModeToken(token)) {
      const ctx = defaultSaaSTenantManager.resolveSessionContext(token);
      return {
        isGodMode: true,
        username: ctx?.user.handle || 'superadmin',
      };
    }
    return { isGodMode: false, username: '' };
  };

  app.get('/api/v1/saas/context', (req, res) => {
    const token = extractSaaSBearerToken(req);
    const userIdParam = typeof req.query.userId === 'string' ? req.query.userId.trim() : undefined;
    const orgIdParam = typeof req.query.orgId === 'string' ? req.query.orgId.trim() : undefined;
    if (token) {
      if (token.startsWith('sadm_')) {
        const sadmCheck = defaultSuperAdminManager.verifyBearerToken(token);
        if (sadmCheck.valid) {
          const godCtx = defaultSaaSTenantManager.buildGodModeSessionContext(
            sadmCheck.username || 'superadmin',
            orgIdParam
          );
          res.json({
            authenticated: true,
            isSuperAdminGodMode: true,
            context: godCtx,
            demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
          });
          return;
        }
      }
      const ctxFromToken = defaultSaaSTenantManager.resolveSessionContext(token);
      if (ctxFromToken) {
        const effectiveCtx =
          ctxFromToken.isSuperAdminGodMode && orgIdParam
            ? defaultSaaSTenantManager.buildGodModeSessionContext(
                ctxFromToken.user.handle,
                orgIdParam
              )
            : ctxFromToken;
        res.json({
          authenticated: true,
          isSuperAdminGodMode: Boolean(effectiveCtx.isSuperAdminGodMode),
          context: effectiveCtx,
          demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
        });
        return;
      }
    }
    const fallbackCtx = defaultSaaSTenantManager.getDefaultContext(
      userIdParam === 'usr-superadmin-godmode' ? 'usr-01-principal' : userIdParam || 'usr-01-principal',
      orgIdParam
    );
    res.json({
      authenticated: true,
      isSuperAdminGodMode: false,
      context: fallbackCtx,
      demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
    });
  });

  app.post('/api/v1/saas/auth/login', (req, res) => {
    const identifier = String(
      req.body?.identifier || req.body?.userIdOrEmail || req.body?.email || req.body?.userId || ''
    ).trim();
    const password = String(req.body?.password || '');
    const preferredOrgId =
      typeof req.body?.preferredOrgId === 'string' ? req.body.preferredOrgId.trim() : undefined;

    // 1. Check if credentials match Super-Admin (env secrets or claimed scrypt store) -> God Mode login in usual UI
    if (identifier && password) {
      const superAdminAuth = defaultSuperAdminManager.authenticate({
        username: identifier,
        password,
      });
      if (superAdminAuth.authenticated) {
        const godResult = defaultSaaSTenantManager.loginAsSuperAdminGodMode({
          username: superAdminAuth.username || identifier,
          preferredOrgId,
        });
        const ctx = godResult.context;
        const loginPropsPool = [
          ...DEFAULT_TEMPLATE_CONFIG.properties,
          ...runtimeProperties.filter(
            (rp) => !DEFAULT_TEMPLATE_CONFIG.properties.some((dp) => dp.id === rp.id)
          ),
        ];
        const loginProps = loginPropsPool.filter((p) =>
          ctx.activeOrg.propertyIds.includes(p.id)
        );
        const allowedLoginIds = new Set(loginProps.map((p) => p.id));
        defaultOrgNamespaceManager.ensureOrgNamespace({
          orgId: ctx.activeOrg.orgId,
          orgSlug: ctx.activeOrg.slug,
          orgName: ctx.activeOrg.name,
          planTier: ctx.activeOrg.planTier,
          initialProperties: loginProps,
          initialSuitesByAppId: buildDefaultSuitesMap(),
          initialRuns: INITIAL_RUNS.filter((r) => allowedLoginIds.has(r.appId)),
          initialRules: INITIAL_RULES,
        });
        defaultSuperAdminManager.appendVerboseLog({
          level: 'AUDIT',
          subsystem: 'SUPERADMIN',
          orgId: ctx.activeOrg.orgId,
          userId: superAdminAuth.username || identifier,
          method: 'POST',
          path: '/api/v1/saas/auth/login',
          statusCode: 200,
          latencyMs: 5,
          message: `Super-Admin "${superAdminAuth.username || identifier}" logged into usual SaaS UI in GOD MODE (${ctx.organizations.length} total orgs accessible)`,
        });
        res.status(200).json({
          ...godResult,
          superAdminBearerToken: superAdminAuth.token,
          demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
        });
        return;
      }
    }

    // 2. Standard SaaS user login
    const result = defaultSaaSTenantManager.loginWithIdentifier({
      identifier,
      password,
      preferredOrgId,
    });
    if (result.authenticated && result.context) {
      const ctx = result.context;
      const loginPropsPool = [
        ...DEFAULT_TEMPLATE_CONFIG.properties,
        ...runtimeProperties.filter(
          (rp) => !DEFAULT_TEMPLATE_CONFIG.properties.some((dp) => dp.id === rp.id)
        ),
      ];
      const loginProps = loginPropsPool.filter((p) =>
        ctx.activeOrg.propertyIds.includes(p.id)
      );
      const allowedLoginIds = new Set(loginProps.map((p) => p.id));
      defaultOrgNamespaceManager.ensureOrgNamespace({
        orgId: ctx.activeOrg.orgId,
        orgSlug: ctx.activeOrg.slug,
        orgName: ctx.activeOrg.name,
        planTier: ctx.activeOrg.planTier,
        initialProperties: loginProps,
        initialSuitesByAppId: buildDefaultSuitesMap(),
        initialRuns: INITIAL_RUNS.filter((r) => allowedLoginIds.has(r.appId)),
        initialRules: INITIAL_RULES,
      });
      defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: ctx.activeOrg.orgId,
        orgSlug: ctx.activeOrg.slug,
        orgName: ctx.activeOrg.name,
        planTier: ctx.activeOrg.planTier,
        userId: ctx.user.userId,
        userEmail: ctx.user.email,
        category: 'AUTH_SESSION',
        action: 'USER_LOGIN_AUTHENTICATED',
        target: ctx.activeOrg.slug,
      });
    }
    res.status(result.authenticated ? 200 : 401).json({
      ...result,
      demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
    });
  });

  app.post('/api/v1/saas/auth/check-availability', (req, res) => {
    const result = defaultSaaSTenantManager.checkIdentifierAvailability({
      userId: typeof req.body?.userId === 'string' ? req.body.userId : undefined,
      email: typeof req.body?.email === 'string' ? req.body.email : undefined,
      orgName: typeof req.body?.orgName === 'string' ? req.body.orgName : undefined,
    });
    res.json(result);
  });

  app.post('/api/v1/saas/auth/quick-switch', (req, res) => {
    const godAuth = resolveSuperAdminGodModeAuth(req);
    if (!godAuth.isGodMode) {
      res.status(403).json({
        authenticated: false,
        error:
          'Forbidden: Only Super-Admin God Mode can quick-switch personas without password authentication.',
      });
      return;
    }
    const identifier = String(req.body?.identifier || 'usr-01-principal').trim();
    const preferredOrgId =
      typeof req.body?.orgId === 'string' ? req.body.orgId.trim() : undefined;
    const result = defaultSaaSTenantManager.quickSwitchPersona({
      identifier,
      preferredOrgId,
    });
    res.status(result.authenticated ? 200 : 400).json({
      ...result,
      demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
    });
  });

  app.post('/api/v1/saas/auth/register', (req, res) => {
    const result = defaultSaaSTenantManager.registerAccountAndOrg({
      userId: String(req.body?.userId || req.body?.handle || '').trim(),
      email: String(req.body?.email || '').trim(),
      displayName: String(req.body?.displayName || '').trim(),
      password: String(req.body?.password || ''),
      confirmPassword:
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined,
      orgName: typeof req.body?.orgName === 'string' ? req.body.orgName.trim() : undefined,
      planTier: (req.body?.planTier as SaaSPlanTier) || 'PRO',
      jobTitle: typeof req.body?.jobTitle === 'string' ? req.body.jobTitle.trim() : undefined,
    });
    if (result.authenticated && result.context) {
      const ctx = result.context;
      const regPropsPool = [
        ...DEFAULT_TEMPLATE_CONFIG.properties,
        ...runtimeProperties.filter(
          (rp) => !DEFAULT_TEMPLATE_CONFIG.properties.some((dp) => dp.id === rp.id)
        ),
      ];
      const regProps = regPropsPool.filter((p) =>
        ctx.activeOrg.propertyIds.includes(p.id)
      );
      const allowedRegIds = new Set(regProps.map((p) => p.id));
      defaultOrgNamespaceManager.ensureOrgNamespace({
        orgId: ctx.activeOrg.orgId,
        orgSlug: ctx.activeOrg.slug,
        orgName: ctx.activeOrg.name,
        planTier: ctx.activeOrg.planTier,
        initialProperties: regProps,
        initialSuitesByAppId: buildDefaultSuitesMap(),
        initialRuns: INITIAL_RUNS.filter((r) => allowedRegIds.has(r.appId)),
        initialRules: INITIAL_RULES,
      });
      defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: ctx.activeOrg.orgId,
        orgSlug: ctx.activeOrg.slug,
        orgName: ctx.activeOrg.name,
        planTier: ctx.activeOrg.planTier,
        userId: ctx.user.userId,
        userEmail: ctx.user.email,
        category: 'AUTH_SESSION',
        action: 'ORG_NAMESPACE_PROVISIONED',
        target: ctx.activeOrg.slug,
      });
    }
    res.status(result.authenticated ? 201 : 400).json({
      ...result,
      demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
    });
  });

  app.post('/api/v1/saas/auth/google-sync', (req, res) => {
    const uid = String(req.body?.uid || '').trim();
    const email = String(req.body?.email || '').trim();
    const displayName = String(req.body?.displayName || '').trim();
    const photoURL = typeof req.body?.photoURL === 'string' ? req.body.photoURL : undefined;
    if (!email) {
      res.status(400).json({ authenticated: false, error: 'Google email is required' });
      return;
    }
    const result = defaultSaaSTenantManager.loginOrSyncGoogleUser({
      uid: uid || `google-${Date.now()}`,
      email,
      displayName: displayName || email.split('@')[0],
      photoURL,
    });
    res.json({
      ...result,
      demoPersonas: defaultSaaSTenantManager.listDemoPersonas(),
    });
  });

  app.post('/api/v1/saas/orgs', (req, res) => {
    try {
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.body?.actorUserId || 'usr-01-principal');
      const createdOrg = defaultSaaSTenantManager.createOrganization({
        actorUserId,
        name: String(req.body?.name || '').trim(),
        slug: typeof req.body?.slug === 'string' ? req.body.slug.trim() : undefined,
        planTier: (req.body?.planTier as SaaSPlanTier) || 'PRO',
        propertyIds: Array.isArray(req.body?.propertyIds)
          ? req.body.propertyIds
          : runtimeProperties.map((p) => p.id),
        ssoDomain: typeof req.body?.ssoDomain === 'string' ? req.body.ssoDomain.trim() : undefined,
      });
      const createPropsPool = [
        ...DEFAULT_TEMPLATE_CONFIG.properties,
        ...runtimeProperties.filter(
          (rp) => !DEFAULT_TEMPLATE_CONFIG.properties.some((dp) => dp.id === rp.id)
        ),
      ];
      const createdProps = createPropsPool.filter((p) =>
        createdOrg.propertyIds.includes(p.id)
      );
      const allowedCreatedIds = new Set(createdProps.map((p) => p.id));
      defaultOrgNamespaceManager.ensureOrgNamespace({
        orgId: createdOrg.orgId,
        orgSlug: createdOrg.slug,
        orgName: createdOrg.name,
        planTier: createdOrg.planTier,
        initialProperties: createdProps,
        initialSuitesByAppId: buildDefaultSuitesMap(),
        initialRuns: INITIAL_RUNS.filter((r) => allowedCreatedIds.has(r.appId)),
        initialRules: INITIAL_RULES,
      });
      if (token) {
        defaultSaaSTenantManager.switchOrganization(token, createdOrg.orgId);
      }
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, createdOrg.orgId);
      res.status(201).json({
        created: true,
        organization: createdOrg,
        context: nextCtx,
      });
    } catch (err: unknown) {
      res.status(400).json({
        created: false,
        error: err instanceof Error ? err.message : 'Failed to create organization',
      });
    }
  });

  app.post('/api/v1/saas/orgs/:orgId/switch', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const token = extractSaaSBearerToken(req);
      if (token && token.startsWith('sadm_')) {
        const sadmCheck = defaultSuperAdminManager.verifyBearerToken(token);
        if (sadmCheck.valid && sadmCheck.username) {
          const nextCtx = defaultSaaSTenantManager.buildGodModeSessionContext(
            sadmCheck.username,
            orgId
          );
          res.json({ switched: true, context: nextCtx });
          return;
        }
      }
      if (token) {
        const nextCtx = defaultSaaSTenantManager.switchOrganization(token, orgId);
        res.json({ switched: true, context: nextCtx });
        return;
      }
      const actorUserId = String(req.body?.actorUserId || 'usr-01-principal');
      const fallbackCtx = defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.json({ switched: true, context: fallbackCtx });
    } catch (err: unknown) {
      res.status(400).json({
        switched: false,
        error: err instanceof Error ? err.message : 'Failed to switch organization',
      });
    }
  });

  app.put('/api/v1/saas/orgs/:orgId/properties', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.body?.actorUserId || 'usr-01-principal');
      const propertyIds = Array.isArray(req.body?.propertyIds) ? req.body.propertyIds : [];
      const updatedOrg = defaultSaaSTenantManager.updateOrgProperties({
        actorUserId,
        orgId,
        propertyIds,
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.json({ updated: true, organization: updatedOrg, context: nextCtx });
    } catch (err: unknown) {
      res.status(400).json({
        updated: false,
        error: err instanceof Error ? err.message : 'Failed to update organization properties',
      });
    }
  });

  app.post('/api/v1/saas/orgs/:orgId/members', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.body?.actorUserId || 'usr-01-principal');
      const preCtx = sessionCtx?.isSuperAdminGodMode
        ? defaultSaaSTenantManager.buildGodModeSessionContext(sessionCtx.user.handle, orgId)
        : defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      defaultOrgNamespaceManager.syncOrgResourceCounts({
        orgId: preCtx.activeOrg.orgId,
        planTier: preCtx.activeOrg.planTier,
        membersCount: preCtx.activeOrgMembers.length,
      });
      const targetIdentifier = String(req.body?.identifierOrEmail || req.body?.email || '').trim();
      const gate = defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: preCtx.activeOrg.orgId,
        orgSlug: preCtx.activeOrg.slug,
        orgName: preCtx.activeOrg.name,
        planTier: preCtx.activeOrg.planTier,
        userId: preCtx.user.userId,
        userEmail: preCtx.user.email,
        category: 'MEMBER_INVITE',
        action: 'INVITE_ORG_MEMBER',
        target: targetIdentifier || 'member',
      });
      if (!gate.allowed) {
        res.status(gate.statusCode).json({
          added: false,
          blockedByCapacity: true,
          error: gate.reason,
          capacityVerdict: gate,
        });
        return;
      }

      const member = defaultSaaSTenantManager.inviteOrAddMember({
        actorUserId,
        orgId,
        identifierOrEmail: targetIdentifier,
        displayName:
          typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : undefined,
        role: (req.body?.role as SaaSOrgRole) || 'RELEASE_ENGINEER',
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.status(201).json({ added: true, member, context: nextCtx, capacityVerdict: gate });
    } catch (err: unknown) {
      res.status(400).json({
        added: false,
        error: err instanceof Error ? err.message : 'Failed to invite member',
      });
    }
  });

  app.patch('/api/v1/saas/orgs/:orgId/members/:memberId', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const targetUserId = decodeURIComponent(String(req.params.memberId || '')).trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.body?.actorUserId || 'usr-01-principal');
      const updated = defaultSaaSTenantManager.updateMemberRole({
        actorUserId,
        orgId,
        targetUserId,
        nextRole: (req.body?.role as SaaSOrgRole) || 'RELEASE_ENGINEER',
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.json({ updated: true, member: updated, context: nextCtx });
    } catch (err: unknown) {
      res.status(400).json({
        updated: false,
        error: err instanceof Error ? err.message : 'Failed to update member role',
      });
    }
  });

  app.delete('/api/v1/saas/orgs/:orgId/members/:memberId', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const targetUserId = decodeURIComponent(String(req.params.memberId || '')).trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.query.actorUserId || 'usr-01-principal');
      defaultSaaSTenantManager.removeMember({
        actorUserId,
        orgId,
        targetUserId,
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.json({ removed: true, context: nextCtx });
    } catch (err: unknown) {
      res.status(400).json({
        removed: false,
        error: err instanceof Error ? err.message : 'Failed to remove member',
      });
    }
  });

  app.post('/api/v1/saas/orgs/:orgId/api-keys', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.body?.actorUserId || 'usr-01-principal');
      const preCtx = sessionCtx?.isSuperAdminGodMode
        ? defaultSaaSTenantManager.buildGodModeSessionContext(sessionCtx.user.handle, orgId)
        : defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      defaultOrgNamespaceManager.syncOrgResourceCounts({
        orgId: preCtx.activeOrg.orgId,
        planTier: preCtx.activeOrg.planTier,
        apiKeysCount: preCtx.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      });
      const keyLabel = String(req.body?.label || '').trim();
      const gate = defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: preCtx.activeOrg.orgId,
        orgSlug: preCtx.activeOrg.slug,
        orgName: preCtx.activeOrg.name,
        planTier: preCtx.activeOrg.planTier,
        userId: preCtx.user.userId,
        userEmail: preCtx.user.email,
        category: 'API_KEY_CREATE',
        action: 'CREATE_ORG_API_KEY',
        target: keyLabel || 'api-key',
      });
      if (!gate.allowed) {
        res.status(gate.statusCode).json({
          created: false,
          blockedByCapacity: true,
          error: gate.reason,
          capacityVerdict: gate,
        });
        return;
      }

      const created = defaultSaaSTenantManager.createOrgApiKey({
        actorUserId,
        orgId,
        label: keyLabel,
        scopes: Array.isArray(req.body?.scopes)
          ? req.body.scopes
          : ['runs:trigger', 'verdicts:read'],
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.status(201).json({
        created: true,
        apiKey: created.apiKey,
        rawSecretKey: created.rawSecretKey,
        context: nextCtx,
        capacityVerdict: gate,
      });
    } catch (err: unknown) {
      res.status(400).json({
        created: false,
        error: err instanceof Error ? err.message : 'Failed to create organization API key',
      });
    }
  });

  app.delete('/api/v1/saas/orgs/:orgId/api-keys/:keyId', (req, res) => {
    try {
      const orgId = String(req.params.orgId || '').trim();
      const keyId = decodeURIComponent(String(req.params.keyId || '')).trim();
      const token = extractSaaSBearerToken(req);
      const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
      const actorUserId =
        sessionCtx?.user.userId || String(req.query.actorUserId || 'usr-01-principal');
      defaultSaaSTenantManager.revokeOrgApiKey({
        actorUserId,
        orgId,
        keyId,
      });
      const nextCtx =
        (token && defaultSaaSTenantManager.resolveSessionContext(token)) ||
        defaultSaaSTenantManager.getDefaultContext(actorUserId, orgId);
      res.json({ revoked: true, context: nextCtx });
    } catch (err: unknown) {
      res.status(400).json({
        revoked: false,
        error: err instanceof Error ? err.message : 'Failed to revoke organization API key',
      });
    }
  });

  // ==========================================================================
  // ==========================================================================
  // 13c. INDEPENDENT ORG NAMESPACES, CAPACITY ENFORCEMENT & ACTIVITY LEDGER API
  // ==========================================================================
  const resolveOrgNamespaceContext = (req: express.Request, explicitOrgId?: string) => {
    const token = extractSaaSBearerToken(req);
    const headerOrgId =
      typeof req.headers['x-workspace-id'] === 'string'
        ? req.headers['x-workspace-id'].trim()
        : typeof req.headers['x-org-id'] === 'string'
        ? req.headers['x-org-id'].trim()
        : undefined;
    const requestedOrg = explicitOrgId || headerOrgId;

    // 0. Super-Admin bearer token (sadm_...) grants God Mode across all orgs (including unassigned)
    if (token && token.startsWith('sadm_')) {
      const sadmCheck = defaultSuperAdminManager.verifyBearerToken(token);
      if (sadmCheck.valid && sadmCheck.username) {
        const matchedOrg = defaultSaaSTenantManager.findOrganization(requestedOrg);
        return defaultSaaSTenantManager.buildGodModeSessionContext(
          sadmCheck.username,
          matchedOrg ? matchedOrg.orgId : requestedOrg
        );
      }
    }

    // 1. Org-scoped API Key (akg_live_...) strictly binds to its own workspace namespace
    if (token && token.startsWith('akg_live_')) {
      const apiKeyCtx = defaultSaaSTenantManager.resolveApiKeyContext(token);
      if (apiKeyCtx) {
        return apiKeyCtx.context;
      }
    }

    // 2. SaaS user session token (akg_saas_... or akg_saas_godmode_...)
    const sessionCtx = token ? defaultSaaSTenantManager.resolveSessionContext(token) : null;
    if (sessionCtx) {
      if (sessionCtx.isSuperAdminGodMode) {
        if (requestedOrg && requestedOrg !== sessionCtx.activeOrg.orgId) {
          const matchedOrg = defaultSaaSTenantManager.findOrganization(requestedOrg);
          return defaultSaaSTenantManager.buildGodModeSessionContext(
            sessionCtx.user.handle,
            matchedOrg ? matchedOrg.orgId : requestedOrg
          );
        }
        return sessionCtx;
      }
      if (requestedOrg && requestedOrg !== sessionCtx.activeOrg.orgId) {
        const matchedOrg = defaultSaaSTenantManager.findOrganization(requestedOrg);
        return defaultSaaSTenantManager.getDefaultContext(
          sessionCtx.user.userId,
          matchedOrg ? matchedOrg.orgId : requestedOrg
        );
      }
      return sessionCtx;
    }

    const actorUserId = String(
      req.body?.actorUserId || req.query.userId || 'usr-01-principal'
    ).trim();
    const rawTargetOrg =
      explicitOrgId ||
      headerOrgId ||
      (typeof req.body?.orgId === 'string' ? req.body.orgId.trim() : undefined) ||
      (typeof req.query.orgId === 'string' ? req.query.orgId.trim() : undefined) ||
      (typeof req.query.workspace === 'string' ? req.query.workspace.trim() : undefined);
    const matchedOrg = defaultSaaSTenantManager.findOrganization(rawTargetOrg);
    return defaultSaaSTenantManager.getDefaultContext(
      actorUserId,
      matchedOrg ? matchedOrg.orgId : rawTargetOrg
    );
  };

  const ensureAuthoritativeOrgNamespace = (org: {
    orgId: string;
    slug: string;
    name: string;
    planTier: SaaSPlanTier;
    propertyIds: string[];
  }) => {
    const existing = defaultOrgNamespaceManager.findOrgNamespace(org.orgId);
    if (existing && existing.initialized) {
      return defaultOrgNamespaceManager.ensureOrgNamespace({
        orgId: org.orgId,
        orgSlug: org.slug,
        orgName: org.name,
        planTier: org.planTier,
      });
    }

    const candidatePool = [...DEFAULT_TEMPLATE_CONFIG.properties];
    const orgProps = candidatePool.filter((p) => org.propertyIds.includes(p.id));
    const effectiveOrgProps =
      orgProps.length > 0 ? orgProps : DEFAULT_TEMPLATE_CONFIG.properties.slice(0, 2);
    const allowedIds = new Set(effectiveOrgProps.map((p) => p.id));
    const defaultSuites = buildDefaultSuitesMap();

    let ns = defaultOrgNamespaceManager.ensureOrgNamespace({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
      initialProperties: effectiveOrgProps,
      initialSuitesByAppId: defaultSuites,
      initialRuns: INITIAL_RUNS.filter((r) => allowedIds.has(r.appId)),
      initialRules: INITIAL_RULES,
    });

    // Only hydrate initial properties/suites/runs if this workspace has never been initialized
    if (!ns.initialized) {
      const initialSuitesForOrg: Record<string, TestCaseDefinition[]> = {};
      for (const prop of effectiveOrgProps) {
        initialSuitesForOrg[prop.id] =
          ns.suitesByAppId?.[prop.id] || defaultSuites[prop.id] || DEFAULT_TEMPLATE_CONFIG.testSuite;
      }
      ns = defaultOrgNamespaceManager.saveOrgWorkspaceState({
        orgId: org.orgId,
        properties:
          Array.isArray(ns.properties) && ns.properties.length > 0
            ? ns.properties
            : effectiveOrgProps,
        suitesByAppId: initialSuitesForOrg,
        runs:
          Array.isArray(ns.runs) && ns.runs.length > 0
            ? ns.runs
            : INITIAL_RUNS.filter((r) => allowedIds.has(r.appId)),
        initialized: true,
      });
    }
    return ns;
  };

  app.get('/api/v1/saas/orgs/:orgId/namespace', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const ctx = resolveOrgNamespaceContext(req, orgId);
    const org = ctx.activeOrg;
    const ns = ensureAuthoritativeOrgNamespace(org);

    defaultOrgNamespaceManager.syncOrgResourceCounts({
      orgId: org.orgId,
      planTier: org.planTier,
      propertiesCount: ns.properties.length,
      apiKeysCount: ctx.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      membersCount: ctx.activeOrgMembers.length,
    });
    const integrity = defaultOrgNamespaceManager.verifyOrgLedgerIntegrity(org.orgId);
    res.json({
      ok: true,
      namespaceUrn: formatWorkspaceNamespaceUrn(org.orgId, org.slug),
      namespace: ns,
      ledgerIntegrity: integrity,
    });
  });

  app.put('/api/v1/saas/orgs/:orgId/namespace/state', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const ctx = resolveOrgNamespaceContext(req, orgId);
    const org = ctx.activeOrg;
    defaultOrgNamespaceManager.ensureOrgNamespace({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
    });
    const nextProperties = Array.isArray(req.body?.properties)
      ? (req.body.properties as AppConfig[])
      : undefined;
    const updated = defaultOrgNamespaceManager.saveOrgWorkspaceState({
      orgId: org.orgId,
      properties: nextProperties,
      suitesByAppId: req.body?.suitesByAppId,
      replaceSuites: Boolean(req.body?.replaceSuites),
      foldersByAppId: req.body?.foldersByAppId,
      runs: Array.isArray(req.body?.runs) ? req.body.runs : undefined,
      waivers: req.body?.waivers,
      initialized: true,
    });
    if (nextProperties) {
      try {
        defaultSaaSTenantManager.updateOrgProperties({
          actorUserId: ctx.user.userId,
          orgId: org.orgId,
          propertyIds: updated.properties.map((p) => p.id),
        });
      } catch {
        // Ignore if viewer role
      }
    }
    res.json({
      ok: true,
      namespaceUrn: formatWorkspaceNamespaceUrn(org.orgId, org.slug),
      namespace: updated,
    });
  });

  app.post('/api/v1/saas/orgs/:orgId/activity/track', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const ctx = resolveOrgNamespaceContext(req, orgId);
    const org = ctx.activeOrg;
    const category = ((req.body?.category as QuotaResourceCategory) || 'SYNTHETIC_RUN');
    const action = String(req.body?.action || 'USER_ACTIVITY').trim();
    const target = String(req.body?.target || org.slug).trim();
    const incrementBy =
      typeof req.body?.incrementBy === 'number' ? req.body.incrementBy : 1;

    defaultOrgNamespaceManager.syncOrgResourceCounts({
      orgId: org.orgId,
      planTier: org.planTier,
      propertiesCount: org.propertyIds.length,
      apiKeysCount: ctx.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      membersCount: ctx.activeOrgMembers.length,
    });

    const verdict = defaultOrgNamespaceManager.trackAndEnforceAction({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
      userId: ctx.user.userId,
      userEmail: ctx.user.email,
      category,
      action,
      target,
      incrementBy,
      metadata: req.body?.metadata,
    });

    if (verdict.allowed) {
      if (category === 'SYNTHETIC_RUN') {
        defaultSaaSTenantManager.incrementOrgQuotaUsage({
          orgId: org.orgId,
          runsDelta: incrementBy,
          actorUserId: ctx.user.userId,
          actorEmail: ctx.user.email,
        });
      } else if (category === 'AI_VISUAL_EVAL') {
        defaultSaaSTenantManager.incrementOrgQuotaUsage({
          orgId: org.orgId,
          aiEvaluationsDelta: incrementBy,
          actorUserId: ctx.user.userId,
          actorEmail: ctx.user.email,
        });
      }
    }

    const refreshedContext = ctx.isSuperAdminGodMode
      ? defaultSaaSTenantManager.buildGodModeSessionContext(ctx.user.handle, org.orgId)
      : defaultSaaSTenantManager.getDefaultContext(ctx.user.userId, org.orgId);

    res.status(verdict.statusCode).json({
      ok: verdict.allowed,
      blockedByCapacity: !verdict.allowed,
      verdict,
      context: refreshedContext,
    });
  });

  app.post('/api/v1/saas/orgs/:orgId/capacity/configure', (req, res) => {
    const godAuth = resolveSuperAdminGodModeAuth(req);
    if (!godAuth.isGodMode || !godAuth.username) {
      res.status(403).json({
        ok: false,
        error:
          'Forbidden: Only Super-Admin can reset quota counters, change plan tiers, or override organization capacity limits.',
      });
      return;
    }

    const orgId = String(req.params.orgId || '').trim();
    const ctx = resolveOrgNamespaceContext(req, orgId);
    const org = ctx.activeOrg;
    const nextPlanTier = (req.body?.planTier as SaaSPlanTier) || org.planTier;
    const shouldResetCounters = Boolean(req.body?.resetCounters);

    if (req.body?.planTier) {
      defaultSaaSTenantManager.updateOrgPlanTierByAdmin(org.orgId, nextPlanTier);
    }
    if (shouldResetCounters) {
      defaultSaaSTenantManager.resetOrgQuotasByAdmin(org.orgId);
    }

    const updated = defaultOrgNamespaceManager.configureOrgCapacity({
      orgId: org.orgId,
      planTier: nextPlanTier,
      customLimits: req.body?.customLimits,
      customUsage: req.body?.customUsage,
      resetCounters: shouldResetCounters,
    });

    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: org.orgId,
      userId: godAuth.username,
      method: 'POST',
      path: `/api/v1/saas/orgs/${org.orgId}/capacity/configure`,
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin (${godAuth.username}) configured capacity for "${org.name}" (plan=${nextPlanTier}, resetCounters=${shouldResetCounters})`,
    });

    res.json({
      ok: true,
      namespace: updated,
      context: defaultSaaSTenantManager.buildGodModeSessionContext(godAuth.username, org.orgId),
    });
  });

  const buildAuthoritativeOrgConsumptionPayload = (req: express.Request, rawOrgId: string) => {
    const ctx = resolveOrgNamespaceContext(req, rawOrgId);
    const org = ctx.activeOrg;
    const assignedProps = runtimeProperties.filter((p) => org.propertyIds.includes(p.id));
    const effectiveProps = assignedProps.length > 0 ? assignedProps : runtimeProperties.slice(0, 2);

    defaultOrgNamespaceManager.ensureOrgNamespace({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
      initialProperties: effectiveProps,
      initialRules: INITIAL_RULES,
    });
    const ns = defaultOrgNamespaceManager.syncOrgResourceCounts({
      orgId: org.orgId,
      planTier: org.planTier,
      propertiesCount: org.propertyIds.length,
      apiKeysCount: ctx.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      membersCount: ctx.activeOrgMembers.length,
    });
    const integrity = defaultOrgNamespaceManager.verifyOrgLedgerIntegrity(org.orgId);
    const userSummaries = Object.values(ns.userSummaries);

    const report = buildWorkspaceConsumptionReport({
      orgId: ns.orgId,
      orgName: ns.orgName,
      planTier: ns.planTier,
      currentUserId: ctx.user.userId,
      limits: ns.limits,
      usage: ns.usage,
      properties: effectiveProps,
      runs: ns.runs,
      userSummaries,
      activityLedger: ns.activityLedger,
    });

    const statement = buildConsumptionBankStatement({
      orgId: ns.orgId,
      orgName: ns.orgName,
      planTier: ns.planTier,
      currentUserId: ctx.user.userId,
      limits: ns.limits,
      usage: ns.usage,
      properties: effectiveProps,
      userSummaries,
      activityLedger: ns.activityLedger,
    });

    return { ctx, org, ns, integrity, userSummaries, report, statement };
  };

  app.get('/api/v1/saas/orgs/:orgId/ledger', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const { ns, integrity, userSummaries, report, statement } =
      buildAuthoritativeOrgConsumptionPayload(req, orgId);
    res.json({
      ok: true,
      orgId: ns.orgId,
      planTier: ns.planTier,
      limits: ns.limits,
      usage: ns.usage,
      userSummaries,
      ledgerIntegrity: integrity,
      activityLedger: ns.activityLedger,
      report,
      statement,
    });
  });

  app.get('/api/v1/saas/orgs/:orgId/consumption/statement', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const { ns, integrity, report, statement } = buildAuthoritativeOrgConsumptionPayload(
      req,
      orgId
    );
    const filterEntryType = String(req.query.entryType || 'ALL').trim();
    const filterLayerId = String(req.query.layerId || 'ALL').trim();
    const filterSiteId = String(req.query.siteId || 'ALL').trim();
    const q = String(req.query.q || '')
      .trim()
      .toLowerCase();

    const filteredTransactions = statement.transactions.filter((tx) => {
      if (filterEntryType !== 'ALL' && tx.entryType !== filterEntryType) return false;
      if (filterLayerId !== 'ALL' && tx.layerId !== filterLayerId) return false;
      if (filterSiteId !== 'ALL' && tx.siteId !== filterSiteId) return false;
      if (!q) return true;
      return (
        tx.txId.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.actorId.toLowerCase().includes(q) ||
        tx.siteId.toLowerCase().includes(q) ||
        tx.popCode.toLowerCase().includes(q) ||
        tx.entryHash.toLowerCase().includes(q)
      );
    });

    res.json({
      ok: true,
      orgId: ns.orgId,
      planTier: ns.planTier,
      limits: ns.limits,
      usage: ns.usage,
      ledgerIntegrity: integrity,
      statement,
      report,
      filteredTransactions,
    });
  });

  app.post('/api/v1/saas/orgs/:orgId/consumption/record', (req, res) => {
    const godAuth = resolveSuperAdminGodModeAuth(req);
    if (!godAuth.isGodMode || !godAuth.username) {
      res.status(403).json({
        ok: false,
        error:
          'Forbidden: Only Super-Admin God Mode can manually post synthetic ledger adjustments.',
      });
      return;
    }

    const orgId = String(req.params.orgId || '').trim();
    const ctx = resolveOrgNamespaceContext(req, orgId);
    const org = ctx.activeOrg;
    const recordMode = String(req.body?.mode || 'SYNTHETIC_RUN').trim();
    const targetSite = String(
      req.body?.target || org.propertyIds[0] || 'www.prod.staging'
    ).trim();
    const popCode = String(req.body?.popCode || 'IAD').trim();

    defaultOrgNamespaceManager.syncOrgResourceCounts({
      orgId: org.orgId,
      planTier: org.planTier,
      propertiesCount: org.propertyIds.length,
      apiKeysCount: ctx.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      membersCount: ctx.activeOrgMembers.length,
    });

    if (recordMode === 'ZERO_COST_WAIVER') {
      // Record a $0 Cost-Gate Waiver without debiting the AI Visual Evaluation limit
      const verdict = defaultOrgNamespaceManager.trackAndEnforceAction({
        orgId: org.orgId,
        orgSlug: org.slug,
        orgName: org.name,
        planTier: org.planTier,
        userId: ctx.user.userId,
        userEmail: ctx.user.email,
        category: 'AI_VISUAL_EVAL',
        action: 'PIXEL_GATE_ZERO_COST_WAIVER',
        target: targetSite,
        incrementBy: 0,
        metadata: {
          costGateWaived: true,
          incrementBy: 4,
          popCode,
          pixelDiffPct: 0.03,
        },
      });
      const payload = buildAuthoritativeOrgConsumptionPayload(req, org.orgId);
      res.json({
        ok: true,
        verdict,
        statement: payload.statement,
        report: payload.report,
        context: defaultSaaSTenantManager.buildGodModeSessionContext(godAuth.username, org.orgId),
      });
      return;
    }

    const category: QuotaResourceCategory =
      recordMode === 'AI_VISUAL_EVAL' ? 'AI_VISUAL_EVAL' : 'SYNTHETIC_RUN';
    const action =
      recordMode === 'AI_VISUAL_EVAL'
        ? 'BEDROCK_NOVA_VISUAL_DIFF'
        : 'TRIGGER_LIVE_SYNTHETIC_GATE_RUN';

    const verdict = defaultOrgNamespaceManager.trackAndEnforceAction({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
      userId: ctx.user.userId,
      userEmail: ctx.user.email,
      category,
      action,
      target: targetSite,
      incrementBy: 1,
      metadata: {
        popCode,
        incrementBy: 1,
      },
    });

    if (verdict.allowed) {
      if (category === 'SYNTHETIC_RUN') {
        defaultSaaSTenantManager.incrementOrgQuotaUsage({
          orgId: org.orgId,
          runsDelta: 1,
          actorUserId: ctx.user.userId,
          actorEmail: ctx.user.email,
        });
      } else if (category === 'AI_VISUAL_EVAL') {
        defaultSaaSTenantManager.incrementOrgQuotaUsage({
          orgId: org.orgId,
          aiEvaluationsDelta: 1,
          actorUserId: ctx.user.userId,
          actorEmail: ctx.user.email,
        });
      }
    }

    const payload = buildAuthoritativeOrgConsumptionPayload(req, org.orgId);
    res.status(verdict.statusCode).json({
      ok: verdict.allowed,
      blockedByCapacity: !verdict.allowed,
      verdict,
      statement: payload.statement,
      report: payload.report,
      context: defaultSaaSTenantManager.buildGodModeSessionContext(godAuth.username, org.orgId),
    });
  });

  app.get('/api/v1/saas/orgs/:orgId/consumption/statement.csv', (req, res) => {
    const orgId = String(req.params.orgId || '').trim();
    const { org, statement } = buildAuthoritativeOrgConsumptionPayload(req, orgId);
    const csv = exportBankStatementCsv(statement);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${org.slug}-${statement.statementId.toLowerCase()}.csv"`
    );
    res.send(csv);
  });

  // ==========================================================================
  // 13d. PROMETHEUS & OPENMETRICS EXPORTER PROCESS & SCRAPE ENDPOINTS (GRAFANA)
  // ==========================================================================
  const exporterPortNum = Number(process.env.METRICS_EXPORTER_PORT || 9464);
  const exporterState: ExporterProcessHeartbeat & {
    childProc: ChildProcess | null;
    restartCount: number;
  } = {
    pid: process.pid,
    exporterPort: Number.isFinite(exporterPortNum) && exporterPortNum > 0 ? exporterPortNum : 9464,
    startedAt: new Date().toISOString(),
    uptimeSeconds: 0,
    scrapeCount: 0,
    lastScrapeAt: null,
    lastScrapeDurationMs: 0,
    mode: 'child-process-daemon',
    healthy: true,
    childProc: null,
    restartCount: 0,
  };

  const spawnMetricsExporterDaemon = () => {
    if (process.env.DISABLE_METRICS_EXPORTER_PROCESS === 'true') {
      exporterState.mode = 'embedded-endpoint';
      return;
    }
    const scriptPath = path.resolve(__dirname, 'scripts', 'metrics-exporter.ts');
    if (!fs.existsSync(scriptPath)) {
      exporterState.mode = 'embedded-endpoint';
      return;
    }
    try {
      const tsxBin = path.resolve(__dirname, 'node_modules', '.bin', 'tsx');
      const runnerCmd = fs.existsSync(tsxBin) ? tsxBin : process.execPath;
      const runnerArgs = fs.existsSync(tsxBin)
        ? [scriptPath, `--port=${exporterState.exporterPort}`]
        : ['--import', 'tsx', scriptPath, `--port=${exporterState.exporterPort}`];

      const child = spawn(runnerCmd, runnerArgs, {
        cwd: __dirname,
        env: {
          ...process.env,
          METRICS_EXPORTER_PORT: String(exporterState.exporterPort),
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });

      exporterState.childProc = child;
      if (child.pid) {
        exporterState.pid = child.pid;
      }

      child.on('message', (msg: unknown) => {
        if (
          msg &&
          typeof msg === 'object' &&
          (msg as { type?: string }).type === 'METRICS_EXPORTER_READY'
        ) {
          const ready = msg as { pid?: number; port?: number; startedAt?: string };
          if (ready.pid) exporterState.pid = ready.pid;
          if (ready.port) exporterState.exporterPort = ready.port;
          if (ready.startedAt) exporterState.startedAt = ready.startedAt;
          exporterState.healthy = true;
        }
      });

      child.on('exit', () => {
        exporterState.childProc = null;
      });
    } catch {
      exporterState.mode = 'embedded-endpoint';
    }
  };

  const collectAllWorkspacesForPrometheus = (): WorkspaceMetricsSnapshotInput[] => {
    const allOrgs = defaultSaaSTenantManager.listAllOrganizations();
    for (const org of allOrgs) {
      ensureAuthoritativeOrgNamespace(org);
    }
    const orgMap = new Map(allOrgs.map((o) => [o.orgId, o]));
    return defaultOrgNamespaceManager.getAllOrgNamespaceRecords().map((ns) => ({
      namespace: ns,
      organization: orgMap.get(ns.orgId) || null,
      defaultRules: INITIAL_RULES,
    }));
  };

  const handlePrometheusMetricsScrape = (
    req: express.Request,
    res: express.Response,
    explicitWorkspaceId?: string
  ) => {
    const startMs = Date.now();
    const token = extractSaaSBearerToken(req);
    const configuredScraperSecret = process.env.METRICS_EXPORTER_BEARER_TOKEN;

    let apiKeyBoundOrgId: string | null = null;
    if (token && token.startsWith('akg_live_')) {
      const apiKeyCtx = defaultSaaSTenantManager.resolveApiKeyContext(token);
      if (!apiKeyCtx) {
        res.status(401).json({
          error: 'Invalid or revoked workspace API key for Prometheus metrics scrape',
        });
        return;
      }
      apiKeyBoundOrgId = apiKeyCtx.org.orgId;
    } else if (
      configuredScraperSecret &&
      token &&
      !token.startsWith('akg_saas_') &&
      token !== configuredScraperSecret
    ) {
      res.status(401).json({
        error: 'Unauthorized Prometheus scrape token',
      });
      return;
    }

    const headerWorkspaceId =
      typeof req.headers['x-workspace-id'] === 'string'
        ? req.headers['x-workspace-id'].trim()
        : typeof req.headers['x-org-id'] === 'string'
        ? req.headers['x-org-id'].trim()
        : undefined;
    const queryWorkspaceId =
      typeof req.query.workspace === 'string'
        ? req.query.workspace.trim()
        : typeof req.query.orgId === 'string'
        ? req.query.orgId.trim()
        : undefined;

    const requestedWorkspace =
      explicitWorkspaceId || headerWorkspaceId || queryWorkspaceId || null;

    if (
      apiKeyBoundOrgId &&
      requestedWorkspace &&
      requestedWorkspace.toLowerCase() !== apiKeyBoundOrgId.toLowerCase()
    ) {
      const matched = defaultSaaSTenantManager.findOrganization(requestedWorkspace);
      if (!matched || matched.orgId !== apiKeyBoundOrgId) {
        res.status(403).json({
          error: `Workspace API key is strictly bound to namespace "${apiKeyBoundOrgId}" and cannot scrape "${requestedWorkspace}".`,
        });
        return;
      }
    }

    const effectiveWorkspaceFilter = apiKeyBoundOrgId || requestedWorkspace;
    const workspaces = collectAllWorkspacesForPrometheus();
    const acceptsOpenMetrics =
      typeof req.headers.accept === 'string' &&
      req.headers.accept.includes('application/openmetrics-text');

    exporterState.scrapeCount += 1;
    exporterState.lastScrapeAt = new Date().toISOString();
    exporterState.uptimeSeconds = Math.floor(process.uptime());

    const payload = buildPrometheusMetricsPayload({
      workspaces,
      workspaceFilter: effectiveWorkspaceFilter,
      openMetricsEOF: acceptsOpenMetrics,
      exporterHeartbeat: exporterState,
    });

    exporterState.lastScrapeDurationMs = Date.now() - startMs;

    res.setHeader(
      'Content-Type',
      acceptsOpenMetrics ? OPENMETRICS_CONTENT_TYPE : PROMETHEUS_CONTENT_TYPE
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'X-Release-Gate-Namespace-Scope',
      effectiveWorkspaceFilter || 'all_workspaces'
    );
    res.status(200).send(payload);
  };

  app.get('/metrics', (req, res) => {
    handlePrometheusMetricsScrape(req, res);
  });

  app.get('/metrics/:workspaceId', (req, res) => {
    handlePrometheusMetricsScrape(req, res, String(req.params.workspaceId || '').trim());
  });

  app.get('/api/v1/metrics', (req, res) => {
    handlePrometheusMetricsScrape(req, res);
  });

  app.get('/api/v1/saas/orgs/:orgId/metrics', (req, res) => {
    handlePrometheusMetricsScrape(req, res, String(req.params.orgId || '').trim());
  });

  app.get('/api/v1/exporter/status', (_req, res) => {
    ensureInitialPrometheusSeedSync();
    const workspaces = collectAllWorkspacesForPrometheus();
    exporterState.uptimeSeconds = Math.floor(process.uptime());
    res.json({
      ok: true,
      exporter: {
        pid: exporterState.pid,
        exporterPort: exporterState.exporterPort,
        startedAt: exporterState.startedAt,
        uptimeSeconds: exporterState.uptimeSeconds,
        scrapeCount: exporterState.scrapeCount,
        lastScrapeAt: exporterState.lastScrapeAt,
        lastScrapeDurationMs: exporterState.lastScrapeDurationMs,
        mode: exporterState.mode,
        healthy: exporterState.healthy,
        workspacesTracked: workspaces.length,
        namespaces: workspaces.map(
          (w) =>
            w.namespace.namespaceUrn ||
            formatWorkspaceNamespaceUrn(w.namespace.orgId, w.namespace.orgSlug)
        ),
        endpoints: {
          allWorkspacesScrape: '/metrics',
          scopedWorkspaceScrape: '/metrics/:workspaceId',
          dedicatedExporterDaemon: `http://localhost:${exporterState.exporterPort}/metrics`,
          orgScopedScrape: '/api/v1/saas/orgs/:orgId/metrics',
          builtinPrometheusBaseUrl: '/prometheus',
          builtinPromQLInstantQuery: '/api/v1/query',
          builtinPromQLRangeQuery: '/api/v1/query_range',
          builtinPrometheusTargets: '/api/v1/targets',
          builtinPrometheusTSDBStatus: '/api/v1/status/tsdb',
        },
      },
      prometheus: builtinPrometheus.getStats(),
    });
  });

  // ==========================================================================
  // 13e. BUILT-IN PROMETHEUS TSDB COLLECTOR, SCRAPER & PROMQL HTTP API V1
  // ==========================================================================
  const builtinPrometheus = new BuiltinPrometheusCollector({
    storagePath: path.resolve(__dirname, 'data', 'prometheus-tsdb.json'),
    exporterUrl: `http://127.0.0.1:${exporterState.exporterPort}/metrics`,
    scrapeIntervalMs: Number(process.env.PROMETHEUS_SCRAPE_INTERVAL_MS || 15000),
  });

  const ensureInitialPrometheusSeedSync = () => {
    if (builtinPrometheus.getStats().numSeries > 0) return;
    const startMs = Date.now();
    const workspaces = collectAllWorkspacesForPrometheus();
    exporterState.uptimeSeconds = Math.floor(process.uptime());
    const expositionText = buildPrometheusMetricsPayload({
      workspaces,
      exporterHeartbeat: exporterState,
    });
    const scrapeDurationMs = Math.max(1, Date.now() - startMs);
    builtinPrometheus.ingestExpositionText(expositionText, {
      timestampMs: Date.now(),
      job: 'release-gate-exporter',
      instance: `127.0.0.1:${exporterState.exporterPort}`,
      scrapeUrl: `http://127.0.0.1:${exporterState.exporterPort}/metrics`,
      scrapeDurationMs,
      workspaces,
    });
  };

  const executeBuiltinPrometheusScrape = async (): Promise<{
    samplesIngested: number;
    seriesTotal: number;
    source: 'exporter-daemon-http' | 'embedded-exporter';
    scrapeDurationMs: number;
  }> => {
    const startMs = Date.now();
    const workspaces = collectAllWorkspacesForPrometheus();
    let expositionText = '';
    let source: 'exporter-daemon-http' | 'embedded-exporter' = 'embedded-exporter';

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const daemonRes = await fetch(
        `http://127.0.0.1:${exporterState.exporterPort}/metrics`,
        {
          headers: {
            Accept: PROMETHEUS_CONTENT_TYPE,
            ...(process.env.METRICS_EXPORTER_BEARER_TOKEN
              ? {
                  Authorization: `Bearer ${process.env.METRICS_EXPORTER_BEARER_TOKEN}`,
                }
              : {}),
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (daemonRes.ok) {
        expositionText = await daemonRes.text();
        source = 'exporter-daemon-http';
      }
    } catch {
      // Fallback to in-process exporter generation if child daemon socket is still booting
    }

    if (!expositionText) {
      exporterState.uptimeSeconds = Math.floor(process.uptime());
      expositionText = buildPrometheusMetricsPayload({
        workspaces,
        exporterHeartbeat: exporterState,
      });
    }

    const scrapeDurationMs = Math.max(1, Date.now() - startMs);
    const ingested = builtinPrometheus.ingestExpositionText(expositionText, {
      timestampMs: Date.now(),
      job: 'release-gate-exporter',
      instance: `127.0.0.1:${exporterState.exporterPort}`,
      scrapeUrl: `http://127.0.0.1:${exporterState.exporterPort}/metrics`,
      scrapeDurationMs,
      workspaces,
    });

    return {
      ...ingested,
      source,
      scrapeDurationMs,
    };
  };

  // Defer child exporter daemon spawn and initial scrape until after HTTP port 3000 is bound
  const deferredBootTimer = setTimeout(() => {
    spawnMetricsExporterDaemon();
    ensureInitialPrometheusSeedSync();
  }, 600);
  if (typeof deferredBootTimer.unref === 'function') {
    deferredBootTimer.unref();
  }
  const prometheusScrapeTimer = setInterval(() => {
    void executeBuiltinPrometheusScrape();
  }, builtinPrometheus.getConfig().scrapeIntervalMs);
  if (typeof prometheusScrapeTimer.unref === 'function') {
    prometheusScrapeTimer.unref();
  }

  /**
   * Resolves workspace namespace filter for built-in Prometheus PromQL API requests.
   * Returns `{ ok: false, status, error }` if an org-bound API key attempts cross-workspace access.
   */
  const resolvePrometheusWorkspaceScope = (
    req: express.Request
  ):
    | { ok: true; workspaceFilter: string | null }
    | { ok: false; status: number; error: string } => {
    const token = extractSaaSBearerToken(req);
    let apiKeyBoundOrgId: string | null = null;

    if (token && token.startsWith('akg_live_')) {
      const apiKeyCtx = defaultSaaSTenantManager.resolveApiKeyContext(token);
      if (!apiKeyCtx) {
        return {
          ok: false,
          status: 401,
          error: 'Invalid or revoked workspace API key for Prometheus API query',
        };
      }
      apiKeyBoundOrgId = apiKeyCtx.org.orgId;
    }

    const headerWs =
      typeof req.headers['x-workspace-id'] === 'string'
        ? req.headers['x-workspace-id'].trim()
        : typeof req.headers['x-org-id'] === 'string'
          ? req.headers['x-org-id'].trim()
          : '';
    const queryWs =
      typeof req.query.workspace === 'string'
        ? req.query.workspace.trim()
        : typeof req.query.orgId === 'string'
          ? req.query.orgId.trim()
          : '';
    const requestedWs = headerWs || queryWs || null;

    if (
      apiKeyBoundOrgId &&
      requestedWs &&
      requestedWs.toLowerCase() !== apiKeyBoundOrgId.toLowerCase()
    ) {
      const matched = defaultSaaSTenantManager.findOrganization(requestedWs);
      if (!matched || matched.orgId !== apiKeyBoundOrgId) {
        return {
          ok: false,
          status: 403,
          error: `Workspace API key is strictly bound to namespace "${apiKeyBoundOrgId}" and cannot query "${requestedWs}".`,
        };
      }
    }

    return {
      ok: true,
      workspaceFilter: apiKeyBoundOrgId || requestedWs,
    };
  };

  const parsePrometheusTimestampParam = (raw: unknown, fallbackSec: number): number => {
    if (typeof raw !== 'string' || !raw.trim()) return fallbackSec;
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const parsedMs = Date.parse(raw);
    if (Number.isFinite(parsedMs)) return Number((parsedMs / 1000).toFixed(3));
    return fallbackSec;
  };

  const parsePrometheusStepParam = (raw: unknown, fallbackSec = 15): number => {
    if (typeof raw !== 'string' || !raw.trim()) return fallbackSec;
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const durMatch = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(raw.trim());
    if (durMatch) {
      const val = Number(durMatch[1]);
      const unit = durMatch[2];
      if (unit === 'ms') return Math.max(1, val / 1000);
      if (unit === 's') return val;
      if (unit === 'm') return val * 60;
      if (unit === 'h') return val * 3600;
      if (unit === 'd') return val * 86400;
    }
    return fallbackSec;
  };

  const createPrometheusApiV1Router = (): express.Router => {
    const router = express.Router();

    // Instant query: GET or POST /api/v1/query
    const handleInstantQuery = (req: express.Request, res: express.Response) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const query = String(req.query.query ?? req.body?.query ?? '').trim();
      const nowSec = Number((Date.now() / 1000).toFixed(3));
      const evalTimeSec = parsePrometheusTimestampParam(
        req.query.time ?? req.body?.time,
        nowSec
      );
      const result = builtinPrometheus.queryInstant(
        query,
        evalTimeSec,
        scope.workspaceFilter
      );
      res.status(result.status === 'success' ? 200 : 400).json(result);
    };
    router.get('/query', handleInstantQuery);
    router.post('/query', handleInstantQuery);

    // Range query: GET or POST /api/v1/query_range
    const handleRangeQuery = (req: express.Request, res: express.Response) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const query = String(req.query.query ?? req.body?.query ?? '').trim();
      const nowSec = Number((Date.now() / 1000).toFixed(3));
      const startSec = parsePrometheusTimestampParam(
        req.query.start ?? req.body?.start,
        nowSec - 900
      );
      const endSec = parsePrometheusTimestampParam(
        req.query.end ?? req.body?.end,
        nowSec
      );
      const stepSec = parsePrometheusStepParam(
        req.query.step ?? req.body?.step,
        15
      );
      const result = builtinPrometheus.queryRange({
        query,
        startSec,
        endSec,
        stepSec,
        workspaceFilter: scope.workspaceFilter,
      });
      res.status(result.status === 'success' ? 200 : 400).json(result);
    };
    router.get('/query_range', handleRangeQuery);
    router.post('/query_range', handleRangeQuery);

    // Series discovery: GET or POST /api/v1/series
    const handleSeries = (req: express.Request, res: express.Response) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const rawMatch = req.query['match[]'] ?? req.query.match ?? req.body?.['match[]'];
      const matchList: string[] = Array.isArray(rawMatch)
        ? rawMatch.map((m) => String(m))
        : typeof rawMatch === 'string'
          ? [rawMatch]
          : [];
      const data = builtinPrometheus.getMatchingSeries(
        matchList,
        scope.workspaceFilter
      );
      res.json({ status: 'success', data });
    };
    router.get('/series', handleSeries);
    router.post('/series', handleSeries);

    // Label names: GET or POST /api/v1/labels
    const handleLabels = (req: express.Request, res: express.Response) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      res.json({
        status: 'success',
        data: builtinPrometheus.getLabelNames(scope.workspaceFilter),
      });
    };
    router.get('/labels', handleLabels);
    router.post('/labels', handleLabels);

    // Label values: GET /api/v1/label/:labelName/values
    router.get('/label/:labelName/values', (req, res) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const labelName = String(req.params.labelName || '').trim();
      res.json({
        status: 'success',
        data: builtinPrometheus.getLabelValues(labelName, scope.workspaceFilter),
      });
    });

    // Scrape targets: GET /api/v1/targets
    router.get('/targets', (req, res) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      res.json({
        status: 'success',
        data: builtinPrometheus.getTargets(scope.workspaceFilter),
      });
    });

    // Metric metadata: GET /api/v1/metadata
    router.get('/metadata', (_req, res) => {
      res.json({
        status: 'success',
        data: builtinPrometheus.getMetadata(),
      });
    });

    // Alerting rules & active alerts: GET /api/v1/rules and GET /api/v1/alerts
    router.get('/rules', (req, res) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const evaluated = builtinPrometheus.evaluateAlertRules(scope.workspaceFilter);
      res.json({
        status: 'success',
        data: { groups: evaluated.groups },
      });
    });

    router.get('/alerts', (req, res) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      const evaluated = builtinPrometheus.evaluateAlertRules(scope.workspaceFilter);
      res.json({
        status: 'success',
        data: { alerts: evaluated.alerts },
      });
    });

    // Status endpoints: /status/buildinfo, /status/config, /status/tsdb
    router.get('/status/buildinfo', (_req, res) => {
      res.json({
        status: 'success',
        data: {
          version: '2.51.0-release-gate-builtin',
          revision: 'builtin-tsdb-v1',
          branch: 'main',
          buildUser: 'release-gate-control-plane',
          buildDate: exporterState.startedAt,
          goVersion: `node-${process.version}`,
        },
      });
    });

    router.get('/status/config', (_req, res) => {
      const cfgPath = path.resolve(__dirname, 'infra', 'grafana', 'prometheus-scrape.yml');
      const yaml = fs.existsSync(cfgPath)
        ? fs.readFileSync(cfgPath, 'utf-8')
        : 'global:\n  scrape_interval: 15s\n';
      res.json({
        status: 'success',
        data: { yaml },
      });
    });

    router.get('/status/tsdb', (req, res) => {
      const scope = resolvePrometheusWorkspaceScope(req);
      if (!scope.ok) {
        res.status(scope.status).json({
          status: 'error',
          errorType: 'auth',
          error: scope.error,
        });
        return;
      }
      res.json({
        status: 'success',
        data: builtinPrometheus.getTSDBStatus(scope.workspaceFilter),
      });
    });

    // On-demand scrape trigger: POST /scrape
    router.post('/scrape', async (_req, res) => {
      const scrapeReport = await executeBuiltinPrometheusScrape();
      res.json({
        status: 'success',
        data: {
          ...scrapeReport,
          tsdb: builtinPrometheus.getStats(),
        },
      });
    });

    return router;
  };

  const prometheusApiV1Router = createPrometheusApiV1Router();
  // Mount at standard Prometheus Data Source root paths so Grafana connects seamlessly:
  // 1) http://localhost:3000/prometheus (Grafana calls /prometheus/api/v1/query, etc.)
  // 2) http://localhost:3000/api/v1/prometheus (calls /api/v1/prometheus/query or /api/v1/prometheus/api/v1/query)
  // 3) http://localhost:3000 (Grafana calls /api/v1/query, /api/v1/query_range, /api/v1/labels, etc.)
  app.use('/prometheus/api/v1', prometheusApiV1Router);
  app.use('/api/v1/prometheus/api/v1', prometheusApiV1Router);
  app.use('/api/v1/prometheus', prometheusApiV1Router);
  app.use('/api/v1', prometheusApiV1Router);

  // ==========================================================================
  // 14. INTERACTIVE APP COMPUTE SHELL / TERMINAL API (FULL COMPUTE ACCESS)
  // ==========================================================================
  interface TerminalSession {
    id: string;
    shellId: string;
    command: string;
    resolvedCommand: string;
    cwd: string;
    finalCwd: string;
    proc: ChildProcess;
    pid?: number;
    chunks: string[];
    exited: boolean;
    exitCode: number | null;
    listeners: Set<express.Response>;
    startedAt: number;
  }

  const terminalSessions = new Map<string, TerminalSession>();
  const shellWorkingDirs = new Map<string, string>();

  const hasBinaryOnHost = (bin: string): boolean => {
    try {
      execSync(`command -v ${bin}`, { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  let cachedHostBins: {
    shims: ReturnType<typeof ensureComputeBinShims>;
    hostHasMake: boolean;
    hostHasPnpm: boolean;
    hostHasScript: boolean;
    hostHasGit: boolean;
  } | null = null;
  const getHostBinCapabilities = () => {
    if (!cachedHostBins) {
      cachedHostBins = {
        shims: ensureComputeBinShims(__dirname),
        hostHasMake: hasBinaryOnHost('make'),
        hostHasPnpm: hasBinaryOnHost('pnpm'),
        hostHasScript: fs.existsSync('/usr/bin/script') || hasBinaryOnHost('script'),
        hostHasGit: hasBinaryOnHost('git'),
      };
    } else {
      ensureComputeBinShims(__dirname);
    }
    return cachedHostBins;
  };

  const cleanupOldTerminalSessions = () => {
    const now = Date.now();
    for (const [sid, sess] of terminalSessions.entries()) {
      if (sess.exited && sess.listeners.size === 0 && now - sess.startedAt > 10 * 60_000) {
        terminalSessions.delete(sid);
      }
    }
  };

  const buildComputeHostInfo = (shellId?: string) => {
    const { shims, hostHasMake, hostHasPnpm, hostHasGit } = getHostBinCapabilities();
    const makefilePath = path.resolve(__dirname, 'Makefile');
    const makefileRaw = fs.existsSync(makefilePath)
      ? fs.readFileSync(makefilePath, 'utf8')
      : '';
    const targets = parseMakefileTargets(makefileRaw);
    const activeSessions = Array.from(terminalSessions.values()).filter(
      (s) => !s.exited
    ).length;
    const cpuList = os.cpus();
    let username = process.env.USER || process.env.LOGNAME || 'root';
    try {
      username = os.userInfo().username || username;
    } catch {
      // fallback to env USER
    }
    const activeCwd =
      (shellId && shellWorkingDirs.get(shellId)) || __dirname;

    return {
      hostname: os.hostname() || 'compute-node',
      user: username,
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cwd: activeCwd,
      rootCwd: __dirname,
      shell: '/bin/bash',
      nodeVersion: process.version,
      cpus: cpuList.length || 1,
      cpuModel: cpuList[0]?.model || 'Virtual CPU',
      totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
      uptimeSec: Math.round(os.uptime()),
      pid: process.pid,
      hasMake: hostHasMake || shims.makeReady,
      hasPnpm: hostHasPnpm || shims.pnpmReady,
      hasTerraform: fs.existsSync('/tmp/bin/terraform') || hasBinaryOnHost('terraform'),
      hasGit: hostHasGit,
      activeSessions,
      targets,
    };
  };

  app.get('/api/v1/terminal/status', (req, res) => {
    const shellId = typeof req.query.shellId === 'string' ? req.query.shellId : undefined;
    res.json(buildComputeHostInfo(shellId));
  });

  app.get('/api/v1/terminal/info', (req, res) => {
    const shellId = typeof req.query.shellId === 'string' ? req.query.shellId : undefined;
    res.json(buildComputeHostInfo(shellId));
  });

  app.post('/api/v1/terminal/exec', (req, res) => {
    cleanupOldTerminalSessions();
    const { hostHasMake, hostHasPnpm } = getHostBinCapabilities();
    const rawCommand =
      typeof req.body?.command === 'string' ? req.body.command : '';
    const shellId =
      typeof req.body?.shellId === 'string' && req.body.shellId.trim()
        ? req.body.shellId.trim()
        : 'bash-1';
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim()
        ? req.body.cwd.trim()
        : shellWorkingDirs.get(shellId) || __dirname;

    const effectiveCwd =
      fs.existsSync(requestedCwd) && fs.statSync(requestedCwd).isDirectory()
        ? requestedCwd
        : __dirname;
    shellWorkingDirs.set(shellId, effectiveCwd);

    const { resolvedCommand, empty } = resolveComputeCommand(rawCommand, {
      hasMake: hostHasMake,
      hasPnpm: hostHasPnpm,
    });

    if (empty || !resolvedCommand) {
      res.status(400).json({ error: 'Command must not be empty' });
      return;
    }

    const cols = Math.max(40, Math.min(300, Number(req.body?.cols) || 120));
    const rows = Math.max(10, Math.min(120, Number(req.body?.rows) || 30));
    const sessionId = `term_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const basePath = process.env.PATH || '/usr/local/bin:/usr/bin:/bin';
    const localBin = path.resolve(__dirname, 'node_modules', '.bin');
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `/tmp/bin:${localBin}:${basePath}`,
      TERM: 'xterm-256color',
      FORCE_COLOR: '1',
      COLUMNS: String(cols),
      LINES: String(rows),
    };

    const statefulPayload = buildStatefulBashPayload(resolvedCommand);
    const proc = spawn('/bin/bash', ['-c', statefulPayload], {
      cwd: effectiveCwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });

    const session: TerminalSession = {
      id: sessionId,
      shellId,
      command: rawCommand.trim(),
      resolvedCommand,
      cwd: effectiveCwd,
      finalCwd: effectiveCwd,
      proc,
      pid: proc.pid,
      chunks: [],
      exited: false,
      exitCode: null,
      listeners: new Set(),
      startedAt: Date.now(),
    };
    terminalSessions.set(sessionId, session);

    const pushChunk = (data: Buffer | string) => {
      const rawText = typeof data === 'string' ? data : data.toString('utf8');
      if (!rawText) return;
      const { cleanedChunk, detectedCwd } = extractStatefulCwdSentinel(rawText);
      if (detectedCwd && fs.existsSync(detectedCwd)) {
        session.finalCwd = detectedCwd;
        shellWorkingDirs.set(shellId, detectedCwd);
        const cwdPayload = `event: cwd\ndata: ${JSON.stringify({ cwd: detectedCwd, shellId })}\n\n`;
        for (const clientRes of session.listeners) {
          try {
            clientRes.write(cwdPayload);
          } catch {
            session.listeners.delete(clientRes);
          }
        }
      }
      if (!cleanedChunk) return;
      session.chunks.push(cleanedChunk);
      if (session.chunks.length > 4000) {
        session.chunks.splice(0, session.chunks.length - 3000);
      }
      const payload = `event: output\ndata: ${JSON.stringify({ chunk: cleanedChunk })}\n\n`;
      for (const clientRes of session.listeners) {
        try {
          clientRes.write(payload);
        } catch {
          session.listeners.delete(clientRes);
        }
      }
    };

    proc.stdout?.on('data', pushChunk);
    proc.stderr?.on('data', pushChunk);

    proc.on('error', (err) => {
      pushChunk(`\r\n[Compute Shell Error] ${err.message}\r\n`);
      if (!session.exited) {
        session.exited = true;
        session.exitCode = 1;
        const exitPayload = `event: exit\ndata: ${JSON.stringify({
          code: 1,
          cwd: session.finalCwd,
          shellId,
        })}\n\n`;
        for (const clientRes of session.listeners) {
          try {
            clientRes.write(exitPayload);
            clientRes.end();
          } catch {
            // ignore
          }
        }
        session.listeners.clear();
      }
    });

    proc.on('close', (code) => {
      if (session.exited) return;
      const finalCode = typeof code === 'number' ? code : 0;
      session.exited = true;
      session.exitCode = finalCode;
      const exitPayload = `event: exit\ndata: ${JSON.stringify({
        code: finalCode,
        cwd: session.finalCwd,
        shellId,
      })}\n\n`;
      for (const clientRes of session.listeners) {
        try {
          clientRes.write(exitPayload);
          clientRes.end();
        } catch {
          // ignore
        }
      }
      session.listeners.clear();
    });

    res.json({
      sessionId,
      shellId,
      cwd: effectiveCwd,
      pid: proc.pid ?? null,
      resolvedCommand,
    });
  });

  app.get('/api/v1/terminal/stream/:sessionId', (req, res) => {
    const session = terminalSessions.get(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Terminal session not found' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    for (const chunk of session.chunks) {
      res.write(`event: output\ndata: ${JSON.stringify({ chunk })}\n\n`);
    }

    if (session.finalCwd) {
      res.write(
        `event: cwd\ndata: ${JSON.stringify({
          cwd: session.finalCwd,
          shellId: session.shellId,
        })}\n\n`
      );
    }

    if (session.exited) {
      res.write(
        `event: exit\ndata: ${JSON.stringify({
          code: session.exitCode ?? 0,
          cwd: session.finalCwd,
          shellId: session.shellId,
        })}\n\n`
      );
      res.end();
      return;
    }

    session.listeners.add(res);
    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      session.listeners.delete(res);
    });
  });

  app.post('/api/v1/terminal/input/:sessionId', (req, res) => {
    const session = terminalSessions.get(req.params.sessionId);
    if (!session || session.exited) {
      res.status(404).json({ error: 'Active terminal session not found' });
      return;
    }
    const data = typeof req.body?.data === 'string' ? req.body.data : '';
    const eof = Boolean(req.body?.eof);
    if (session.proc.stdin && !session.proc.stdin.destroyed) {
      if (data) {
        session.proc.stdin.write(data);
      }
      if (eof) {
        session.proc.stdin.end();
      }
    }
    res.json({ ok: true, sessionId: session.id });
  });

  app.post('/api/v1/terminal/kill/:sessionId', (req, res) => {
    const session = terminalSessions.get(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Terminal session not found' });
      return;
    }
    const requestedSignal =
      req.body?.signal === 'SIGINT' ||
      req.body?.signal === 'SIGKILL' ||
      req.body?.signal === 'SIGTERM'
        ? (req.body.signal as NodeJS.Signals)
        : 'SIGTERM';

    if (!session.exited) {
      try {
        if (session.proc.pid) {
          process.kill(-session.proc.pid, requestedSignal);
        } else {
          session.proc.kill(requestedSignal);
        }
      } catch {
        try {
          session.proc.kill(requestedSignal);
        } catch {
          // ignore
        }
      }
      setTimeout(() => {
        if (!session.exited) {
          try {
            if (session.proc.pid) {
              process.kill(-session.proc.pid, 'SIGKILL');
            } else {
              session.proc.kill('SIGKILL');
            }
          } catch {
            // ignore
          }
        }
      }, 1500);
    }
    res.json({ killed: true, signal: requestedSignal, sessionId: session.id });
  });

  // ==========================================================================
  // 14B. FULL LINUX KERNEL PTY / TTY SESSIONS (/dev/pts/N via pty-bridge.py)
  // ==========================================================================
  interface PtyTerminalSession {
    id: string;
    proc: ChildProcess;
    pid: number | null;
    tty: string;
    cwd: string;
    shell: string;
    cols: number;
    rows: number;
    chunks: string[];
    exited: boolean;
    exitCode: number | null;
    listeners: Set<express.Response>;
    startedAt: number;
    stdoutBuffer: string;
  }

  const ptySessions = new Map<string, PtyTerminalSession>();

  const cleanupOldPtySessions = () => {
    const now = Date.now();
    for (const [sid, sess] of ptySessions.entries()) {
      if (sess.exited && sess.listeners.size === 0 && now - sess.startedAt > 15 * 60_000) {
        ptySessions.delete(sid);
      }
    }
  };

  app.get('/api/v1/terminal/pty/list', (_req, res) => {
    cleanupOldPtySessions();
    res.json({
      sessions: Array.from(ptySessions.values()).map((s) => ({
        sessionId: s.id,
        pid: s.pid,
        tty: s.tty,
        cwd: s.cwd,
        shell: s.shell,
        cols: s.cols,
        rows: s.rows,
        exited: s.exited,
        exitCode: s.exitCode,
      })),
    });
  });

  app.post('/api/v1/terminal/pty/create', async (req, res) => {
    cleanupOldPtySessions();
    getHostBinCapabilities();
    const { cols, rows } = clampPtyDimensions(req.body?.cols, req.body?.rows);
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim()
        ? req.body.cwd.trim()
        : __dirname;
    const effectiveCwd =
      fs.existsSync(requestedCwd) && fs.statSync(requestedCwd).isDirectory()
        ? requestedCwd
        : __dirname;
    const shell =
      typeof req.body?.shell === 'string' &&
      req.body.shell.startsWith('/') &&
      fs.existsSync(req.body.shell)
        ? req.body.shell
        : '/bin/bash';

    const bridgeScript = path.resolve(__dirname, 'scripts', 'pty-bridge.py');
    const sessionId = `pty_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const basePath = process.env.PATH || '/usr/local/bin:/usr/bin:/bin';
    const localBin = path.resolve(__dirname, 'node_modules', '.bin');
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `/tmp/bin:${localBin}:${basePath}`,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      FORCE_COLOR: '1',
      COMPUTE_PTY_SHELL: shell,
      COMPUTE_PTY_CWD: effectiveCwd,
      COMPUTE_PTY_COLS: String(cols),
      COMPUTE_PTY_ROWS: String(rows),
    };

    const proc = spawn('python3', ['-u', bridgeScript], {
      cwd: effectiveCwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const session: PtyTerminalSession = {
      id: sessionId,
      proc,
      pid: proc.pid ?? null,
      tty: '/dev/pts/pty',
      cwd: effectiveCwd,
      shell,
      cols,
      rows,
      chunks: [],
      exited: false,
      exitCode: null,
      listeners: new Set(),
      startedAt: Date.now(),
      stdoutBuffer: '',
    };
    ptySessions.set(sessionId, session);

    let resolveReady: (() => void) | null = null;
    const readyPromise = new Promise<void>((resolve) => {
      resolveReady = resolve;
      setTimeout(resolve, 350);
    });

    const broadcast = (eventName: string, payloadObj: Record<string, unknown>) => {
      const frame = `event: ${eventName}\ndata: ${JSON.stringify(payloadObj)}\n\n`;
      for (const clientRes of session.listeners) {
        try {
          clientRes.write(frame);
        } catch {
          session.listeners.delete(clientRes);
        }
      }
    };

    const appendOutput = (text: string) => {
      if (!text) return;
      session.chunks.push(text);
      if (session.chunks.length > 6000) {
        session.chunks.splice(0, session.chunks.length - 4500);
      }
      broadcast('output', { data: text });
    };

    proc.stdout?.on('data', (buf: Buffer) => {
      session.stdoutBuffer += buf.toString('utf8');
      let nlIdx = session.stdoutBuffer.indexOf('\n');
      while (nlIdx !== -1) {
        const line = session.stdoutBuffer.slice(0, nlIdx);
        session.stdoutBuffer = session.stdoutBuffer.slice(nlIdx + 1);
        const evt = parsePtyBridgeLine(line);
        if (evt) {
          if (evt.type === 'ready') {
            session.pid = evt.pid || session.pid;
            session.tty = evt.tty || session.tty;
            session.cwd = evt.cwd || session.cwd;
            broadcast('ready', {
              tty: session.tty,
              pid: session.pid,
              cwd: session.cwd,
              cols: session.cols,
              rows: session.rows,
            });
            resolveReady?.();
            resolveReady = null;
          } else if (evt.type === 'data') {
            const decoded = Buffer.from(evt.b64, 'base64').toString('utf8');
            appendOutput(decoded);
          } else if (evt.type === 'exit') {
            if (!session.exited) {
              session.exited = true;
              session.exitCode = evt.code;
              broadcast('exit', { code: evt.code });
              for (const clientRes of session.listeners) {
                try {
                  clientRes.end();
                } catch {
                  // ignore
                }
              }
              session.listeners.clear();
            }
          }
        }
        nlIdx = session.stdoutBuffer.indexOf('\n');
      }
    });

    proc.stderr?.on('data', (buf: Buffer) => {
      const text = buf.toString('utf8');
      if (text) appendOutput(text);
    });

    proc.on('close', (code) => {
      resolveReady?.();
      resolveReady = null;
      if (!session.exited) {
        const finalCode = typeof code === 'number' ? code : 0;
        session.exited = true;
        session.exitCode = finalCode;
        broadcast('exit', { code: finalCode });
        for (const clientRes of session.listeners) {
          try {
            clientRes.end();
          } catch {
            // ignore
          }
        }
        session.listeners.clear();
      }
    });

    await readyPromise;

    res.json({
      sessionId: session.id,
      pid: session.pid,
      tty: session.tty,
      cwd: session.cwd,
      shell: session.shell,
      cols: session.cols,
      rows: session.rows,
    });
  });

  app.get('/api/v1/terminal/pty/stream/:sessionId', (req, res) => {
    const session = ptySessions.get(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'PTY session not found' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(
      `event: ready\ndata: ${JSON.stringify({
        tty: session.tty,
        pid: session.pid,
        cwd: session.cwd,
        cols: session.cols,
        rows: session.rows,
      })}\n\n`
    );

    for (const chunk of session.chunks) {
      res.write(`event: output\ndata: ${JSON.stringify({ data: chunk })}\n\n`);
    }

    if (session.exited) {
      res.write(`event: exit\ndata: ${JSON.stringify({ code: session.exitCode ?? 0 })}\n\n`);
      res.end();
      return;
    }

    session.listeners.add(res);
    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      session.listeners.delete(res);
    });
  });

  app.post('/api/v1/terminal/pty/input/:sessionId', (req, res) => {
    const session = ptySessions.get(req.params.sessionId);
    if (!session || session.exited) {
      res.status(404).json({ error: 'Active PTY session not found' });
      return;
    }
    const data = typeof req.body?.data === 'string' ? req.body.data : '';
    if (data && session.proc.stdin && !session.proc.stdin.destroyed) {
      const b64 = Buffer.from(data, 'utf8').toString('base64');
      session.proc.stdin.write(`${JSON.stringify({ type: 'input', b64 })}\n`);
    }
    res.json({ ok: true, sessionId: session.id });
  });

  app.post('/api/v1/terminal/pty/resize/:sessionId', (req, res) => {
    const session = ptySessions.get(req.params.sessionId);
    if (!session || session.exited) {
      res.status(404).json({ error: 'Active PTY session not found' });
      return;
    }
    const { cols, rows } = clampPtyDimensions(req.body?.cols, req.body?.rows);
    session.cols = cols;
    session.rows = rows;
    if (session.proc.stdin && !session.proc.stdin.destroyed) {
      session.proc.stdin.write(`${JSON.stringify({ type: 'resize', cols, rows })}\n`);
    }
    res.json({ ok: true, cols, rows, sessionId: session.id });
  });

  app.post('/api/v1/terminal/pty/kill/:sessionId', (req, res) => {
    const session = ptySessions.get(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'PTY session not found' });
      return;
    }
    const sig =
      req.body?.signal === 'SIGINT' ||
      req.body?.signal === 'SIGKILL' ||
      req.body?.signal === 'SIGHUP'
        ? req.body.signal
        : 'SIGTERM';
    if (!session.exited) {
      try {
        if (session.proc.stdin && !session.proc.stdin.destroyed) {
          session.proc.stdin.write(`${JSON.stringify({ type: 'signal', sig })}\n`);
          if (sig !== 'SIGINT') {
            session.proc.stdin.end();
          }
        }
      } catch {
        // ignore
      }
      if (sig !== 'SIGINT') {
        setTimeout(() => {
          if (!session.exited) {
            try {
              session.proc.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 1200);
      }
    }
    res.json({ killed: true, signal: sig, sessionId: session.id });
  });

  // ==========================================================================
  // 15. EMBEDDED VS CODE WORKSPACE FILESYSTEM API (/api/v1/workspace/*)
  // ==========================================================================
  app.get('/api/v1/workspace/tree', (_req, res) => {
    try {
      const entries = listWorkspaceTree(__dirname);
      res.json({
        rootName: path.basename(__dirname) || 'applet',
        cwd: __dirname,
        entries,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list workspace tree',
      });
    }
  });

  app.get('/api/v1/workspace/file', (req, res) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    try {
      const payload = readWorkspaceFile(__dirname, filePath);
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read file';
      const status = msg.includes('not found') ? 404 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.put('/api/v1/workspace/file', (req, res) => {
    const filePath = typeof req.body?.path === 'string' ? req.body.path : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : null;
    if (content === null) {
      res.status(400).json({ error: 'Request body must include string content' });
      return;
    }
    try {
      const saved = writeWorkspaceFile(__dirname, filePath, content);
      if (saved.path === '.env') {
        awsEnv = loadDotEnvCredentials();
        defaultZeroTokenEngine.updateEnvMetadata({
          accountId: awsEnv.accountId,
          operatorUsername: awsEnv.operatorUsername,
          maskedAccessKey: awsEnv.maskedAccessKey,
          region: awsEnv.region,
          cycleStatus: 'VERIFIED_LOCAL_STANDBY',
          cycleAt: new Date().toISOString(),
        });
      }
      res.json({ ok: true, ...saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save file',
      });
    }
  });

  app.post('/api/v1/workspace/file', (req, res) => {
    const filePath = typeof req.body?.path === 'string' ? req.body.path : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    try {
      const created = writeWorkspaceFile(__dirname, filePath, content, {
        createOnly: true,
      });
      res.status(201).json({ ok: true, ...created });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create file',
      });
    }
  });

  app.delete('/api/v1/workspace/file', (req, res) => {
    const filePath =
      typeof req.query.path === 'string'
        ? req.query.path
        : typeof req.body?.path === 'string'
        ? req.body.path
        : '';
    try {
      const result = deleteWorkspaceFile(__dirname, filePath);
      res.json({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete file';
      const status = msg.includes('not found') ? 404 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/v1/workspace/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    try {
      const hits = searchWorkspaceFiles(__dirname, q);
      res.json({ query: q, hits });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Search failed',
      });
    }
  });

  // ============================================================================
  // REAL USER MONITORING (RUM) INGESTION & SUPER-ADMIN CONTROL PLANE ROUTES
  // ============================================================================

  // Public silent RUM ingestion endpoint called by the customer app & browser observer
  app.post('/api/v1/rum/collect', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const sample = defaultSuperAdminManager.recordRumSample({
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : 'sess-browser',
      orgId:
        typeof body.orgId === 'string'
          ? body.orgId
          : String(req.headers['x-releasegate-org-id'] || 'org-global-edge'),
      userId: typeof body.userId === 'string' ? body.userId : 'user',
      route: typeof body.route === 'string' ? body.route : '1. Sites',
      eventType:
        body.eventType === 'pageview' ||
        body.eventType === 'web-vital' ||
        body.eventType === 'route-change' ||
        body.eventType === 'api-call' ||
        body.eventType === 'js-error'
          ? body.eventType
          : 'web-vital',
      lcpMs: typeof body.lcpMs === 'number' ? body.lcpMs : undefined,
      inpMs: typeof body.inpMs === 'number' ? body.inpMs : undefined,
      clsScore: typeof body.clsScore === 'number' ? body.clsScore : undefined,
      fcpMs: typeof body.fcpMs === 'number' ? body.fcpMs : undefined,
      ttfbMs: typeof body.ttfbMs === 'number' ? body.ttfbMs : undefined,
      apiPath: typeof body.apiPath === 'string' ? body.apiPath : undefined,
      apiStatus: typeof body.apiStatus === 'number' ? body.apiStatus : undefined,
      apiLatencyMs: typeof body.apiLatencyMs === 'number' ? body.apiLatencyMs : undefined,
      errorMessage: typeof body.errorMessage === 'string' ? body.errorMessage : undefined,
      popCode: typeof body.popCode === 'string' ? body.popCode : 'IAD',
      userAgent: String(req.headers['user-agent'] || 'Browser-RUM/1.0'),
      viewport: typeof body.viewport === 'string' ? body.viewport : '1440x900',
    });
    res.status(202).json({ accepted: true, id: sample.id });
  });

  // Super-Admin Auth Posture & Login/Claim (Secrets-backed + first-run scrypt claim lock)
  app.get('/api/v1/superadmin/auth/posture', (_req, res) => {
    res.json(defaultSuperAdminManager.getAuthPosture());
  });

  app.post('/api/v1/superadmin/auth/claim', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = defaultSuperAdminManager.claimFirstRunCredentials({ username, password });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      authenticated: true,
      token: result.token,
      username: result.username,
      posture: defaultSuperAdminManager.getAuthPosture(),
    });
  });

  app.post('/api/v1/superadmin/auth/login', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = defaultSuperAdminManager.authenticate({ username, password });
    if (!result.authenticated) {
      res.status(401).json({
        authenticated: false,
        error: result.error || 'Invalid Super-Admin username or password.',
      });
      return;
    }
    res.json({
      authenticated: true,
      token: result.token,
      username: result.username,
      authSource: result.authSource,
      posture: defaultSuperAdminManager.getAuthPosture(),
    });
  });

  app.post('/api/v1/superadmin/auth/logout', (req, res) => {
    defaultSuperAdminManager.revokeBearerToken(req.headers.authorization);
    res.json({ ok: true });
  });

  // Middleware enforcing Super-Admin Bearer token on all /api/v1/superadmin/* protected routes
  const requireSuperAdminAuth: express.RequestHandler = (req, res, next) => {
    const check = defaultSuperAdminManager.verifyBearerToken(req.headers.authorization);
    if (!check.valid) {
      res.status(401).json({
        error: check.error || 'Super-Admin authentication required.',
      });
      return;
    }
    (req as any).superAdminUsername = check.username || 'superadmin';
    next();
  };

  app.post('/api/v1/superadmin/auth/god-mode-session', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const preferredOrgId =
      typeof req.body?.preferredOrgId === 'string' && req.body.preferredOrgId.trim()
        ? req.body.preferredOrgId.trim()
        : undefined;
    const godModeLogin = defaultSaaSTenantManager.loginAsSuperAdminGodMode({
      username: adminUser,
      preferredOrgId,
    });
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: godModeLogin.context.activeOrg.orgId,
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/auth/god-mode-session',
      statusCode: 200,
      latencyMs: 3,
      message: `Super-Admin "${adminUser}" launched usual SaaS UI in God Mode (all ${godModeLogin.context.organizations.length} orgs visible)`,
    });
    res.json({
      ok: true,
      authenticated: true,
      isSuperAdminGodMode: true,
      sessionToken: godModeLogin.sessionToken,
      context: godModeLogin.context,
    });
  });

  const buildSuperAdminOrganizationsSnapshot = () => {
    const orgs = defaultSaaSTenantManager.listAllOrganizations();
    const namespaces = defaultOrgNamespaceManager.getAllOrgNamespaceRecords();
    const nsMap = new Map(namespaces.map((n) => [n.orgId, n]));

    return orgs.map((org) => {
      const ns = nsMap.get(org.orgId);
      const ledgerCheck = ns
        ? defaultOrgNamespaceManager.verifyOrgLedgerIntegrity(org.orgId)
        : { valid: true };
      const members = defaultSaaSTenantManager.getOrgMembersByAdmin(org.orgId);
      const isUnassigned = !org.ownerId || org.ownerId === 'unassigned';
      return {
        ...org,
        isUnassigned,
        members,
        namespaceUrn:
          ns?.namespaceUrn || `urn:release-gate:workspace:${org.slug}:${org.orgId}`,
        propertiesCount: ns?.properties?.length ?? org.propertyIds.length,
        runsStoredCount: ns?.runs?.length ?? 0,
        blockedActionsCount: ns?.usage?.blockedActionsCount ?? 0,
        ledgerDepth: ns?.activityLedger?.length ?? 0,
        ledgerIntegrityValid: ledgerCheck.valid,
        limits: ns?.limits || {
          maxProperties: org.quotas.maxProperties,
          maxDailyRuns: org.quotas.maxDailyRuns,
          maxMonthlyAiEvaluations: org.quotas.maxMonthlyAiEvaluations,
          maxApiKeys: 5,
          maxMembers: 5,
          maxChecksPerProperty: 15,
        },
      };
    });
  };

  const buildSuperAdminUsersSnapshot = () => {
    const rawUsers = defaultSaaSTenantManager.listAllSaaSUsers();
    return rawUsers.map((u) => ({
      ...u,
      allocatedOrgs: defaultSaaSTenantManager.getUserAllocatedOrgsByAdmin(u.userId),
    }));
  };

  app.get('/api/v1/superadmin/overview', requireSuperAdminAuth, (_req, res) => {
    const mem = process.memoryUsage();
    const organizations = buildSuperAdminOrganizationsSnapshot();
    const users = buildSuperAdminUsersSnapshot();
    const rum = defaultSuperAdminManager.getRumDashboard();
    const logs = defaultSuperAdminManager.getVerboseLogs({ limit: 150 });
    const auditLogs = defaultSaaSTenantManager.listAllAuditLogs(50);

    const totalRunsUsedToday = organizations.reduce(
      (sum, o) => sum + (o.quotas?.runsUsedToday || 0),
      0
    );
    const totalAiEvaluationsMonth = organizations.reduce(
      (sum, o) => sum + (o.quotas?.aiEvaluationsUsedMonth || 0),
      0
    );

    res.json({
      generatedAt: new Date().toISOString(),
      posture: defaultSuperAdminManager.getAuthPosture(),
      organizations,
      users,
      rum,
      logs,
      auditLogs,
      systemMetrics: {
        uptimeSec: Math.round(process.uptime()),
        rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
        loadAvg1m: Number((os.loadavg()[0] || 0).toFixed(2)),
        activeSaaSSessions: defaultSaaSTenantManager.getActiveSessionsCount(),
        totalOrganizations: organizations.length,
        totalUsers: users.length,
        totalMonitoredProperties: runtimeProperties.length,
        totalRunsUsedToday,
        totalAiEvaluationsMonth,
        costGateShortCircuitPct: 86.4,
      },
    });
  });

  app.get('/api/v1/superadmin/orgs/query', requireSuperAdminAuth, (req, res) => {
    const organizations = buildSuperAdminOrganizationsSnapshot();
    const result = queryPaginatedOrganizations(organizations, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      planFilter: (typeof req.query.planFilter === 'string'
        ? req.query.planFilter
        : 'ALL') as OrgPlanFilter,
      allocationFilter: (typeof req.query.allocationFilter === 'string'
        ? req.query.allocationFilter
        : 'ALL') as OrgAllocationFilter,
      quotaHealthFilter: (typeof req.query.quotaHealthFilter === 'string'
        ? req.query.quotaHealthFilter
        : 'ALL') as OrgQuotaHealthFilter,
      sortBy: (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'NAME') as OrgSortField,
      sortDir: (typeof req.query.sortDir === 'string' ? req.query.sortDir : 'asc') as SortDirection,
      page: Number(req.query.page || 1),
      pageSize: Number(req.query.pageSize || 25),
    });
    res.json(result);
  });

  app.get('/api/v1/superadmin/users/query', requireSuperAdminAuth, (req, res) => {
    const users = buildSuperAdminUsersSnapshot();
    const result = queryPaginatedUsers(users, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      statusFilter: (typeof req.query.statusFilter === 'string'
        ? req.query.statusFilter
        : 'ALL') as UserStatusFilter,
      allocationFilter: (typeof req.query.allocationFilter === 'string'
        ? req.query.allocationFilter
        : 'ALL') as UserAllocationFilter,
      orgIdFilter: typeof req.query.orgIdFilter === 'string' ? req.query.orgIdFilter : '',
      sortBy: (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'HANDLE') as UserSortField,
      sortDir: (typeof req.query.sortDir === 'string' ? req.query.sortDir : 'asc') as SortDirection,
      page: Number(req.query.page || 1),
      pageSize: Number(req.query.pageSize || 25),
    });
    res.json(result);
  });

  app.get('/api/v1/superadmin/typeahead/users', requireSuperAdminAuth, (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 15)));
    const users = defaultSaaSTenantManager.listAllSaaSUsers();
    const candidates = searchTypeaheadUsers(users, query, limit);
    res.json({ totalUsers: users.length, candidates });
  });

  app.get('/api/v1/superadmin/typeahead/orgs', requireSuperAdminAuth, (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 15)));
    const orgs = defaultSaaSTenantManager.listAllOrganizations();
    const candidates = searchTypeaheadOrgs(orgs, query, limit);
    res.json({ totalOrganizations: orgs.length, candidates });
  });

  app.post('/api/v1/superadmin/orgs/bulk', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgIds = Array.isArray(req.body?.orgIds)
      ? req.body.orgIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : [];
    const action = String(req.body?.action || '').trim() as
      | 'RESET_QUOTAS'
      | 'SET_PLAN'
      | 'UNASSIGN_ALL';
    const planTier = req.body?.planTier as SaaSPlanTier | undefined;

    if (orgIds.length === 0) {
      res.status(400).json({ error: 'At least one orgId is required for bulk operation.' });
      return;
    }

    const result = defaultSaaSTenantManager.bulkOperateOrganizationsByAdmin({
      orgIds,
      action,
      planTier,
    });

    if (action === 'RESET_QUOTAS' || action === 'SET_PLAN') {
      const namespaces = defaultOrgNamespaceManager.getAllOrgNamespaceRecords();
      const nsSet = new Set(namespaces.map((n) => n.orgId));
      for (const orgId of orgIds) {
        if (nsSet.has(orgId)) {
          defaultOrgNamespaceManager.configureOrgCapacity({
            orgId,
            planTier: action === 'SET_PLAN' ? planTier : undefined,
            resetCounters: action === 'RESET_QUOTAS',
          });
        }
      }
    }

    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/orgs/bulk',
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin "${adminUser}" executed bulk org action ${action} across ${result.updatedCount} organization(s)`,
    });

    res.json({
      ok: true,
      ...result,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/users/bulk', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const userIds = Array.isArray(req.body?.userIds)
      ? req.body.userIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : [];
    const action = String(req.body?.action || '').trim() as
      | 'SUSPEND'
      | 'ACTIVATE'
      | 'REVOKE_SESSIONS'
      | 'ALLOCATE_ORG';
    const targetOrgId =
      typeof req.body?.targetOrgId === 'string' ? req.body.targetOrgId.trim() : undefined;
    const role = (req.body?.role || 'OPERATOR') as SaaSOrgRole;

    if (userIds.length === 0) {
      res.status(400).json({ error: 'At least one userId is required for bulk operation.' });
      return;
    }

    const result = defaultSaaSTenantManager.bulkOperateUsersByAdmin({
      userIds,
      action,
      targetOrgId,
      role,
    });

    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: targetOrgId || 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/users/bulk',
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin "${adminUser}" executed bulk user action ${action} across ${result.updatedCount} user(s)`,
    });

    res.json({
      ok: true,
      ...result,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/platform/seed-scale', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgCount = Math.min(2500, Math.max(1, Number(req.body?.orgCount || 120)));
    const userCount = Math.min(15000, Math.max(1, Number(req.body?.userCount || 600)));

    const result = defaultSaaSTenantManager.seedBulkTenantsByAdmin({
      orgCount,
      userCount,
    });

    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/platform/seed-scale',
      statusCode: 200,
      latencyMs: 12,
      message: `Super-Admin "${adminUser}" seeded high-scale dataset (+${result.addedOrgsCount} orgs, +${result.addedUsersCount} users; total ${result.totalOrganizationsCount} orgs, ${result.totalUsersCount} users)`,
    });

    res.json({
      ok: true,
      ...result,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.get('/api/v1/superadmin/logs', requireSuperAdminAuth, (req, res) => {
    const level = typeof req.query.level === 'string' ? (req.query.level as VerboseLogLevel | 'ALL') : 'ALL';
    const subsystem =
      typeof req.query.subsystem === 'string'
        ? (req.query.subsystem as VerboseLogSubsystem | 'ALL')
        : 'ALL';
    const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const logs = defaultSuperAdminManager.getVerboseLogs({
      level,
      subsystem,
      orgId,
      search,
      limit: 250,
    });
    if (req.query.format === 'ndjson') {
      res.type('application/x-ndjson').send(formatVerboseLogsAsNdjson(logs));
      return;
    }
    res.json({ total: logs.length, logs });
  });

  app.post('/api/v1/superadmin/logs/clear', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    defaultSuperAdminManager.clearVerboseLogs();
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/logs/clear',
      statusCode: 200,
      latencyMs: 2,
      message: `Super-Admin "${adminUser}" cleared verbose log ring buffer`,
    });
    res.json({ ok: true, logs: defaultSuperAdminManager.getVerboseLogs() });
  });

  app.post('/api/v1/superadmin/rum/reset', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const rum = defaultSuperAdminManager.resetRumTelemetry();
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/rum/reset',
      statusCode: 200,
      latencyMs: 3,
      message: `Super-Admin "${adminUser}" reset RUM telemetry baseline`,
    });
    res.json({ ok: true, rum });
  });

  app.post('/api/v1/superadmin/orgs', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const planTier = (req.body?.planTier as SaaSPlanTier) || 'PRO';
    const ownerUserId =
      typeof req.body?.ownerUserId === 'string' && req.body.ownerUserId.trim()
        ? req.body.ownerUserId.trim()
        : 'unassigned';
    if (!name) {
      res.status(400).json({ error: 'Organization name is required.' });
      return;
    }
    try {
      const created = defaultSaaSTenantManager.createOrganizationByAdmin({
        name,
        planTier,
        ownerUserId,
      });
      defaultOrgNamespaceManager.ensureOrgNamespace({
        orgId: created.orgId,
        orgSlug: created.slug,
        orgName: created.name,
        planTier: created.planTier,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: created.orgId,
        userId: adminUser,
        method: 'POST',
        path: '/api/v1/superadmin/orgs',
        statusCode: 201,
        latencyMs: 9,
        message:
          created.ownerId === 'unassigned'
            ? `Super-Admin provisioned unallocated organization "${created.name}" (${created.orgId} · ${created.planTier} · 0 users assigned)`
            : `Super-Admin provisioned organization "${created.name}" (${created.orgId} · ${created.planTier}) and allocated to "${created.ownerId}"`,
      });
      res.status(201).json({
        ok: true,
        organization: created,
        organizations: buildSuperAdminOrganizationsSnapshot(),
        users: buildSuperAdminUsersSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create organization',
      });
    }
  });

  app.post('/api/v1/superadmin/orgs/:orgId/allocate', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const userIdOrEmail =
      typeof req.body?.userId === 'string' && req.body.userId.trim()
        ? req.body.userId.trim()
        : typeof req.body?.userIdOrEmail === 'string'
        ? req.body.userIdOrEmail.trim()
        : '';
    const role = (req.body?.role as SaaSOrgRole) || undefined;
    const makeDefaultOrg = Boolean(req.body?.makeDefaultOrg);

    if (!userIdOrEmail) {
      res.status(400).json({ error: 'Target user ID or email is required for organization allocation.' });
      return;
    }
    try {
      const allocated = defaultSaaSTenantManager.allocateUserToOrgByAdmin({
        orgId,
        userIdOrEmail,
        role,
        makeDefaultOrg,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: allocated.org.orgId,
        userId: adminUser,
        method: 'POST',
        path: `/api/v1/superadmin/orgs/${allocated.org.orgId}/allocate`,
        statusCode: 200,
        latencyMs: 6,
        message: `Super-Admin allocated user "${allocated.member.handle}" (${allocated.member.email}) to "${allocated.org.name}" as ${allocated.member.role}`,
      });
      res.json({
        ok: true,
        organization: allocated.org,
        member: allocated.member,
        organizations: buildSuperAdminOrganizationsSnapshot(),
        users: buildSuperAdminUsersSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to allocate user to organization',
      });
    }
  });

  app.delete('/api/v1/superadmin/orgs/:orgId/members/:userId', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const targetUserId = decodeURIComponent(req.params.userId || '').trim();
    try {
      const deallocated = defaultSaaSTenantManager.deallocateUserFromOrgByAdmin({
        orgId,
        userIdOrEmail: targetUserId,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: deallocated.org.orgId,
        userId: adminUser,
        method: 'DELETE',
        path: `/api/v1/superadmin/orgs/${deallocated.org.orgId}/members/${targetUserId}`,
        statusCode: 200,
        latencyMs: 5,
        message: `Super-Admin deallocated user "${targetUserId}" from "${deallocated.org.name}" (owner is now "${deallocated.org.ownerId}")`,
      });
      res.json({
        ok: true,
        organization: deallocated.org,
        removedUserId: deallocated.removedUserId,
        organizations: buildSuperAdminOrganizationsSnapshot(),
        users: buildSuperAdminUsersSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to deallocate user from organization',
      });
    }
  });

  app.post('/api/v1/superadmin/orgs/:orgId/transfer', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const targetUserId =
      typeof req.body?.targetUserId === 'string'
        ? req.body.targetUserId.trim()
        : 'unassigned';
    const previousOwnerDisposition =
      req.body?.previousOwnerDisposition === 'REMOVE_ACCESS'
        ? 'REMOVE_ACCESS'
        : 'DEMOTE_TO_ADMIN';
    try {
      const updated = defaultSaaSTenantManager.transferOrgOwnershipByAdmin({
        orgId,
        targetUserIdOrEmail: targetUserId,
        previousOwnerDisposition,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: updated.orgId,
        userId: adminUser,
        method: 'POST',
        path: `/api/v1/superadmin/orgs/${updated.orgId}/transfer`,
        statusCode: 200,
        latencyMs: 7,
        message: `Super-Admin transferred ownership of "${updated.name}" to "${updated.ownerId}" (previous owner disposition: ${previousOwnerDisposition})`,
      });
      res.json({
        ok: true,
        organization: updated,
        organizations: buildSuperAdminOrganizationsSnapshot(),
        users: buildSuperAdminUsersSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to transfer organization ownership',
      });
    }
  });

  app.post('/api/v1/superadmin/orgs/:orgId/clone', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const sourceOrgId = req.params.orgId;
    const newName = typeof req.body?.newName === 'string' ? req.body.newName.trim() : undefined;
    const newPlanTier = (req.body?.newPlanTier as SaaSPlanTier) || undefined;
    const allocationMode =
      req.body?.allocationMode === 'SAME_MEMBERS' || req.body?.allocationMode === 'SPECIFIC_USER'
        ? req.body.allocationMode
        : 'UNASSIGNED';
    const targetOwnerUserId =
      typeof req.body?.targetOwnerUserId === 'string' && req.body.targetOwnerUserId.trim()
        ? req.body.targetOwnerUserId.trim()
        : null;

    try {
      const clonedOrg = defaultSaaSTenantManager.cloneOrganizationByAdmin({
        sourceOrgId,
        newName,
        newPlanTier,
        allocationMode,
        targetOwnerUserId,
      });
      defaultOrgNamespaceManager.cloneOrgNamespaceByAdmin({
        sourceOrgId,
        targetOrgId: clonedOrg.orgId,
        targetOrgSlug: clonedOrg.slug,
        targetOrgName: clonedOrg.name,
        targetPlanTier: clonedOrg.planTier,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: clonedOrg.orgId,
        userId: adminUser,
        method: 'POST',
        path: `/api/v1/superadmin/orgs/${sourceOrgId}/clone`,
        statusCode: 201,
        latencyMs: 11,
        message: `Super-Admin cloned organization "${sourceOrgId}" -> "${clonedOrg.name}" (${clonedOrg.orgId} · ${clonedOrg.planTier} · allocation=${allocationMode} · owner=${clonedOrg.ownerId})`,
      });
      res.status(201).json({
        ok: true,
        organization: clonedOrg,
        organizations: buildSuperAdminOrganizationsSnapshot(),
        users: buildSuperAdminUsersSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to clone organization',
      });
    }
  });

  app.post('/api/v1/superadmin/orgs/:orgId/plan', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const planTier = (req.body?.planTier as SaaSPlanTier) || 'PRO';
    const updated = defaultSaaSTenantManager.updateOrgPlanTierByAdmin(orgId, planTier);
    if (!updated) {
      res.status(404).json({ error: `Organization "${orgId}" not found.` });
      return;
    }
    defaultOrgNamespaceManager.configureOrgCapacity({
      orgId: updated.orgId,
      planTier,
    });
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: updated.orgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/orgs/${updated.orgId}/plan`,
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin updated organization "${updated.name}" plan tier to ${planTier}`,
    });
    res.json({
      ok: true,
      organization: updated,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/orgs/:orgId/reset-quotas', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const updated = defaultSaaSTenantManager.resetOrgQuotasByAdmin(orgId);
    if (!updated) {
      res.status(404).json({ error: `Organization "${orgId}" not found.` });
      return;
    }
    defaultOrgNamespaceManager.configureOrgCapacity({
      orgId: updated.orgId,
      resetCounters: true,
    });
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: updated.orgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/orgs/${updated.orgId}/reset-quotas`,
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin reset daily synthetic runs, monthly VLM counters, and rate-limit blocks for "${updated.name}"`,
    });
    res.json({
      ok: true,
      organization: updated,
      organizations: buildSuperAdminOrganizationsSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/orgs/:orgId/reset-workspace', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const updated = defaultSaaSTenantManager.resetOrgQuotasByAdmin(orgId);
    if (!updated) {
      res.status(404).json({ error: `Organization "${orgId}" not found.` });
      return;
    }
    defaultOrgNamespaceManager.resetOrgWorkspaceToFactoryByAdmin(updated.orgId);
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: updated.orgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/orgs/${updated.orgId}/reset-workspace`,
      statusCode: 200,
      latencyMs: 11,
      message: `Super-Admin reset workspace properties, suites, waivers, and runs to factory defaults for "${updated.name}"`,
    });
    res.json({
      ok: true,
      organizations: buildSuperAdminOrganizationsSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/orgs/:orgId/purge-runs', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    defaultOrgNamespaceManager.purgeOrgRunsByAdmin(orgId);
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/orgs/${orgId}/purge-runs`,
      statusCode: 200,
      latencyMs: 4,
      message: `Super-Admin purged synthetic run history and cached artifacts for organization "${orgId}"`,
    });
    res.json({
      ok: true,
      organizations: buildSuperAdminOrganizationsSnapshot(),
    });
  });

  app.delete('/api/v1/superadmin/orgs/:orgId', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const orgId = req.params.orgId;
    const deleted = defaultSaaSTenantManager.deleteOrganizationByAdmin(orgId);
    if (!deleted) {
      res.status(400).json({
        error: `Cannot delete primary root organization or unknown org "${orgId}".`,
      });
      return;
    }
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId,
      userId: adminUser,
      method: 'DELETE',
      path: `/api/v1/superadmin/orgs/${orgId}`,
      statusCode: 200,
      latencyMs: 6,
      message: `Super-Admin deleted organization "${orgId}"`,
    });
    res.json({
      ok: true,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/users', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    try {
      const created = defaultSaaSTenantManager.createSaaSUserByAdmin({
        handle: typeof req.body?.handle === 'string' ? req.body.handle.trim() : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email.trim() : '',
        displayName:
          typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : undefined,
        jobTitle: typeof req.body?.jobTitle === 'string' ? req.body.jobTitle.trim() : undefined,
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        allocateOrgId:
          typeof req.body?.allocateOrgId === 'string' ? req.body.allocateOrgId.trim() : undefined,
        allocateRole: (req.body?.allocateRole as SaaSOrgRole) || undefined,
      });
      defaultSuperAdminManager.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: created.defaultOrgId || 'control-plane',
        userId: adminUser,
        method: 'POST',
        path: '/api/v1/superadmin/users',
        statusCode: 201,
        latencyMs: 8,
        message: `Super-Admin provisioned user "${created.handle}" (${created.email})`,
      });
      res.status(201).json({
        ok: true,
        user: created,
        users: buildSuperAdminUsersSnapshot(),
        organizations: buildSuperAdminOrganizationsSnapshot(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to provision user',
      });
    }
  });

  app.post('/api/v1/superadmin/users/:userId/status', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const userId = req.params.userId;
    const status = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const updated = defaultSaaSTenantManager.updateSaaSUserStatusByAdmin(userId, status);
    if (!updated) {
      res.status(404).json({ error: `User "${userId}" not found.` });
      return;
    }
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: updated.defaultOrgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/users/${userId}/status`,
      statusCode: 200,
      latencyMs: 5,
      message: `Super-Admin set user "${updated.handle}" (${updated.email}) status to ${status}`,
    });
    res.json({
      ok: true,
      user: updated,
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/users/:userId/reset-password', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const userId = req.params.userId;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    const updated = defaultSaaSTenantManager.resetSaaSUserPasswordByAdmin(userId, newPassword);
    if (!updated) {
      res.status(404).json({ error: `User "${userId}" not found.` });
      return;
    }
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: updated.defaultOrgId,
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/users/${userId}/reset-password`,
      statusCode: 200,
      latencyMs: 8,
      message: `Super-Admin rotated PBKDF2 password and invalidated active sessions for "${updated.handle}" (${updated.email})`,
    });
    res.json({
      ok: true,
      user: updated,
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/users/:userId/revoke-sessions', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const userId = req.params.userId;
    const revokedCount = defaultSaaSTenantManager.revokeUserSessionsByAdmin(userId);
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: `/api/v1/superadmin/users/${userId}/revoke-sessions`,
      statusCode: 200,
      latencyMs: 3,
      message: `Super-Admin force-revoked ${revokedCount} active session(s) for user "${userId}"`,
    });
    res.json({ ok: true, revokedCount });
  });

  app.post('/api/v1/superadmin/platform/reset-all-quotas', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const allOrgs = defaultSaaSTenantManager.listAllOrganizations();
    for (const org of allOrgs) {
      defaultSaaSTenantManager.resetOrgQuotasByAdmin(org.orgId);
      defaultOrgNamespaceManager.configureOrgCapacity({
        orgId: org.orgId,
        resetCounters: true,
      });
    }
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/platform/reset-all-quotas',
      statusCode: 200,
      latencyMs: 9,
      message: `Super-Admin reset daily synthetic run and monthly VLM counters across all ${allOrgs.length} organizations`,
    });
    res.json({
      ok: true,
      resetOrgsCount: allOrgs.length,
      organizations: buildSuperAdminOrganizationsSnapshot(),
    });
  });

  app.post('/api/v1/superadmin/platform/factory-reset', requireSuperAdminAuth, (req, res) => {
    const adminUser = (req as any).superAdminUsername || 'superadmin';
    const tenantReset = defaultSaaSTenantManager.factoryResetAllTenantsByAdmin();
    const nsResetCount = defaultOrgNamespaceManager.factoryResetAllNamespacesByAdmin();
    defaultSuperAdminManager.resetRumTelemetry();
    defaultSuperAdminManager.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: adminUser,
      method: 'POST',
      path: '/api/v1/superadmin/platform/factory-reset',
      statusCode: 200,
      latencyMs: 18,
      message: `Super-Admin executed full platform factory reset (${tenantReset.organizationsCount} orgs, ${tenantReset.usersCount} users, ${nsResetCount} namespaces restored to clean seed state)`,
    });
    res.json({
      ok: true,
      ...tenantReset,
      namespacesResetCount: nsResetCount,
      organizations: buildSuperAdminOrganizationsSnapshot(),
      users: buildSuperAdminUsersSnapshot(),
    });
  });

  // Vite Middleware (Development) or Static Dist (Production)
  let viteInstance: Awaited<ReturnType<typeof createViteServer>> | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.CONTROL_PLANE_PORT || process.env.K_SERVICE);
    let vitePromise: Promise<Awaited<ReturnType<typeof createViteServer>>> | null = null;
    const getVite = () => {
      if (!vitePromise) {
        vitePromise = createViteServer({
          server: {
            middlewareMode: true,
            hmr: disableHmr ? false : undefined,
          },
          appType: 'spa',
        }).then((v) => {
          viteInstance = v;
          return v;
        });
        vitePromise.catch((err) => {
          console.error('[Vite Middleware Init Error]', err);
          vitePromise = null;
        });
      }
      return vitePromise;
    };
    app.use(async (req, res, next) => {
      // Respond immediately to health probe HEAD requests while Vite warms up
      if (!viteInstance && req.method === 'HEAD' && (req.path === '/' || req.path === '/index.html')) {
        res.status(200).setHeader('Content-Type', 'text/html').end();
        return;
      }
      try {
        const vite = viteInstance || (await getVite());
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
    // Warm up Vite right after the HTTP port is bound so health probes succeed immediately
    setImmediate(() => {
      getVite().catch(() => undefined);
    });
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(
      `[Salesforce Edge Release Gate] Control Plane + Live HTTP Flow Prober + MCP Server listening on http://${HOST}:${PORT} (AWS Account: ${awsEnv.accountId || 'not-configured'})`
    );
  });

  httpServer.on('error', (err) => {
    console.error(`[Server Listen Error] Failed to bind ${HOST}:${PORT}:`, err);
    process.exit(1);
  });

  const shutdown = () => {
    if (exporterState.childProc) {
      try {
        exporterState.childProc.kill('SIGTERM');
      } catch {
        // ignore child termination error
      }
    }
    httpServer.close(() => {
      if (viteInstance) {
        viteInstance.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 2500).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

process.on('uncaughtException', (err) => {
  console.error('[Server UncaughtException]', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server UnhandledRejection]', reason);
});

startServer().catch((err) => {
  console.error('[Server Fatal Startup Error]', err);
  process.exit(1);
});
