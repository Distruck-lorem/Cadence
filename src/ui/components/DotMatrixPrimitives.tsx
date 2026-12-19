import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';

interface BrandLogoProps {
  className?: string;
  animated?: boolean;
}

const LOGO_BARS: Array<{
  x: number;
  y: number;
  w: number;
  isCyan?: boolean;
  dir: 'left' | 'right' | 'center';
  delayMs: number;
}> = [
  { x: 27, y: 15, w: 26, dir: 'left', delayMs: 0 },
  { x: 32, y: 25.5, w: 36, dir: 'right', delayMs: 55 },
  { x: 27.5, y: 36, w: 53, dir: 'left', delayMs: 110 },
  { x: 19, y: 46.5, w: 68.5, isCyan: true, dir: 'center', delayMs: 165 },
  { x: 12.5, y: 57, w: 59, dir: 'left', delayMs: 220 },
  { x: 29.5, y: 67.5, w: 36, dir: 'right', delayMs: 275 },
  { x: 43.5, y: 78, w: 26.5, dir: 'left', delayMs: 330 },
];

/**
 * 7-bar staggered pill lyric/waveform brand mark with entrance animation.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-8 w-8',
  animated = true,
}) => {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {LOGO_BARS.map((bar, idx) => {
        const animClass = animated
          ? bar.isCyan
            ? 'animate-logo-cyan'
            : bar.dir === 'left'
              ? 'animate-logo-left'
              : 'animate-logo-right'
          : '';
        return (
          <rect
            key={idx}
            x={bar.x}
            y={bar.y}
            width={bar.w}
            height={7.2}
            rx={3.6}
            fill={bar.isCyan ? '#22D3EE' : '#F8F8FA'}
            className={animClass}
            style={animated ? { animationDelay: `${bar.delayMs}ms` } : undefined}
          />
        );
      })}
    </svg>
  );
};

export type DitherVariant = 'aurora' | 'solar' | 'spectrum' | 'again' | 'hard' | 'good' | 'easy';

interface DitherEdgeCardProps {
  variant?: DitherVariant;
  intensity?: 'subtle' | 'vivid';
  active?: boolean;
  hoverGlow?: boolean;
  /** Change this value to trigger a prismatic halftone wave sweep across the card */
  sweepKey?: string | number;
  /** Optional delay in ms before the initial mount sweep starts */
  sweepDelayMs?: number;
  /** Trigger an initial wave sweep on mount (default: true) */
  sweepOnMount?: boolean;
  /** Direction of the sweeping halftone wave */
  direction?: 'up' | 'down' | 'right' | 'diagonal';
  /** Keep shimmering continuously after sweep finishes (default: true). Set false for 1-time intro sweep. */
  continuous?: boolean;
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}

// 4x4 Bayer ordered dithering matrix normalized to [0..1)
const BAYER_4X4 = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

const VARIANT_PALETTES: Record<DitherVariant, Array<[number, number, number]>> = {
  aurora: [
    [34, 211, 238],  // Cyan #22D3EE
    [52, 211, 153],  // Emerald #34D399
    [167, 139, 250], // Violet #A78BFA
    [163, 230, 53],  // Acid Lime #A3E635
    [244, 114, 182], // Prismatic Pink spark
  ],
  solar: [
    [245, 158, 11],  // Amber #F59E0B
    [249, 115, 22],  // Tangelo #F97316
    [239, 68, 68],   // Crimson #EF4444
    [59, 130, 246],  // Electric Blue #3B82F6
    [253, 224, 71],  // Warm Gold spark
  ],
  spectrum: [
    [59, 130, 246],  // Cobalt #3B82F6
    [45, 212, 191],  // Aqua #2DD4BF
    [129, 140, 248], // Periwinkle #818CF8
    [34, 211, 238],  // Cyan #22D3EE
    [192, 132, 252], // Soft Violet
  ],
  again: [
    [255, 69, 94],
    [239, 68, 68],
    [251, 113, 133],
    [249, 115, 22],
  ],
  hard: [
    [255, 165, 36],
    [245, 158, 11],
    [249, 115, 22],
    [253, 224, 71],
  ],
  good: [
    [52, 211, 153],
    [16, 185, 129],
    [34, 211, 238],
    [163, 230, 53],
  ],
  easy: [
    [56, 189, 248],
    [34, 211, 238],
    [129, 140, 248],
    [52, 211, 153],
  ],
};

const RIM_BORDER_CLASS: Record<DitherVariant, string> = {
  aurora: 'border-[#22D3EE]/20',
  solar: 'border-[#F59E0B]/25',
  spectrum: 'border-[#3B82F6]/25',
  again: 'border-[#FF455E]/40',
  hard: 'border-[#FFA524]/40',
  good: 'border-[#34D399]/40',
  easy: 'border-[#38BDF8]/40',
};

function samplePalette(
  palette: Array<[number, number, number]>,
  t: number
): [number, number, number] {
  const n = palette.length;
  const wrapped = ((t % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const f = scaled - Math.floor(scaled);
  const c0 = palette[i0];
  const c1 = palette[i1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * f),
    Math.round(c0[1] + (c1[1] - c0[1]) * f),
    Math.round(c0[2] + (c1[2] - c0[2]) * f),
  ];
}

/**
 * Matte Obsidian (#141417) card with a real Bayer-dithered <canvas> prismatic halftone
 * wave sweep and organic shimmering dot-matrix inner-perimeter bleed.
 */
export const DitherEdgeCard: React.FC<DitherEdgeCardProps> = ({
  variant = 'aurora',
  intensity = 'subtle',
  active = false,
  hoverGlow = false,
  sweepKey,
  sweepDelayMs = 0,
  direction = 'up',
  sweepOnMount = true,
  continuous = true,
  className = '',
  innerClassName = '',
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isHoveredRef = useRef(false);
  const sweepStartRef = useRef<number | null>(null);
  const kickLoopRef = useRef<(() => void) | null>(null);
  const sweepDurationMs = 920;

  // Store reactive visual params in refs so the canvas loop never restarts unnecessarily
  const paramsRef = useRef({ variant, intensity, active, hoverGlow, direction, continuous });
  paramsRef.current = { variant, intensity, active, hoverGlow, direction, continuous };

  // Trigger sweep on mount (optional) and whenever sweepKey becomes active
  const hasMountedRef = useRef(false);
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (sweepOnMount) {
        sweepStartRef.current = performance.now() + sweepDelayMs;
        kickLoopRef.current?.();
      }
      return;
    }
    if (sweepKey !== undefined && sweepKey !== null && sweepKey !== '') {
      sweepStartRef.current = performance.now() + sweepDelayMs;
      kickLoopRef.current?.();
    }
  }, [sweepKey, sweepDelayMs, sweepOnMount]);

  useEffect(() => {
    const el = containerRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = false;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let isVisible = true;
    let rafId = 0;
    let lastDraw = 0;
    const phaseOffset = Math.random() * 10;

    const resize = () => {
      const rect = el.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 }
    );
    io.observe(el);

    const draw = (now: number) => {
      rafId = 0;
      const {
        variant: v,
        intensity: inten,
        active: isAct,
        hoverGlow: isHG,
        direction: dir,
        continuous: isContinuous,
      } = paramsRef.current;

      const hovered = isHoveredRef.current;
      const isVivid = inten === 'vivid' || isAct;

      // Compute sweep progress [0..1] if active
      let sweepProgress = -1;
      let sweepPending = false;
      if (!reducedMotion && sweepStartRef.current !== null) {
        const elapsed = now - sweepStartRef.current;
        if (elapsed < 0) {
          sweepPending = true;
        } else if (elapsed <= sweepDurationMs) {
          // Smooth ease-out-cubic progression
          const linear = elapsed / sweepDurationMs;
          sweepProgress = 1 - Math.pow(1 - linear, 2.2);
        } else {
          sweepStartRef.current = null;
        }
      }

      const shouldContinue =
        !reducedMotion &&
        (isContinuous || sweepPending || sweepProgress >= 0 || (isHG && hovered));

      // Throttle frame rate for ultra-low CPU (~30fps during sweep/active, ~18fps calm shimmer)
      const minDelta = sweepProgress >= 0 || isVivid || hovered ? 32 : 55;
      if (shouldContinue && lastDraw > 0 && now - lastDraw < minDelta) {
        rafId = window.requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;

      if (!isVisible && shouldContinue) {
        rafId = window.requestAnimationFrame(draw);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      const cell = 4;
      const cols = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const t = isContinuous || sweepProgress >= 0 ? now * 0.001 + phaseOffset : phaseOffset;
      const palette = VARIANT_PALETTES[v];

      // Keep resting rim tightly tucked inside the 24px card padding so it never crowds content
      const baseRim = isVivid ? 19 : isHG ? (hovered ? 18 : 10) : 13;
      const sweepBoost = sweepProgress >= 0 ? Math.sin(sweepProgress * Math.PI) * 14 : 0;
      const rimPx = baseRim + sweepBoost;
      const cornerRadius = 22;

      for (let r = 0; r < rows; r++) {
        const y = r * cell + cell * 0.5;
        const ny = y / height;
        const distTop = y;
        const distBottom = height - y;
        const bayerRow = (r & 3) * 4;

        for (let c = 0; c < cols; c++) {
          const x = c * cell + cell * 0.5;
          const nx = x / width;
          const distLeft = x;
          const distRight = width - x;

          // Distance from nearest edge + subtle corner bloom hugging the 22px radius
          const minEdge = Math.min(distTop, distBottom, distLeft, distRight);
          const minX = Math.min(distLeft, distRight);
          const minY = Math.min(distTop, distBottom);
          const inCorner = minX < cornerRadius && minY < cornerRadius;
          const cornerDist = inCorner
            ? Math.max(0, cornerRadius - Math.hypot(cornerRadius - minX, cornerRadius - minY))
            : minEdge;

          // Smooth travelling sine wave along perimeter
          const angleWave = Math.sin(nx * 5.0 - ny * 3.6 + t * 2.1) * 0.5 + 0.5;
          const secondWave = Math.cos(nx * 3.2 + ny * 5.8 - t * 1.5) * 0.5 + 0.5;
          const dynamicRim = rimPx * (0.7 + 0.48 * angleWave);

          let density = 0;
          if (cornerDist < dynamicRim) {
            const edgeFactor = 1 - cornerDist / dynamicRim;
            density = Math.pow(edgeFactor, 1.75) * (isVivid ? 0.82 : hovered ? 0.78 : 0.55);
          }

          // Sweeping wavy halftone band crossing the whole card
          let isWaveCrest = false;
          if (sweepProgress >= 0) {
            const undulation =
              dir === 'right'
                ? Math.sin(ny * 8.5 + t * 9) * 0.045
                : Math.sin(nx * 7.5 + t * 9) * 0.05;

            let coord: number;
            if (dir === 'right') {
              coord = nx + undulation;
            } else if (dir === 'diagonal') {
              coord = (1 - ny) * 0.65 + nx * 0.35 + undulation;
            } else if (dir === 'down') {
              coord = ny + undulation;
            } else {
              coord = 1 - ny + undulation;
            }

            const front = -0.22 + sweepProgress * 1.52;
            const bandWidth = dir === 'down' ? 0.25 : 0.22;
            const distFromFront = Math.abs(coord - front);

            if (distFromFront < bandWidth) {
              const bandFactor = Math.cos((distFromFront / bandWidth) * (Math.PI * 0.5));
              const waveDensity = bandFactor * bandFactor * 0.88;
              if (waveDensity > density) {
                density = waveDensity;
              }
              if (bandFactor > 0.66) {
                isWaveCrest = true;
              }
            }
          }

          if (density <= 0.04) continue;

          const threshold = BAYER_4X4[bayerRow + (c & 3)];
          const sparkle =
            Math.sin(c * 12.9898 + r * 78.233 + Math.floor(t * 7)) * 0.5 + 0.5;
          const jitteredDensity = density + (sparkle - 0.5) * 0.18;

          if (jitteredDensity <= threshold) continue;

          const colorT = nx * 0.55 + ny * 0.45 + secondWave * 0.22 - t * 0.14;
          const [cr, cg, cb] = samplePalette(palette, colorT);

          const isSparkWhite = (isWaveCrest && sparkle > 0.72) || (density > 0.82 && sparkle > 0.88);
          const alpha = Math.min(0.92, density * (isWaveCrest ? 1.0 : 0.78));
          const dotRadius = isWaveCrest
            ? 1.05 + (density - threshold) * 0.55
            : 0.75 + Math.min(1, density) * 0.52;

          ctx.fillStyle = isSparkWhite
            ? `rgba(255, 255, 255, ${alpha})`
            : `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;

          ctx.beginPath();
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
          ctx.fill();

          if (isWaveCrest && sparkle > 0.6) {
            ctx.fillStyle = `rgba(56, 189, 248, ${alpha * 0.35})`;
            ctx.fillRect(x - 1.6, y - 0.6, 1.1, 1.1);
            ctx.fillStyle = `rgba(249, 115, 22, ${alpha * 0.35})`;
            ctx.fillRect(x + 0.7, y - 0.6, 1.1, 1.1);
          }
        }
      }

      if (shouldContinue) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const kickLoop = () => {
      if (rafId === 0) {
        lastDraw = 0;
        rafId = window.requestAnimationFrame(draw);
      }
    };
    kickLoopRef.current = kickLoop;

    if (reducedMotion) {
      draw(0);
    } else {
      rafId = window.requestAnimationFrame(draw);
    }

    return () => {
      kickLoopRef.current = null;
      ro.disconnect();
      io.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    if (hoverGlow && sweepStartRef.current === null) {
      sweepStartRef.current = performance.now();
      kickLoopRef.current?.();
    }
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
  };

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`group/dither relative overflow-hidden rounded-[22px] border bg-[#141417] transition-colors duration-300 ${
        active ? RIM_BORDER_CLASS[variant] : 'border-white/[0.07]'
      } ${hoverGlow ? 'hover:border-white/[0.14]' : ''} ${className}`}
    >
      {/* Card Content */}
      <div className={`relative z-10 ${innerClassName}`}>{children}</div>

      {/* Live Prismatic Halftone Dot-Matrix Wave & Edge Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 rounded-[inherit]"
      />
    </div>
  );
};

interface MatrixTextDissolveProps {
  triggerKey?: string | number;
  className?: string;
  children: React.ReactNode;
}

/**
 * 260ms chromatic pixel-materialize entrance for revealed text, headers, and state swaps.
 */
export const MatrixTextDissolve: React.FC<MatrixTextDissolveProps> = ({
  triggerKey,
  className = '',
  children,
}) => {
  return (
    <div key={triggerKey} className={`animate-matrix-dissolve ${className}`}>
      {children}
    </div>
  );
};

interface DotMatrixVisualizerProps {
  isPlaying: boolean;
  variant?: 'aurora' | 'solar' | 'spectrum';
  columns?: number;
  rows?: number;
  fullWidth?: boolean;
  className?: string;
}

const VISUALIZER_COLORS: Record<'aurora' | 'solar' | 'spectrum', string[]> = {
  aurora: ['#22D3EE', '#34D399', '#F8F8FA', '#A78BFA', '#A3E635'],
  solar: ['#F59E0B', '#F97316', '#F8F8FA', '#EF4444', '#38BDF8'],
  spectrum: ['#3B82F6', '#2DD4BF', '#F8F8FA', '#818CF8', '#22D3EE'],
};

/**
 * Horizontal LED barcode / waveform strip built from crisp 3x3px LED dots.
 */
export const DotMatrixVisualizer: React.FC<DotMatrixVisualizerProps> = ({
  isPlaying,
  variant = 'aurora',
  columns = 24,
  rows = 3,
  fullWidth = false,
  className = '',
}) => {
  const palette = VISUALIZER_COLORS[variant];

  return (
    <div
      aria-hidden="true"
      className={`${
        fullWidth ? 'flex w-full items-end justify-between' : 'inline-flex items-end gap-[3px]'
      } ${className}`}
    >
      {Array.from({ length: columns }).map((_, colIdx) => {
        const color = palette[colIdx % palette.length];
        const delayMs = ((colIdx * 73) % 700);
        // Deterministic pseudo-height per column for barcode aesthetic
        const staticHeight = ((colIdx * 17 + 5) % rows) + 1;

        return (
          <div key={colIdx} className="flex flex-col-reverse gap-[3px]">
            {Array.from({ length: rows }).map((__, rowIdx) => {
              const isLitStatic = rowIdx === 0 || (rowIdx < staticHeight && colIdx % 3 === 0);
              return (
                <span
                  key={rowIdx}
                  style={{
                    backgroundColor: isPlaying
                      ? color
                      : isLitStatic
                        ? 'rgba(248, 248, 250, 0.24)'
                        : 'rgba(255, 255, 255, 0.06)',
                    animationDelay: isPlaying ? `${delayMs + rowIdx * 95}ms` : undefined,
                  }}
                  className={`h-[3px] w-[3px] rounded-[1px] transition-opacity duration-300 ${
                    isPlaying ? 'animate-led-wave' : ''
                  }`}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

interface DotMatrixCounterProps {
  value: number | string;
  chromatic?: boolean;
  animated?: boolean;
  className?: string;
}

/**
 * Glowing RGB-fringed dot-matrix numerals with an optional subtle 180ms settle animation.
 */
export const DotMatrixCounter: React.FC<DotMatrixCounterProps> = ({
  value,
  chromatic = true,
  animated = true,
  className = '',
}) => {
  const [animKey, setAnimKey] = useState(0);

  useEffect(() => {
    if (animated) {
      setAnimKey((k) => k + 1);
    }
  }, [value, animated]);

  return (
    <span
      key={animated ? animKey : undefined}
      className={`font-dotmatrix inline-block ${animated ? 'animate-digit-settle ' : ''}${
        chromatic ? 'chromatic-digits' : ''
      } ${className}`}
    >
      {value}
    </span>
  );
};

interface PixelCheckBadgeProps {
  variant?: 'emerald' | 'amber' | 'cyan';
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
}

// 5x5 dot-matrix checkmark coordinates
const CHECK_DOTS: Array<[number, number]> = [
  [0, 3],
  [1, 4],
  [2, 3],
  [3, 2],
  [4, 1],
];

const BADGE_STYLES: Record<'emerald' | 'amber' | 'cyan', { ring: string; bg: string; dot: string }> = {
  emerald: {
    ring: 'border-[#34D399]/40',
    bg: 'bg-[#34D399]/10',
    dot: '#34D399',
  },
  amber: {
    ring: 'border-[#F59E0B]/40',
    bg: 'bg-[#F59E0B]/10',
    dot: '#F59E0B',
  },
  cyan: {
    ring: 'border-[#22D3EE]/40',
    bg: 'bg-[#22D3EE]/10',
    dot: '#22D3EE',
  },
};

/**
 * Animated LED dot-matrix checkmark badge that draws dot-by-dot.
 */
export const PixelCheckBadge: React.FC<PixelCheckBadgeProps> = ({
  variant = 'emerald',
  size = 'md',
  animated = true,
}) => {
  const style = BADGE_STYLES[variant];
  const dims =
    size === 'lg'
      ? { box: 'h-16 w-16', cell: 'h-2 w-2', gap: 'gap-1' }
      : size === 'sm'
        ? { box: 'h-9 w-9', cell: 'h-1 w-1', gap: 'gap-[2px]' }
        : { box: 'h-12 w-12', cell: 'h-1.5 w-1.5', gap: 'gap-[3px]' };

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-2xl border ${style.ring} ${style.bg} ${dims.box}`}
    >
      <div className={`grid grid-cols-5 ${dims.gap}`}>
        {Array.from({ length: 25 }).map((_, idx) => {
          const x = idx % 5;
          const y = Math.floor(idx / 5);
          const checkIdx = CHECK_DOTS.findIndex(([cx, cy]) => cx === x && cy === y);
          const isCheck = checkIdx >= 0;

          return (
            <span
              key={idx}
              style={{
                backgroundColor: isCheck ? style.dot : 'rgba(255,255,255,0.06)',
                animationDelay: animated && isCheck ? `${checkIdx * 65}ms` : undefined,
                boxShadow: isCheck ? `0 0 6px ${style.dot}80` : undefined,
              }}
              className={`${dims.cell} rounded-[1px] ${animated && isCheck ? 'animate-pixel-dot' : ''}`}
            />
          );
        })}
      </div>
    </div>
  );
};

interface OledModalShellProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  variant?: DitherVariant;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Unified Dark OLED Modal Window with 220ms scale entrance and hairline dot-glow perimeter.
 */
export const OledModalShell: React.FC<OledModalShellProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  maxWidthClass = 'sm:max-w-lg',
  children,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        className={`relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-[22px] rounded-b-none border border-white/[0.08] bg-[#141417] sm:rounded-[22px] ${maxWidthClass}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#1D1D22] text-[#22D3EE]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-[#F8F8FA] sm:text-base">
                {title}
              </h2>
              {subtitle && (
                <p className="truncate text-xs text-[#9A9AA6]">{subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="oled-pill inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
};

interface OledToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}

/**
 * Sleek dark pill switch with glowing Cyan/Emerald LED thumb.
 */
export const OledToggle: React.FC<OledToggleProps> = ({
  checked,
  onChange,
  label,
  description,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#1D1D22]/80 px-4 py-3 text-left transition hover:border-white/[0.12] hover:bg-[#1D1D22]"
    >
      <div className="min-w-0">
        <div className="text-sm font-medium text-[#F8F8FA]">{label}</div>
        {description && <div className="mt-0.5 text-xs text-[#9A9AA6]">{description}</div>}
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
          checked
            ? 'border-[#34D399]/50 bg-[#34D399]/20'
            : 'border-white/[0.08] bg-[#08080A]'
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full transition-transform duration-200 ${
            checked
              ? 'translate-x-5 bg-[#34D399] shadow-[0_0_8px_rgba(52,211,153,0.75)]'
              : 'translate-x-0.5 bg-[#5A5A66]'
          }`}
        />
      </span>
    </button>
  );
};

interface FullScreenEntrySweepProps {
  active: boolean;
  durationMs?: number;
  onComplete?: () => void;
}

const ENTRY_SWEEP_PALETTE: Array<[number, number, number]> = [
  [34, 211, 238],  // Cyan #22D3EE
  [52, 211, 153],  // Emerald #34D399
  [129, 140, 248], // Periwinkle #818CF8
  [245, 158, 11],  // Solar Amber #F59E0B
  [248, 248, 250], // Ice White
];

/**
 * Full-viewport one-shot top-to-down Bayer-dithered prismatic halftone wave sweep
 * that washes across the entire application on initial launch.
 */
export const FullScreenEntrySweep: React.FC<FullScreenEntrySweepProps> = ({
  active,
  durationMs = 1080,
  onComplete,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const startTime = performance.now();
    let rafId = 0;

    const draw = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed >= durationMs) {
        ctx.clearRect(0, 0, width, height);
        onCompleteRef.current?.();
        return;
      }

      const linear = Math.max(0, elapsed / durationMs);
      const progress = 1 - Math.pow(1 - linear, 2.0);
      const t = now * 0.001;

      ctx.clearRect(0, 0, width, height);

      const cell = 6;
      const cols = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const front = -0.18 + progress * 1.38;
      const bandWidth = 0.22;
      const edgePad = 0.07;

      for (let r = 0; r < rows; r++) {
        const y = r * cell + cell * 0.5;
        const ny = y / height;
        if (Math.abs(ny - front) > bandWidth + edgePad) continue;

        const bayerRow = (r & 3) * 4;
        for (let c = 0; c < cols; c++) {
          const x = c * cell + cell * 0.5;
          const nx = x / width;
          const undulation =
            Math.sin(nx * 6.5 + t * 7.5) * 0.036 + Math.cos(nx * 3.1 - t * 4.5) * 0.018;
          const coord = ny + undulation;
          const distFromFront = Math.abs(coord - front);

          if (distFromFront >= bandWidth) continue;

          const bandFactor = Math.cos((distFromFront / bandWidth) * (Math.PI * 0.5));
          const density = bandFactor * bandFactor * 0.86;
          if (density <= 0.05) continue;

          const threshold = BAYER_4X4[bayerRow + (c & 3)];
          const sparkle =
            Math.sin(c * 12.9898 + r * 78.233 + Math.floor(t * 8)) * 0.5 + 0.5;
          if (density + (sparkle - 0.5) * 0.16 <= threshold) continue;

          const isCrest = bandFactor > 0.68;
          const colorT = nx * 0.6 + ny * 0.35 - t * 0.15;
          const [cr, cg, cb] = samplePalette(ENTRY_SWEEP_PALETTE, colorT);
          const alpha = Math.min(0.76, density * (isCrest ? 0.92 : 0.68));
          const dotRadius = isCrest ? 1.55 : 1.05 + density * 0.4;

          ctx.fillStyle =
            isCrest && sparkle > 0.72
              ? `rgba(255, 255, 255, ${alpha})`
              : `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;

          ctx.beginPath();
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [active, durationMs]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[45]"
    />
  );
};

interface PlayPauseIconProps {
  isPlaying: boolean;
  className?: string;
}

/**
 * Smoothly crossfading Play / Pause glyph pair with scale-rotate morphing.
 */
export const PlayPauseIcon: React.FC<PlayPauseIconProps> = ({
  isPlaying,
  className = 'h-4 w-4',
}) => {
  return (
    <span className={`relative inline-flex items-center justify-center ${className}`}>
      <Play
        className={`absolute inset-0 h-full w-full translate-x-[0.5px] fill-current transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isPlaying ? 'rotate-12 scale-75 opacity-0' : 'rotate-0 scale-100 opacity-100'
        }`}
      />
      <Pause
        className={`absolute inset-0 h-full w-full fill-current transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isPlaying ? 'rotate-0 scale-100 opacity-100' : '-rotate-12 scale-75 opacity-0'
        }`}
      />
    </span>
  );
};
