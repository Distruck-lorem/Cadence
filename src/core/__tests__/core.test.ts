import { describe, expect, it } from 'vitest';
import {
  analyzeFrequencyBuffers,
  buildLogBandBins,
} from '../audio/audioGraphService';
import { mergeEntityCollections, mergeStreakLogs } from '../cloud/syncMerge';
import { buildDeckCandidates, createDeckAndCardsFromCandidates } from '../deck-builder/deckBuilder';
import {
  buildCategorizedDecks,
  countDecksByCategory,
  filterAndSortDecks,
} from '../deck-builder/deckCategories';
import { mergeDecksBalanced } from '../deck-builder/deckMerger';
import { createJapaneseAdapter } from '../language/japaneseAdapter';
import { createMandarinAdapter } from '../language/mandarinAdapter';
import { getRadicalMeaningId } from '../language/radicals';
import { kanaToRomaji } from '../language/romaji';
import {
  cleanDictionaryDefinitions,
  clearIndoDictionaryCacheForTests,
  localizeEtymologyHintOffline,
  localizeWordDetailOffline,
  looksLikeEnglishDefinitions,
  polishIndonesianGloss,
  translateWordDetailToIndo,
} from '../lyrics/indoDictionary';
import {
  buildWebLyricsSearchUrls,
  cleanYouTubeTitleForLyrics,
  findBestLyrics,
  rankLrcLibCandidates,
} from '../lyrics/lrclib';
import {
  detectLyricLanguage,
  extractMergedDragWord,
  findActiveLineIndex,
  getLineSweepProgress,
  getLyricPlaybackState,
  parseLyrics,
} from '../lyrics/lrcParser';
import {
  cleanNeteaseLrc,
  convertLyricsPlusToEnhancedLrc,
  convertNeteaseYrcToEnhancedLrc,
  convertTtmlToEnhancedLrc,
  convertYtmTimedLyricsToLrc,
  isSpeedEditTitle,
  retimeLrcTimestamps,
} from '../lyrics/lyricsFormats';
import {
  computeAeriCharFrame,
  computeLineCharTimings,
  getAeriClockTime,
  getAeriDepthStyle,
} from '../lyrics/aeriAnimation';
import { buildPlaylistOrder, stepPlaylistOrder } from '../player/playlistQueue';
import {
  clampVideoAnchorRect,
  computeSeekSeconds,
  formatPlayerTime,
  getSongArtworkUrl,
} from '../player/studioLayout';
import {
  buildYouTubeOAuthRedirectUrl,
  mergeSyncedPlaylistSongIds,
  parseYouTubeOAuthHashFragment,
  parseYouTubePlaylistItemsResponse,
  parseYouTubePlaylistsResponse,
} from '../cloud/youtubeAuth';
import { isTauriRuntime } from '../platform/tauriBridge';
import { isStaleFallbackTranslation, translateLyricLines } from '../lyrics/translator';
import { extractYouTubeVideoId, parseYouTubeInput } from '../player/youtube';
import {
  createPlaybackClockTracker,
  resolveTogglePlayAction,
  resolveYouTubePlayingState,
  updatePlaybackClockTracker,
  YT_PLAYER_STATE,
} from '../player/playbackState';
import {
  buildEveningStreakPayload,
  buildMorningReviewPayload,
  getLocalClockInTimezone,
} from '../push/pushReminders';
import {
  applyCardRating,
  formatCountdown,
  getAnkiPhaseStats,
  getCardPhase,
  getDueCards,
  previewRatingIntervals,
} from '../srs/fsrsEngine';
import {
  STREAK_DAILY_TARGET,
  addDaysToDateKey,
  computeStreakSummary,
  getMonthCalendarCells,
  toLocalDateKey,
} from '../srs/streakEngine';
import {
  findDuplicateSongGroups,
  findMatchingExistingSong,
  mergeWinnerWithLosers,
  scoreSongLyricsQuality,
} from '../storage/songDedupe';
import type { DailyStreakLog, Song } from '../types';

const mockCedict = {
  '故事': [['gù shi', ['story', 'tale']] as [string, string[]]],
  '从前': [['cóng qián', ['previously', 'formerly']] as [string, string[]]],
  '确实': [['què shí', ['indeed', 'really'], '確實'] as [string, string[], string]],
  '黄花': [['huáng huā', ['yellow flower']] as [string, string[]]],
  '的': [['de', ['of (possessive particle)']] as [string, string[]]],
  '小': [['xiǎo', ['small', 'tiny']] as [string, string[]]],
};

const mockDecomp = {
  '从': { r: '人', d: '⿰人人', m: 'from; follow', p: 'cóng' },
  '前': { r: '刂', d: '⿱䒑⿲月刂', m: 'front; forward', p: 'qián' },
  '人': { r: '人', d: '人', m: 'person', p: 'rén' },
  '月': { r: '月', d: '月', m: 'moon; month', p: 'yuè' },
  '刂': { r: '刂', d: '刂', m: 'knife', p: 'dāo' },
};

describe('M1: YouTube URL Parser', () => {
  it('extracts videoId from YouTube Music and standard YouTube URLs', () => {
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD')).toBe(
      'dQw4w9WgXcQ'
    );
    expect(extractYouTubeVideoId('https://youtu.be/AbCdEf12345?t=30')).toBe('AbCdEf12345');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/XyZ98765432')).toBe(
      'XyZ98765432'
    );
    expect(extractYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
});

describe('M2: Lyrics Parser & Title Cleaner', () => {
  it('cleans noisy YouTube titles for LRCLIB queries', () => {
    const cleaned = cleanYouTubeTitleForLyrics(
      '周杰伦 Jay Chou - 晴天 (Official MV) [HD]',
      'Jay Chou - Topic'
    );
    expect(cleaned.title).toContain('晴天');
    expect(cleaned.artist).toContain('Jay Chou');
  });

  it('parses standard LRC and computes active line + sweep progress', () => {
    const raw = `[ti:晴天]\n[00:10.00]故事的小黄花\n[00:15.00]从前`;
    const parsed = parseLyrics(raw);
    expect(parsed.syncLevel).toBe('line');
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].startTime).toBe(10);
    expect(parsed.lines[0].endTime).toBe(15);

    expect(findActiveLineIndex(parsed.lines, 12)).toBe(0);
    expect(findActiveLineIndex(parsed.lines, 16)).toBe(1);
    const prog = getLineSweepProgress(parsed.lines[0], 12.5, 'line', true);
    expect(prog).toBeCloseTo(0.5, 2);
  });

  it('parses enhanced per-word LRC timestamps', () => {
    const raw = `[00:10.00]<00:10.00>从前 <00:12.00>故事<00:13.50>`;
    const parsed = parseLyrics(raw);
    expect(parsed.syncLevel).toBe('enhanced');
    expect(parsed.lines[0].tokens[0].startTime).toBe(10);
    const lastTok = parsed.lines[0].tokens[parsed.lines[0].tokens.length - 1];
    expect(lastTok.endTime).toBeCloseTo(13.5, 2);
  });

  it('caps line endTime at blank instrumental break timestamps and parses spaced/comma tags', () => {
    const raw = `\uFEFF[00:10,50] [00:45.00] 第一句\n[00:14.00]\n[00:50.00] 尾声\n[offset:500]`;
    const parsed = parseLyrics(raw);
    // Offset +500ms shifts lines 0.5s earlier
    expect(parsed.lines.map((l) => l.startTime)).toEqual([10, 44.5, 49.5]);
    // Line 0 ends at the blank break marker (14 - 0.5 = 13.5), not 44.5!
    expect(parsed.lines[0].endTime).toBeCloseTo(13.5, 2);
  });

  it('detects intro, interlude, and outro melody phases when vocals pause', () => {
    const parsed = parseLyrics(`[00:15.00]第一句\n[00:19.00]\n[00:40.00]最後一句`);
    // Intro before first lyric (15s > 2s)
    const intro = getLyricPlaybackState(parsed.lines, 4, parsed.syncLevel, 60);
    expect(intro.inMelody).toBe(true);
    expect(intro.melodyKind).toBe('intro');
    expect(intro.nextLineIndex).toBe(0);

    // Active vocal at 16s
    const singing = getLyricPlaybackState(parsed.lines, 16, parsed.syncLevel, 60);
    expect(singing.inMelody).toBe(false);
    expect(singing.activeIndex).toBe(0);

    // Interlude melody after explicit break [00:19.00] -> [00:40.00]
    const interlude = getLyricPlaybackState(parsed.lines, 24, parsed.syncLevel, 60);
    expect(interlude.inMelody).toBe(true);
    expect(interlude.melodyKind).toBe('interlude');
    expect(interlude.activeIndex).toBe(-1);
    expect(interlude.nextLineIndex).toBe(1);

    // Outro melody well after final line ends
    const outro = getLyricPlaybackState(parsed.lines, 55, parsed.syncLevel, 60);
    expect(outro.inMelody).toBe(true);
    expect(outro.melodyKind).toBe('outro');
  });

  it('ranks LRCLIB candidates by target duration match and preserves 【Title】', () => {
    const cleaned = cleanYouTubeTitleForLyrics('周杰伦【晴天】Official MV', 'Jay Chou - Topic');
    expect(cleaned.title).toContain('晴天');

    const jpCleaned = cleanYouTubeTitleForLyrics(
      'Official髭男dism「Pretender」Official Video',
      'Official髭男dism'
    );
    expect(jpCleaned.title).toBe('Pretender');
    expect(jpCleaned.artist).toBe('Official髭男dism');

    const ranked = rankLrcLibCandidates(
      [
        {
          id: 1,
          trackName: '晴天 (Live)',
          artistName: 'Jay Chou',
          duration: 310,
          syncedLyrics: '[00:10.00]Live',
        },
        {
          id: 2,
          trackName: '晴天',
          artistName: 'Jay Chou',
          duration: 269,
          syncedLyrics: '[00:28.00]Album',
        },
      ],
      { targetDuration: 270, expectedTitle: '晴天', expectedArtist: 'Jay Chou' }
    );
    expect(ranked[0].id).toBe(2);
  });
});

describe('M3: Mandarin Adapter', () => {
  it('tokenizes using greedy longest match and decomposes Hanzi radicals', () => {
    const adapter = createMandarinAdapter(mockCedict, mockDecomp);
    const tokens = adapter.tokenize('从前的故事');
    expect(tokens.map((t) => t.text)).toEqual(['从前', '的', '故事']);

    const detail = adapter.lookupWord('从前');
    expect(detail).not.toBeNull();
    expect(detail?.pinyin).toBe('cóng qián');
    expect(detail?.definitions).toContain('previously');
    expect(detail?.characters).toHaveLength(2);
    expect(detail?.characters[0].radical).toBe('人');
    expect(detail?.characters[0].radicalMeaning).toBe('person');
    expect(detail?.characters[1].components.map((c) => c.char)).toContain('月');

    // Supports Traditional Chinese keys as well as Simplified
    const tradTokens = adapter.tokenize('小確實');
    expect(tradTokens.map((t) => t.text)).toEqual(['小', '確實']);
    const tradDetail = adapter.lookupWord('確實');
    expect(tradDetail?.pinyin).toBe('què shí');
    expect(tradDetail?.definitions).toContain('indeed');
    expect(tradDetail?.isFallback).toBeUndefined();
  });
});

describe('M8: Streak Calendar Engine (10 unique Easy words/day)', () => {
  it('activates streak only when >= 10 unique Easy words are recorded in a day', () => {
    const now = new Date(2026, 11, 18, 12, 0, 0);
    const todayKey = toLocalDateKey(now);
    const yesterdayKey = addDaysToDateKey(todayKey, -1);
    const twoDaysAgoKey = addDaysToDateKey(todayKey, -2);

    const mkLog = (dateKey: string, count: number): DailyStreakLog => ({
      id: `acc_${dateKey}`,
      accountId: 'acc',
      dateKey,
      words: Array.from({ length: count }, (_, i) => `word_${i}`),
      updatedAt: now.getTime(),
    });

    // Only 9 Easy words today & no prior active days -> streak still 0
    const partial = computeStreakSummary([mkLog(todayKey, STREAK_DAILY_TARGET - 1)], now);
    expect(partial.todayCompleted).toBe(false);
    expect(partial.currentStreak).toBe(0);

    // 2 consecutive active days ending yesterday, 5 words so far today -> streak preserves 2
    const ongoing = computeStreakSummary(
      [mkLog(twoDaysAgoKey, 10), mkLog(yesterdayKey, 11), mkLog(todayKey, 5)],
      now
    );
    expect(ongoing.currentStreak).toBe(2);
    expect(ongoing.todayCompleted).toBe(false);

    // Reach 10 Easy words today -> streak advances to 3!
    const completed = computeStreakSummary(
      [mkLog(twoDaysAgoKey, 10), mkLog(yesterdayKey, 11), mkLog(todayKey, 10)],
      now
    );
    expect(completed.todayCompleted).toBe(true);
    expect(completed.currentStreak).toBe(3);
    expect(completed.longestStreak).toBe(3);

    const cells = getMonthCalendarCells(
      2026,
      11,
      [mkLog(yesterdayKey, 9), mkLog(todayKey, 10)],
      now
    );
    const todayCell = cells.find((c) => c.dateKey === todayKey);
    const yesterdayCell = cells.find((c) => c.dateKey === yesterdayKey);
    expect(todayCell?.isActive).toBe(true);
    expect(todayCell?.isToday).toBe(true);
    expect(yesterdayCell?.isActive).toBe(false);
    expect(yesterdayCell?.isPartial).toBe(true);
  });
});

describe('M3b: Japanese Adapter & Romaji', () => {
  const mockJmdict = {
    夜: [['よる', ['night', 'evening']]] as [string, string[]][],
    笑う: [['わらう', ['to laugh', 'to smile']]] as [string, string[]][],
    アイドル: [['アイドル', ['idol']]] as [string, string[]][],
  };
  const mockKanjidic = {
    夜: { r: ['ヨ', 'よる'], m: ['night'] },
    笑: { r: ['ショウ', 'わら.う'], m: ['laugh'] },
  };

  it('detects Japanese vs Mandarin lyrics and converts Kana to Hepburn Romaji', () => {
    expect(detectLyricLanguage('夜に駆ける')).toBe('ja');
    expect(detectLyricLanguage('故事的小黄花')).toBe('zh');

    expect(kanaToRomaji('ありがとう')).toBe('arigatou');
    expect(kanaToRomaji('アイドル')).toBe('aidoru');
    expect(kanaToRomaji('しんあい')).toBe("shin'ai");
    expect(kanaToRomaji('やっぱり')).toBe('yappari');
    expect(kanaToRomaji('は', { asToken: true })).toBe('wa');
    expect(kanaToRomaji('へ', { asToken: true })).toBe('e');
    expect(kanaToRomaji('を', { asToken: true })).toBe('o');
  });

  it('tokenizes Japanese lyrics, resolves inflected verbs, and outputs Romaji + Kanji details', () => {
    const jp = createJapaneseAdapter(mockJmdict, mockKanjidic, mockDecomp);
    const tokens = jp.tokenize('夜に笑ってアイドル');
    expect(tokens.map((t) => t.text)).toEqual(['夜', 'に', '笑って', 'アイドル']);
    expect(tokens.map((t) => jp.getTokenPinyin(t.text))).toEqual([
      'yoru',
      'ni',
      'waratte',
      'aidoru',
    ]);

    const detail = jp.lookupWord('笑って');
    expect(detail).not.toBeNull();
    expect(detail?.pinyin).toBe('waratte');
    expect(detail?.definitions).toContain('to laugh');
    expect(detail?.characters[0].meaning).toContain('laugh');
  });
});

describe('M6 & M7: Deck Builder & FSRS Engine', () => {
  it('deduplicates vocab cards and schedules via FSRS', () => {
    const adapter = createMandarinAdapter(mockCedict, mockDecomp);
    const parsed = parseLyrics('[00:10.00]从前的故事\n[00:14.00]从前的小黄花', (t) =>
      adapter.tokenize(t)
    );
    const song: Song = {
      id: 'song_1',
      videoId: 'vid_12345678',
      title: '晴天',
      artist: 'Jay Chou',
      language: 'zh',
      syncLevel: parsed.syncLevel,
      rawLyrics: '',
      lines: parsed.lines,
      createdAt: 1000,
      lastOpenedAt: 1000,
    };

    const candidates = buildDeckCandidates(song, 'vocab', adapter, []);
    const words = candidates.map((c) => c.targetText);
    // '从前' and '的' appear twice in lyrics, must only appear once in vocab deck
    expect(words.filter((w) => w === '从前')).toHaveLength(1);
    expect(words.filter((w) => w === '的')).toHaveLength(1);

    const { deck, cards } = createDeckAndCardsFromCandidates({
      song,
      mode: 'vocab',
      selectedCandidates: candidates,
    });
    expect(deck.mode).toBe('vocab');
    expect(cards.length).toBe(candidates.length);
    expect(getDueCards(cards, Date.now() + 1000).length).toBe(cards.length);

    const baseNow = new Date(2026, 11, 21, 7, 0, 0);
    const preview = previewRatingIntervals(cards[0], baseNow);
    expect(preview.again).toBe('1m');
    expect(preview.hard).toBe('5m');
    expect(preview.good).toBe('10m');
    expect(preview.easy).toBe('1 hr');

    // Incremental Easy ladder: 1d -> 3d -> 7d -> 14d -> 30d
    const easy1 = applyCardRating(cards[0], 'easy', baseNow);
    expect(getCardPhase(cards[0])).toBe('new');
    expect(getCardPhase(easy1)).toBe('review');
    expect(easy1.dueAt - baseNow.getTime()).toBe(1 * 86_400_000);
    expect(previewRatingIntervals(easy1, new Date(easy1.dueAt)).easy).toBe('3 hr');

    const easy2 = applyCardRating(easy1, 'easy', new Date(easy1.dueAt));
    expect(easy2.dueAt - easy1.dueAt).toBe(3 * 86_400_000);
    expect(previewRatingIntervals(easy2, new Date(easy2.dueAt)).easy).toBe('7 hr');

    const easy3 = applyCardRating(easy2, 'easy', new Date(easy2.dueAt));
    expect(easy3.dueAt - easy2.dueAt).toBe(7 * 86_400_000);
    const easy4 = applyCardRating(easy3, 'easy', new Date(easy3.dueAt));
    expect(easy4.dueAt - easy3.dueAt).toBe(14 * 86_400_000);
    const easy5 = applyCardRating(easy4, 'easy', new Date(easy4.dueAt));
    expect(easy5.dueAt - easy4.dueAt).toBe(30 * 86_400_000);

    // Again sets an exact 1-minute real-clock timer and stays in learn phase
    const againCard = applyCardRating(cards[0], 'again', baseNow);
    expect(getCardPhase(againCard)).toBe('learn');
    expect(againCard.dueAt - baseNow.getTime()).toBe(60_000);
    expect(formatCountdown(59_100)).toBe('01:00');
    expect(formatCountdown(42_000)).toBe('00:42');

    // Queue order prioritizes Learn (timer expired) -> Review -> New
    const orderedDue = getDueCards(
      [
        { ...cards[0], id: 'c_new', dueAt: baseNow.getTime() },
        { ...easy1, id: 'c_rev', dueAt: baseNow.getTime() },
        { ...againCard, id: 'c_learn', dueAt: baseNow.getTime() },
      ],
      baseNow.getTime()
    );
    expect(orderedDue.map((c) => c.id)).toEqual(['c_learn', 'c_rev', 'c_new']);

    const stats = getAnkiPhaseStats([cards[0], againCard, easy1], cards[0].dueAt);
    expect(stats.all).toEqual({ new: 1, learn: 1, review: 1, total: 3 });
    expect(stats.due.new).toBe(1);
  });

  it('detects both single video and playlist URLs from YouTube and YouTube Music', () => {
    expect(
      parseYouTubeInput('https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj')
    ).toEqual({
      videoId: null,
      playlistId: 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
    });
    expect(
      parseYouTubeInput('https://www.youtube.com/playlist?list=OLAK5uy_abc12345678')
    ).toEqual({
      videoId: null,
      playlistId: 'OLAK5uy_abc12345678',
    });
    expect(
      parseYouTubeInput(
        'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj'
      )
    ).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
    });
    expect(parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ?list=PL1234567890')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: 'PL1234567890',
    });
    expect(parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: null,
    });
  });

  it('merges adjacent or spaced tokens across a forward/backward drag span', () => {
    const tokens = [
      { text: '夜', isCjk: true },
      { text: ' ', isCjk: false },
      { text: '空', isCjk: true },
      { text: 'の', isCjk: true },
      { text: '!', isCjk: false },
    ];
    expect(extractMergedDragWord(tokens, 0, 2)).toBe('夜空');
    expect(extractMergedDragWord(tokens, 2, 0)).toBe('夜空');
    expect(extractMergedDragWord(tokens, 0, 4)).toBe('夜空の');
  });

  it('skips lines that already have translations', async () => {
    const parsed = parseLyrics('[00:10.00]从前的故事');
    parsed.lines[0].translation = 'Kisah dari masa lalu';
    const result = await translateLyricLines(parsed.lines, 'id');
    expect(result[0].translation).toBe('Kisah dari masa lalu');
  });

  it('merges decks with balanced song distribution and preserves reviewed progress', () => {
    const now = 1000;
    const deckA = {
      id: 'dA',
      songId: 'sA',
      title: 'Lagu A',
      songTitle: 'Lagu A',
      artist: 'Artis A',
      mode: 'vocab' as const,
      createdAt: now,
    };
    const deckB = {
      id: 'dB',
      songId: 'sB',
      title: 'Lagu B',
      songTitle: 'Lagu B',
      artist: 'Artis B',
      mode: 'vocab' as const,
      createdAt: now,
    };

    const mkCard = (id: string, deckId: string, songId: string, targetText: string, reps = 0) => ({
      id,
      deckId,
      songId,
      mode: 'vocab' as const,
      targetText,
      pinyin: '',
      definitions: [],
      lineText: `${targetText}...`,
      lineIndex: 0,
      videoId: `vid_${songId}`,
      startTime: 0,
      endTime: 4,
      dueAt: now,
      createdAt: now,
      srsData: { reps, state: reps > 0 ? 2 : 0 },
    });

    const cards = [
      // 4 shared duplicate words (none reviewed except '说' in sB)
      mkCard('c1', 'dA', 'sA', '我', 0),
      mkCard('c2', 'dB', 'sB', '我', 0),
      mkCard('c3', 'dA', 'sA', '你', 0),
      mkCard('c4', 'dB', 'sB', '你', 0),
      mkCard('c5', 'dA', 'sA', '的', 0),
      mkCard('c6', 'dB', 'sB', '的', 0),
      mkCard('c7', 'dA', 'sA', '说', 0),
      mkCard('c8', 'dB', 'sB', '说', 3),
    ];

    const res = mergeDecksBalanced({
      decksToMerge: [deckA, deckB],
      cards,
      rng: () => 0,
    });

    expect(res.stats.totalInputCards).toBe(8);
    expect(res.stats.uniqueCards).toBe(4);
    expect(res.stats.duplicatesRemoved).toBe(4);
    // '说' must preserve the reviewed card from sB
    const shuoCard = res.mergedCards.find((c) => c.targetText === '说');
    expect(shuoCard?.songId).toBe('sB');
    expect(shuoCard?.srsData.reps).toBe(3);
    // Both songs must be balanced (2 cards each)
    expect(res.stats.countBySong['sA']).toBe(2);
    expect(res.stats.countBySong['sB']).toBe(2);
  });

  it('detects verbose stale fallback glosses and keeps offline gloss concise', async () => {
    expect(
      isStaleFallbackTranslation(
        'Bacaan Kana: ぴぽ (pipo) · Bacaan Kana: ぴぽ (pipo) · Bacaan Kana: ぴぽ (pipo)'
      )
    ).toBe(true);
    expect(
      isStaleFallbackTranslation(
        'to hear · I · indicates possessive · addition · ring · good · friend'
      )
    ).toBe(true);
    expect(isStaleFallbackTranslation('Kisah dari masa lalu')).toBe(false);

    const jpAdapter = createJapaneseAdapter(
      {
        聞く: [['きく', ['to hear', 'to listen']]],
        私: [['わたし', ['I', 'me']]],
        の: [['の', ['indicates possessive']]],
        友達: [['ともだち', ['friend', 'companion']]],
      },
      {}
    );
    const parsed = parseLyrics('[00:05.00]ぴぽ ぴぽ\n[00:08.00]聞く私の友達', (t) =>
      jpAdapter.tokenize(t)
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    try {
      const translated = await translateLyricLines(parsed.lines, 'id', jpAdapter, 'ja');
      expect(translated[0].translation).toBeUndefined();
      expect(translated[1].translation).toBe('mendengar · aku · -nya · teman');
      expect(translated[1].translation).not.toContain('indicates possessive');
      expect(translated[1].translation).not.toContain('Bacaan Kana');
      expect(translated[1].translationIsFallback).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('M9: Web Audio Graph DSP & Acoustic Melody Detection', () => {
  it('maps FFT bins logarithmically across bass, vocal-mid, and treble bands and gates silence', () => {
    const sampleRate = 48000;
    const fftSize = 1024;
    const binHz = sampleRate / fftSize; // 46.875 Hz/bin
    const bands = buildLogBandBins(16, sampleRate, fftSize);
    expect(bands).toHaveLength(16);

    const freqBins = new Uint8Array(fftSize / 2);
    const timeBins = new Uint8Array(fftSize).fill(128);

    // 1. Digital silence stays quiet with zero RMS
    const silentSample = analyzeFrequencyBuffers(freqBins, timeBins, bands, sampleRate, fftSize);
    expect(silentSample.isAudible).toBe(false);
    expect(silentSample.rms).toBe(0);
    expect(Math.max(...silentSample.bars)).toBe(0);

    // 2. Simulate active 1 kHz vocal tone + sine PCM deflection
    const vocalBin = Math.round(1000 / binHz);
    freqBins[vocalBin] = 240;
    for (let i = 0; i < timeBins.length; i++) {
      timeBins[i] = Math.round(128 + 60 * Math.sin(i * 0.2));
    }
    const vocalSample = analyzeFrequencyBuffers(freqBins, timeBins, bands, sampleRate, fftSize);
    expect(vocalSample.isAudible).toBe(true);
    expect(vocalSample.midVocal).toBeGreaterThan(vocalSample.bass);
    expect(vocalSample.midVocal).toBeGreaterThan(vocalSample.treble);

    // 3. Pure ~95 Hz bass spike emphasizes left low-band bars over highs
    freqBins.fill(0);
    freqBins[Math.round(95 / binHz)] = 245;
    const bassSample = analyzeFrequencyBuffers(freqBins, timeBins, bands, sampleRate, fftSize);
    expect(bassSample.bass).toBeGreaterThan(bassSample.midVocal);
    expect(bassSample.bars[1]).toBeGreaterThan(bassSample.bars[14]);
  });

  it('uses live Audio Graph vocal dips to detect short interludes accurately and hold sustained vocals', () => {
    const parsed = parseLyrics(`[00:10.00]一二三\n[00:17.50]四五六\n[00:35.00]最后`);

    // 7.5s gap between line 0 (10s) and line 1 (17.5s): heuristic alone doesn't enter interlude (< 10.5s)
    const noAudio = getLyricPlaybackState(parsed.lines, 14.0, parsed.syncLevel, 60);
    expect(noAudio.inMelody).toBe(false);
    expect(noAudio.activeIndex).toBe(0);

    // With live Audio Graph detecting sustained post-vocal drop >= 0.65s -> switches smoothly to interlude!
    const withDrop = getLyricPlaybackState(parsed.lines, 14.0, parsed.syncLevel, 60, {
      isConnected: true,
      isPlaying: true,
      isAudible: true,
      midVocal: 0.12,
      vocalQuietSec: 0.9,
    });
    expect(withDrop.inMelody).toBe(true);
    expect(withDrop.melodyKind).toBe('interlude');
    expect(withDrop.acousticTriggered).toBe(true);
    expect(withDrop.nextLineIndex).toBe(1);

    // Long gap between line 1 (17.5s) and line 2 (35s): if singer sustains high midVocal, hold lyric line slightly past heuristic estVocal
    const sustained = getLyricPlaybackState(parsed.lines, 22.0, parsed.syncLevel, 60, {
      isConnected: true,
      isPlaying: true,
      isAudible: true,
      midVocal: 0.68,
      vocalQuietSec: 0.05,
    });
    expect(sustained.inMelody).toBe(false);
    expect(sustained.activeIndex).toBe(1);
  });
});

describe('M10: Multi-Source Web Lyrics Fallback (LRCLIB + iTunes + Lyrics.ovh)', () => {
  it('resolves canonical iTunes catalog metadata to recover synced LRCLIB lyrics and falls back to Lyrics.ovh', async () => {
    const urls = buildWebLyricsSearchUrls('Jay Chou - Qing Tian (Official MV)', 'Jay Chou - Topic');
    expect(urls.lrcGoogleUrl).toContain('google.com/search?q=');
    expect(urls.lrcGoogleUrl).toContain('lrc');
    expect(urls.lyricsGoogleUrl).toContain('lyrics');

    const origFetch = globalThis.fetch;
    try {
      // Scenario A: Raw romanized query misses LRCLIB -> iTunes returns CJK canonical metadata -> LRCLIB /get returns synced LRC!
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://lrclib.net/api/search')) {
          const parsedUrl = new URL(url);
          const q = `${parsedUrl.searchParams.get('track_name') ?? ''} ${parsedUrl.searchParams.get('artist_name') ?? ''} ${parsedUrl.searchParams.get('q') ?? ''}`;
          if (q.includes('晴天')) {
            return new Response(
              JSON.stringify([
                {
                  id: 901,
                  trackName: '晴天',
                  artistName: '周杰倫',
                  duration: 270,
                  syncedLyrics: '[00:28.00]故事的小黄花',
                },
              ]),
              { status: 200 }
            );
          }
          return new Response('[]', { status: 200 });
        }
        if (url.startsWith('https://lrclib.net/api/get')) {
          const parsedUrl = new URL(url);
          if (parsedUrl.searchParams.get('track_name') === '晴天') {
            return new Response(
              JSON.stringify({
                id: 901,
                trackName: '晴天',
                artistName: '周杰倫',
                duration: 270,
                syncedLyrics: '[00:28.00]故事的小黄花',
              }),
              { status: 200 }
            );
          }
          return new Response('Not Found', { status: 404 });
        }
        if (url.startsWith('https://itunes.apple.com/search')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  trackName: '晴天',
                  artistName: '周杰倫',
                  trackTimeMillis: 269747,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      const recovered = await findBestLyrics('Jay Chou - Qing Tian (Official MV)', 'Cover Channel');
      expect(recovered.bestMatch?.trackName).toBe('晴天');
      expect(recovered.bestMatch?.syncedLyrics).toContain('[00:28.00]');
      expect(recovered.bestMatch?.source).toBe('lrclib-itunes');

      // Scenario B: Neither LRCLIB nor iTunes->LRCLIB has lyrics -> Lyrics.ovh provides plain lyrics automatically
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://lrclib.net/api/search')) {
          return new Response('[]', { status: 200 });
        }
        if (url.startsWith('https://lrclib.net/api/get')) {
          return new Response('Not Found', { status: 404 });
        }
        if (url.startsWith('https://itunes.apple.com/search')) {
          return new Response(
            JSON.stringify({
              results: [{ trackName: 'Yellow', artistName: 'Coldplay', trackTimeMillis: 266000 }],
            }),
            { status: 200 }
          );
        }
        if (url.startsWith('https://api.lyrics.ovh/v1/Coldplay/Yellow')) {
          return new Response(
            JSON.stringify({ lyrics: 'Look at the stars\nLook how they shine for you' }),
            { status: 200 }
          );
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      const ovhFallback = await findBestLyrics('Coldplay - Yellow (Audio)', 'Coldplay');
      expect(ovhFallback.bestMatch?.source).toBe('lyrics.ovh');
      expect(ovhFallback.bestMatch?.plainLyrics).toContain('Look at the stars');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('M11: Cloud Auth & Cross-Device Sync Merge', () => {
  it('applies Last-Write-Wins and soft-delete tombstones across devices', () => {
    const res = mergeEntityCollections({
      localItems: [
        { id: 's1', title: 'Local Newer', updatedAt: 200 },
        { id: 's2', title: 'Local Older', updatedAt: 100 },
        { id: 's3', title: 'Local Only', updatedAt: 150 },
        { id: 's4', title: 'Should Delete', updatedAt: 100 },
      ],
      remoteRows: [
        { id: 's1', data: { id: 's1', title: 'Remote Older', updatedAt: 100 }, updated_at: 100, deleted: false },
        { id: 's2', data: { id: 's2', title: 'Remote Newer', updatedAt: 300 }, updated_at: 300, deleted: false },
        { id: 's4', data: { id: 's4', title: 'Deleted', updatedAt: 250 }, updated_at: 250, deleted: true },
        { id: 's5', data: { id: 's5', title: 'Phone Song', updatedAt: 180 }, updated_at: 180, deleted: false },
        { id: 's6', data: { id: 's6', title: 'Old Remote', updatedAt: 120 }, updated_at: 120, deleted: false },
      ],
      localTombstones: { s6: 220 },
      getLocalUpdatedAt: (x) => x.updatedAt,
      stampAccountId: (x) => ({ ...x }),
    });

    expect(res.toPutLocal.map((x) => x.id).sort()).toEqual(['s2', 's5']);
    expect(res.toDeleteLocal).toEqual(['s4']);
    expect(res.toUpsertRemote.map((r) => `${r.id}:${r.deleted}`).sort()).toEqual([
      's1:false',
      's3:false',
      's6:true',
    ]);
  });

  it('unions unique Easy words across laptop and phone to activate streak accurately', () => {
    const dateKey = '2026-12-20';
    const merged = mergeStreakLogs({
      accountId: 'cloud_u1',
      localLogs: [
        {
          id: `cloud_u1_${dateKey}`,
          accountId: 'cloud_u1',
          dateKey,
          words: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'],
          updatedAt: 100,
        },
      ],
      remoteRows: [
        {
          date_key: dateKey,
          data: {
            id: `cloud_u1_${dateKey}`,
            accountId: 'cloud_u1',
            dateKey,
            words: ['w5', 'w6', 'w7', 'w8', 'w9', 'w10'],
            updatedAt: 200,
          },
          updated_at: 200,
        },
      ],
    });

    expect(merged.toPutLocal).toHaveLength(1);
    expect(merged.toPutLocal[0].words).toHaveLength(10);
    expect(merged.toPutLocal[0].completedAt).toBeDefined();
    expect(merged.toUpsertRemote).toHaveLength(1);
    expect(merged.toUpsertRemote[0].data.words).toHaveLength(10);
  });
});

describe('M12: Web Push Reminder Payloads & Timezone Clock', () => {
  it('resolves subscriber local dateKey and hour accurately in IANA timezones', () => {
    // 2026-12-24 01:15 UTC == 08:15 WIB (Asia/Jakarta, UTC+7)
    const morningUtc = new Date('2026-12-24T01:15:00Z');
    expect(getLocalClockInTimezone(morningUtc, 'Asia/Jakarta')).toEqual({
      dateKey: '2026-12-24',
      hour: 8,
    });

    // 2026-12-24 13:05 UTC == 20:05 WIB
    const eveningUtc = new Date('2026-12-24T13:05:00Z');
    expect(getLocalClockInTimezone(eveningUtc, 'Asia/Jakarta')).toEqual({
      dateKey: '2026-12-24',
      hour: 20,
    });

    // Invalid timezone falls back gracefully to Asia/Jakarta
    expect(getLocalClockInTimezone(morningUtc, 'Invalid/Zone')).toEqual({
      dateKey: '2026-12-24',
      hour: 8,
    });
  });

  it('builds morning review and evening streak payloads only when action is needed', () => {
    expect(buildMorningReviewPayload(0)).toBeNull();
    expect(buildMorningReviewPayload(12)?.body).toContain('12 kartu');

    expect(buildEveningStreakPayload(10)).toBeNull();
    expect(buildEveningStreakPayload(6)?.body).toContain('Sisa 4 kata');
    expect(buildEveningStreakPayload(0)?.body).toContain('10 kata Easy');
  });
});

describe('M13: Multi-Source Lyrics Formats (YRC, TTML, YTM, Speed-Edit Retime)', () => {
  it('converts NetEase YRC to Enhanced LRC with word timings, strips credits, and marks breaks', () => {
    const rawYrc = [
      '{"t":0,"c":[{"tx":"作词: "},{"tx":"郑润泽"}]}',
      '[1000,1500](1000,500,0)作词：(1500,1000,0)郑润泽',
      '[10000,3200](10000,1000,0)距离(11000,1200,0)太远(12200,1000,0)了',
      '[22000,2500](22000,1200,0)我想(23200,1300,0)你',
    ].join('\n');

    const enhanced = convertNeteaseYrcToEnhancedLrc(rawYrc);
    expect(enhanced).not.toBeNull();
    expect(enhanced).not.toContain('作词');
    expect(enhanced).toContain('[00:10.00]<00:10.00>距离<00:11.00>太远<00:12.20>了<00:13.20>');
    // >= 5s gap between 13.2s and 22.0s inserts a blank instrumental break tag
    expect(enhanced).toContain('\n[00:13.20]\n[00:22.00]');

    // parseLyrics auto-converts raw YRC directly into enhanced syncLevel
    const parsed = parseLyrics(rawYrc);
    expect(parsed.syncLevel).toBe('enhanced');
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].rawText).toBe('距离太远了');
    expect(parsed.lines[0].tokens[0].startTime).toBeCloseTo(10, 2);
    expect(parsed.lines[0].endTime).toBeCloseTo(13.2, 2);
  });

  it('converts TTML word-timed XML to Enhanced LRC and drops x-translation helper spans', () => {
    const ttml = `
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <div>
            <p begin="00:12.500" end="00:15.000">
              <span begin="00:12.500" end="00:13.500">夜に</span><span begin="00:13.500" end="00:15.000">駆ける</span>
              <span ttm:role="x-translation">Racing into the night</span>
            </p>
            <p begin="00:24.000" end="00:26.500">
              <span begin="00:24.000" end="00:25.200">星が</span><span begin="00:25.200" end="00:26.500">降る</span>
            </p>
          </div>
        </body>
      </tt>
    `;

    const converted = convertTtmlToEnhancedLrc(ttml);
    expect(converted?.wordSynced).toBe(true);
    expect(converted?.lrc).toContain('[00:12.50]<00:12.50>夜に<00:13.50>駆ける<00:15.00>');
    expect(converted?.lrc).not.toContain('Racing into the night');
    expect(converted?.lrc).toContain('\n[00:15.00]\n[00:24.00]');

    const parsed = parseLyrics(ttml);
    expect(parsed.syncLevel).toBe('enhanced');
    expect(parsed.lines.map((l) => l.rawText)).toEqual(['夜に駆ける', '星が降る']);
  });

  it('converts YTM timedLyricsData with ♪ markers and cleans NetEase standard LRC', () => {
    const ytmLrc = convertYtmTimedLyricsToLrc([
      { lyricLine: '♪', cueRange: { startTimeMilliseconds: '0', endTimeMilliseconds: '9000' } },
      { lyricLine: '第一句歌词', cueRange: { startTimeMilliseconds: '10000', endTimeMilliseconds: '14000' } },
      { lyricLine: '♪', cueRange: { startTimeMilliseconds: '14500', endTimeMilliseconds: '25000' } },
      { lyricLine: '第二句歌词', cueRange: { startTimeMilliseconds: '25500', endTimeMilliseconds: '30000' } },
    ]);
    expect(ytmLrc).toBe('[00:10.00]第一句歌词\n[00:14.50]\n[00:25.50]第二句歌词');

    const cleaned = cleanNeteaseLrc(
      '{"t":0,"c":[{"tx":"作词: 某人"}]}\n[00:00.00]距离 - 郑润泽\n[00:01.00]作词：郑润泽\n[00:15.00]故事开始\n[00:20.00]故事结束'
    );
    expect(cleaned.synced).toBe('[00:15.00]故事开始\n[00:20.00]故事结束');
  });

  it('detects speed-edit titles and proportionally retimes both line and word LRC tags', () => {
    expect(isSpeedEditTitle('晴天 (Sped Up) - Jay Chou')).toBe(true);
    expect(isSpeedEditTitle('夜に駆ける [Slowed + Reverb]')).toBe(true);
    expect(isSpeedEditTitle('晴天 - Jay Chou')).toBe(false);

    // Original 200s -> Sped-up 160s (ratio 0.8x)
    const orig = '[00:10.00]<00:10.00>从前<00:12.50>故事<00:15.00>';
    const retimed = retimeLrcTimestamps(orig, 200, 160);
    expect(retimed).toBe('[00:08.00]<00:08.00>从前<00:10.00>故事<00:12.00>');
  });
});

describe('M14: Multi-Signal YouTube Play/Pause Detection', () => {
  it('immediately recovers playing state from polled getPlayerState(1) even when onStateChange was missed', () => {
    const tracker = createPlaybackClockTracker(4.0, 1000);
    const res = resolveYouTubePlayingState({
      rawState: YT_PLAYER_STATE.PLAYING,
      prevPlaying: false,
      nowMs: 1033,
      tracker,
      pendingIntent: null,
    });
    expect(res.isPlaying).toBe(true);
    expect(res.nextIntent).toBeNull();

    // Tapping toggle while YouTube is actually PLAYING must send pause even if React state lagged
    expect(
      resolveTogglePlayAction({
        rawState: YT_PLAYER_STATE.PLAYING,
        prevPlaying: false,
        nowMs: 1033,
        tracker,
      })
    ).toBe('pause');
  });

  it('detects active playback from consecutive forward clock ticks and ignores manual seek jumps', () => {
    let tracker = createPlaybackClockTracker(0, 1000);
    // Manual big jump from 0s -> 45s while paused must NOT count as playing
    tracker = updatePlaybackClockTracker(tracker, 45, 1100, YT_PLAYER_STATE.PAUSED);
    expect(tracker.advancingStreak).toBe(0);
    expect(
      resolveYouTubePlayingState({
        rawState: YT_PLAYER_STATE.PAUSED,
        prevPlaying: false,
        nowMs: 1100,
        tracker,
        pendingIntent: null,
      }).isPlaying
    ).toBe(false);

    // Two consecutive natural forward ticks (45.0 -> 45.25 -> 45.5) prove video is playing even if state lags
    tracker = updatePlaybackClockTracker(tracker, 45.25, 1350, undefined);
    tracker = updatePlaybackClockTracker(tracker, 45.5, 1600, undefined);
    expect(tracker.advancingStreak).toBe(2);
    expect(
      resolveYouTubePlayingState({
        rawState: undefined,
        prevPlaying: false,
        nowMs: 1650,
        tracker,
        pendingIntent: null,
      }).isPlaying
    ).toBe(true);
  });

  it('preserves playing UI during brief buffering and respects pause/play intent grace windows', () => {
    const tracker = createPlaybackClockTracker(12, 2000);

    // Brief mid-song buffering stays playing (no play/pause button flicker)
    expect(
      resolveYouTubePlayingState({
        rawState: YT_PLAYER_STATE.BUFFERING,
        prevPlaying: true,
        nowMs: 2100,
        tracker,
        pendingIntent: null,
      }).isPlaying
    ).toBe(true);

    // Programmatic pause holds false briefly while iframe processes pauseVideo()
    const pauseIntent = { target: 'pause' as const, issuedAtMs: 3000 };
    expect(
      resolveYouTubePlayingState({
        rawState: YT_PLAYER_STATE.PLAYING,
        prevPlaying: false,
        nowMs: 3150,
        tracker,
        pendingIntent: pauseIntent,
      }).isPlaying
    ).toBe(false);

    // If YouTube is STILL playing after grace window expires, reconcile honestly back to true
    expect(
      resolveYouTubePlayingState({
        rawState: YT_PLAYER_STATE.PLAYING,
        prevPlaying: false,
        nowMs: 3600,
        tracker,
        pendingIntent: pauseIntent,
      }).isPlaying
    ).toBe(true);

    // Stale-playing safety net flips back to false if state is undefined and clock freezes > 1.6s
    expect(
      resolveYouTubePlayingState({
        rawState: undefined,
        prevPlaying: true,
        nowMs: 3700,
        tracker,
        pendingIntent: null,
      }).isPlaying
    ).toBe(false);
  });
});

describe('M15: Deck Categorization (Recent, Favorite, Language)', () => {
  it('categorizes decks by recent study activity, favorite flag, and Mandarin/Japanese/mixed language', () => {
    const zhSong: Song = {
      id: 'song_zh',
      videoId: 'vid_zh_12345',
      title: '晴天',
      artist: 'Jay Chou',
      language: 'zh',
      syncLevel: 'line',
      rawLyrics: '',
      lines: [],
      createdAt: 1000,
      lastOpenedAt: 1000,
    };
    const jaSong: Song = {
      id: 'song_ja',
      videoId: 'vid_ja_12345',
      title: '夜に駆ける',
      artist: 'YOASOBI',
      language: 'ja',
      syncLevel: 'line',
      rawLyrics: '',
      lines: [],
      createdAt: 2000,
      lastOpenedAt: 2000,
    };

    const decks = [
      {
        id: 'd_zh_old_reviewed',
        songId: 'song_zh',
        title: '晴天 (Kosakata)',
        songTitle: '晴天',
        artist: 'Jay Chou',
        mode: 'vocab' as const,
        isFavorite: false,
        lastReviewedAt: 9000,
        createdAt: 1000,
      },
      {
        id: 'd_ja_fav',
        songId: 'song_ja',
        title: '夜に駆ける (Kosakata)',
        songTitle: '夜に駆ける',
        artist: 'YOASOBI',
        mode: 'vocab' as const,
        language: 'ja' as const,
        isFavorite: true,
        createdAt: 5000,
      },
      {
        id: 'd_mixed',
        songId: 'song_zh',
        title: 'Mix Deck',
        songTitle: '晴天 • 夜に駆ける',
        artist: '2 Deck Lagu',
        mode: 'vocab' as const,
        isFavorite: true,
        createdAt: 3000,
      },
    ];

    const mkCard = (id: string, deckId: string, songId: string, language: 'zh' | 'ja', targetText: string) => ({
      id,
      deckId,
      songId,
      language,
      mode: 'vocab' as const,
      targetText,
      pinyin: '',
      definitions: [],
      lineText: targetText,
      lineIndex: 0,
      videoId: 'vid_12345678',
      startTime: 0,
      endTime: 3,
      dueAt: 1000,
      createdAt: 1000,
      srsData: { reps: 0, state: 0 },
    });

    const cards = [
      mkCard('c1', 'd_zh_old_reviewed', 'song_zh', 'zh', '晴天'),
      mkCard('c2', 'd_ja_fav', 'song_ja', 'ja', '夜に駆ける'),
      mkCard('c3', 'd_mixed', 'song_zh', 'zh', '故事'),
      mkCard('c4', 'd_mixed', 'song_ja', 'ja', 'ありがとう'),
    ];

    const items = buildCategorizedDecks(decks, cards, [zhSong, jaSong]);
    const counts = countDecksByCategory(items);
    expect(counts).toEqual({
      recent: 3,
      favorite: 2,
      zh: 1,
      ja: 1,
      mixed: 1,
    });

    // Recent puts lastReviewedAt=9000 first even though createdAt was oldest
    expect(filterAndSortDecks(items, 'recent').map((i) => i.deck.id)).toEqual([
      'd_zh_old_reviewed',
      'd_ja_fav',
      'd_mixed',
    ]);
    expect(filterAndSortDecks(items, 'favorite').map((i) => i.deck.id)).toEqual([
      'd_ja_fav',
      'd_mixed',
    ]);
    expect(filterAndSortDecks(items, 'zh').map((i) => i.deck.id)).toEqual(['d_zh_old_reviewed']);
    expect(filterAndSortDecks(items, 'ja').map((i) => i.deck.id)).toEqual(['d_ja_fav']);
    expect(filterAndSortDecks(items, 'mixed').map((i) => i.deck.id)).toEqual(['d_mixed']);
  });
});

describe('M16: Aeri Lyric Animation Engine', () => {
  it('applies anticipation clock leads, letter wave float/swell, decaying glow, and safe depth blur', () => {
    expect(getAeriClockTime(10, 'enhanced')).toBeCloseTo(10.15, 3);
    expect(getAeriClockTime(10, 'line')).toBeCloseTo(10.115, 3);
    expect(getAeriClockTime(10, 'unsynced')).toBe(10);

    const parsed = parseLyrics('[00:10.00]<00:10.00>距离<00:11.60>太远<00:12.40>', (seg) => [
      { text: seg, isCjk: true },
    ]);
    const slots = computeLineCharTimings(parsed.lines[0], 'enhanced');
    expect(slots).toHaveLength(4);
    expect(slots[0].wordStart).toBeCloseTo(10, 2);
    expect(slots[0].wordDur).toBeCloseTo(1.6, 2);
    expect(slots[0].letterCount).toBe(2);
    expect(slots[1].letterIdx).toBe(1);

    // Before word starts -> resting frame
    const before = computeAeriCharFrame({
      clockTime: 9.5,
      slot: slots[0],
      isActiveLine: true,
      enableWave: true,
    });
    expect(before.fill).toBe(0);
    expect(before.liftEm).toBe(0);

    // Mid-way through a held 1.6s word -> fills smoothly, floats up, swells, and glows
    const midFirst = computeAeriCharFrame({
      clockTime: 10.65,
      slot: slots[0],
      isActiveLine: true,
      enableWave: true,
    });
    const midSecond = computeAeriCharFrame({
      clockTime: 10.65,
      slot: slots[1],
      isActiveLine: true,
      enableWave: true,
    });
    expect(midFirst.fill).toBeGreaterThan(0.6);
    expect(midFirst.fill).toBeGreaterThan(midSecond.fill);
    expect(midFirst.liftEm).toBeGreaterThan(0.02);
    expect(midFirst.scale).toBeGreaterThan(1.02);
    expect(midFirst.glowAlpha).toBeGreaterThan(0.2);

    // Depth blur activates gently while playing, stays completely sharp when paused or hovered
    expect(getAeriDepthStyle(0, true, false)).toEqual({ opacity: 1, blurPx: 0, scale: 1 });
    expect(getAeriDepthStyle(2, true, false).blurPx).toBeGreaterThan(1);
    expect(getAeriDepthStyle(2, false, false).blurPx).toBe(0);
    expect(getAeriDepthStyle(2, true, true).blurPx).toBe(0);
  });
});

describe('M17: Playlist Shuffle & Repeat Queue', () => {
  it('shuffles without duplicates, anchors current song on toggle, and avoids back-to-back repeat', () => {
    expect(buildPlaylistOrder(4, false)).toEqual([0, 1, 2, 3]);

    // Anchoring track #2 keeps it at position 0 while permuting all remaining tracks
    const anchored = buildPlaylistOrder(5, true, 2, () => 0.35);
    expect(anchored[0]).toBe(2);
    expect([...anchored].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);

    // Non-repeating shuffle stops at the last item
    expect(
      stepPlaylistOrder({
        order: [2, 0, 4, 1, 3],
        currentPos: 4,
        delta: 1,
        repeat: false,
        shuffle: true,
      })
    ).toBeNull();

    // Repeating shuffle starts a fresh cycle whose first track differs from the just-finished track (3)
    const wrapped = stepPlaylistOrder({
      order: [2, 0, 4, 1, 3],
      currentPos: 4,
      delta: 1,
      repeat: true,
      shuffle: true,
      rng: () => 0.25,
    });
    expect(wrapped).not.toBeNull();
    expect(wrapped?.nextPos).toBe(0);
    expect(wrapped?.songIndex).not.toBe(3);
    expect([...(wrapped?.nextOrder ?? [])].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('M18: Expanded Multi-Source Lyrics (LyricsPlus, SimpMusic Credits, Slash Titles, Stub Penalty)', () => {
  it('converts LyricsPlus syllable JSON to Enhanced LRC and strips enhanced credit lines', () => {
    const conv = convertLyricsPlusToEnhancedLrc([
      {
        time: 1800,
        duration: 3000,
        text: '沈むように',
        syllabus: [
          { time: 1800, duration: 500, text: '沈' },
          { time: 2300, duration: 500, text: 'む' },
          { time: 2800, duration: 900, text: 'ように' },
        ],
      },
      {
        time: 12000,
        duration: 2400,
        text: '二人だけの空',
        syllabus: [
          { time: 12000, duration: 1200, text: '二人だけの' },
          { time: 13200, duration: 1200, text: '空' },
        ],
      },
    ]);
    expect(conv?.wordSynced).toBe(true);
    expect(conv?.lrc).toContain('[00:01.80]<00:01.80>沈<00:02.30>む<00:02.80>ように<00:04.80>');
    expect(conv?.lrc).toContain('\n[00:04.80]\n[00:12.00]');

    // Strips SimpMusic/KuGou enhanced credit lines and studio credits
    const cleaned = cleanNeteaseLrc(
      [
        '[00:00.74] <00:00.74>距<00:01.14>离<00:01.38>-<00:01.68>郑<00:01.92>润<00:02.20>泽',
        '[00:02.48] <00:02.48>作<00:02.85>词 : <00:03.29>郑润泽',
        '[00:19.30]音频编辑：刘明@BestTownStudio',
        '[00:28.77] <00:28.77>亲<00:29.33>爱<00:30.02>的',
        '[00:35.00] <00:35.00>距<00:35.50>离',
      ].join('\n')
    );
    expect(cleaned.synced).not.toContain('作');
    expect(cleaned.synced).not.toContain('音频编辑');
    expect(cleaned.synced).toContain('[00:28.77]<00:28.77>亲<00:29.33>爱<00:30.02>的');
  });

  it('cleans slash-separated Japanese titles and ranks full word-synced lyrics above 2-line stubs', () => {
    const slashCleaned = cleanYouTubeTitleForLyrics('米津玄師 / Lemon ♪', 'Kenshi Yonezu Official YouTube Channel');
    expect(slashCleaned.artist).toBe('米津玄師');
    expect(slashCleaned.title).toBe('Lemon');

    const fullLrc = Array.from({ length: 12 }, (_, i) => `[00:${String(10 + i * 3).padStart(2, '0')}.00]<00:${String(10 + i * 3).padStart(2, '0')}.00>Line ${i + 1}`).join('\n');
    const ranked = rankLrcLibCandidates(
      [
        {
          id: -1,
          trackName: 'Lemon',
          artistName: '米津玄師',
          duration: 256,
          syncedLyrics: '[00:05.00]stub 1\n[00:08.00]stub 2',
          source: 'kugou',
        },
        {
          id: -2,
          trackName: 'Lemon',
          artistName: '米津玄師',
          duration: 256,
          syncedLyrics: fullLrc,
          source: 'lyricsplus',
          wordSynced: true,
        },
      ],
      { targetDuration: 256, expectedTitle: 'Lemon', expectedArtist: '米津玄師' }
    );
    expect(ranked[0].id).toBe(-2);
  });
});

describe('M19: Duplicate Song Detection & Best-Lyrics Keeper', () => {
  it('groups duplicates by title+artist or videoId, picks best lyrics, preserves favorites, and protects Live/Sped-Up editions', () => {
    const mkLine = (i: number, translation?: string) => ({
      index: i,
      startTime: i * 4,
      endTime: i * 4 + 3,
      rawText: `歌词${i}`,
      tokens: [{ text: `歌词${i}`, isCjk: true }],
      translation,
    });

    const unsyncedRed: Song = {
      id: 'song_red',
      videoId: 'vidRed12345',
      title: '抽纸 (Official MV)',
      artist: 'Li-2c - Topic',
      language: 'zh',
      syncLevel: 'unsynced',
      rawLyrics: '',
      lines: [],
      isFavorite: true,
      createdAt: 1000,
      lastOpenedAt: 5000,
    };

    const syncedGreen: Song = {
      id: 'song_green',
      videoId: 'vidGrn12345',
      title: '抽纸',
      artist: 'Li-2c',
      language: 'zh',
      syncLevel: 'enhanced',
      rawLyrics: '[00:00.00]<00:00.00>歌词0',
      lines: [mkLine(0, 'Lirik 0'), mkLine(1, 'Lirik 1')],
      isFavorite: false,
      createdAt: 2000,
      lastOpenedAt: 3000,
    };

    const liveEdition: Song = {
      id: 'song_live',
      videoId: 'vidLiv12345',
      title: '抽纸 (Live)',
      artist: 'Li-2c',
      language: 'zh',
      syncLevel: 'line',
      rawLyrics: '[00:00.00]歌词0',
      lines: [mkLine(0)],
      createdAt: 3000,
      lastOpenedAt: 3000,
    };

    expect(scoreSongLyricsQuality(syncedGreen)).toBeGreaterThan(scoreSongLyricsQuality(liveEdition));
    expect(scoreSongLyricsQuality(liveEdition)).toBeGreaterThan(scoreSongLyricsQuality(unsyncedRed));

    const groups = findDuplicateSongGroups([unsyncedRed, syncedGreen, liveEdition]);
    expect(groups).toHaveLength(1);
    expect(groups[0].winner.id).toBe('song_green');
    expect(groups[0].losers.map((l) => l.id)).toEqual(['song_red']);

    // Merging preserves favorite star & latest lastOpenedAt from the unsynced loser
    const merged = mergeWinnerWithLosers(groups[0].winner, groups[0].losers, 9000);
    expect(merged.isFavorite).toBe(true);
    expect(merged.lastOpenedAt).toBe(5000);
    expect(merged.syncLevel).toBe('enhanced');

    // Existing song lookup matches title+artist duplicates on future imports, but NOT Live edition
    expect(
      findMatchingExistingSong([syncedGreen, liveEdition], {
        videoId: 'vidNew99999',
        title: '抽纸 (Official Audio)',
        artist: 'Li-2c',
      })?.id
    ).toBe('song_green');
    expect(
      findMatchingExistingSong([syncedGreen, liveEdition], {
        videoId: 'vidSpd99999',
        title: '抽纸 (Sped Up)',
        artist: 'Li-2c',
      })
    ).toBeNull();
  });
});

describe('M20: Indonesian Dictionary Cleaning, Radical Localization & Cached Translation', () => {
  it('cleans CC-CEDICT/JMdict noise, polishes Indonesian glosses, and localizes radicals & etymology offline', () => {
    const cleaned = cleanDictionaryDefinitions([
      'CL:個|个[ge4]',
      'variant of 哭[ku1]',
      'to have reservations; to hold back; (coll.) to weep',
      'surname Wang',
    ]);
    expect(cleaned).toEqual([
      'feel hesitant',
      'restrain oneself',
      'weep',
    ]);

    expect(polishIndonesianGloss('untuk menangis')).toBe('menangis');
    expect(polishIndonesianGloss('memiliki reservasi')).toBe('ragu-ragu / menahan diri');
    expect(polishIndonesianGloss('untuk sementara')).toBe('untuk sementara');

    expect(getRadicalMeaningId('水')).toBe('air');
    expect(getRadicalMeaningId('心')).toBe('hati / perasaan');
    expect(getRadicalMeaningId('亻')).toBe('orang');

    expect(
      localizeEtymologyHintOffline('pictophonetic • water • meaning: 氵 • sound: 立')
    ).toEqual({
      text: 'Piktofonetik · air · makna: 氵 · bunyi: 立',
      needsOnlineTranslation: false,
    });

    expect(looksLikeEnglishDefinitions(['to have reservations', 'to hold back'])).toBe(true);
    expect(looksLikeEnglishDefinitions(['to weep'])).toBe(true);
    expect(looksLikeEnglishDefinitions(['menyimpan / mempertahankan'])).toBe(false);
    expect(looksLikeEnglishDefinitions(['jarak'])).toBe(false);
  });

  it('serves curated Indonesian meanings offline and caches online-enriched WordDetail lookups', async () => {
    clearIndoDictionaryCacheForTests();

    // Curated particle & common lyric word resolve instantly without network calls
    const curatedOffline = localizeWordDetailOffline(
      {
        word: '保留',
        pinyin: 'bǎo liú',
        definitions: ['to have reservations', 'to hold back'],
        characters: [
          {
            char: '保',
            radical: '亻',
            radicalMeaning: 'person',
            decomposition: '⿰亻呆',
            components: [{ char: '亻', meaning: 'person' }],
            meaning: 'to safeguard',
            etymologyHint: 'pictophonetic • person • meaning: 亻 • sound: 呆',
          },
        ],
      },
      'zh'
    );
    expect(curatedOffline.detail.definitions[0]).toContain('menyimpan');
    expect(curatedOffline.detail.characters[0].radicalMeaning).toBe('orang');
    expect(curatedOffline.detail.characters[0].components[0].meaning).toBe('orang');
    expect(curatedOffline.detail.characters[0].etymologyHint).toBe(
      'Piktofonetik · orang · makna: 亻 · bunyi: 呆'
    );

    // Uncached word enriches word + char + component meanings via mocked fetch, then reuses cache
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchCalls++;
      const url = String(input);
      if (url.includes('sl=zh-CN')) {
        return {
          ok: true,
          json: async () => [[['langit berbintang', '星空']]],
        } as Response;
      }
      // Batched en->id response: [word gloss 1, char meaning 1]
      return {
        ok: true,
        json: async () => [[['langit penuh bintang\nangkasa luas', 'starry sky\nwide sky']]],
      } as Response;
    }) as typeof fetch;

    try {
      const sampleDetail = {
        word: '星空',
        pinyin: 'xīng kōng',
        definitions: ['starry sky', 'CL:片[pian4]'],
        characters: [
          {
            char: '空',
            radical: '穴',
            radicalMeaning: 'cave',
            decomposition: '⿱穴工',
            components: [
              { char: '穴', meaning: 'cave' },
              { char: '工', meaning: 'work' },
            ],
            meaning: 'wide sky',
          },
        ],
      };

      const enriched = await translateWordDetailToIndo(sampleDetail, 'zh');
      expect(enriched.definitions).toEqual(['langit berbintang', 'langit penuh bintang']);
      expect(enriched.characters[0].radicalMeaning).toBe('gua / lubang');
      expect(enriched.characters[0].components[1].meaning).toBe('pekerjaan / tukang');
      expect(enriched.characters[0].meaning).toBe('angkasa luas');
      expect(fetchCalls).toBe(2);

      // Second lookup hits cache -> 0 extra network calls
      const cachedSecond = await translateWordDetailToIndo(sampleDetail, 'zh');
      expect(cachedSecond.definitions).toEqual(['langit berbintang', 'langit penuh bintang']);
      expect(fetchCalls).toBe(2);
    } finally {
      globalThis.fetch = origFetch;
      clearIndoDictionaryCacheForTests();
    }
  });
});

describe('M21: Immersive Music Player Helpers (Seek Clamp, >=200px Video Anchor, Artwork)', () => {
  it('clamps seek ratios safely, enforces >= 200x200px video anchor bounds, and formats player clock', () => {
    expect(computeSeekSeconds(0.5, 240)).toBe(120);
    expect(computeSeekSeconds(-0.2, 240)).toBe(0);
    expect(computeSeekSeconds(1.4, 240)).toBe(240);
    expect(computeSeekSeconds(0.5, 0)).toBe(0);

    // Undersized anchor rect gets clamped up to >= 200x200 and kept inside viewport
    const clamped = clampVideoAnchorRect(
      { top: 580, left: 320, width: 150, height: 140 },
      390,
      700
    );
    expect(clamped.width).toBe(200);
    expect(clamped.height).toBe(200);
    expect(clamped.left).toBe(190);
    expect(clamped.top).toBe(500);

    expect(formatPlayerTime(87)).toBe('1:27');
    expect(formatPlayerTime(244)).toBe('4:04');
    expect(formatPlayerTime(-5)).toBe('0:00');
    expect(getSongArtworkUrl('dQw4w9WgXcQ')).toContain('dQw4w9WgXcQ/hqdefault.jpg');
    expect(isTauriRuntime()).toBe(false);
  });
});

describe('M22: YouTube Data API v3 Playlist & Track Parsers', () => {
  it('prepends Liked Music playlist and filters out deleted/private videos cleanly', () => {
    const playlists = parseYouTubePlaylistsResponse({
      items: [
        {
          id: 'PL123',
          snippet: { title: 'Mandopop Favorit', thumbnails: { medium: { url: 'https://img/a.jpg' } } },
          contentDetails: { itemCount: 18 },
        },
      ],
    });
    expect(playlists).toHaveLength(2);
    expect(playlists[0].id).toBe('LL');
    expect(playlists[1]).toEqual({
      id: 'PL123',
      title: 'Mandopop Favorit',
      itemCount: 18,
      thumbnailUrl: 'https://img/a.jpg',
    });

    const tracks = parseYouTubePlaylistItemsResponse({
      items: [
        {
          snippet: {
            title: '兜圈',
            videoOwnerChannelTitle: 'Yoga Lin - Topic',
            resourceId: { videoId: 'vid001' },
            thumbnails: { high: { url: 'https://img/1.jpg' } },
          },
        },
        {
          snippet: {
            title: 'Deleted video',
            resourceId: { videoId: 'vid002' },
          },
        },
        {
          snippet: {
            title: '[Private video]',
            resourceId: { videoId: 'vid003' },
          },
        },
      ],
    });
    expect(tracks).toEqual([
      {
        videoId: 'vid001',
        title: '兜圈',
        artist: 'Yoga Lin',
        thumbnailUrl: 'https://img/1.jpg',
      },
    ]);
  });

  it('builds OAuth redirect URL with optional login_hint, parses access_token hash fragment, and merges synced playlist songIds without duplicates', () => {
    const url = buildYouTubeOAuthRedirectUrl(
      'my-client.apps.googleusercontent.com',
      'https://cadence-two-blond.vercel.app/',
      'user@example.com'
    );
    expect(url).toContain('client_id=my-client.apps.googleusercontent.com');
    expect(url).toContain('response_type=token');
    expect(url).toContain('youtube.readonly');
    expect(url).toContain('state=cadence_yt_sync');
    expect(url).toContain('login_hint=user%40example.com');

    expect(
      parseYouTubeOAuthHashFragment('#access_token=tok_abc&expires_in=3599&state=cadence_yt_sync')
    ).toEqual({
      accessToken: 'tok_abc',
      expiresIn: 3599,
    });
    expect(
      parseYouTubeOAuthHashFragment('#access_token=tok_apk&expires_in=3599&state=cadence_yt_sync_apk')
    ).toEqual({
      accessToken: 'tok_apk',
      expiresIn: 3599,
    });
    expect(
      parseYouTubeOAuthHashFragment('#error=access_denied&state=cadence_yt_sync')
    ).toEqual({
      error: 'access_denied',
    });
    expect(
      parseYouTubeOAuthHashFragment('#access_token=tok_abc&state=wrong_state')
    ).toBeNull();

    expect(
      mergeSyncedPlaylistSongIds(['song_a', 'song_old'], ['song_new', 'song_a', 'song_new'])
    ).toEqual(['song_new', 'song_a', 'song_old']);
  });
});

describe('M23: Chinese YouTube Lyrics Channel & Bracket Title Cleaning', () => {
  it('strips Chinese record-label channels and extracts quoted song titles cleanly', () => {
    const cleaned = cleanYouTubeTitleForLyrics(
      '周杰倫 Jay Chou【晴天】Official MV',
      '杰威爾音樂 JVR Music'
    );
    expect(cleaned.title).toBe('晴天');
    expect(cleaned.artist).toContain('周杰倫');
    expect(cleaned.artist.toLowerCase()).not.toContain('jvr');

    const genericChannel = cleanYouTubeTitleForLyrics('保留', 'YouTube');
    expect(genericChannel.title).toBe('保留');
    expect(genericChannel.artist).toBe('');
  });
});
