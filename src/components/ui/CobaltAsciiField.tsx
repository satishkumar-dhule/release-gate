import React, { useEffect, useRef } from 'react';

export interface CobaltAsciiFieldProps {
  /** Optional normalized pointer X in [-1, 1] */
  pointerX?: number;
  /** Optional normalized pointer Y in [-1, 1] */
  pointerY?: number;
  /** Active PoP code to seed deterministic flow pattern */
  popCode?: string;
  className?: string;
}

/**
 * Hallmark Cobalt Generated ASCII Field (`8×16` cell canvas)
 * ----------------------------------------------------------------------------
 * Direct implementation of Nutlope/hallmark `references/themes/cobalt.md`:
 * "The ground is a generated ASCII field on one canvas, never a picture:
 *  noise sampled per 8 by 16 cell into a character ramp, tinted --color-glyph-1
 *  to -4 with --color-accent-deep for the densest cells, shaped by the product's
 *  own flow (raw on one side, resolved on the other). Runs at 30 fps with a
 *  pointer lens, pauses off screen, and is one composed still under reduced motion."
 */
const GLYPH_RAMP = [' ', '·', '·', ':', '-', '=', '+', '*', '#', '0', '1', '>'];

export const CobaltAsciiField: React.FC<CobaltAsciiFieldProps> = ({
  pointerX = 0,
  pointerY = 0,
  popCode = 'IAD',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: pointerX, y: pointerY });
  pointerRef.current = { x: pointerX, y: pointerY };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const CELL_W = 10;
    const CELL_H = 18;
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let rafId: number | null = null;
    let isVisible = true;
    let lastFrameTime = 0;

    const popSeed =
      popCode.split('').reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 1), 0) * 0.13;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(320, Math.floor(rect.width));
      height = Math.max(240, Math.floor(rect.height));
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / CELL_W);
      rows = Math.ceil(height / CELL_H);
    };

    const drawFrame = (timeMs: number) => {
      if (!cols || !rows) resize();
      ctx.clearRect(0, 0, width, height);

      const isDark =
        document.documentElement.classList.contains('dark') ||
        Boolean(canvas.closest('.sc-ground-dark'));

      const palette = isDark
        ? [
            'rgba(148, 163, 184, 0.08)',
            'rgba(148, 163, 184, 0.14)',
            'rgba(96, 165, 250, 0.22)',
            'rgba(59, 130, 246, 0.34)',
            'rgba(37, 99, 235, 0.50)',
          ]
        : [
            'rgba(15, 23, 42, 0.06)',
            'rgba(30, 58, 138, 0.10)',
            'rgba(37, 99, 235, 0.16)',
            'rgba(37, 99, 235, 0.26)',
            'rgba(29, 78, 216, 0.40)',
          ];

      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';

      const t = timeMs * 0.0011 + popSeed;
      const lensCol = ((pointerRef.current.x + 1) * 0.5) * cols;
      const lensRow = ((pointerRef.current.y + 1) * 0.5) * rows;

      for (let r = 0; r < rows; r++) {
        const ny = r / Math.max(1, rows);
        for (let c = 0; c < cols; c++) {
          const nx = c / Math.max(1, cols);

          // Raw traffic on left flowing into resolved gate harmonic on right
          const waveA = Math.sin(c * 0.24 - t * 1.6 + Math.cos(r * 0.31 + popSeed));
          const waveB = Math.cos(r * 0.38 + c * 0.14 - t * 0.9);
          const flowCorridor = Math.exp(-Math.pow((ny - 0.48 - Math.sin(nx * 4.2 + t * 0.5) * 0.16) * 3.1, 2));

          // Pointer lens boost
          const dc = c - lensCol;
          const dr = (r - lensRow) * 1.4;
          const distSq = dc * dc + dr * dr;
          const lensBoost = Math.exp(-distSq / 95) * 0.55;

          const energy = Math.max(
            0,
            Math.min(1, (waveA * 0.35 + waveB * 0.25 + 0.4) * flowCorridor + lensBoost)
          );

          if (energy < 0.16) continue;

          const glyphIdx = Math.min(
            GLYPH_RAMP.length - 1,
            Math.floor(energy * GLYPH_RAMP.length)
          );
          const glyph = GLYPH_RAMP[glyphIdx];
          if (glyph === ' ') continue;

          const colorIdx = Math.min(palette.length - 1, Math.floor(energy * palette.length));
          ctx.fillStyle = palette[colorIdx];
          ctx.fillText(glyph, c * CELL_W + CELL_W * 0.5, r * CELL_H + CELL_H * 0.5);
        }
      }
    };

    resize();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      drawFrame(1200);
      return;
    }

    const loop = (now: number) => {
      if (!isVisible) return;
      // 30fps cap per Hallmark Cobalt spec
      if (now - lastFrameTime >= 33) {
        lastFrameTime = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);

    const onResize = () => {
      resize();
      drawFrame(performance.now());
    };
    window.addEventListener('resize', onResize);

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            isVisible = entry.isIntersecting;
            if (isVisible && rafId === null) {
              rafId = window.requestAnimationFrame(loop);
            }
          })
        : null;
    observer?.observe(canvas);

    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [popCode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="cobalt-ascii-field"
      className={`pointer-events-none select-none ${className}`}
    />
  );
};
