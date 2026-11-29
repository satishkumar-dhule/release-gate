import { InspectorDimensionTab, WorkbenchViewMode } from './workbenchModel';

export type SlideCategory = 'all' | 'journey' | 'architecture' | 'features';

export type SlideSimulatorType =
  | 'edge-pop-router'
  | 'journey-timeline'
  | 'hostmap-normalizer'
  | 'cost-gate-sandbox'
  | 'single-run-stream'
  | 'mcp-rpc-console';

export interface SlideInteractiveCta {
  label: string;
  targetView: WorkbenchViewMode;
  compareMode?: 'compare' | 'single';
  inspectorTab?: InspectorDimensionTab;
  setupTab?: 'suite' | 'envs' | 'policies';
  description: string;
}

export interface SlideDiagramStep {
  stepNumber: string;
  title: string;
  subtitle: string;
  technicalDetail: string;
  metricOrBadge: string;
}

export interface SlideHighlightCard {
  kicker: string;
  title: string;
  body: string;
  codeOrFormula?: string;
}

export interface SlideQuantMetric {
  value: string;
  label: string;
  context: string;
}

export interface VideoChapterMarker {
  timestampSec: number;
  endSec: number;
  timeLabel: string;
  title: string;
  detail: string;
  narrationText: string;
}

export interface AppWalkthroughVideo {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  durationLabel: string;
  totalDurationSec: number;
  src: string;
  captionVttSrc: string;
  relatedSlideId: string;
  chapters: VideoChapterMarker[];
  primaryCta: SlideInteractiveCta;
}

export interface AboutSlideDefinition {
  id: string;
  number: string;
  category: Exclude<SlideCategory, 'all'>;
  categoryLabel: string;
  title: string;
  subtitle: string;
  executiveSummary: string;
  keyTakeaway: string;
  diagramTitle: string;
  simulatorType: SlideSimulatorType;
  videoId: string;
  metrics: SlideQuantMetric[];
  diagramSteps: SlideDiagramStep[];
  highlights: SlideHighlightCard[];
  primaryCta: SlideInteractiveCta;
  secondaryCta?: SlideInteractiveCta;
}

export const APP_WALKTHROUGH_VIDEOS: AppWalkthroughVideo[] = [
  {
    id: 'video-fleet-canary-pop',
    number: '01',
    title: 'Run Checks from Any Global Location',
    subtitle: 'Pick a global PoP location, run a synthetic check, and watch live progress.',
    durationLabel: '0:12',
    totalDurationSec: 12,
    src: '/assets/videos/walkthrough-1-fleet-canary-pop.webm',
    captionVttSrc: '/assets/videos/walkthrough-1-fleet-canary-pop.vtt',
    relatedSlideId: 'slide-overview',
    chapters: [
      {
        timestampSec: 0,
        endSec: 4,
        timeLabel: 'Step 1',
        title: 'Pick a Global Location (PoP)',
        detail: 'Choose Tokyo, Frankfurt, Ashburn, or London to test from that exact edge server.',
        narrationText:
          'Step 1: Choose any global edge location—like Tokyo, Frankfurt, or Ashburn—to test your website from that exact region.',
      },
      {
        timestampSec: 4,
        endSec: 8,
        timeLabel: 'Step 2',
        title: 'Run the Check & Watch Live Progress',
        detail: 'See exactly which server is being tested and watch each check finish in real time.',
        narrationText:
          'Step 2: Click Run and watch each synthetic check execute live in real time, showing the exact server IP and progress.',
      },
      {
        timestampSec: 8,
        endSec: 12,
        timeLabel: 'Step 3',
        title: 'Get a Clear GO or NO-GO Answer',
        detail: 'Instantly see if the site is ready to release or if something drifted.',
        narrationText:
          'Step 3: Get an instant GO, REVIEW, or NO-GO release decision backed by headers, cookies, and screenshots.',
      },
    ],
    primaryCta: {
      label: 'Open 1. Sites',
      targetView: 'synthetics',
      description: 'View all sites and trigger a test run',
    },
  },
  {
    id: 'video-compare-visual-gate',
    number: '02',
    title: 'Compare Two Environments & Accept Diffs',
    subtitle: 'Compare Staging vs Production side-by-side and approve expected changes in one click.',
    durationLabel: '0:12',
    totalDurationSec: 12,
    src: '/assets/videos/walkthrough-2-compare-visual-gate.webm',
    captionVttSrc: '/assets/videos/walkthrough-2-compare-visual-gate.vtt',
    relatedSlideId: 'slide-3dim-gate-engine',
    chapters: [
      {
        timestampSec: 0,
        endSec: 4,
        timeLabel: 'Step 1',
        title: 'Compare Env A vs Env B Side-by-Side',
        detail: 'Checks HTTP headers, cookies, and page screenshots between any two environments.',
        narrationText:
          'Step 1: Compare any Candidate environment against Production across headers, cookies, and visual screenshots.',
      },
      {
        timestampSec: 4,
        endSec: 8,
        timeLabel: 'Step 2',
        title: 'Click Any Visual Diff Box to Accept It',
        detail: 'Identical pages skip AI at $0 cost. When layout changes, click Accept to approve it.',
        narrationText:
          'Step 2: Identical pages pass locally at zero AI cost. When a visual change is expected, click Accept in one click.',
      },
      {
        timestampSec: 8,
        endSec: 12,
        timeLabel: 'Step 3',
        title: 'Use Wipe Slider or Heatmap to Inspect',
        detail: 'Drag the 50/50 wipe slider across the page to spot even tiny layout shifts.',
        narrationText:
          'Step 3: Use the interactive Wipe Slider or Pixel Heatmap to visually verify layout changes before release.',
      },
    ],
    primaryCta: {
      label: 'Open 2. Compare',
      targetView: 'workbench',
      compareMode: 'compare',
      inspectorTab: 'image',
      description: 'Compare two environments side-by-side',
    },
  },
  {
    id: 'video-single-run-and-mcp',
    number: '03',
    title: 'Single Run View & CI/CD Automation',
    subtitle: 'Inspect a single test run in full detail or automate everything via API and MCP.',
    durationLabel: '0:12',
    totalDurationSec: 12,
    src: '/assets/videos/walkthrough-3-single-run-and-mcp.webm',
    captionVttSrc: '/assets/videos/walkthrough-3-single-run-and-mcp.vtt',
    relatedSlideId: 'slide-automation-mcp-iac',
    chapters: [
      {
        timestampSec: 0,
        endSec: 4,
        timeLabel: 'Step 1',
        title: 'Switch to Dedicated Single Run View',
        detail: 'See all captured headers, cookies, and the full-size screenshot for one environment.',
        narrationText:
          'Step 1: Switch to Single Run mode at any time to inspect all headers, cookies, and the full-width screenshot for one environment.',
      },
      {
        timestampSec: 4,
        endSec: 8,
        timeLabel: 'Step 2',
        title: 'Check Redirect Timing & Copy curl Command',
        detail: 'View every redirect hop and copy a ready-to-run curl command with zero secrets leaked.',
        narrationText:
          'Step 2: Inspect every redirect hop and copy a zero-secret curl command to reproduce the exact check in your terminal.',
      },
      {
        timestampSec: 8,
        endSec: 12,
        timeLabel: 'Step 3',
        title: 'Automate from CI/CD or AI Agents (MCP)',
        detail: 'Trigger gates automatically from GitHub Actions, REST API, or AI agents.',
        narrationText:
          'Step 3: Automate release checks headlessly using the built-in REST API, Terraform stack, or Model Context Protocol tools.',
      },
    ],
    primaryCta: {
      label: 'Open 4. Automate',
      targetView: 'studio',
      description: 'Test the live API and MCP automation tools',
    },
  },
];

export const ABOUT_SLIDES: AboutSlideDefinition[] = [
  {
    id: 'slide-overview',
    number: '01',
    category: 'journey',
    categoryLabel: 'What It Does',
    title: 'Verify Website Releases Before Real Users See Bugs',
    subtitle:
      'Automatically tests your environments from global edge locations and tells you if a release is safe to ship (GO or NO-GO).',
    executiveSummary:
      'Before pushing a web release live, this tool probes your Staging and Production environments from global Edge locations, checks HTTP headers, cookies, and page screenshots, and flags any unexpected changes.',
    keyTakeaway:
      'No more manual curl scripts or guessing if a CDN change broke the site—get an automatic GO or NO-GO answer in seconds.',
    diagramTitle: 'How It Works in 3 Simple Steps',
    simulatorType: 'edge-pop-router',
    videoId: 'video-fleet-canary-pop',
    metrics: [
      {
        value: 'Multi-CDN',
        label: 'Works on Any Edge',
        context: 'Akamai, CloudFront, Fastly, Cloudflare & Origin',
      },
      {
        value: '9 Global PoPs',
        label: 'Test from Any Region',
        context: 'Tokyo, Frankfurt, London, Ashburn, Singapore & more',
      },
      {
        value: 'GO / NO-GO',
        label: 'Instant Verdict',
        context: 'Checks headers, cookies, redirects, and visual UI',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'Pick Site & Location',
        subtitle: 'Choose what and where to test',
        technicalDetail: 'Select any monitored web property and pick a global Edge PoP location.',
        metricOrBadge: 'Step 1',
      },
      {
        stepNumber: '2',
        title: 'Run Live Check',
        subtitle: 'Captures headers, cookies & UI',
        technicalDetail: 'Probes HTTP redirects, response headers, cookies, and a 1280×760 screenshot.',
        metricOrBadge: 'Step 2',
      },
      {
        stepNumber: '3',
        title: 'Review or Accept Diffs',
        subtitle: 'Approve expected changes',
        technicalDetail: 'Accept expected differences in one click to turn the release verdict to GO.',
        metricOrBadge: 'Step 3',
      },
      {
        stepNumber: '4',
        title: 'Ship with Confidence',
        subtitle: 'Export release summary',
        technicalDetail: 'Copy a clean Markdown summary or zero-secret curl command for your ticket.',
        metricOrBadge: 'Step 4',
      },
    ],
    highlights: [
      {
        kicker: '1 · Pick Location',
        title: 'Test from Any Global Edge Location',
        body: 'Select a specific PoP (like Tokyo, Frankfurt, or Ashburn) to see exactly how your site responds from that region.',
      },
      {
        kicker: '2 · Watch Live',
        title: 'See Every Check Running in Real Time',
        body: 'A live progress bar shows which check is running, which edge IP is being hit, and how many checks have passed.',
      },
      {
        kicker: '3 · Instant Decision',
        title: 'Clear GO, REVIEW, or NO-GO Verdict',
        body: 'Immediately see if your release matches production or if headers, cookies, or page layouts drifted.',
      },
    ],
    primaryCta: {
      label: 'Go to 1. Sites →',
      targetView: 'synthetics',
      description: 'View monitored sites and run a live check',
    },
    secondaryCta: {
      label: 'Go to 2. Compare →',
      targetView: 'workbench',
      compareMode: 'compare',
      description: 'Compare two environments side-by-side',
    },
  },
  {
    id: 'slide-user-journeys',
    number: '02',
    category: 'journey',
    categoryLabel: 'How You Use It',
    title: 'Three Everyday Workflows',
    subtitle:
      'The left sidebar is numbered 1 to 5 so you always know where to go next.',
    executiveSummary:
      'Use 1. Sites to run canaries across your properties, 2. Compare to inspect a Single Run or compare two environments side-by-side, and 3. Configure to add new tests or environments.',
    keyTakeaway:
      'Switch between "Single Run" (inspect one environment) and "Compare" (diff two environments) with a single click in the top bar.',
    diagramTitle: 'Three Core Workflows',
    simulatorType: 'journey-timeline',
    videoId: 'video-fleet-canary-pop',
    metrics: [
      {
        value: '1. Sites',
        label: 'Run & Monitor Canaries',
        context: 'Trigger runs from any PoP and see overall status',
      },
      {
        value: '2. Compare',
        label: 'Single Run or 2-Env Diff',
        context: 'Inspect headers, cookies, screenshots, and HTTP flow',
      },
      {
        value: '3. Configure',
        label: 'Add Tests & Environments',
        context: '1-click environment templates and waiver rules',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'Run a Single Canary',
        subtitle: 'In 1. Sites',
        technicalDetail: 'Pick a PoP location, click Retest or Canary, and watch live progress.',
        metricOrBadge: 'Workflow A',
      },
      {
        stepNumber: '2',
        title: 'Inspect Single Run',
        subtitle: 'In 2. Compare → Single Run',
        technicalDetail: 'View 100% of captured headers, cookies, redirect timings, and full screenshot.',
        metricOrBadge: 'Workflow B',
      },
      {
        stepNumber: '3',
        title: 'Compare Two Envs',
        subtitle: 'In 2. Compare → Compare',
        technicalDetail: 'Diff Staging vs Production side-by-side and accept expected changes.',
        metricOrBadge: 'Workflow C',
      },
      {
        stepNumber: '4',
        title: 'Add Environments',
        subtitle: 'In 3. Configure',
        technicalDetail: 'Use 1-click templates to add CDN Staging, CloudFront, or UAT environments.',
        metricOrBadge: 'Setup',
      },
    ],
    highlights: [
      {
        kicker: '1 · Single Run View',
        title: 'Inspect One Environment on Its Own',
        body: 'Click "Single Run" on any site to view all captured HTTP headers, cookies, redirect hops, and the full page screenshot without diff noise.',
      },
      {
        kicker: '2 · Compare View',
        title: 'Compare Any Two Environments Side-by-Side',
        body: 'Pick Env A and Env B in the top bar to see only what changed between Staging and Production.',
      },
      {
        kicker: '3 · 1-Click Accept',
        title: 'Approve Expected Differences Easily',
        body: 'When a header, cookie, or visual banner change is intentional, click Accept to mark it safe and update the verdict to GO.',
      },
    ],
    primaryCta: {
      label: 'Open Single Run View →',
      targetView: 'workbench',
      compareMode: 'single',
      inspectorTab: 'headers',
      description: 'Inspect a single environment run in detail',
    },
    secondaryCta: {
      label: 'Open 2-Env Compare →',
      targetView: 'workbench',
      compareMode: 'compare',
      inspectorTab: 'image',
      description: 'Compare Env A vs Env B side-by-side',
    },
  },
  {
    id: 'slide-routing-architecture',
    number: '03',
    category: 'architecture',
    categoryLabel: 'Edge & PoP Routing',
    title: 'How Edge PoP Routing & Redirect Normalization Work',
    subtitle:
      'Test staging edge servers before DNS cutover and compare different URLs without false redirect alerts.',
    executiveSummary:
      'Each environment stores its own URL, Edge IP override, and custom headers. When you pick a global PoP, the runner pins that region’s Edge IP and automatically normalizes staging hostnames in redirect headers.',
    keyTakeaway:
      'Even if Staging uses a different URL (like uat.example.com), hostMap normalization rewrites redirect headers so comparisons stay accurate.',
    diagramTitle: 'How Requests Are Routed & Normalized',
    simulatorType: 'hostmap-normalizer',
    videoId: 'video-fleet-canary-pop',
    metrics: [
      {
        value: 'Edge IP Pinning',
        label: 'Test Before Cutover',
        context: 'Routes canonical URLs directly to staging edge IPs',
      },
      {
        value: 'hostMap Rewrite',
        label: 'No False Redirect Diffs',
        context: 'Normalizes UAT/Staging hostnames inside 301/302 redirects',
      },
      {
        value: 'Zero Secrets',
        label: 'Safe curl Commands',
        context: 'Auto-redacts Auth tokens and cookies in copied commands',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'Pin Edge IP or Header',
        subtitle: 'Target staging edge',
        technicalDetail: 'Pins the PoP Edge IP (--resolve) or injects CDN staging headers.',
        metricOrBadge: 'Routing',
      },
      {
        stepNumber: '2',
        title: 'Capture HTTP & DOM',
        subtitle: 'Record full response',
        technicalDetail: 'Captures redirect hops, timings, headers, cookies, and viewport screenshot.',
        metricOrBadge: 'Capture',
      },
      {
        stepNumber: '3',
        title: 'Normalize Hostnames',
        subtitle: 'Apply hostMap rules',
        technicalDetail: 'Rewrites staging hostnames in Location headers to match production.',
        metricOrBadge: 'Normalize',
      },
      {
        stepNumber: '4',
        title: 'Generate Safe curl',
        subtitle: 'Strip credentials',
        technicalDetail: 'Creates a copy-ready curl --resolve command with all secrets removed.',
        metricOrBadge: 'Reproduce',
      },
    ],
    highlights: [
      {
        kicker: '1 · Same URL, Different Edge IP',
        title: 'CDN Staging vs Production Edge',
        body: 'Sends the exact same production URL to your CDN Staging Edge IP versus Production Edge IP to verify CDN config changes safely.',
      },
      {
        kicker: '2 · Header-Based Routing',
        title: 'CloudFront & Canary Header Support',
        body: 'Injects headers like aws-cf-cd-staging so cloud distributions route candidate traffic without changing the URL.',
      },
      {
        kicker: '3 · Separate UAT URLs',
        title: 'Automatic Redirect Hostname Normalization',
        body: 'Normalizes Location redirect headers between separate UAT and Production domains so expected domain differences never cause false alarms.',
      },
    ],
    primaryCta: {
      label: 'Configure Environments →',
      targetView: 'config',
      setupTab: 'envs',
      description: 'View or add environment routing profiles',
    },
    secondaryCta: {
      label: 'View HTTP Redirect Flow →',
      targetView: 'workbench',
      compareMode: 'compare',
      inspectorTab: 'flow',
      description: 'Inspect redirect waterfalls and curl commands',
    },
  },
  {
    id: 'slide-3dim-gate-engine',
    number: '04',
    category: 'architecture',
    categoryLabel: '3-Check Gate',
    title: 'Three-Part Check: Headers, Cookies & Cost-Gated Visual AI',
    subtitle:
      'Checks what matters most and skips AI calls on identical screenshots so matching runs cost $0.',
    executiveSummary:
      'Every test verifies three things: (1) HTTP status and cache/security headers, (2) Set-Cookie flags, and (3) visual page layout using a 0.1% pixel cost gate in front of Amazon Bedrock Nova Lite (amazon.nova-lite-v1:0).',
    keyTakeaway:
      'If two screenshots differ by less than 0.1% of pixels, they pass locally in 4ms at $0 AI cost and 0 tokens.',
    diagramTitle: 'The 3 Checks Performed on Every URL',
    simulatorType: 'cost-gate-sandbox',
    videoId: 'video-compare-visual-gate',
    metrics: [
      {
        value: '1. Headers',
        label: 'Cache & Security Parity',
        context: 'Checks Status, Cache-Control, HSTS, CSP & redirects',
      },
      {
        value: '2. Cookies',
        label: 'Cookie Security Flags',
        context: 'Checks Secure, HttpOnly, SameSite & allowlisted cookies',
      },
      {
        value: '3. Visual (<0.1%)',
        label: '$0 Cost-Gated Visual AI',
        context: 'Identical screenshots skip Bedrock Nova Lite at $0 cost',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'HTTP Headers Check',
        subtitle: 'Status & Cache rules',
        technicalDetail: 'Compares HTTP status codes, Cache-Control TTL behavior, and security headers.',
        metricOrBadge: 'Headers',
      },
      {
        stepNumber: '2',
        title: 'Set-Cookie Check',
        subtitle: 'Security attributes',
        technicalDetail: 'Verifies cookie names, Secure/HttpOnly flags, and ignores allowlisted bot cookies.',
        metricOrBadge: 'Cookies',
      },
      {
        stepNumber: '3',
        title: '0.1% Local Pixel Gate',
        subtitle: 'Zero-token math ($0)',
        technicalDetail: 'Compares 1280×760 screenshots locally; < 0.1% diff passes immediately at $0 cost.',
        metricOrBadge: '$0 Gate',
      },
      {
        stepNumber: '4',
        title: 'Visual Diff & Waiver',
        subtitle: 'Pin & accept changes',
        technicalDetail: 'Highlights changed areas on the screenshot so you can inspect or accept them in 1 click.',
        metricOrBadge: 'Visual AI',
      },
    ],
    highlights: [
      {
        kicker: '1 · Smart Header Comparison',
        title: 'Understands Cache Behavior, Not Just Raw Text',
        body: 'Treats equivalent positive cache TTLs as matching while catching dangerous regressions like public cache turning into no-store.',
      },
      {
        kicker: '2 · Zero-Token Cost Gate',
        title: 'Identical Screenshots Cost $0 and 0 AI Tokens',
        body: 'Local RGBA pixel math checks the images first. Multimodal AI is only called when a real visual difference (≥ 0.1%) is detected.',
      },
      {
        kicker: '3 · Easy Visual Acceptance',
        title: 'Click Any Highlighted Box to Pin & Accept',
        body: 'Click any diff box on the screenshot (or its chip in the toolbar) to pin the explanation and accept expected design changes.',
      },
    ],
    primaryCta: {
      label: 'Open Visual Diff Inspector →',
      targetView: 'workbench',
      compareMode: 'compare',
      inspectorTab: 'image',
      description: 'Test Side-by-Side, Wipe Slider, and 1-click diff acceptance',
    },
    secondaryCta: {
      label: 'View Accepted Rules →',
      targetView: 'config',
      setupTab: 'policies',
      description: 'Manage accepted header, cookie, and visual waivers',
    },
  },
  {
    id: 'slide-single-run-and-streaming',
    number: '05',
    category: 'features',
    categoryLabel: 'Single Run & Live Stream',
    title: 'Real-Time Run Progress & Full Single-Run Inspector',
    subtitle:
      'Always see where a run is executing in real time, and inspect any single environment run in full-screen detail.',
    executiveSummary:
      'When you trigger a run, a live banner shows the exact Canary ID, environment, Edge IP, and PoP location as each check completes. You can view the results in Single Run mode or Compare mode.',
    keyTakeaway:
      'Single Run mode shows every captured header, cookie, SLA check, redirect timing, and full-width screenshot for one environment.',
    diagramTitle: 'From Live Execution to Single-Run Inspection',
    simulatorType: 'single-run-stream',
    videoId: 'video-single-run-and-mcp',
    metrics: [
      {
        value: 'Live Stream',
        label: 'Real-Time Progress Bar',
        context: 'Shows active check, Edge IP, PoP city & completion %',
      },
      {
        value: 'Single Run View',
        label: '100% Captured Evidence',
        context: 'All headers, all cookies, SLA assertions & full screenshot',
      },
      {
        value: '1-Click Switch',
        label: 'Single Run ↔ Compare',
        context: 'Toggle modes anytime in the top-left bar',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'Trigger from Any PoP',
        subtitle: 'Select region & run',
        technicalDetail: 'Start a canary or environment test from your chosen global PoP.',
        metricOrBadge: 'Start',
      },
      {
        stepNumber: '2',
        title: 'Watch Live Phases',
        subtitle: 'HTTP → Screenshot → Gate',
        technicalDetail: 'Follow live check-by-check progress with full location provenance.',
        metricOrBadge: 'Live',
      },
      {
        stepNumber: '3',
        title: 'Inspect Single Run',
        subtitle: 'Full single-env detail',
        technicalDetail: 'Browse all response headers, cookies, redirect waterfalls, and DOM snapshot.',
        metricOrBadge: 'Inspect',
      },
      {
        stepNumber: '4',
        title: 'Compare Anytime',
        subtitle: 'Switch to 2-Env diff',
        technicalDetail: 'Click Compare in the toolbar to diff that run against another environment.',
        metricOrBadge: 'Compare',
      },
    ],
    highlights: [
      {
        kicker: '1 · Real-Time Provenance',
        title: 'Always Know Where Your Test Is Running',
        body: 'The live banner shows the exact Canary name, target environment, Edge IP, and PoP city while checks stream in real time.',
      },
      {
        kicker: '2 · Dedicated Single Run Mode',
        title: 'Inspect One Environment Without Diff Clutter',
        body: 'View the complete list of captured HTTP headers, cookies, SLA gates, and a full-width 1280×760 screenshot.',
      },
      {
        kicker: '3 · Run History Selector',
        title: 'Switch Between Past Runs & Regions',
        body: 'Use the Run selector dropdown to review previous runs and compare how different global PoPs responded.',
      },
    ],
    primaryCta: {
      label: 'Open Single Run View →',
      targetView: 'workbench',
      compareMode: 'single',
      inspectorTab: 'headers',
      description: 'Inspect a single environment run in full detail',
    },
    secondaryCta: {
      label: 'Trigger a Canary in 1. Sites →',
      targetView: 'synthetics',
      description: 'Run a live PoP-targeted canary from 1. Sites',
    },
  },
  {
    id: 'slide-automation-mcp-iac',
    number: '06',
    category: 'features',
    categoryLabel: 'CI/CD & Automation',
    title: 'Automate via REST API, AI Agents (MCP) & Terraform',
    subtitle:
      'Everything in the UI can also be triggered automatically from CI/CD pipelines or AI coding assistants.',
    executiveSummary:
      'Screen 4 (Automate) includes a live API and Model Context Protocol (MCP) playground plus a 100% Terraform blueprint (including S3, CloudFront, Synthetics, and Bedrock Nova Lite IAM) so your team can run release gates automatically on every deploy.',
    keyTakeaway:
      'Connect GitHub Actions, curl scripts, or AI agents (Cursor, Claude) directly to /api/v1/mcp/rpc and /api/v1/openapi.json.',
    diagramTitle: 'Headless Automation & Cloud Deployment',
    simulatorType: 'mcp-rpc-console',
    videoId: 'video-single-run-and-mcp',
    metrics: [
      {
        value: '20 MCP Tools',
        label: 'AI Agent Ready',
        context: 'JSON-RPC 2.0 endpoint (/api/v1/mcp/rpc) for AI assistants',
      },
      {
        value: 'REST API',
        label: 'OpenAPI 3.1 Control Plane',
        context: 'Trigger gates and fetch verdicts from CI/CD pipelines',
      },
      {
        value: 'Terraform IaC',
        label: '1-Command Cloud Deploy',
        context: 'Provisions canaries, S3, DynamoDB & CloudFront',
      },
    ],
    diagramSteps: [
      {
        stepNumber: '1',
        title: 'MCP Agent Server',
        subtitle: 'POST /api/v1/mcp/rpc',
        technicalDetail: '20 JSON-RPC tools allowing AI agents to run gates and diagnose failures.',
        metricOrBadge: 'MCP',
      },
      {
        stepNumber: '2',
        title: 'OpenAPI 3.1 REST',
        subtitle: '/api/v1/openapi.json',
        technicalDetail: 'Standard REST endpoints for GitHub Actions and deployment webhooks.',
        metricOrBadge: 'REST',
      },
      {
        stepNumber: '3',
        title: 'Headless Runners',
        subtitle: 'Chromium & Synthetics',
        technicalDetail: 'Executes real browser and HTTP probes in AWS Lambda or CloudWatch.',
        metricOrBadge: 'Runners',
      },
      {
        stepNumber: '4',
        title: 'Terraform Stack',
        subtitle: 'infra/terraform/*.tf',
        technicalDetail: '100% Config-as-Code provisioning for all cloud resources and IAM.',
        metricOrBadge: 'Terraform',
      },
    ],
    highlights: [
      {
        kicker: '1 · AI Assistant Integration',
        title: 'Built-In Model Context Protocol (MCP) Server',
        body: 'AI agents in Cursor or Claude can call /api/v1/mcp/rpc to list sites, trigger PoP probes, and explain how to fix detected regressions.',
      },
      {
        kicker: '2 · CI/CD Release Gates',
        title: 'Block Bad Deployments Automatically',
        body: 'Call the REST API from GitHub Actions or GitLab CI to verify your staging edge before shifting production traffic.',
      },
      {
        kicker: '3 · Ready-to-Deploy Terraform',
        title: 'Export Complete Cloud Infrastructure',
        body: 'Download or apply the included Terraform modules to provision S3 storage, DynamoDB state, and headless Chromium runners.',
      },
    ],
    primaryCta: {
      label: 'Open 4. Automate Studio →',
      targetView: 'studio',
      description: 'Test live MCP and REST API calls in the browser',
    },
    secondaryCta: {
      label: 'Open 3. Configure →',
      targetView: 'config',
      setupTab: 'suite',
      description: 'Manage test suites and environment profiles',
    },
  },
];

export function getWalkthroughVideoForSlide(
  slide: AboutSlideDefinition
): AppWalkthroughVideo {
  return (
    APP_WALKTHROUGH_VIDEOS.find((v) => v.id === slide.videoId) ||
    APP_WALKTHROUGH_VIDEOS[0]
  );
}

export function getActiveVideoChapter(
  video: AppWalkthroughVideo,
  currentTimeSec: number
): VideoChapterMarker {
  for (let i = video.chapters.length - 1; i >= 0; i--) {
    if (currentTimeSec >= video.chapters[i].timestampSec) {
      return video.chapters[i];
    }
  }
  return video.chapters[0];
}

export function filterAboutSlides(
  slides: AboutSlideDefinition[],
  category: SlideCategory,
  searchQuery = ''
): AboutSlideDefinition[] {
  const q = searchQuery.trim().toLowerCase();
  return slides.filter((slide) => {
    if (category !== 'all' && slide.category !== category) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      slide.number,
      slide.title,
      slide.subtitle,
      slide.categoryLabel,
      slide.executiveSummary,
      slide.keyTakeaway,
      ...slide.diagramSteps.map((s) => `${s.title} ${s.subtitle} ${s.technicalDetail}`),
      ...slide.highlights.map((h) => `${h.kicker} ${h.title} ${h.body} ${h.codeOrFormula || ''}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function resolveSlideStepIndex(
  currentIndex: number,
  totalSlides: number,
  delta: -1 | 1
): number {
  if (totalSlides <= 0) return 0;
  const next = (currentIndex + delta + totalSlides) % totalSlides;
  return next;
}
