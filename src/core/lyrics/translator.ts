import {
  CURATED_INDO_WORDS,
  getCachedIndoDefinitions,
  polishIndonesianGloss,
  setCachedIndoDefinitions,
} from './indoDictionary';
import { isKanaChar, isLearnableScriptChar } from './lrcParser';
import type { LanguageAdapter, LyricLine } from '../types';

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';

const COMPACT_PARTICLE_GLOSS: Record<string, string> = {
  的: '-nya',
  了: 'sudah',
  吗: '?',
  呢: '',
  吧: '',
  啊: '',
  呀: '',
  の: '-nya',
  は: '',
  が: '',
  を: '',
  に: 'di/ke',
  へ: 'ke',
  で: 'di',
  と: 'dan',
  も: 'juga',
  か: '?',
  よ: '',
  ね: '',
  な: '',
  わ: '',
  ぞ: '',
  ぜ: '',
};

const VERBOSE_META_RE =
  /^(?:indicates|used (?:after|before|to|as|for|in)|marks|denotes|particle (?:indicating|used\b|that)|sentence[- ]final particle|measure word for|classifier for|variant of|old variant of|abbr\.? for|abbreviation of|see also|same as)\b/i;

export function isStaleFallbackTranslation(text?: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.includes('Bacaan Kana:')) return true;
  if (trimmed.includes('Definisi kata belum ditemukan')) return true;
  const parts = trimmed.split(' · ');
  if (parts.length >= 3) {
    // Built from word-by-word dictionary fallback glosses joined by middot
    return true;
  }
  if (parts.length === 2 && parts.some((p) => VERBOSE_META_RE.test(p.trim()))) {
    return true;
  }
  return false;
}

function summarizeTokenGloss(word: string, adapter: LanguageAdapter): string {
  if (Object.prototype.hasOwnProperty.call(COMPACT_PARTICLE_GLOSS, word)) {
    return COMPACT_PARTICLE_GLOSS[word];
  }

  const lang: 'zh' | 'ja' = adapter.code === 'ja' ? 'ja' : 'zh';
  const curated = CURATED_INDO_WORDS[lang][word];
  if (curated && curated.length > 0) {
    const concise = curated[0].split(/[/(,]/)[0].trim();
    if (concise) return concise;
  }

  const cachedIndo = getCachedIndoDefinitions(word, lang);
  if (cachedIndo && cachedIndo.length > 0) {
    const concise = cachedIndo[0].split(/[/(,;]/)[0].trim();
    if (concise) return concise;
  }

  const detail = adapter.lookupWord(word);
  if (!detail || detail.definitions.length === 0) return '';

  const chars = Array.from(word);
  // Skip Kana-only phonetic fallbacks (e.g., "pipo", sound effects) so lyrics aren't cluttered
  if (detail.isFallback && chars.every((c) => isKanaChar(c))) {
    return '';
  }

  for (const rawDef of detail.definitions) {
    if (!rawDef || rawDef.startsWith('Bacaan Kana:') || rawDef.startsWith('Kana ·')) continue;
    if (rawDef.includes('Definisi kata belum ditemukan')) continue;

    // Split into sub-meanings and strip parenthetical grammar notes
    const clauses = rawDef
      .replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）/g, ' ')
      .split(/[;,/]/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const clause of clauses) {
      if (VERBOSE_META_RE.test(clause)) continue;
      // Remove leading "to " on verbs and trim to at most 2 concise words
      const cleaned = clause
        .replace(/^to\s+(?=[a-z])/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) continue;
      const words = cleaned.split(' ').slice(0, 2).join(' ');
      if (words) return words;
    }
  }

  return '';
}

function buildLocalGloss(line: LyricLine, adapter?: LanguageAdapter): string {
  if (!adapter?.isReady()) return '';
  const glosses: string[] = [];
  for (const tok of line.tokens) {
    if (!tok.isCjk) continue;
    const item = summarizeTokenGloss(tok.text, adapter);
    if (!item) continue;
    // Collapse consecutive identical glosses (e.g. repeated sound/filler words)
    if (glosses[glosses.length - 1]?.toLowerCase() === item.toLowerCase()) continue;
    glosses.push(item);
  }
  return glosses.join(' · ');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function translateBatchText(
  text: string,
  targetLang: 'id' | 'en',
  sourceLang: 'zh' | 'ja' = 'zh'
): Promise<string> {
  const url = new URL(TRANSLATE_URL);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', sourceLang === 'ja' ? 'ja' : 'zh-CN');
  url.searchParams.set('tl', targetLang);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', text);

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Translate failed: ${res.status}`);
  }
  const data = (await res.json()) as unknown[];
  const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
  return segments
    .map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
    .join('');
}

async function translateSingleWithRetry(
  text: string,
  targetLang: 'id' | 'en',
  sourceLang: 'zh' | 'ja'
): Promise<string> {
  try {
    return await translateBatchText(text, targetLang, sourceLang);
  } catch {
    await sleep(350);
    return translateBatchText(text, targetLang, sourceLang);
  }
}

const phraseTranslationCache = new Map<string, string>();

export async function translatePhrase(
  text: string,
  targetLang: 'id' | 'en' = 'id',
  sourceLang: 'zh' | 'ja' = 'zh'
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const cacheKey = `${sourceLang}:${targetLang}:${trimmed}`;
  const cached = phraseTranslationCache.get(cacheKey);
  if (cached) return cached;

  const rawTranslated = (await translateSingleWithRetry(trimmed, targetLang, sourceLang)).trim();
  const translated = targetLang === 'id' ? polishIndonesianGloss(rawTranslated) : rawTranslated;
  if (translated) {
    phraseTranslationCache.set(cacheKey, translated);
    if (targetLang === 'id') {
      setCachedIndoDefinitions(trimmed, sourceLang, [translated]);
    }
  }
  return translated;
}

export async function translateLyricLines(
  lines: LyricLine[],
  targetLang: 'id' | 'en' = 'id',
  fallbackAdapter?: LanguageAdapter,
  sourceLang?: 'zh' | 'ja'
): Promise<LyricLine[]> {
  const effectiveSource: 'zh' | 'ja' =
    sourceLang ?? (fallbackAdapter?.code === 'ja' ? 'ja' : 'zh');
  const needsTranslation = lines.filter(
    (l) =>
      (!l.translation ||
        l.translationIsFallback ||
        isStaleFallbackTranslation(l.translation)) &&
      Array.from(l.rawText).some(isLearnableScriptChar)
  );
  if (needsTranslation.length === 0) return lines;

  const translatedByIndex = new Map<number, { text: string; isFallback: boolean }>();
  const CHUNK_SIZE = 8;

  const fallbackSingleLines = async (chunk: LyricLine[]) => {
    // Limit concurrency to 2 so Google Translate doesn't rate-limit with 429
    for (let j = 0; j < chunk.length; j += 2) {
      const pair = chunk.slice(j, j + 2);
      await Promise.all(
        pair.map(async (line) => {
          try {
            const single = await translateSingleWithRetry(line.rawText, targetLang, effectiveSource);
            if (single.trim()) {
              translatedByIndex.set(line.index, { text: single.trim(), isFallback: false });
              return;
            }
          } catch {
            // Fall through to concise local gloss
          }
          const gloss = buildLocalGloss(line, fallbackAdapter);
          if (gloss) {
            translatedByIndex.set(line.index, { text: gloss, isFallback: true });
          } else if (line.translationIsFallback || isStaleFallbackTranslation(line.translation)) {
            translatedByIndex.set(line.index, { text: '', isFallback: true });
          }
        })
      );
      if (j + 2 < chunk.length) await sleep(80);
    }
  };

  for (let i = 0; i < needsTranslation.length; i += CHUNK_SIZE) {
    const chunk = needsTranslation.slice(i, i + CHUNK_SIZE);
    const joined = chunk.map((l) => l.rawText.replace(/\r?\n/g, ' ').trim()).join('\n');

    try {
      const translatedBlock = await translateBatchText(joined, targetLang, effectiveSource);
      const rawParts = translatedBlock.split(/\r?\n/).map((s) => s.trim());
      const splitLines =
        rawParts.length === chunk.length ? rawParts : rawParts.filter(Boolean);

      if (splitLines.length === chunk.length) {
        chunk.forEach((line, idx) => {
          if (splitLines[idx]) {
            translatedByIndex.set(line.index, { text: splitLines[idx], isFallback: false });
          }
        });
      } else {
        await fallbackSingleLines(chunk);
      }
    } catch {
      await fallbackSingleLines(chunk);
    }
  }

  return lines.map((line) => {
    const hit = translatedByIndex.get(line.index);
    if (!hit) return line;
    if (!hit.text) {
      return { ...line, translation: undefined, translationIsFallback: undefined };
    }
    return {
      ...line,
      translation: hit.text,
      translationIsFallback: hit.isFallback ? true : undefined,
    };
  });
}
