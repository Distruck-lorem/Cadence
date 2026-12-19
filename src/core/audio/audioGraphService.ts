export interface LogBandBin {
  startBin: number;
  endBin: number;
  exactBin: number;
  weightTilt: number;
}

export interface AudioGraphSample {
  bars: Float32Array;
  rms: number;
  bass: number;
  midVocal: number;
  treble: number;
  vocalRatio: number;
  isAudible: boolean;
  peakDb: number;
}

export interface AudioGraphTelemetry {
  isConnected: boolean;
  isAudible: boolean;
  rms: number;
  bass: number;
  midVocal: number;
  treble: number;
  peakDb: number;
  vocalQuietSec: number;
}

interface ChromiumDisplayMediaStreamOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
}

interface ChromiumAudioTrackConstraints extends MediaTrackConstraints {
  suppressLocalAudioPlayback?: boolean;
}

export function isTabAudioCaptureSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const hasDisplayMedia =
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const hasAudioCtx =
    typeof window.AudioContext !== 'undefined' ||
    typeof (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext !== 'undefined';
  return hasDisplayMedia && hasAudioCtx;
}

/**
 * Pre-computes logarithmic frequency bands (48 Hz – 14.5 kHz) aligned to human hearing
 * so low frequencies aren't squeezed into 1–2 linear FFT bars.
 */
export function buildLogBandBins(
  barCount: number,
  sampleRate: number,
  fftSize: number,
  fMin = 48,
  fMax = 14500
): LogBandBin[] {
  const safeCount = Math.max(4, barCount);
  const binCount = Math.max(8, Math.floor(fftSize / 2));
  const nyquist = Math.max(2000, sampleRate / 2);
  const maxFreq = Math.min(fMax, nyquist * 0.94);
  const binHz = sampleRate / fftSize;

  const bands: LogBandBin[] = [];
  for (let i = 0; i < safeCount; i++) {
    const t0 = i / safeCount;
    const t1 = (i + 1) / safeCount;
    const lowHz = fMin * Math.pow(maxFreq / fMin, t0);
    const highHz = fMin * Math.pow(maxFreq / fMin, t1);
    const centerHz = Math.sqrt(lowHz * highHz);

    const exactBin = Math.min(binCount - 1, Math.max(0, centerHz / binHz));
    const startBin = Math.min(binCount - 1, Math.max(0, Math.floor(lowHz / binHz)));
    const endBin = Math.min(binCount - 1, Math.max(startBin, Math.ceil(highHz / binHz)));

    // Gentle high-frequency compensation so acoustic highs remain expressive alongside bass
    const normX = i / Math.max(1, safeCount - 1);
    const weightTilt = 0.86 + Math.pow(normX, 0.85) * 0.34;

    bands.push({ startBin, endBin, exactBin, weightTilt });
  }
  return bands;
}

/**
 * Converts raw Web Audio AnalyserNode frequency + time-domain buffers into normalized spectrum bars
 * and multi-band acoustic energy metrics (Bass / Mid-Vocal / Treble / RMS / Peak dBFS).
 */
export function analyzeFrequencyBuffers(
  freqBins: Uint8Array,
  timeBins: Uint8Array,
  bandBins: LogBandBin[],
  sampleRate = 48000,
  fftSize = 1024,
  rollingPeakRef?: { value: number },
  outBars?: Float32Array
): AudioGraphSample {
  const barCount = bandBins.length;
  const bars = outBars && outBars.length === barCount ? outBars : new Float32Array(barCount);

  // 1. Time-domain true RMS energy
  let sumSq = 0;
  const timeLen = Math.max(1, timeBins.length);
  for (let i = 0; i < timeLen; i++) {
    const centered = (timeBins[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.min(1, Math.sqrt(sumSq / timeLen) * 1.9);

  // 2. Auto-gain headroom tracker (lets moderate YT playback volumes display lively dynamics
  //    while never inventing fake energy on digital silence)
  let rawMax = 0;
  const binCount = freqBins.length;
  const binHz = sampleRate / fftSize;

  for (let i = 0; i < barCount; i++) {
    const b = bandBins[i];
    let val = 0;
    if (b.startBin === b.endBin) {
      const idx0 = Math.min(binCount - 1, Math.floor(b.exactBin));
      const idx1 = Math.min(binCount - 1, idx0 + 1);
      const frac = Math.max(0, Math.min(1, b.exactBin - idx0));
      val = (freqBins[idx0] * (1 - frac) + freqBins[idx1] * frac) / 255;
    } else {
      let sum = 0;
      let peak = 0;
      let count = 0;
      for (let k = b.startBin; k <= b.endBin && k < binCount; k++) {
        const n = freqBins[k] / 255;
        sum += n;
        if (n > peak) peak = n;
        count++;
      }
      const avg = count > 0 ? sum / count : 0;
      val = avg * 0.42 + peak * 0.58;
    }
    const weighted = Math.min(1, val * b.weightTilt);
    bars[i] = weighted;
    if (weighted > rawMax) rawMax = weighted;
  }

  let gain = 1;
  if (rollingPeakRef) {
    if (rawMax > rollingPeakRef.value) {
      rollingPeakRef.value += (rawMax - rollingPeakRef.value) * 0.35;
    } else {
      rollingPeakRef.value = Math.max(0.28, rollingPeakRef.value * 0.992);
    }
    gain = Math.min(1.85, Math.max(1.0, 0.86 / Math.max(0.28, rollingPeakRef.value)));
  }

  // Silence gate prevents quantization noise floor flicker
  const silenceGate = rms < 0.008 && rawMax < 0.04;
  for (let i = 0; i < barCount; i++) {
    bars[i] = silenceGate ? 0 : Math.min(1, Math.pow(bars[i] * gain, 1.06));
  }

  // 3. Real spectral zone energy (Bass 48-200Hz, Vocal/Mid 300-3200Hz, Treble 4k-14.5kHz)
  const bandEnergy = (hzLow: number, hzHigh: number): number => {
    const start = Math.max(0, Math.floor(hzLow / binHz));
    const end = Math.min(binCount - 1, Math.ceil(hzHigh / binHz));
    if (end < start) return 0;
    let total = 0;
    let maxV = 0;
    let n = 0;
    for (let k = start; k <= end; k++) {
      const v = freqBins[k] / 255;
      total += v;
      if (v > maxV) maxV = v;
      n++;
    }
    const mean = n > 0 ? total / n : 0;
    return silenceGate ? 0 : Math.min(1, (mean * 0.55 + maxV * 0.45) * gain);
  };

  const bass = bandEnergy(48, 200);
  const midVocal = bandEnergy(300, 3200);
  const treble = bandEnergy(4000, 14500);
  const sumBands = bass + midVocal + treble + 1e-5;
  const vocalRatio = silenceGate ? 0 : midVocal / sumBands;

  const isAudible = !silenceGate && (rms >= 0.012 || rawMax >= 0.06);
  const clampedRms = Math.max(1e-4, Math.min(1, sumSq > 0 ? Math.sqrt(sumSq / timeLen) : 1e-4));
  const peakDb = silenceGate ? -72 : Math.max(-72, Math.min(0, Math.round(20 * Math.log10(clampedRms))));

  return {
    bars,
    rms: silenceGate ? 0 : rms,
    bass,
    midVocal,
    treble,
    vocalRatio,
    isAudible,
    peakDb,
  };
}

/**
 * Attaches a non-intrusive Web Audio AnalyserNode graph to live browser tab audio
 * captured via user-consented Screen/Tab Share (`getDisplayMedia`), without routing
 * back to speakers so there is zero double audio or echo.
 */
export class TabAudioGraphAnalyzer {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Uint8Array<ArrayBuffer> | null = null;
  private cachedBands = new Map<number, LogBandBin[]>();
  private cachedBars = new Map<number, Float32Array>();
  private rollingPeakRef = { value: 0.5 };
  private onDisconnectCb: (() => void) | null = null;

  public isActive(): boolean {
    return Boolean(this.audioCtx && this.analyser && this.stream);
  }

  public async connect(onDisconnect?: () => void): Promise<{ sampleRate: number }> {
    if (!isTabAudioCaptureSupported()) {
      throw new Error(
        'Browser ini belum mendukung tangkapan Audio Graph tab (perlu browser desktop modern seperti Chrome / Edge).'
      );
    }

    this.disconnect();
    this.onDisconnectCb = onDisconnect ?? null;

    const audioConstraints: ChromiumAudioTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      suppressLocalAudioPlayback: false,
    };

    const opts: ChromiumDisplayMediaStreamOptions = {
      video: {
        width: { ideal: 32, max: 64 },
        height: { ideal: 18, max: 36 },
        frameRate: { ideal: 1, max: 5 },
      },
      audio: audioConstraints,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      systemAudio: 'include',
    };

    const stream = await navigator.mediaDevices.getDisplayMedia(opts);
    const audioTracks = stream.getAudioTracks();

    if (audioTracks.length === 0) {
      for (const t of stream.getTracks()) t.stop();
      throw new Error(
        "Audio tab tidak ikut dibagikan. Pilih tab ini lalu pastikan 'Bagikan audio tab' aktif."
      );
    }

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtxCtor({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const audioOnlyStream = new MediaStream([audioTracks[0]]);
    const source = ctx.createMediaStreamSource(audioOnlyStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.68;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -16;

    // Passive side-chain tap only (never connect to ctx.destination to avoid double audio)
    source.connect(analyser);

    this.stream = stream;
    this.audioCtx = ctx;
    this.sourceNode = source;
    this.analyser = analyser;
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.timeBins = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.rollingPeakRef.value = 0.5;
    this.cachedBands.clear();
    this.cachedBars.clear();

    const handleEnded = () => {
      const cb = this.onDisconnectCb;
      this.disconnect();
      cb?.();
    };
    audioTracks[0].addEventListener('ended', handleEnded, { once: true });
    for (const vt of stream.getVideoTracks()) {
      vt.addEventListener('ended', handleEnded, { once: true });
    }

    return { sampleRate: ctx.sampleRate };
  }

  public sampleSpectrum(barCount: number): AudioGraphSample | null {
    if (!this.analyser || !this.audioCtx || !this.freqBins || !this.timeBins) {
      return null;
    }

    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    this.analyser.getByteFrequencyData(this.freqBins);
    this.analyser.getByteTimeDomainData(this.timeBins);

    let bands = this.cachedBands.get(barCount);
    if (!bands) {
      bands = buildLogBandBins(barCount, this.audioCtx.sampleRate, this.analyser.fftSize);
      this.cachedBands.set(barCount, bands);
    }

    let outBars = this.cachedBars.get(barCount);
    if (!outBars) {
      outBars = new Float32Array(barCount);
      this.cachedBars.set(barCount, outBars);
    }

    return analyzeFrequencyBuffers(
      this.freqBins,
      this.timeBins,
      bands,
      this.audioCtx.sampleRate,
      this.analyser.fftSize,
      this.rollingPeakRef,
      outBars
    );
  }

  public disconnect(): void {
    this.onDisconnectCb = null;
    try {
      this.sourceNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.analyser?.disconnect();
    } catch {
      // ignore
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    this.sourceNode = null;
    this.analyser = null;
    this.audioCtx = null;
    this.stream = null;
    this.freqBins = null;
    this.timeBins = null;
    this.cachedBands.clear();
    this.cachedBars.clear();
  }
}
