import { isCjkChar } from '../lyrics/lrcParser';
import { getCachedDataset, setCachedDataset } from '../storage/db';
import type {
  CharBreakdown,
  CharComponent,
  LanguageAdapter,
  LyricToken,
  WordDetail,
} from '../types';
import { IDS_OPERATORS, KANGXI_RADICAL_MEANINGS } from './radicals';

export type CedictTuple = [string, string[], string?];
export type CedictMap = Record<string, CedictTuple[]>;

export interface HanziDecompEntry {
  r: string; // radical
  d: string; // IDS decomposition
  m?: string; // meaning
  p?: string; // pinyin
  e?: string; // etymology hint
}
export type HanziDecompMap = Record<string, HanziDecompEntry>;

const MAX_WORD_LEN = 8;

export function createMandarinAdapter(
  initialCedict: CedictMap = {},
  initialDecomp: HanziDecompMap = {}
): LanguageAdapter & {
  setDatasets(cedict: CedictMap, decomp: HanziDecompMap): void;
  getTokenPinyin(word: string): string;
} {
  let cedict: CedictMap = initialCedict;
  let decomp: HanziDecompMap = initialDecomp;
  let tradIndex = new Map<string, CedictTuple[]>();
  let ready = Object.keys(initialCedict).length > 0 && Object.keys(initialDecomp).length > 0;
  let initPromise: Promise<void> | null = null;

  function rebuildTradIndex(map: CedictMap): void {
    const nextTrad = new Map<string, CedictTuple[]>();
    for (const entries of Object.values(map)) {
      for (const entry of entries) {
        const trad = entry[2];
        if (!trad || map[trad]) continue;
        const list = nextTrad.get(trad);
        if (list) list.push(entry);
        else nextTrad.set(trad, [entry]);
      }
    }
    tradIndex = nextTrad;
  }

  function getCedictEntries(word: string): CedictTuple[] | undefined {
    return cedict[word] ?? tradIndex.get(word);
  }

  if (Object.keys(initialCedict).length > 0) {
    rebuildTradIndex(initialCedict);
  }

  function setDatasets(nextCedict: CedictMap, nextDecomp: HanziDecompMap): void {
    cedict = nextCedict;
    decomp = nextDecomp;
    rebuildTradIndex(nextCedict);
    ready = Object.keys(cedict).length > 0;
  }

  async function init(onProgress?: (progress: number, label: string) => void): Promise<void> {
    if (ready) return;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        onProgress?.(10, 'Memeriksa cache kamus lokal...');
        const [cachedCedict, cachedDecomp] = await Promise.all([
          getCachedDataset<CedictMap>('cedict'),
          getCachedDataset<HanziDecompMap>('hanziDecomp'),
        ]);

        if (cachedCedict && cachedDecomp) {
          setDatasets(cachedCedict, cachedDecomp);
          onProgress?.(100, 'Kamus siap dari cache lokal.');
          return;
        }

        onProgress?.(25, 'Mengunduh data pemecah radikal Hanzi...');
        const decompData: HanziDecompMap =
          cachedDecomp ??
          (await fetch('/data/hanzi-decomp.json').then((res) => {
            if (!res.ok) throw new Error(`Gagal memuat hanzi-decomp.json (${res.status})`);
            return res.json() as Promise<HanziDecompMap>;
          }));

        if (!cachedDecomp) {
          await setCachedDataset('hanziDecomp', decompData);
        }

        onProgress?.(60, 'Mengunduh kamus Mandarin CC-CEDICT...');
        const cedictData: CedictMap =
          cachedCedict ??
          (await fetch('/data/cedict-compact.json').then((res) => {
            if (!res.ok) throw new Error(`Gagal memuat cedict-compact.json (${res.status})`);
            return res.json() as Promise<CedictMap>;
          }));

        if (!cachedCedict) {
          await setCachedDataset('cedict', cedictData);
        }

        setDatasets(cedictData, decompData);
        onProgress?.(100, 'Kamus & data radikal siap!');
      } catch (err) {
        initPromise = null;
        throw err;
      }
    })();

    return initPromise;
  }

  function tokenize(text: string): LyricToken[] {
    const tokens: LyricToken[] = [];
    const chars = Array.from(text);
    let i = 0;

    while (i < chars.length) {
      if (!isCjkChar(chars[i])) {
        let nonCjk = chars[i];
        i++;
        while (i < chars.length && !isCjkChar(chars[i])) {
          nonCjk += chars[i];
          i++;
        }
        tokens.push({ text: nonCjk, isCjk: false });
        continue;
      }

      // Greedy longest-match inside CJK sequence (supports both Simplified and Traditional keys)
      let matchedWord = '';
      const maxLen = Math.min(MAX_WORD_LEN, chars.length - i);
      for (let len = maxLen; len >= 2; len--) {
        const candidate = chars.slice(i, i + len).join('');
        if (getCedictEntries(candidate)) {
          matchedWord = candidate;
          break;
        }
      }

      if (matchedWord) {
        tokens.push({ text: matchedWord, isCjk: true });
        i += Array.from(matchedWord).length;
      } else {
        tokens.push({ text: chars[i], isCjk: true });
        i++;
      }
    }

    return tokens;
  }

  function getComponentMeaning(ch: string): string | undefined {
    return decomp[ch]?.m ?? KANGXI_RADICAL_MEANINGS[ch] ?? getCedictEntries(ch)?.[0]?.[1]?.[0];
  }

  function decomposeChar(char: string): CharBreakdown | null {
    if (!isCjkChar(char)) return null;
    const entry = decomp[char];
    const cedictEntry = getCedictEntries(char)?.[0];

    if (!entry) {
      if (!cedictEntry) return null;
      return {
        char,
        radical: char,
        radicalMeaning: KANGXI_RADICAL_MEANINGS[char] ?? cedictEntry[1]?.[0],
        decomposition: '？',
        components: [],
        meaning: cedictEntry[1]?.join('; '),
        pinyin: cedictEntry[0],
      };
    }

    const components: CharComponent[] = [];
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

    return {
      char,
      radical: entry.r || char,
      radicalMeaning:
        KANGXI_RADICAL_MEANINGS[entry.r] ?? decomp[entry.r]?.m ?? getCedictEntries(entry.r)?.[0]?.[1]?.[0],
      decomposition: entry.d,
      components,
      meaning: entry.m ?? cedictEntry?.[1]?.join('; '),
      pinyin: entry.p ?? cedictEntry?.[0],
      etymologyHint: entry.e,
    };
  }

  function lookupWord(word: string): WordDetail | null {
    const trimmed = word.trim();
    if (!trimmed) return null;

    const chars = Array.from(trimmed).filter(isCjkChar);
    const charBreakdowns = chars
      .map((ch) => decomposeChar(ch))
      .filter((item): item is CharBreakdown => item !== null);

    const entries = getCedictEntries(trimmed);
    if (entries && entries.length > 0) {
      const primary = entries[0];
      // Merge unique definitions across multiple pronunciations if present
      const allDefs: string[] = [];
      const pinyins: string[] = [];
      for (const [py, defs] of entries) {
        if (!pinyins.includes(py)) pinyins.push(py);
        for (const d of defs) {
          if (!allDefs.includes(d)) allDefs.push(d);
        }
      }
      return {
        word: trimmed,
        traditional: primary[2],
        pinyin: pinyins.join(' / '),
        definitions: allDefs.slice(0, 8),
        characters: charBreakdowns,
      };
    }

    // Fallback: assemble character-by-character reading & definitions
    if (charBreakdowns.length > 0) {
      const fallbackPinyin = charBreakdowns
        .map((c) => c.pinyin ?? '?')
        .join(' ');
      const fallbackDefs = charBreakdowns
        .map((c) => (c.meaning ? `${c.char}: ${c.meaning}` : null))
        .filter((x): x is string => x !== null);

      return {
        word: trimmed,
        pinyin: fallbackPinyin,
        definitions:
          fallbackDefs.length > 0
            ? fallbackDefs
            : ['Definisi kata belum ditemukan di kamus lokal.'],
        characters: charBreakdowns,
        isFallback: true,
      };
    }

    return null;
  }

  function getTokenPinyin(word: string): string {
    const entry = getCedictEntries(word);
    if (entry && entry.length > 0) return entry[0][0];
    return Array.from(word)
      .map((ch) => decomp[ch]?.p ?? getCedictEntries(ch)?.[0]?.[0] ?? '')
      .filter(Boolean)
      .join(' ');
  }

  return {
    code: 'zh',
    init,
    isReady: () => ready,
    tokenize,
    lookupWord,
    decomposeChar,
    setDatasets,
    getTokenPinyin,
  };
}

export const mandarinAdapter = createMandarinAdapter();
