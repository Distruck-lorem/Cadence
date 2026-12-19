export interface TtsSpeakOptions {
  rate?: number;
  lang?: 'zh-CN' | 'zh-TW' | 'ja-JP';
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason?: string) => void;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;
let pendingTimer: number | null = null;
let speakSeq = 0;

export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function ensureTtsVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!isTtsSupported()) return Promise.resolve([]);
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = window.setTimeout(finish, 800);
    window.speechSynthesis.addEventListener(
      'voiceschanged',
      () => {
        window.clearTimeout(timer);
        finish();
      },
      { once: true }
    );
  });
}

export function findSpeechVoice(
  preferredLang: 'zh-CN' | 'zh-TW' | 'ja-JP' = 'zh-CN'
): SpeechSynthesisVoice | null {
  if (!isTtsSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const normalized = preferredLang.toLowerCase();
  const exact = voices.find((v) => v.lang.toLowerCase() === normalized);
  if (exact) return exact;

  if (normalized.startsWith('ja')) {
    const ja = voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
    if (ja) return ja;
    return voices.find((v) => /haruka|ayumi|ichiro|sayaka|kyoko|otoya|japanese/i.test(v.name)) ?? null;
  }

  const zh = voices.find((v) => v.lang.toLowerCase().startsWith('zh') || v.lang.toLowerCase().startsWith('cmn'));
  if (zh) return zh;

  const byName = voices.find((v) => /huihui|ting-ting|yaoyao|kangkang|chinese|mandarin/i.test(v.name));
  return byName ?? null;
}

export function stopTts(): void {
  speakSeq += 1;
  if (pendingTimer !== null) {
    window.clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  activeUtterance = null;
  if (!isTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakMandarin(text: string, options: TtsSpeakOptions = {}): boolean {
  if (!isTtsSupported() || !text.trim()) {
    options.onError?.('Browser tidak mendukung Web Speech TTS.');
    return false;
  }

  const seq = ++speakSeq;
  if (pendingTimer !== null) {
    window.clearTimeout(pendingTimer);
    pendingTimer = null;
  }

  const synth = window.speechSynthesis;
  const wasBusy = synth.speaking || synth.pending;
  if (wasBusy) {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
  }

  const startUtterance = () => {
    if (seq !== speakSeq) return;
    const utterance = new SpeechSynthesisUtterance(text);
    const lang = options.lang ?? 'zh-CN';
    utterance.lang = lang;
    utterance.rate = options.rate ?? 0.9;
    utterance.volume = 1;

    const voice = findSpeechVoice(lang);
    if (voice) {
      utterance.voice = voice;
    }

    // Retain reference until playback completes to prevent Chromium GC cancellation
    activeUtterance = utterance;

    utterance.onstart = () => {
      if (seq === speakSeq) options.onStart?.();
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      if (seq === speakSeq) options.onEnd?.();
    };
    utterance.onerror = (ev) => {
      if (activeUtterance === utterance) activeUtterance = null;
      const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error;
      if (errCode === 'canceled' || errCode === 'interrupted') return;
      if (seq === speakSeq) options.onError?.(errCode || 'synthesis-failed');
    };

    try {
      if (synth.paused) synth.resume();
      synth.speak(utterance);
    } catch {
      activeUtterance = null;
      options.onError?.('Gagal memanggil speechSynthesis.');
    }
  };

  // Chromium drops utterances when cancel() and speak() execute on the exact same tick
  if (wasBusy) {
    pendingTimer = window.setTimeout(() => {
      pendingTimer = null;
      startUtterance();
    }, 45);
  } else {
    startUtterance();
  }

  return true;
}
