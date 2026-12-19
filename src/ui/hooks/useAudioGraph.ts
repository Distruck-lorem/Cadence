import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TabAudioGraphAnalyzer,
  isTabAudioCaptureSupported,
  type AudioGraphTelemetry,
} from '../../core/audio/audioGraphService';

const IDLE_TELEMETRY: AudioGraphTelemetry = {
  isConnected: false,
  isAudible: false,
  rms: 0,
  bass: 0,
  midVocal: 0,
  treble: 0,
  peakDb: -72,
  vocalQuietSec: 0,
};

export interface UseAudioGraphReturn {
  supported: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  errorMsg: string | null;
  telemetry: AudioGraphTelemetry;
  analyzer: TabAudioGraphAnalyzer;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  clearError: () => void;
}

/**
 * React hook managing a persistent Web Audio AnalyserNode graph from browser Tab Audio capture.
 * Provides 60fps zero-rerender FFT access via `analyzer.sampleSpectrum(n)` for Canvas visualizers
 * plus lightweight ~8Hz acoustic telemetry (RMS, bass/mid/treble, vocal pause duration) for lyric sync.
 */
export function useAudioGraph(isPlaying: boolean, trackTelemetry = true): UseAudioGraphReturn {
  const analyzerRef = useRef<TabAudioGraphAnalyzer | null>(null);
  if (!analyzerRef.current) {
    analyzerRef.current = new TabAudioGraphAnalyzer();
  }

  const supported = isTabAudioCaptureSupported();
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<AudioGraphTelemetry>(IDLE_TELEMETRY);

  const vocalPeakRef = useRef(0.15);
  const quietSinceRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const disconnect = useCallback(() => {
    analyzerRef.current?.disconnect();
    vocalPeakRef.current = 0.15;
    quietSinceRef.current = null;
    setIsConnected(false);
    setTelemetry(IDLE_TELEMETRY);
  }, []);

  const connect = useCallback(async () => {
    if (!supported) {
      setErrorMsg(
        'Audio Graph tab hanya didukung di browser desktop modern (Chrome / Edge).'
      );
      return false;
    }
    if (isConnecting) return false;

    setIsConnecting(true);
    setErrorMsg(null);
    vocalPeakRef.current = 0.15;
    quietSinceRef.current = null;

    try {
      await analyzerRef.current!.connect(() => {
        setIsConnected(false);
        setTelemetry(IDLE_TELEMETRY);
      });
      setIsConnected(true);
      return true;
    } catch (err) {
      const domErr = err as { name?: string; message?: string };
      if (domErr?.name === 'NotAllowedError') {
        setErrorMsg('Izin tangkap audio tab dibatalkan. Klik lagi jika ingin mengaktifkan.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal menghubungkan Audio Graph tab.'
        );
      }
      setIsConnected(false);
      return false;
    } finally {
      setIsConnecting(false);
    }
  }, [supported, isConnecting]);

  // Lightweight ~8Hz acoustic telemetry monitor (computes vocalQuietSec & live dBFS)
  useEffect(() => {
    if (!isConnected || !trackTelemetry) {
      if (!isConnected) {
        setTelemetry(IDLE_TELEMETRY);
      }
      return;
    }

    const timer = window.setInterval(() => {
      const sample = analyzerRef.current?.sampleSpectrum(16);
      if (!sample) return;

      const now = performance.now();
      // Track rolling vocal-band peak when music is active
      if (sample.midVocal > vocalPeakRef.current) {
        vocalPeakRef.current += (sample.midVocal - vocalPeakRef.current) * 0.25;
      } else {
        vocalPeakRef.current = Math.max(0.14, vocalPeakRef.current * 0.99);
      }

      const dipThreshold = Math.max(0.08, vocalPeakRef.current * 0.42);
      const isVocalDip = !sample.isAudible || sample.midVocal < dipThreshold;

      let vocalQuietSec = 0;
      if (isPlayingRef.current && isVocalDip) {
        if (quietSinceRef.current === null) {
          quietSinceRef.current = now;
        }
        vocalQuietSec = (now - quietSinceRef.current) / 1000;
      } else {
        quietSinceRef.current = null;
      }

      setTelemetry({
        isConnected: true,
        isAudible: sample.isAudible,
        rms: sample.rms,
        bass: sample.bass,
        midVocal: sample.midVocal,
        treble: sample.treble,
        peakDb: sample.peakDb,
        vocalQuietSec,
      });
    }, 125);

    return () => window.clearInterval(timer);
  }, [isConnected, trackTelemetry]);

  useEffect(() => {
    return () => {
      analyzerRef.current?.disconnect();
    };
  }, []);

  return {
    supported,
    isConnected,
    isConnecting,
    errorMsg,
    telemetry,
    analyzer: analyzerRef.current,
    connect,
    disconnect,
    clearError: () => setErrorMsg(null),
  };
}
