/**
 * Pure Design System, Hairline Isometric Geometry & Unslop / Hallmark Audit Engine.
 * Zero DOM or React dependencies — fully unit-tested via node:test.
 */

export interface IsoPoint2D {
  x: number;
  y: number;
}

export interface PointerTilt {
  nx: number;
  ny: number;
}

export interface UnslopViolation {
  ruleId:
    | 'no-glow-button-shadow'
    | 'no-ambient-blur-blob'
    | 'no-offgrid-height'
    | 'no-allcaps-eyebrow'
    | 'no-decorative-brand-dot'
    | 'no-mechanical-slash-prefix';
  severity: 'high' | 'medium';
  message: string;
  match: string;
}

export interface UnslopAuditReport {
  clean: boolean;
  score: number;
  violations: UnslopViolation[];
}

/**
 * Clamps normalized pointer coordinates strictly to [-1, 1] with NaN/Infinity guards.
 */
export function clampPointerTilt(nx: number, ny: number): PointerTilt {
  const safeX = Number.isFinite(nx) ? Math.max(-1, Math.min(1, nx)) : 0;
  const safeY = Number.isFinite(ny) ? Math.max(-1, Math.min(1, ny)) : 0;
  return {
    nx: Number(safeX.toFixed(4)),
    ny: Number(safeY.toFixed(4)),
  };
}

/**
 * Standard 2:1 architectural isometric projection (30° dimetric/isometric screen plane).
 */
export function projectIso(
  x: number,
  y: number,
  z: number,
  originX = 120,
  originY = 80,
  scale = 14
): IsoPoint2D {
  const sx = originX + (x - y) * scale * 0.8660254;
  const sy = originY + (x + y) * scale * 0.5 - z * scale;
  return {
    x: Number(sx.toFixed(2)),
    y: Number(sy.toFixed(2)),
  };
}

/**
 * Computes smooth radial elevation for HairlineTerrain isometric pillars around cursor focus.
 * Returns normalized height in [baseHeight, maxHeight].
 */
export function computeTerrainElevation(
  row: number,
  col: number,
  gridSize: number,
  pointerX: number,
  pointerY: number,
  baseHeight = 0.35,
  maxHeight = 2.15
): number {
  const { nx, ny } = clampPointerTilt(pointerX, pointerY);
  const half = Math.max(1, (gridSize - 1) / 2);
  const normRow = (row - half) / half;
  const normCol = (col - half) / half;

  const focusCol = nx * 0.85;
  const focusRow = ny * 0.85;
  const distSq = (normCol - focusCol) ** 2 + (normRow - focusRow) ** 2;
  const wave = Math.exp(-distSq * 1.65);

  const height = baseHeight + wave * (maxHeight - baseHeight);
  return Number(Math.max(baseHeight, Math.min(maxHeight, height)).toFixed(3));
}

/**
 * Computes Z-axis separation offsets for the 3-plane HairlineExploded architecture figure.
 */
export function computeExplodedLayerOffsets(
  layerCount: number,
  activeLayerIndex: number,
  pointerX: number,
  pointerY: number
): number[] {
  const { nx, ny } = clampPointerTilt(pointerX, pointerY);
  const spreadFactor = 1 + Math.abs(ny) * 0.28 + Math.abs(nx) * 0.14;
  const offsets: number[] = [];
  for (let i = 0; i < layerCount; i++) {
    const baseOffset = i * 18 * spreadFactor;
    const activeLift = i === activeLayerIndex ? 5 : 0;
    offsets.push(Number((baseOffset + activeLift).toFixed(2)));
  }
  return offsets;
}

/**
 * Verifies a numeric pixel spacing token adheres to the strict 4px / 8px Astryx / Unslop grid.
 */
export function isOnFourPxGrid(px: number): boolean {
  if (!Number.isFinite(px) || px < 0) return false;
  return Math.abs(px % 4) < 0.0001;
}

/**
 * Audits JSX/CSS source text against Hallmark + Unslop anti-AI-slop rules.
 */
export function auditUnslopSource(source: string): UnslopAuditReport {
  const violations: UnslopViolation[] = [];

  const rules: Array<{
    ruleId: UnslopViolation['ruleId'];
    severity: UnslopViolation['severity'];
    regex: RegExp;
    message: string;
  }> = [
    {
      ruleId: 'no-glow-button-shadow',
      severity: 'high',
      regex: /shadow-\[0_[0-9]+px_[0-9]+px_-[0-9]+px_rgba\((?:56,189,248|29,78,216)[^\]]*\]/g,
      message: 'Remove artificial neon/glow box-shadow on buttons; use crisp architectural luminance lips.',
    },
    {
      ruleId: 'no-ambient-blur-blob',
      severity: 'high',
      regex: /blur-3xl/g,
      message: 'Remove floating ambient blur-3xl gradient blobs; use Hairline drafting grids or solid tonal layering.',
    },
    {
      ruleId: 'no-offgrid-height',
      severity: 'medium',
      regex: /\b(?:h-7\.5|w-7\.5|h-8\.5|w-8\.5|top-2\.25)\b/g,
      message: 'Enforce strict 4/8px spacing grid (use h-8, h-9, top-2.5 instead of off-grid fractions).',
    },
    {
      ruleId: 'no-decorative-brand-dot',
      severity: 'medium',
      regex: /shadow-\[0_0_12px_var\(--sc-accent\)\]/g,
      message: 'Remove decorative glowing dot next to brand mark; use the architectural Release Gate geometric mark.',
    },
    {
      ruleId: 'no-mechanical-slash-prefix',
      severity: 'medium',
      regex: /\b0[1-9]\s+\/\/\s+[A-Z]/g,
      message: 'Replace mechanical code-comment prefixes (01 // Label) with human editorial numbering (01. Label).',
    },
  ];

  for (const rule of rules) {
    const matches = source.match(rule.regex);
    if (matches) {
      for (const m of matches) {
        violations.push({
          ruleId: rule.ruleId,
          severity: rule.severity,
          message: rule.message,
          match: m,
        });
      }
    }
  }

  const penalty = violations.reduce((sum, v) => sum + (v.severity === 'high' ? 20 : 10), 0);
  const score = Math.max(0, 100 - penalty);

  return {
    clean: violations.length === 0,
    score,
    violations,
  };
}
