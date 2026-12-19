import { isCjkChar, isJapaneseScriptChar, isKanaChar, isKatakanaChar } from '../lyrics/lrcParser';
import { getCachedDataset, setCachedDataset } from '../storage/db';
import type {
  CharBreakdown,
  CharComponent,
  LanguageAdapter,
  LyricToken,
  WordDetail,
} from '../types';
import type { HanziDecompMap } from './mandarinAdapter';
import { IDS_OPERATORS, KANGXI_RADICAL_MEANINGS } from './radicals';
import { kanaToRomaji, katakanaToHiragana } from './romaji';

export type JmdictTuple = [string, string[]];
export type JmdictMap = Record<string, JmdictTuple[]>;

export interface KanjidicEntry {
  r?: string[]; // onyomi/kunyomi readings (okurigana dot e.g. わら.う)
  m?: string[]; // English meanings
}
export type KanjidicMap = Record<string, KanjidicEntry>;

const MAX_JP_WORD_LEN = 10;

const JAPANESE_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'へ', 'で', 'と', 'も', 'の', 'や', 'か', 'な', 'よ', 'ね', 'わ', 'さ', 'ぞ', 'ぜ',
]);

const COMMON_MULTI_KANA_TOKENS = [
  'だから', 'だけど', 'けれど', 'けれども', 'しかし', 'そして', 'それで', 'それから', 'それでは',
  'あなた', 'わたし', 'ぼく', 'きみ', 'みんな', 'だれか', 'なにか', 'どこか', 'いつか',
  'いつも', 'ずっと', 'もっと', 'きっと', 'たぶん', 'まるで', 'まるで', 'やっぱり', 'やはり',
  'ありがとう', 'さようなら', 'さよなら', 'おはよう', 'おやすみ', 'ごめん', 'すみません',
  'どれほど', 'どんな', 'こんな', 'そんな', 'あんな', 'どこ', 'ここ', 'そこ', 'あそこ',
  'いつ', 'なぜ', 'どうして', 'なに', 'なん', 'ただ', 'まだ', 'もう', 'また', 'いま',
  'から', 'まで', 'より', 'ほど', 'だけ', 'ばかり', 'ながら', 'ように', 'ために',
  'のに', 'ので', 'ても', 'でも', 'では', 'には', 'とは', 'へは', 'かも',
];

const INFLECTION_RULES: Array<{
  surfaceSuffix: string;
  readingSuffix: string;
  dictEndings: string[];
}> = [
  { surfaceSuffix: 'ている', readingSuffix: 'ている', dictEndings: ['る', ''] },
  { surfaceSuffix: 'ていた', readingSuffix: 'ていた', dictEndings: ['る', ''] },
  { surfaceSuffix: 'てる', readingSuffix: 'てる', dictEndings: ['る', ''] },
  { surfaceSuffix: 'てた', readingSuffix: 'てた', dictEndings: ['る', ''] },
  { surfaceSuffix: 'てない', readingSuffix: 'てない', dictEndings: ['る', ''] },
  { surfaceSuffix: 'られる', readingSuffix: 'られる', dictEndings: ['る'] },
  { surfaceSuffix: 'させる', readingSuffix: 'させる', dictEndings: ['る'] },
  { surfaceSuffix: 'かった', readingSuffix: 'かった', dictEndings: ['い'] },
  { surfaceSuffix: 'くない', readingSuffix: 'くない', dictEndings: ['い'] },
  { surfaceSuffix: 'ました', readingSuffix: 'ました', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'ません', readingSuffix: 'ません', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'ます', readingSuffix: 'ます', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'ない', readingSuffix: 'ない', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'なく', readingSuffix: 'なく', dictEndings: ['い', 'る', 'う'] },
  { surfaceSuffix: 'って', readingSuffix: 'って', dictEndings: ['う', 'つ', 'る'] },
  { surfaceSuffix: 'った', readingSuffix: 'った', dictEndings: ['う', 'つ', 'る'] },
  { surfaceSuffix: 'いて', readingSuffix: 'いて', dictEndings: ['く'] },
  { surfaceSuffix: 'いた', readingSuffix: 'いた', dictEndings: ['く'] },
  { surfaceSuffix: 'いで', readingSuffix: 'いで', dictEndings: ['ぐ'] },
  { surfaceSuffix: 'いだ', readingSuffix: 'いだ', dictEndings: ['ぐ'] },
  { surfaceSuffix: 'して', readingSuffix: 'して', dictEndings: ['す', 'する'] },
  { surfaceSuffix: 'した', readingSuffix: 'した', dictEndings: ['す', 'する'] },
  { surfaceSuffix: 'んで', readingSuffix: 'んで', dictEndings: ['む', 'ぶ', 'ぬ'] },
  { surfaceSuffix: 'んだ', readingSuffix: 'んだ', dictEndings: ['む', 'ぶ', 'ぬ'] },
  { surfaceSuffix: 'たい', readingSuffix: 'たい', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'れば', readingSuffix: 'れば', dictEndings: ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む'] },
  { surfaceSuffix: 'て', readingSuffix: 'て', dictEndings: ['る'] },
  { surfaceSuffix: 'た', readingSuffix: 'た', dictEndings: ['る'] },
  { surfaceSuffix: 'く', readingSuffix: 'く', dictEndings: ['い'] },
];

// Godan verb i-stem to u-stem map for -ます / -たい matches (e.g. 会います -> 会う)
const I_TO_U_ENDING: Record<string, { uChar: string; iKana: string }> = {
  う: { uChar: 'う', iKana: 'い' },
  く: { uChar: 'く', iKana: 'き' },
  ぐ: { uChar: 'ぐ', iKana: 'ぎ' },
  す: { uChar: 'す', iKana: 'し' },
  つ: { uChar: 'つ', iKana: 'ち' },
  ぬ: { uChar: 'ぬ', iKana: 'に' },
  ぶ: { uChar: 'ぶ', iKana: 'び' },
  む: { uChar: 'む', iKana: 'み' },
  る: { uChar: 'る', iKana: 'り' },
};

export function createJapaneseAdapter(
  initialJmdict: JmdictMap = {},
  initialKanjidic: KanjidicMap = {},
  initialDecomp: HanziDecompMap = {}
): LanguageAdapter & {
  setDatasets(jmdict: JmdictMap, kanjidic: KanjidicMap, decomp?: HanziDecompMap): void;
  getTokenPinyin(word: string): string;
} {
  let jmdict: JmdictMap = initialJmdict;
  let kanjidic: KanjidicMap = initialKanjidic;
  let decomp: HanziDecompMap = initialDecomp;
  let ready = Object.keys(initialJmdict).length > 0 || Object.keys(initialKanjidic).length > 0;
  let initPromise: Promise<void> | null = null;
  const readingCache = new Map<string, { kana: string; romaji: string }>();

  function setDatasets(
    nextJmdict: JmdictMap,
    nextKanjidic: KanjidicMap,
    nextDecomp?: HanziDecompMap
  ): void {
    jmdict = nextJmdict;
    kanjidic = nextKanjidic;
    if (nextDecomp) decomp = nextDecomp;
    readingCache.clear();
    ready = Object.keys(jmdict).length > 0 || Object.keys(kanjidic).length > 0;
  }

  async function init(onProgress?: (progress: number, label: string) => void): Promise<void> {
    if (ready) return;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        onProgress?.(10, 'Memeriksa cache kamus Jepang lokal...');
        const [cachedJm, cachedKd, cachedDecomp] = await Promise.all([
          getCachedDataset<JmdictMap>('jmdict'),
          getCachedDataset<KanjidicMap>('kanjidic'),
          getCachedDataset<HanziDecompMap>('hanziDecomp'),
        ]);

        if (cachedJm && cachedKd) {
          setDatasets(cachedJm, cachedKd, cachedDecomp ?? {});
          onProgress?.(100, 'Kamus Jepang siap dari cache lokal.');
          return;
        }

        onProgress?.(25, 'Mengunduh data Kanji Jepang (KANJIDIC)...');
        const [kdData, decompData] = await Promise.all([
          cachedKd ??
            fetch('/data/kanjidic-compact.json').then((res) => {
              if (!res.ok) throw new Error(`Gagal memuat kanjidic-compact.json (${res.status})`);
              return res.json() as Promise<KanjidicMap>;
            }),
          cachedDecomp ??
            fetch('/data/hanzi-decomp.json')
              .then((res) => (res.ok ? (res.json() as Promise<HanziDecompMap>) : {}))
              .catch(() => ({} as HanziDecompMap)),
        ]);

        if (!cachedKd) await setCachedDataset('kanjidic', kdData);
        if (!cachedDecomp && Object.keys(decompData).length > 0) {
          await setCachedDataset('hanziDecomp', decompData);
        }

        onProgress?.(60, 'Mengunduh kamus Jepang JMdict...');
        const jmData: JmdictMap =
          cachedJm ??
          (await fetch('/data/jmdict-compact.json').then((res) => {
            if (!res.ok) throw new Error(`Gagal memuat jmdict-compact.json (${res.status})`);
            return res.json() as Promise<JmdictMap>;
          }));

        if (!cachedJm) await setCachedDataset('jmdict', jmData);

        setDatasets(jmData, kdData, decompData);
        onProgress?.(100, 'Kamus Jepang & Romaji siap!');
      } catch (err) {
        initPromise = null;
        throw err;
      }
    })();

    return initPromise;
  }

  function matchInflectedWord(candidate: string): {
    dictKey: string;
    kanaReading: string;
    defs: string[];
  } | null {
    if (candidate.length < 2) return null;
    if (!Array.from(candidate).some((c) => isCjkChar(c) || isKanaChar(c))) return null;

    for (const rule of INFLECTION_RULES) {
      if (!candidate.endsWith(rule.surfaceSuffix)) continue;
      const stem = candidate.slice(0, candidate.length - rule.surfaceSuffix.length);
      if (!stem || !Array.from(stem).some(isCjkChar)) continue;

      for (const ending of rule.dictEndings) {
        // Handle する verbs (e.g., 愛して -> 愛 + する)
        const dictKey = ending === 'する' ? `${stem}する` : `${stem}${ending}`;
        const entries = jmdict[dictKey];
        if (!entries || entries.length === 0) continue;

        const baseKana = entries[0][0];
        let conjugatedKana = '';

        if (ending === 'する' && baseKana.endsWith('する')) {
          conjugatedKana = baseKana.slice(0, -2) + rule.readingSuffix;
        } else if (ending === '' || !ending) {
          conjugatedKana = baseKana + rule.readingSuffix;
        } else if (
          (rule.surfaceSuffix === 'ます' ||
            rule.surfaceSuffix === 'ました' ||
            rule.surfaceSuffix === 'ません' ||
            rule.surfaceSuffix === 'たい') &&
          I_TO_U_ENDING[ending] &&
          baseKana.endsWith(ending)
        ) {
          const iStem = ending === 'る' && baseKana.length >= 2 && /[えけげせぜてでねへべめれえ]$/.test(baseKana.slice(-2, -1))
            ? ''
            : I_TO_U_ENDING[ending].iKana;
          conjugatedKana = baseKana.slice(0, -1) + iStem + rule.readingSuffix;
        } else if (baseKana.endsWith(ending)) {
          conjugatedKana = baseKana.slice(0, -ending.length) + rule.readingSuffix;
        } else {
          continue;
        }

        return {
          dictKey,
          kanaReading: conjugatedKana,
          defs: entries[0][1],
        };
      }
    }
    return null;
  }

  function tokenize(text: string): LyricToken[] {
    const tokens: LyricToken[] = [];
    const chars = Array.from(text);
    let i = 0;

    while (i < chars.length) {
      if (!isJapaneseScriptChar(chars[i])) {
        let nonJp = chars[i];
        i++;
        while (i < chars.length && !isJapaneseScriptChar(chars[i])) {
          nonJp += chars[i];
          i++;
        }
        tokens.push({ text: nonJp, isCjk: false });
        continue;
      }

      // Keep contiguous Katakana words grouped cleanly (e.g., ストーリー, アイドル)
      if (isKatakanaChar(chars[i])) {
        let j = i + 1;
        while (j < chars.length && isKatakanaChar(chars[j])) {
          j++;
        }
        const kataWord = chars.slice(i, j).join('');
        tokens.push({ text: kataWord, isCjk: true });
        i = j;
        continue;
      }

      // Greedy longest-match against JMdict (including inflected Kanji+Kana lyric words)
      let matchedWord = '';
      const maxLen = Math.min(MAX_JP_WORD_LEN, chars.length - i);

      for (let len = maxLen; len >= 2; len--) {
        const sliceChars = chars.slice(i, i + len);
        if (sliceChars.some((c) => !isJapaneseScriptChar(c))) continue;
        const candidate = sliceChars.join('');
        const hasKanji = sliceChars.some((c) => isCjkChar(c) || c === '々');

        if (jmdict[candidate]) {
          // If candidate is pure Hiragana, avoid swallowing standalone leading case particles
          if (hasKanji || COMMON_MULTI_KANA_TOKENS.includes(candidate) || !JAPANESE_PARTICLES.has(sliceChars[0])) {
            matchedWord = candidate;
            break;
          }
        }

        if (hasKanji && matchInflectedWord(candidate)) {
          matchedWord = candidate;
          break;
        }
      }

      if (matchedWord) {
        tokens.push({ text: matchedWord, isCjk: true });
        i += Array.from(matchedWord).length;
        continue;
      }

      // Check known multi-char Hiragana words/conjunctions when JMdict isn't loaded yet
      if (isKanaChar(chars[i])) {
        const rem = chars.slice(i, Math.min(chars.length, i + 6)).join('');
        const commonMatch = COMMON_MULTI_KANA_TOKENS.find((w) => rem.startsWith(w));
        if (commonMatch) {
          tokens.push({ text: commonMatch, isCjk: true });
          i += Array.from(commonMatch).length;
          continue;
        }

        if (JAPANESE_PARTICLES.has(chars[i])) {
          tokens.push({ text: chars[i], isCjk: true });
          i++;
          continue;
        }

        // Group consecutive non-particle Hiragana cleanly
        let k = i + 1;
        while (k < chars.length && isKanaChar(chars[k]) && !isKatakanaChar(chars[k])) {
          if (JAPANESE_PARTICLES.has(chars[k])) break;
          const tail = chars.slice(k, Math.min(chars.length, k + 6)).join('');
          if (COMMON_MULTI_KANA_TOKENS.some((w) => tail.startsWith(w))) break;
          if (k + 1 < chars.length && jmdict[chars.slice(k, k + 2).join('')]) break;
          k++;
        }
        tokens.push({ text: chars.slice(i, Math.max(i + 1, k)).join(''), isCjk: true });
        i = Math.max(i + 1, k);
        continue;
      }

      // Single Kanji (or Kanji + okurigana not found in compound)
      tokens.push({ text: chars[i], isCjk: true });
      i++;
    }

    return tokens;
  }

  function pickBestKanjiReading(ch: string): string {
    const kd = kanjidic[ch];
    if (!kd?.r || kd.r.length === 0) return '';
    // Prefer kunyomi (hiragana) or clean onyomi root without okurigana suffix
    const first = kd.r[0].split('.')[0];
    return katakanaToHiragana(first);
  }

  function resolveReading(word: string): { kana: string; romaji: string } {
    const cached = readingCache.get(word);
    if (cached) return cached;

    const trimmed = word.trim();
    if (!trimmed) return { kana: '', romaji: '' };

    const chars = Array.from(trimmed);
    if (chars.every((c) => isKanaChar(c))) {
      const res = {
        kana: trimmed,
        romaji: kanaToRomaji(trimmed, { asToken: true }),
      };
      readingCache.set(word, res);
      return res;
    }

    const direct = jmdict[trimmed]?.[0];
    if (direct) {
      const res = {
        kana: direct[0],
        romaji: kanaToRomaji(direct[0]),
      };
      readingCache.set(word, res);
      return res;
    }

    const inflected = matchInflectedWord(trimmed);
    if (inflected) {
      const res = {
        kana: inflected.kanaReading,
        romaji: kanaToRomaji(inflected.kanaReading),
      };
      readingCache.set(word, res);
      return res;
    }

    // Fallback: assemble per-character readings
    let kanaOut = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (isKanaChar(ch)) {
        kanaOut += ch;
      } else if (ch === '々' && i > 0) {
        kanaOut += pickBestKanjiReading(chars[i - 1]) || jmdict[chars[i - 1]]?.[0]?.[0] || '';
      } else if (isCjkChar(ch)) {
        kanaOut += pickBestKanjiReading(ch) || jmdict[ch]?.[0]?.[0] || ch;
      } else {
        kanaOut += ch;
      }
    }

    const res = {
      kana: kanaOut,
      romaji: kanaToRomaji(kanaOut),
    };
    readingCache.set(word, res);
    return res;
  }

  function getComponentMeaning(ch: string): string | undefined {
    return (
      kanjidic[ch]?.m?.[0] ??
      decomp[ch]?.m ??
      KANGXI_RADICAL_MEANINGS[ch]
    );
  }

  function decomposeChar(char: string): CharBreakdown | null {
    if (!isCjkChar(char)) return null;
    const entry = decomp[char];
    const kd = kanjidic[char];
    const kdReadings = kd?.r
      ?.slice(0, 4)
      .map((r) => {
        const clean = r.replace(/\./g, '');
        return `${clean} (${kanaToRomaji(clean)})`;
      })
      .join(' · ');

    if (!entry && !kd) return null;

    const components: CharComponent[] = [];
    if (entry?.d) {
      const seen = new Set<string>();
      for (const part of Array.from(entry.d)) {
        if (IDS_OPERATORS.has(part) || part.trim() === '' || part === char) continue;
        if (seen.has(part)) continue;
        seen.add(part);
        components.push({
          char: part,
          meaning: getComponentMeaning(part),
        });
      }
    }

    const radical = entry?.r || char;
    return {
      char,
      radical,
      radicalMeaning:
        KANGXI_RADICAL_MEANINGS[radical] ?? kd?.m?.[0] ?? decomp[radical]?.m,
      decomposition: entry?.d ?? '？',
      components,
      meaning: kd?.m?.join('; ') ?? entry?.m,
      pinyin: kdReadings || (entry?.p ? `${entry.p}` : undefined),
      etymologyHint: entry?.e,
    };
  }

  function lookupWord(word: string): WordDetail | null {
    const trimmed = word.trim();
    if (!trimmed) return null;

    const chars = Array.from(trimmed);
    const hasScript = chars.some(isJapaneseScriptChar);
    if (!hasScript) return null;

    const reading = resolveReading(trimmed);
    const kanjiChars = chars.filter(isCjkChar);
    const charBreakdowns = kanjiChars
      .map((ch) => decomposeChar(ch))
      .filter((item): item is CharBreakdown => item !== null);

    const directEntries = jmdict[trimmed];
    if (directEntries && directEntries.length > 0) {
      const allDefs: string[] = [];
      for (const [, defs] of directEntries) {
        for (const d of defs) {
          if (!allDefs.includes(d)) allDefs.push(d);
        }
      }
      return {
        word: trimmed,
        traditional: reading.kana !== trimmed ? reading.kana : undefined,
        pinyin: reading.romaji,
        definitions: allDefs.slice(0, 8),
        characters: charBreakdowns,
      };
    }

    const inflected = matchInflectedWord(trimmed);
    if (inflected) {
      return {
        word: trimmed,
        traditional: `${inflected.kanaReading} · bentuk dasar: ${inflected.dictKey}`,
        pinyin: reading.romaji,
        definitions: inflected.defs.slice(0, 8),
        characters: charBreakdowns,
      };
    }

    if (reading.romaji || charBreakdowns.length > 0) {
      const fallbackDefs = charBreakdowns
        .map((c) => (c.meaning ? `${c.char}: ${c.meaning}` : null))
        .filter((x): x is string => x !== null);

      return {
        word: trimmed,
        traditional: reading.kana !== trimmed ? reading.kana : undefined,
        pinyin: reading.romaji,
        definitions:
          fallbackDefs.length > 0
            ? fallbackDefs
            : chars.every(isKanaChar)
              ? [`Kana · ${reading.romaji}`]
              : ['Definisi kata belum ditemukan di kamus lokal.'],
        characters: charBreakdowns,
        isFallback: true,
      };
    }

    return null;
  }

  function getTokenPinyin(word: string): string {
    return resolveReading(word).romaji;
  }

  return {
    code: 'ja',
    init,
    isReady: () => ready,
    tokenize,
    lookupWord,
    decomposeChar,
    setDatasets,
    getTokenPinyin,
  };
}

export const japaneseAdapter = createJapaneseAdapter();
