import type { LanguageAdapter } from '../types';
import { japaneseAdapter } from './japaneseAdapter';
import { mandarinAdapter } from './mandarinAdapter';

export type SupportedLanguage = 'zh' | 'ja';

export function getLanguageAdapter(
  lang: SupportedLanguage = 'zh'
): LanguageAdapter & { getTokenPinyin(word: string): string } {
  return lang === 'ja' ? japaneseAdapter : mandarinAdapter;
}

export function getReadingLabel(lang: SupportedLanguage = 'zh'): string {
  return lang === 'ja' ? 'Romaji' : 'Pinyin';
}

export function getScriptLabel(lang: SupportedLanguage = 'zh'): string {
  return lang === 'ja' ? 'Kanji' : 'Hanzi';
}

export function getTtsLang(lang: SupportedLanguage = 'zh'): 'zh-CN' | 'ja-JP' {
  return lang === 'ja' ? 'ja-JP' : 'zh-CN';
}
