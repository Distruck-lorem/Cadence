import React, { useEffect, useRef } from 'react';
import type { TabAudioGraphAnalyzer } from '../../core/audio/audioGraphService';

interface MelodySpectrumVisualizerProps {
  isPlaying: boolean;
  playbackRate?: number;
  volume?: number;
  compact?: boolean;
  analyzer?: TabAudioGraphAnalyzer | null;
  isLiveAudioGraph?: boolean;
  className?: string;
}

const SPECTRUM_PALETTE: Array<[number, number, number]> = [
  [34, 211, 238],  // Cyan #22D3EE (low / bass)
  [52, 211, 153],  // Emerald #34D399 (low-mid)
  [129, 140, 248], // Periwinkle #818CF8 (upper-mid)
  [245, 158, 11],  // Amber accent #F59E0B (highs / shimmer)
];

function lerpSpectrumColor(tNorm: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(0.9999, tNorm));
  const scaled = clamped * (SPECTRUM_PALETTE.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = SPECTRUM_PALETTE[idx];
  const b = SPECTRUM_PALETTE[idx + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

/**
 * Multi-band audio spectrum visualizer for melody / instrumental sections.
 * Uses real Web Audio AnalyserNode FFT frequency data when tab audio capture is active,
 * with silky continuous exponential attack/release envelopes across play/pause transitions.
 */
export const MelodySpectrumVisualizer: React.FC<MelodySpectrumVisualizerProps> = ({
  isPlaying,
  playbackRate = 1,
  volume = 100,
  compact = false,
  analyzer = null,
  isLiveAudioGraph = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    isPlaying,
    playbackRate,
    volume,
    analyzer,
    isLiveAudioGraph,
  });
  stateRef.current = { isPlaying, playbackRate, volume, analyzer, isLiveAudioGraph };

  const wakeDrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const barCount = compact ? 16 : 32;
    const restLevel = compact ? 0.08 : 0.055;
    const levels = new Float32Array(barCount).fill(restLevel);
    const smoothedInput = new Float32Array(barCount).fill(0);
    const peaks = new Float32Array(barCount).fill(restLevel);
    let activeEnvelope = stateRef.current.isPlaying ? 1 : 0;
    let width = 260;
    let height = compact ? 22 : 56;
    let rafId = 0;
    let phase = 0;
    let lastTime = performance.now();

    const resize = () => {
      const parent = canvas.parentElement;
      width = Math.max(120, Math.floor(parent?.clientWidth ?? 260));
      height = compact ? 22 : 56;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const {
        isPlaying: playing,
        playbackRate: rate,
        volume: vol,
        analyzer: activeAnalyzer,
        isLiveAudioGraph: liveAudio,
      } = stateRef.current;

      const reduceMotion =
        document.documentElement.getAttribute('data-reduce-motion') === 'true';
      const volScale = vol <= 0 ? 0.1 : 0.32 + (Math.min(100, vol) / 100) * 0.68;

      // Smooth asymmetrical envelope so Play swells in gently & Pause decays like a real VU meter
      const envTarget = playing ? 1 : 0;
      if (reduceMotion) {
        activeEnvelope = envTarget;
      } else {
        const envRate = envTarget > activeEnvelope ? 8.5 : 5.0;
        activeEnvelope += (envTarget - activeEnvelope) * (1 - Math.exp(-dt * envRate));
        if (Math.abs(activeEnvelope - envTarget) < 0.003) {
          activeEnvelope = envTarget;
        }
      }

      if ((playing || activeEnvelope > 0.02) && !reduceMotion) {
        phase += dt * rate;
      }

      // Sample real Web Audio AnalyserNode FFT if connected
      const realSample =
        liveAudio && activeAnalyzer ? activeAnalyzer.sampleSpectrum(barCount) : null;

      ctx.clearRect(0, 0, width, height);

      const gap = compact ? 2.5 : 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      const maxBarH = height - (compact ? 4 : 8);
      const baselineY = height - 2;

      let keepAnimating =
        activeEnvelope !== envTarget ||
        (liveAudio && Boolean(realSample)) ||
        playing;

      for (let i = 0; i < barCount; i++) {
        const normX = i / Math.max(1, barCount - 1);
        let rawTarget = restLevel;

        if (realSample) {
          // Real FFT audio graph path: zero synthetic waves; blend spatial neighbors gently
          const prev = realSample.bars[Math.max(0, i - 1)];
          const curr = realSample.bars[i];
          const next = realSample.bars[Math.min(barCount - 1, i + 1)];
          const blended = curr * 0.76 + prev * 0.12 + next * 0.12;
          // During pause, gently blend FFT level down by activeEnvelope so it glides smoothly to rest
          const liveLevel = restLevel + blended * (0.96 - restLevel);
          rawTarget =
            playing || activeEnvelope > 0.01
              ? restLevel + (liveLevel - restLevel) * Math.max(activeEnvelope, realSample.isAudible && !playing ? 0.35 : activeEnvelope)
              : restLevel;
        } else if (activeEnvelope > 0.005) {
          if (reduceMotion) {
            rawTarget =
              restLevel +
              (0.24 + Math.sin(i * 0.9) * 0.16) * volScale * activeEnvelope;
          } else {
            // Smooth preview equalizer when tab audio capture is not yet connected
            const bassPulse =
              Math.exp(-Math.pow((normX - 0.14) * 3.8, 2)) *
              (0.45 + 0.55 * Math.pow(Math.abs(Math.sin(phase * 3.1)), 1.6));
            const midWave =
              Math.exp(-Math.pow((normX - 0.48) * 2.7, 2)) *
              (0.42 + 0.58 * (0.5 + 0.5 * Math.sin(phase * 5.2 + i * 0.45)));
            const highSparkle =
              Math.exp(-Math.pow((normX - 0.84) * 3.4, 2)) *
              (0.28 + 0.72 * (0.5 + 0.5 * Math.cos(phase * 8.4 - i * 0.72)));
            const ripple =
              0.18 + 0.2 * Math.sin(phase * 4.3 + i * 0.62) * Math.cos(phase * 2.1 - i * 0.3);

            const shaped = Math.min(
              0.94,
              (bassPulse * 0.68 + midWave * 0.64 + highSparkle * 0.52 + ripple * 0.3) * volScale
            );
            rawTarget = restLevel + shaped * activeEnvelope;
          }
        }

        smoothedInput[i] = rawTarget;

        // Asymmetric ballistic attack / decay so transient beats punch cleanly while tails glide
        const attackRate = realSample ? 28 : 16;
        const releaseRate = realSample ? 10 : 6.2;
        const coeff =
          1 - Math.exp(-dt * (smoothedInput[i] > levels[i] ? attackRate : releaseRate));
        levels[i] += (smoothedInput[i] - levels[i]) * coeff;

        if (Math.abs(levels[i] - restLevel) > 0.008 && !playing) {
          keepAnimating = true;
        }

        if (levels[i] >= peaks[i]) {
          peaks[i] = levels[i];
        } else {
          peaks[i] = Math.max(levels[i], peaks[i] - dt * 0.46);
          if (peaks[i] - levels[i] > 0.01 && !playing) {
            keepAnimating = true;
          }
        }

        const x = i * (barWidth + gap);
        const h = Math.max(2, levels[i] * maxBarH);
        const y = baselineY - h;
        const [r, g, b] = lerpSpectrumColor(normX);

        const barAlpha = 0.28 + 0.64 * Math.min(1, activeEnvelope * 0.9 + (realSample?.isAudible ? 0.25 : 0));
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${barAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, Math.min(3, barWidth * 0.5));
        ctx.fill();

        // Floating peak-hold cap
        if (!compact && peaks[i] > restLevel + 0.05) {
          const capAlpha = Math.max(0, Math.min(0.85, (peaks[i] - restLevel) * 2.2));
          const peakY = baselineY - peaks[i] * maxBarH - 2.5;
          ctx.fillStyle = `rgba(248, 248, 250, ${capAlpha.toFixed(3)})`;
          ctx.fillRect(x, Math.max(1, peakY), barWidth, 1.5);
        }
      }

      if (!reduceMotion && keepAnimating) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    wakeDrawRef.current = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    return () => {
      wakeDrawRef.current = () => {};
      ro.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [compact]);

  // Wake persistent animation loop smoothly on play/pause/mode changes without resetting bar buffers
  useEffect(() => {
    wakeDrawRef.current();
  }, [isPlaying, isLiveAudioGraph, playbackRate, volume]);

  return (
    <div className={`w-full overflow-hidden ${className}`} aria-hidden="true">
      <canvas ref={canvasRef} className="block w-full" />
    </div>
  );
};
