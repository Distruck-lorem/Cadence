import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Flame,
  Home,
  Layers,
  Loader2,
  Maximize2,
  Minus,
  Music2,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ensureLocalCloudAccount,
  getAccountDataCounts,
  migrateAccountDataToCloud,
  syncCloudData,
} from './core/cloud/cloudSync';
import {
  getCloudSession,
  isNeonConfigured,
  redeemNeonSessionVerifier,
  signOutCloud,
  type CloudUser,
} from './core/cloud/neonClient';
import { cloudAccountIdForUser, readSyncMeta } from './core/cloud/syncMeta';
import {
  connectYouTubeWithOAuth,
  consumePendingAutoYouTubeSync,
  consumeYouTubeOAuthFromDeepLink,
  consumeYouTubeOAuthRedirectFromWindow,
  fetchAllYouTubeLibrary,
  getSavedGoogleClientId,
  mergeSyncedPlaylistSongIds,
  readYouTubeOAuthSession,
  saveLastYouTubeSyncAt,
  startYouTubeOAuthInApk,
  startYouTubeOAuthRedirect,
  type YouTubeLibrarySyncProgress,
  type YouTubeOAuthSession,
} from './core/cloud/youtubeAuth';
import { getLanguageAdapter } from './core/language/registry';
import { findBestLyrics } from './core/lyrics/lrclib';
import { detectLyricLanguage, parseLyrics, retokenizeLines } from './core/lyrics/lrcParser';
import { isStaleFallbackTranslation, translateLyricLines } from './core/lyrics/translator';
import {
  extractYouTubeVideoId,
  fetchYouTubeMetadata,
  fetchYouTubePlaylistMetadata,
  fetchYouTubePlaylistVideoIds,
  parseYouTubeInput,
} from './core/player/youtube';
import { buildPlaylistOrder, stepPlaylistOrder } from './core/player/playlistQueue';
import type { VideoAnchorRect } from './core/player/studioLayout';
import {
  closeNativeWindow,
  consumePendingAuthCallbackNative,
  isAndroidNative,
  isTauriRuntime,
  minimizeNativeWindow,
  toggleMaximizeNativeWindow,
} from './core/platform/tauriBridge';
import { getCardPhase, getDueCards, getNextDueTimestamp } from './core/srs/fsrsEngine';
import { STREAK_DAILY_TARGET, computeStreakSummary } from './core/srs/streakEngine';
import { ensureTtsVoices, stopTts } from './core/tts/ttsService';
import {
  DEFAULT_ACCOUNT_ID,
  DEFAULT_SETTINGS,
  createPlaylist,
  deduplicateSongs,
  deleteDeckAndCards,
  deleteSongAndRelated,
  ensureActiveAccount,
  getSettings,
  getSongByVideoId,
  listAccounts,
  listAllCards,
  listDecks,
  listPlaylists,
  listRecentSongs,
  listStreakLogs,
  recordEasyWordCompletion,
  savePlaylist,
  saveSong,
  setActiveAccountId,
  toggleDeckFavorite,
  toggleSongFavorite,
  touchDeckReviewed,
  updateSettings,
} from './core/storage/db';
import {
  findMatchingExistingSong,
  scoreSongLyricsQuality,
} from './core/storage/songDedupe';
import type {
  AppSettings,
  DailyStreakLog,
  Deck,
  Flashcard,
  Playlist,
  Song,
  UserAccount,
} from './core/types';
import { AccountModal, type CloudSyncStatus } from './ui/components/AccountModal';
import { BrandLogo, DotMatrixCounter, FullScreenEntrySweep } from './ui/components/DotMatrixPrimitives';
import { MiniPlayer } from './ui/components/MiniPlayer';
import { SaveToPlaylistModal } from './ui/components/SaveToPlaylistModal';
import { SettingsModal } from './ui/components/SettingsModal';
import { useAudioGraph } from './ui/hooks/useAudioGraph';
import {
  initRouteHistory,
  pushRouteHistory,
  syncRouteWithoutPush,
  useRoutePopListener,
} from './ui/hooks/useBackButtonLayer';
import { useMediaSession } from './ui/hooks/useMediaSession';
import { useYouTubePlayer } from './ui/hooks/useYouTubePlayer';
import { DecksPage } from './ui/pages/DecksPage';
import { FlashcardPage } from './ui/pages/FlashcardPage';
import { HomePage } from './ui/pages/HomePage';
import { PlaylistsPage } from './ui/pages/PlaylistsPage';
import { SongStudioPage } from './ui/pages/SongStudioPage';

type PageRoute = 'home' | 'playlists' | 'studio' | 'decks' | 'flashcard';
const VALID_ROUTES: ReadonlySet<string> = new Set([
  'home',
  'playlists',
  'studio',
  'decks',
  'flashcard',
]);

export function App() {
  const [route, setRoute] = useState<PageRoute>('home');
  const routeRef = useRef<PageRoute>(route);
  routeRef.current = route;
  const [entryIntroAllowed, setEntryIntroAllowed] = useState(true);
  const [entrySweepDone, setEntrySweepDone] = useState(false);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabIndicator, setTabIndicator] = useState<{
    left: number;
    width: number;
    visible: boolean;
  }>({ left: 0, width: 0, visible: false });

  const goToRoute = useCallback((next: PageRoute, options?: { skipHistory?: boolean }) => {
    const prev = routeRef.current;
    if (prev !== next) {
      if (prev === 'home') {
        setEntryIntroAllowed(false);
        setEntrySweepDone(true);
      }
      routeRef.current = next;
      setRoute(next);
      if (!options?.skipHistory) {
        pushRouteHistory(next);
      }
    }
    if (typeof window !== 'undefined' && window.scrollY > 40) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);
  const [songs, setSongs] = useState<Song[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [activeAccount, setActiveAccount] = useState<UserAccount>({
    id: DEFAULT_ACCOUNT_ID,
    name: 'Akun Utama',
    avatar: '🎧',
    accentColor: '#22D3EE',
    createdAt: 0,
    updatedAt: 0,
  });
  const [streakLogs, setStreakLogs] = useState<DailyStreakLog[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [localGuestItemCount, setLocalGuestItemCount] = useState(0);

  const cloudUserRef = useRef<CloudUser | null>(null);
  cloudUserRef.current = cloudUser;
  const syncInFlightRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const lastSyncedAtRef = useRef<number>(0);

  const [activeSong, setActiveSong] = useState<Song | null>(null);
  const activeSongRef = useRef<Song | null>(null);
  activeSongRef.current = activeSong;
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [activePlaylistIndex, setActivePlaylistIndex] = useState(0);
  const [playlistRepeat, setPlaylistRepeat] = useState(false);
  const [playlistShuffle, setPlaylistShuffle] = useState(false);
  const [playlistOrder, setPlaylistOrder] = useState<number[]>([]);
  const [playlistQueuePos, setPlaylistQueuePos] = useState(0);
  const playlistLoadSeqRef = useRef(0);
  const playlistErrorSkipTimerRef = useRef<number | null>(null);
  const playlistErrorSkipCountRef = useRef(0);
  const [importedPlaylistFocusId, setImportedPlaylistFocusId] = useState<string | null>(null);
  const [practiceAllMode, setPracticeAllMode] = useState(false);
  const [reviewSessionId, setReviewSessionId] = useState(0);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());

  const [dictReady, setDictReady] = useState(false);
  const [jaDictReady, setJaDictReady] = useState(false);
  const [dictStatus, setDictStatus] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [playlistTargetSong, setPlaylistTargetSong] = useState<Song | null>(null);
  const [flashcardPlayerExpanded, setFlashcardPlayerExpanded] = useState(false);
  const [studioMediaMode, setStudioMediaMode] = useState<'song' | 'video'>('song');
  const [studioAnchorRect, setStudioAnchorRect] = useState<VideoAnchorRect | null>(null);
  const [fetchingLyricsSongId, setFetchingLyricsSongId] = useState<string | null>(null);
  const [ytSyncProgress, setYtSyncProgress] = useState<YouTubeLibrarySyncProgress | null>(null);
  const [ytSyncBanner, setYtSyncBanner] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const ytSyncInFlightRef = useRef(false);
  const syncAllYouTubeRef = useRef<
    ((session: YouTubeOAuthSession) => Promise<{ totalSongs: number; newSongs: number; playlistCount: number }>) | null
  >(null);
  const wasPlayingRef = useRef(false);
  const [splashState, setSplashState] = useState<'visible' | 'exiting' | 'done'>('visible');

  useEffect(() => {
    if (splashState === 'done') return;
    const t1 = window.setTimeout(() => setSplashState('exiting'), 680);
    const t2 = window.setTimeout(() => {
      setSplashState('done');
    }, 1100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const onPlaylistEndedRef = useRef<() => void>(() => {});
  const onPlaylistErrorRef = useRef<(code: number) => void>(() => {});
  const player = useYouTubePlayer({
    onEnded: () => onPlaylistEndedRef.current(),
    onError: (code) => onPlaylistErrorRef.current(code),
  });
  const audioGraph = useAudioGraph(player.isPlaying, route === 'studio');

  const { setVolume: applyPlayerVolume, pause: pausePlayer } = player;

  useEffect(() => {
    initRouteHistory(routeRef.current);
  }, []);

  useRoutePopListener((popped) => {
    const candidate = VALID_ROUTES.has(popped) ? (popped as PageRoute) : 'home';
    const target: PageRoute =
      candidate === 'studio' && !activeSongRef.current ? 'home' : candidate;

    if (routeRef.current === 'flashcard' && target !== 'flashcard') {
      stopTts();
      pausePlayer();
      setFlashcardPlayerExpanded(false);
    }

    if (target !== candidate) {
      syncRouteWithoutPush(target);
    }

    goToRoute(target, { skipHistory: true });
  });

  const reloadAllData = useCallback(async () => {
    const currentAcc = await ensureActiveAccount();
    const [allAccounts, recentSongs, allDecks, allCards, allPlaylists, loadedSettings, logs] =
      await Promise.all([
        listAccounts(),
        listRecentSongs(500, currentAcc.id),
        listDecks(currentAcc.id),
        listAllCards(currentAcc.id),
        listPlaylists(currentAcc.id),
        getSettings(currentAcc.id),
        listStreakLogs(currentAcc.id),
      ]);
    setActiveAccount(currentAcc);
    setAccounts(allAccounts);
    setSongs(recentSongs);
    setDecks(allDecks);
    setCards(allCards);
    setPlaylists(allPlaylists);
    setSettings(loadedSettings);
    setStreakLogs(logs);
    applyPlayerVolume(loadedSettings.volume ?? 100);
  }, [applyPlayerVolume]);

  const refreshLocalGuestCount = useCallback(async () => {
    const counts = await getAccountDataCounts(DEFAULT_ACCOUNT_ID);
    setLocalGuestItemCount(
      counts.songs + counts.decks + counts.cards + counts.playlists + counts.streakLogs
    );
  }, []);

  const runCloudSync = useCallback(
    async (userOverride?: CloudUser) => {
      const targetUser = userOverride ?? cloudUserRef.current;
      if (!targetUser || !isNeonConfigured || syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const result = await syncCloudData(targetUser);
        lastSyncedAtRef.current = result.syncedAt;
        setLastSyncedAt(result.syncedAt);
        setSyncStatus('synced');
        await reloadAllData();
      } catch (err) {
        setSyncStatus('error');
        setSyncError(err instanceof Error ? err.message : 'Gagal sinkronisasi ke cloud.');
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [reloadAllData]
  );

  const scheduleCloudSync = useCallback(() => {
    if (!cloudUserRef.current || !isNeonConfigured) return;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void runCloudSync();
    }, 1200);
  }, [runCloudSync]);

  const handleCloudAuthenticated = useCallback(
    async (user: CloudUser) => {
      await ensureLocalCloudAccount(user);
      setActiveAccountId(cloudAccountIdForUser(user.id));
      cloudUserRef.current = user;
      setCloudUser(user);
      const meta = readSyncMeta(user.id);
      lastSyncedAtRef.current = meta.lastSyncedAt;
      setLastSyncedAt(meta.lastSyncedAt || null);
      player.pause();
      player.loadVideo(null);
      setActiveSong(null);
      setActiveDeckId(null);
      setActivePlaylistId(null);
      await refreshLocalGuestCount();
      await reloadAllData();
      await runCloudSync(user);
      const existingYt = readYouTubeOAuthSession();
      if (existingYt && syncAllYouTubeRef.current) {
        void syncAllYouTubeRef.current(existingYt).catch(() => {});
      }
    },
    [player, refreshLocalGuestCount, reloadAllData, runCloudSync]
  );

  const handleCloudSignOut = useCallback(async () => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    await signOutCloud();
    cloudUserRef.current = null;
    setCloudUser(null);
    setSyncStatus('idle');
    setSyncError(null);
    setLastSyncedAt(null);
    lastSyncedAtRef.current = 0;
    setActiveAccountId(DEFAULT_ACCOUNT_ID);
    player.pause();
    player.loadVideo(null);
    setActiveSong(null);
    setActiveDeckId(null);
    setActivePlaylistId(null);
    await reloadAllData();
    goToRoute('home');
  }, [player, reloadAllData, goToRoute]);

  const handleMigrateLocalToCloud = useCallback(async () => {
    const user = cloudUserRef.current;
    if (!user) return;
    await migrateAccountDataToCloud(DEFAULT_ACCOUNT_ID, cloudAccountIdForUser(user.id));
    await reloadAllData();
    await runCloudSync(user);
    await refreshLocalGuestCount();
  }, [reloadAllData, runCloudSync, refreshLocalGuestCount]);

  const handleAccountChanged = useCallback(async () => {
    player.pause();
    player.loadVideo(null);
    setActiveSong(null);
    setActiveDeckId(null);
    setActivePlaylistId(null);
    setImportedPlaylistFocusId(null);
    await reloadAllData();
    scheduleCloudSync();
    goToRoute('home');
  }, [player, reloadAllData, scheduleCloudSync, goToRoute]);

  const handleRecordEasyWord = useCallback(
    async (targetText: string) => {
      await recordEasyWordCompletion(targetText, new Date(), activeAccount.id);
      const nextLogs = await listStreakLogs(activeAccount.id);
      setStreakLogs(nextLogs);
      scheduleCloudSync();
    },
    [activeAccount.id, scheduleCloudSync]
  );

  const streakSummary = useMemo(() => computeStreakSummary(streakLogs), [streakLogs]);

  const ensureDictReady = useCallback(async (lang: 'zh' | 'ja' = 'zh') => {
    const adapter = getLanguageAdapter(lang);
    const setReadyFlag = lang === 'ja' ? setJaDictReady : setDictReady;
    if (adapter.isReady()) {
      setReadyFlag(true);
      setDictStatus(null);
      return;
    }
    await adapter.init((progress, label) => {
      setDictStatus(`${label} (${progress}%)`);
    });
    setReadyFlag(true);
    setDictStatus(null);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hasPostLoginYt = params.get('post_login_yt') === '1';
    if (hasPostLoginYt) {
      params.delete('post_login_yt');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    }
    const wantsPostLoginYtSync = hasPostLoginYt || consumePendingAutoYouTubeSync();

    void (async () => {
      if (isNeonConfigured) {
        const session = await getCloudSession();
        if (session?.user) {
          await ensureLocalCloudAccount(session.user);
          setActiveAccountId(cloudAccountIdForUser(session.user.id));
          cloudUserRef.current = session.user;
          setCloudUser(session.user);
          const meta = readSyncMeta(session.user.id);
          lastSyncedAtRef.current = meta.lastSyncedAt;
          setLastSyncedAt(meta.lastSyncedAt || null);
          await refreshLocalGuestCount();
          await reloadAllData();
          await runCloudSync(session.user);

          if (wantsPostLoginYtSync && !window.location.hash.includes('access_token=')) {
            const existingYt = readYouTubeOAuthSession();
            if (existingYt && syncAllYouTubeRef.current) {
              void syncAllYouTubeRef.current(existingYt).catch(() => {});
            } else if (!isAndroidNative()) {
              const clientId = getSavedGoogleClientId();
              if (clientId) {
                startYouTubeOAuthRedirect(clientId, session.user.email);
              }
            }
          }
          return;
        }
      }
      await refreshLocalGuestCount();
      await reloadAllData();
    })();
    void ensureTtsVoices();
    void ensureDictReady('zh').catch((err) => {
      setDictStatus(err instanceof Error ? err.message : 'Gagal memuat kamus lokal.');
    });
  }, [reloadAllData, ensureDictReady, refreshLocalGuestCount, runCloudSync]);

  // Auto-sync when coming back online or refocusing the app (phone/desktop switch)
  useEffect(() => {
    const handleOnline = () => {
      if (cloudUserRef.current) void runCloudSync();
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        cloudUserRef.current &&
        Date.now() - lastSyncedAtRef.current > 30_000
      ) {
        void runCloudSync();
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [runCloudSync]);

  const handleUpdateSettings = async (partial: Partial<Omit<AppSettings, 'id'>>) => {
    const next = await updateSettings(partial);
    setSettings(next);
    scheduleCloudSync();
  };

  const handleToggleFavorite = useCallback(
    async (songId: string) => {
      const updated = await toggleSongFavorite(songId);
      if (!updated) return;
      setActiveSong((curr) => (curr?.id === songId ? { ...curr, isFavorite: updated.isFavorite } : curr));
      await reloadAllData();
      scheduleCloudSync();
    },
    [reloadAllData, scheduleCloudSync]
  );

  const ensureSongTranslated = useCallback(
    async (song: Song) => {
      if (
        song.lines.length === 0 ||
        song.lines.every(
          (l) =>
            Boolean(l.translation) &&
            !l.translationIsFallback &&
            !isStaleFallbackTranslation(l.translation)
        )
      ) {
        return;
      }
      const lang = song.language ?? 'zh';
      const adapter = getLanguageAdapter(lang);
      const translatedLines = await translateLyricLines(
        song.lines,
        'id',
        adapter,
        lang
      );
      const updated: Song = { ...song, lines: translatedLines };
      await saveSong(updated);
      setActiveSong((curr) => (curr?.id === updated.id ? updated : curr));
      await reloadAllData();
      scheduleCloudSync();
    },
    [reloadAllData, scheduleCloudSync]
  );

  const handleOpenYouTubeLink = async (rawUrl: string) => {
    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) {
      throw new Error(
        'Link tidak dikenali. Tempel link YouTube Music atau YouTube yang valid (mis. music.youtube.com/watch?v=...).'
      );
    }

    // Check if song already exists in local library
    const existing = await getSongByVideoId(videoId);
    if (existing) {
      const lang =
        existing.language === 'ja' || detectLyricLanguage(existing.rawLyrics, existing.title) === 'ja'
          ? 'ja'
          : 'zh';
      await ensureDictReady(lang);
      const adapter = getLanguageAdapter(lang);
      const updatedSong: Song = {
        ...existing,
        language: lang,
        sourceUrl: existing.sourceUrl || rawUrl,
        lines: retokenizeLines(existing.lines, (t) => adapter.tokenize(t)),
        lastOpenedAt: Date.now(),
      };
      await saveSong(updatedSong);
      setActiveSong(updatedSong);
      player.loadVideo(updatedSong.videoId, true);
      goToRoute('studio');
      await reloadAllData();
      void ensureSongTranslated(updatedSong);
      return;
    }

    const meta = await fetchYouTubeMetadata(videoId);
    const { cleaned, bestMatch } = await findBestLyrics(meta.title, meta.author, undefined, videoId);
    const rawLyrics = bestMatch?.syncedLyrics || bestMatch?.plainLyrics || '';
    const songLang = detectLyricLanguage(
      rawLyrics,
      `${meta.title} ${bestMatch?.trackName ?? ''}`
    );
    await ensureDictReady(songLang);
    const adapter = getLanguageAdapter(songLang);

    const parsed = rawLyrics
      ? parseLyrics(rawLyrics, (t) => adapter.tokenize(t))
      : { syncLevel: 'unsynced' as const, lines: [] };

    const now = Date.now();
    const candidateSong: Song = {
      id: `song_${videoId}_${now}`,
      videoId,
      sourceUrl: rawUrl,
      title: bestMatch?.trackName || cleaned.title || meta.title,
      artist: bestMatch?.artistName || cleaned.artist || meta.author,
      thumbnailUrl: meta.thumbnailUrl,
      language: songLang,
      syncLevel: parsed.syncLevel,
      sourceDuration: bestMatch?.duration,
      rawLyrics,
      lines: parsed.lines,
      createdAt: now,
      lastOpenedAt: now,
    };

    // Prevent duplicate songs (same title + artist from a different YouTube upload/MV)
    // and automatically keep whichever version has better detected lyrics.
    const existingLibrary = await listRecentSongs(500);
    const duplicateMatch = findMatchingExistingSong(existingLibrary, candidateSong);
    if (duplicateMatch) {
      const candidateIsBetter =
        scoreSongLyricsQuality(candidateSong) > scoreSongLyricsQuality(duplicateMatch);
      const mergedSong: Song = candidateIsBetter
        ? {
            ...candidateSong,
            id: duplicateMatch.id,
            accountId: duplicateMatch.accountId,
            isFavorite: duplicateMatch.isFavorite,
            createdAt: duplicateMatch.createdAt,
            lastOpenedAt: now,
          }
        : {
            ...duplicateMatch,
            thumbnailUrl: duplicateMatch.thumbnailUrl || candidateSong.thumbnailUrl,
            lastOpenedAt: now,
          };
      await saveSong(mergedSong);
      setActiveSong(mergedSong);
      player.loadVideo(mergedSong.videoId, true);
      goToRoute('studio');
      await reloadAllData();
      scheduleCloudSync();
      void ensureSongTranslated(mergedSong);
      return;
    }

    await saveSong(candidateSong);
    setActiveSong(candidateSong);
    player.loadVideo(videoId, true);
    goToRoute('studio');
    await reloadAllData();
    scheduleCloudSync();
    void ensureSongTranslated(candidateSong);
  };

  const handleImportYouTubePlaylist = async (
    rawUrl: string,
    onProgress?: (status: string) => void
  ) => {
    const { playlistId } = parseYouTubeInput(rawUrl);
    if (!playlistId) {
      throw new Error(
        'Link playlist tidak dikenali. Tempel link playlist YouTube atau YouTube Music yang mengandung list=...'
      );
    }

    onProgress?.('Mendeteksi isi playlist YouTube...');
    const [plMeta, videoIds] = await Promise.all([
      fetchYouTubePlaylistMetadata(playlistId),
      fetchYouTubePlaylistVideoIds(playlistId),
    ]);

    const targetIds = videoIds.slice(0, 40);
    if (targetIds.length === 0) {
      throw new Error('Tidak ada video yang ditemukan di dalam playlist ini.');
    }

    const orderedSongIds: string[] = new Array(targetIds.length);
    const knownLibrary: Song[] = await listRecentSongs(500);
    let doneCount = 0;

    for (let i = 0; i < targetIds.length; i += 3) {
      const batch = targetIds.slice(i, i + 3);
      await Promise.all(
        batch.map(async (videoId, offset) => {
          const idx = i + offset;
          const existing = await getSongByVideoId(videoId);
          if (existing) {
            orderedSongIds[idx] = existing.id;
          } else {
            const meta = await fetchYouTubeMetadata(videoId);
            const { cleaned, bestMatch } = await findBestLyrics(meta.title, meta.author, undefined, videoId);
            const rawLyrics = bestMatch?.syncedLyrics || bestMatch?.plainLyrics || '';
            const songLang = detectLyricLanguage(
              rawLyrics,
              `${meta.title} ${bestMatch?.trackName ?? ''}`
            );
            await ensureDictReady(songLang);
            const adapter = getLanguageAdapter(songLang);
            const parsed = rawLyrics
              ? parseLyrics(rawLyrics, (t) => adapter.tokenize(t))
              : { syncLevel: 'unsynced' as const, lines: [] };
            const now = Date.now();
            const song: Song = {
              id: `song_${videoId}_${now}_${idx}`,
              videoId,
              sourceUrl: `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}`,
              title: bestMatch?.trackName || cleaned.title || meta.title,
              artist: bestMatch?.artistName || cleaned.artist || meta.author,
              thumbnailUrl: meta.thumbnailUrl,
              language: songLang,
              syncLevel: parsed.syncLevel,
              sourceDuration: bestMatch?.duration,
              rawLyrics,
              lines: parsed.lines,
              createdAt: now,
              lastOpenedAt: now + idx,
            };

            const dup = findMatchingExistingSong(knownLibrary, song);
            if (dup) {
              if (scoreSongLyricsQuality(song) > scoreSongLyricsQuality(dup)) {
                const upgraded: Song = {
                  ...song,
                  id: dup.id,
                  accountId: dup.accountId,
                  isFavorite: dup.isFavorite,
                  createdAt: dup.createdAt,
                  lastOpenedAt: Math.max(dup.lastOpenedAt, now),
                };
                await saveSong(upgraded);
                const dupIdx = knownLibrary.findIndex((k) => k.id === dup.id);
                if (dupIdx >= 0) knownLibrary[dupIdx] = upgraded;
              }
              orderedSongIds[idx] = dup.id;
            } else {
              await saveSong(song);
              knownLibrary.push(song);
              orderedSongIds[idx] = song.id;
            }
          }
          doneCount++;
          onProgress?.(`Memuat lagu (${doneCount}/${targetIds.length})...`);
        })
      );
    }

    const finalIds = Array.from(new Set(orderedSongIds.filter(Boolean)));
    const existingPl = playlists.find((p) => p.sourcePlaylistId === playlistId);
    if (existingPl) {
      await savePlaylist({
        ...existingPl,
        name: plMeta.title || existingPl.name,
        songIds: Array.from(new Set([...existingPl.songIds, ...finalIds])),
      });
      setImportedPlaylistFocusId(existingPl.id);
    } else {
      const created = await createPlaylist(plMeta.title, finalIds, playlistId);
      setImportedPlaylistFocusId(created.id);
    }

    await reloadAllData();
    scheduleCloudSync();
    goToRoute('playlists');
  };

  const handleSyncAllYouTubeLibrary = useCallback(
    async (
      session: YouTubeOAuthSession
    ): Promise<{ totalSongs: number; newSongs: number; playlistCount: number }> => {
      if (ytSyncInFlightRef.current) {
        return { totalSongs: 0, newSongs: 0, playlistCount: 0 };
      }
      ytSyncInFlightRef.current = true;
      setYtSyncBanner(null);
      try {
        const result = await fetchAllYouTubeLibrary(session.accessToken, (progress) => {
          setYtSyncProgress(progress);
        });

        const currentSongs = await listRecentSongs(1000);
        const currentPlaylists = await listPlaylists();
        const playlistsByTitle = new Map<string, Playlist>();
        for (const pl of currentPlaylists) {
          playlistsByTitle.set(pl.name.trim().toLowerCase(), pl);
        }

        let newSongs = 0;
        let syncedPlaylists = 0;
        const touchedSongIds = new Set<string>();
        const now = Date.now();
        let focusPlaylistId: string | null = null;

        for (const batch of result.playlists) {
          const batchSongIds: string[] = [];
          for (const tr of batch.tracks) {
            const existing =
              (await getSongByVideoId(tr.videoId)) ??
              findMatchingExistingSong(currentSongs, {
                videoId: tr.videoId,
                title: tr.title,
                artist: tr.artist,
              });

            if (existing) {
              if (batch.isLikedMusic && !existing.isFavorite) {
                const favSong: Song = { ...existing, isFavorite: true };
                await saveSong(favSong);
                const idx = currentSongs.findIndex((s) => s.id === existing.id);
                if (idx >= 0) currentSongs[idx] = favSong;
              }
              if (!batchSongIds.includes(existing.id)) batchSongIds.push(existing.id);
              touchedSongIds.add(existing.id);
              continue;
            }

            const song: Song = {
              id: `song_${tr.videoId}`,
              videoId: tr.videoId,
              title: tr.title,
              artist: tr.artist,
              thumbnailUrl: tr.thumbnailUrl,
              language: detectLyricLanguage('', tr.title),
              syncLevel: 'unsynced',
              rawLyrics: '',
              lines: [],
              isFavorite: batch.isLikedMusic ? true : undefined,
              createdAt: now,
              lastOpenedAt: now,
            };
            await saveSong(song);
            currentSongs.push(song);
            newSongs += 1;
            if (!batchSongIds.includes(song.id)) batchSongIds.push(song.id);
            touchedSongIds.add(song.id);
          }

          if (batchSongIds.length === 0) continue;

          const titleKey = batch.title.trim().toLowerCase();
          const existingPl = playlistsByTitle.get(titleKey);
          if (existingPl) {
            const updatedPl: Playlist = {
              ...existingPl,
              songIds: mergeSyncedPlaylistSongIds(existingPl.songIds, batchSongIds),
              updatedAt: Date.now(),
            };
            await savePlaylist(updatedPl);
            playlistsByTitle.set(titleKey, updatedPl);
            if (!focusPlaylistId) focusPlaylistId = updatedPl.id;
          } else {
            const created = await createPlaylist(batch.title);
            const updatedPl: Playlist = {
              ...created,
              songIds: batchSongIds,
              updatedAt: Date.now(),
            };
            await savePlaylist(updatedPl);
            playlistsByTitle.set(titleKey, updatedPl);
            if (!focusPlaylistId) focusPlaylistId = updatedPl.id;
          }
          syncedPlaylists += 1;
        }

        saveLastYouTubeSyncAt(Date.now());
        if (focusPlaylistId) {
          setImportedPlaylistFocusId(focusPlaylistId);
        }
        await reloadAllData();
        if (cloudUserRef.current && isNeonConfigured) {
          void runCloudSync();
        }

        const totalSongs = touchedSongIds.size;
        setYtSyncBanner({
          kind: 'success',
          text:
            totalSongs > 0
              ? `Sinkron YouTube selesai: ${totalSongs} lagu (${newSongs} baru) dari ${syncedPlaylists} playlist langsung masuk ke Musik!`
              : 'Akun YouTube terhubung, namun tidak ditemukan lagu publik/disukai untuk diimpor.',
        });
        if (totalSongs > 0) {
          goToRoute('playlists');
        }
        return { totalSongs, newSongs, playlistCount: syncedPlaylists };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal menyinkronkan pustaka lagu YouTube.';
        setYtSyncBanner({ kind: 'error', text: msg });
        throw err;
      } finally {
        setYtSyncProgress(null);
        ytSyncInFlightRef.current = false;
      }
    },
    [reloadAllData, runCloudSync, goToRoute]
  );

  syncAllYouTubeRef.current = handleSyncAllYouTubeLibrary;

  const handleQuickSyncYouTube = useCallback(async () => {
    if (ytSyncInFlightRef.current) return;
    const existingSess = readYouTubeOAuthSession();
    if (existingSess) {
      await handleSyncAllYouTubeLibrary(existingSess).catch(() => {});
      return;
    }
    const clientId = getSavedGoogleClientId();
    if (!clientId) {
      setYtSyncBanner({
        kind: 'error',
        text: 'Konfigurasi Google OAuth Client ID tidak ditemukan.',
      });
      return;
    }
    if (isAndroidNative()) {
      const opened = startYouTubeOAuthInApk(clientId, cloudUserRef.current?.email);
      if (!opened) {
        setYtSyncBanner({
          kind: 'error',
          text: 'Gagal membuka lembar otorisasi YouTube di perangkat ini.',
        });
      }
      return;
    }
    try {
      const sess = await connectYouTubeWithOAuth(clientId, cloudUserRef.current?.email);
      await handleSyncAllYouTubeLibrary(sess);
    } catch (err) {
      setYtSyncBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghubungkan akun YouTube.',
      });
    }
  }, [handleSyncAllYouTubeLibrary]);

  // Handle native Android APK deep-link auth callbacks (cadence://auth-callback) inside the APK
  const processedDeepLinksRef = useRef<Set<string>>(new Set());
  const handleNativeAuthDeepLink = useCallback(
    async (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed || processedDeepLinksRef.current.has(trimmed)) return;
      processedDeepLinksRef.current.add(trimmed);

      try {
        // 1. Check Neon BetterAuth Google login callback (?apk_auth=1&neon_auth_session_verifier=...)
        const qStart = trimmed.indexOf('?');
        const hStart = trimmed.indexOf('#');
        const queryStr =
          qStart >= 0 ? trimmed.slice(qStart + 1, hStart >= 0 && hStart > qStart ? hStart : undefined) : '';
        const queryParams = new URLSearchParams(queryStr);
        const verifier = queryParams.get('neon_auth_session_verifier')?.trim();

        if (verifier) {
          const session = await redeemNeonSessionVerifier(verifier);
          if (session?.user) {
            setShowAccountModal(false);
            await handleCloudAuthenticated(session.user);
            const wantsAutoYt = consumePendingAutoYouTubeSync();
            const existingYt = readYouTubeOAuthSession();
            if (wantsAutoYt && !existingYt) {
              const clientId = getSavedGoogleClientId();
              if (clientId) {
                startYouTubeOAuthInApk(clientId, session.user.email);
              }
            }
          } else {
            setYtSyncBanner({
              kind: 'error',
              text: 'Sesi Google belum berhasil diverifikasi. Silakan coba masuk lagi.',
            });
          }
          return;
        }

        const oauthErr = queryParams.get('error');
        if (oauthErr) {
          setYtSyncBanner({
            kind: 'error',
            text: `Login Google dibatalkan: ${oauthErr}`,
          });
          return;
        }

        // 2. Check YouTube OAuth token return (#access_token=...&state=cadence_yt_sync_apk)
        const ytRes = await consumeYouTubeOAuthFromDeepLink(trimmed);
        if (ytRes?.session) {
          await handleSyncAllYouTubeLibrary(ytRes.session).catch(() => {});
          return;
        }
        if (ytRes?.error) {
          setYtSyncBanner({
            kind: 'error',
            text: `Sinkronisasi YouTube dibatalkan: ${ytRes.error}`,
          });
        }
      } catch (err) {
        setYtSyncBanner({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Gagal memproses callback login di aplikasi.',
        });
      }
    },
    [handleCloudAuthenticated, handleSyncAllYouTubeLibrary]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__cadenceAuthDeepLink = (callbackUrl: string) => {
      void handleNativeAuthDeepLink(callbackUrl);
    };
    const pending = consumePendingAuthCallbackNative();
    if (pending) {
      void handleNativeAuthDeepLink(pending);
    }
    return () => {
      delete window.__cadenceAuthDeepLink;
    };
  }, [handleNativeAuthDeepLink]);

  // Handle Google YouTube OAuth redirect return (#access_token=...) & ?yt_sync=1 launch from Android APK
  const handledYtRedirectRef = useRef(false);
  useEffect(() => {
    if (handledYtRedirectRef.current) return;
    handledYtRedirectRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const wantsYtSync = params.get('yt_sync') === '1';
    if (wantsYtSync) {
      params.delete('yt_sync');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    }

    void consumeYouTubeOAuthRedirectFromWindow().then((res) => {
      if (res?.session) {
        void handleSyncAllYouTubeLibrary(res.session).catch(() => {});
        return;
      }
      if (res?.error) {
        setYtSyncBanner({ kind: 'error', text: `Login YouTube dibatalkan: ${res.error}` });
        return;
      }
      if (wantsYtSync) {
        const existingSession = readYouTubeOAuthSession();
        if (existingSession) {
          void handleSyncAllYouTubeLibrary(existingSession).catch(() => {});
        } else {
          const clientId = getSavedGoogleClientId();
          if (clientId && !isAndroidNative()) {
            startYouTubeOAuthRedirect(clientId, cloudUserRef.current?.email);
          } else {
            setShowAccountModal(true);
          }
        }
      }
    });
  }, [handleSyncAllYouTubeLibrary]);

  const fetchLyricsForSongIfMissing = useCallback(
    async (targetSong: Song) => {
      if (
        targetSong.videoId.startsWith('demo_') ||
        targetSong.customLyrics ||
        targetSong.lines.length > 0 ||
        Boolean(targetSong.rawLyrics)
      ) {
        return;
      }
      const targetId = targetSong.id;
      setFetchingLyricsSongId(targetId);
      try {
        const { bestMatch } = await findBestLyrics(
          targetSong.title,
          targetSong.artist,
          targetSong.sourceDuration,
          targetSong.videoId
        );
        const rawLrc = bestMatch?.syncedLyrics || bestMatch?.plainLyrics || '';
        if (!rawLrc) return;
        const detectedLang =
          targetSong.language === 'ja' || detectLyricLanguage(rawLrc, targetSong.title) === 'ja'
            ? 'ja'
            : 'zh';
        await ensureDictReady(detectedLang);
        const parsed = parseLyrics(rawLrc, (t) =>
          getLanguageAdapter(detectedLang).tokenize(t)
        );
        if (parsed.lines.length === 0) return;
        const enriched: Song = {
          ...targetSong,
          language: detectedLang,
          syncLevel: parsed.syncLevel,
          sourceDuration: bestMatch?.duration ?? targetSong.sourceDuration,
          rawLyrics: rawLrc,
          lines: parsed.lines,
        };
        await saveSong(enriched);
        setActiveSong((curr) => (curr?.id === targetId ? enriched : curr));
        await reloadAllData();
        scheduleCloudSync();
        void ensureSongTranslated(enriched);
      } finally {
        setFetchingLyricsSongId((curr) => (curr === targetId ? null : curr));
      }
    },
    [ensureDictReady, reloadAllData, scheduleCloudSync, ensureSongTranslated]
  );

  const handleOpenSong = async (song: Song, initialMediaMode?: 'song' | 'video') => {
    const lang =
      song.language === 'ja' || detectLyricLanguage(song.rawLyrics, song.title) === 'ja'
        ? 'ja'
        : 'zh';
    if (initialMediaMode) {
      setStudioMediaMode(initialMediaMode);
    }
    // Start YouTube playback synchronously inside the user's tap gesture so Android WebView
    // and mobile browsers always allow immediate unmuted audio playback.
    const vid = song.videoId.startsWith('demo_') ? null : song.videoId;
    setActiveSong(song);
    player.loadVideo(vid, Boolean(vid));
    goToRoute('studio');

    await ensureDictReady(lang);
    const adapter = getLanguageAdapter(lang);
    const updated: Song = {
      ...song,
      language: lang,
      lines: retokenizeLines(song.lines, (t) => adapter.tokenize(t)),
      lastOpenedAt: Date.now(),
    };
    await saveSong(updated);
    setActiveSong((curr) => (curr?.id === updated.id ? updated : curr));
    await reloadAllData();
    void ensureSongTranslated(updated);
    void fetchLyricsForSongIfMissing(updated);
  };

  const handleNavigateHome = () => {
    goToRoute('home');
  };

  const handleNavigatePlaylists = () => {
    goToRoute('playlists');
  };

  const handleNavigateDecks = () => {
    goToRoute('decks');
  };

  const clearPlaylistErrorSkipTimer = useCallback(() => {
    if (playlistErrorSkipTimerRef.current !== null) {
      window.clearTimeout(playlistErrorSkipTimerRef.current);
      playlistErrorSkipTimerRef.current = null;
    }
  }, []);

  const handleStopBackgroundPlayer = () => {
    clearPlaylistErrorSkipTimer();
    playlistErrorSkipCountRef.current = 0;
    player.pause();
    player.loadVideo(null);
    setActivePlaylistId(null);
  };

  useEffect(() => {
    if (player.isPlaying) {
      playlistErrorSkipCountRef.current = 0;
      clearPlaylistErrorSkipTimer();
    }
  }, [player.isPlaying, clearPlaylistErrorSkipTimer]);

  useEffect(() => {
    return () => clearPlaylistErrorSkipTimer();
  }, [clearPlaylistErrorSkipTimer]);

  const openPlaylistSongAt = useCallback(
    async (
      playlist: Playlist,
      idx: number,
      autoPlay = true,
      navigateToStudio = true,
      fromErrorSkip = false,
      queueOverride?: { order: number[]; pos: number; shuffle: boolean }
    ) => {
      const playlistSongs = playlist.songIds
        .map((id) => songs.find((s) => s.id === id))
        .filter((s): s is Song => Boolean(s));
      const target = playlistSongs[idx];
      if (!target) return;

      const reqId = ++playlistLoadSeqRef.current;
      clearPlaylistErrorSkipTimer();
      if (!fromErrorSkip) {
        playlistErrorSkipCountRef.current = 0;
      }

      // Trigger YouTube video switch synchronously inside the caller's stack (ENDED / tap)
      // so mobile browsers allow uninterrupted auto-next playback.
      const vid = target.videoId.startsWith('demo_') ? null : target.videoId;
      setActiveSong(target);
      setActivePlaylistId(playlist.id);
      setActivePlaylistIndex(idx);
      if (queueOverride) {
        setPlaylistShuffle(queueOverride.shuffle);
        setPlaylistOrder(queueOverride.order);
        setPlaylistQueuePos(queueOverride.pos);
      }
      player.loadVideo(vid, Boolean(vid && autoPlay), true);
      if (navigateToStudio) {
        goToRoute('studio');
      }

      const lang =
        target.language === 'ja' || detectLyricLanguage(target.rawLyrics, target.title) === 'ja'
          ? 'ja'
          : 'zh';
      await ensureDictReady(lang);
      if (playlistLoadSeqRef.current !== reqId) return;

      const adapter = getLanguageAdapter(lang);
      const updated: Song = {
        ...target,
        language: lang,
        lines: retokenizeLines(target.lines, (t) => adapter.tokenize(t)),
        lastOpenedAt: Date.now(),
      };
      await saveSong(updated);
      if (playlistLoadSeqRef.current !== reqId) return;

      setActiveSong((curr) => (curr?.id === updated.id ? updated : curr));
      await reloadAllData();
      if (playlistLoadSeqRef.current !== reqId) return;
      void ensureSongTranslated(updated);
      void fetchLyricsForSongIfMissing(updated);
    },
    [
      songs,
      ensureDictReady,
      player,
      reloadAllData,
      ensureSongTranslated,
      fetchLyricsForSongIfMissing,
      goToRoute,
      clearPlaylistErrorSkipTimer,
    ]
  );

  const activePlaylist = useMemo(
    () => (activePlaylistId ? playlists.find((p) => p.id === activePlaylistId) ?? null : null),
    [activePlaylistId, playlists]
  );

  const activePlaylistSongs = useMemo(() => {
    if (!activePlaylist) return [];
    return activePlaylist.songIds
      .map((id) => songs.find((s) => s.id === id))
      .filter((s): s is Song => Boolean(s));
  }, [activePlaylist, songs]);

  const effectivePlaylistOrder = useMemo(() => {
    const len = activePlaylistSongs.length;
    if (len === 0) return [];
    if (
      playlistOrder.length === len &&
      playlistOrder.every((idx) => idx >= 0 && idx < len)
    ) {
      return playlistOrder;
    }
    return buildPlaylistOrder(len, false);
  }, [activePlaylistSongs.length, playlistOrder]);

  const effectivePlaylistPos = useMemo(() => {
    if (effectivePlaylistOrder.length === 0) return 0;
    if (
      playlistQueuePos >= 0 &&
      playlistQueuePos < effectivePlaylistOrder.length &&
      effectivePlaylistOrder[playlistQueuePos] === activePlaylistIndex
    ) {
      return playlistQueuePos;
    }
    const found = effectivePlaylistOrder.indexOf(activePlaylistIndex);
    return found >= 0 ? found : 0;
  }, [effectivePlaylistOrder, playlistQueuePos, activePlaylistIndex]);

  const startPlaylistPlayback = useCallback(
    (playlist: Playlist, startIndex = 0, shuffle = false) => {
      const playlistSongs = playlist.songIds
        .map((id) => songs.find((s) => s.id === id))
        .filter((s): s is Song => Boolean(s));
      if (playlistSongs.length === 0) return;
      const order = buildPlaylistOrder(playlistSongs.length, shuffle);
      const pos = shuffle ? 0 : Math.min(playlistSongs.length - 1, Math.max(0, startIndex));
      const songIdx = order[pos] ?? 0;
      void openPlaylistSongAt(playlist, songIdx, true, true, false, {
        order,
        pos,
        shuffle,
      });
    },
    [songs, openPlaylistSongAt]
  );

  const handleTogglePlaylistShuffle = useCallback(() => {
    if (!activePlaylist || activePlaylistSongs.length === 0) {
      setPlaylistShuffle((v) => !v);
      return;
    }
    const nextShuffle = !playlistShuffle;
    const currentSongIdx =
      effectivePlaylistOrder[effectivePlaylistPos] ?? activePlaylistIndex;
    const nextOrder = buildPlaylistOrder(
      activePlaylistSongs.length,
      nextShuffle,
      nextShuffle ? currentSongIdx : undefined
    );
    const nextPos = nextShuffle ? 0 : Math.max(0, nextOrder.indexOf(currentSongIdx));
    setPlaylistShuffle(nextShuffle);
    setPlaylistOrder(nextOrder);
    setPlaylistQueuePos(nextPos);
  }, [
    activePlaylist,
    activePlaylistSongs.length,
    playlistShuffle,
    effectivePlaylistOrder,
    effectivePlaylistPos,
    activePlaylistIndex,
  ]);

  const advancePlaylistTrack = useCallback(
    (delta: 1 | -1, navigateToStudio = false, fromErrorSkip = false) => {
      if (!activePlaylist || effectivePlaylistOrder.length === 0) return false;
      const step = stepPlaylistOrder({
        order: effectivePlaylistOrder,
        currentPos: effectivePlaylistPos,
        delta,
        repeat: playlistRepeat,
        shuffle: playlistShuffle,
      });
      if (!step) return false;
      void openPlaylistSongAt(activePlaylist, step.songIndex, true, navigateToStudio, fromErrorSkip, {
        order: step.nextOrder,
        pos: step.nextPos,
        shuffle: playlistShuffle,
      });
      return true;
    },
    [
      activePlaylist,
      effectivePlaylistOrder,
      effectivePlaylistPos,
      playlistRepeat,
      playlistShuffle,
      openPlaylistSongAt,
    ]
  );

  const durationCheckedSongsRef = useRef<Set<string>>(new Set());

  const canPlaylistPrev =
    effectivePlaylistOrder.length > 0 && (playlistRepeat || effectivePlaylistPos > 0);
  const canPlaylistNext =
    effectivePlaylistOrder.length > 0 &&
    (playlistRepeat || effectivePlaylistPos < effectivePlaylistOrder.length - 1);

  onPlaylistEndedRef.current = () => {
    if (route === 'flashcard' || !activePlaylist || activePlaylistSongs.length === 0) return;
    advancePlaylistTrack(1, false, false);
  };

  onPlaylistErrorRef.current = () => {
    if (route === 'flashcard' || !activePlaylist || activePlaylistSongs.length <= 1) return;
    if (!canPlaylistNext) return;
    if (playlistErrorSkipCountRef.current >= activePlaylistSongs.length - 1) return;
    playlistErrorSkipCountRef.current += 1;
    clearPlaylistErrorSkipTimer();
    playlistErrorSkipTimerRef.current = window.setTimeout(() => {
      playlistErrorSkipTimerRef.current = null;
      advancePlaylistTrack(1, false, true);
    }, 1800);
  };

  const stepLibraryTrack = useCallback(
    (delta: 1 | -1) => {
      const playable = songs.filter((s) => !s.videoId.startsWith('demo_'));
      if (playable.length <= 1 || !activeSongRef.current) return;
      const curIdx = playable.findIndex((s) => s.id === activeSongRef.current?.id);
      const nextIdx =
        curIdx >= 0 ? (curIdx + delta + playable.length) % playable.length : 0;
      const nextSong = playable[nextIdx];
      if (!nextSong) return;

      setActiveSong(nextSong);
      player.loadVideo(nextSong.videoId, true, true);
      void (async () => {
        const lang =
          nextSong.language === 'ja' ||
          detectLyricLanguage(nextSong.rawLyrics, nextSong.title) === 'ja'
            ? 'ja'
            : 'zh';
        await ensureDictReady(lang);
        const adapter = getLanguageAdapter(lang);
        const updated: Song = {
          ...nextSong,
          language: lang,
          lines: retokenizeLines(nextSong.lines, (t) => adapter.tokenize(t)),
          lastOpenedAt: Date.now(),
        };
        await saveSong(updated);
        setActiveSong((curr) => (curr?.id === updated.id ? updated : curr));
        await reloadAllData();
        void ensureSongTranslated(updated);
        void fetchLyricsForSongIfMissing(updated);
      })();
    },
    [songs, player, ensureDictReady, reloadAllData, ensureSongTranslated, fetchLyricsForSongIfMissing]
  );

  const playableLibraryCount = useMemo(
    () => songs.filter((s) => !s.videoId.startsWith('demo_')).length,
    [songs]
  );
  const mediaCanPrev = activePlaylist ? canPlaylistPrev : playableLibraryCount > 1;
  const mediaCanNext = activePlaylist ? canPlaylistNext : playableLibraryCount > 1;

  useMediaSession({
    song: activeSong,
    videoId: player.videoId,
    isPlaying: player.isPlaying,
    currentTime: player.currentTime,
    duration: player.duration,
    playbackRate: player.playbackRate,
    isFavorite: Boolean(activeSong?.isFavorite),
    repeatEnabled: playlistRepeat,
    canPrev: mediaCanPrev,
    canNext: mediaCanNext,
    onPlay: player.play,
    onPause: player.pause,
    onSeekTo: player.seekTo,
    onPrev: activePlaylist
      ? canPlaylistPrev
        ? () => {
            advancePlaylistTrack(-1, false, false);
          }
        : undefined
      : playableLibraryCount > 1
        ? () => stepLibraryTrack(-1)
        : undefined,
    onNext: activePlaylist
      ? canPlaylistNext
        ? () => {
            advancePlaylistTrack(1, false, false);
          }
        : undefined
      : playableLibraryCount > 1
        ? () => stepLibraryTrack(1)
        : undefined,
    onToggleFavorite: activeSong ? () => void handleToggleFavorite(activeSong.id) : undefined,
    onToggleRepeat: () => setPlaylistRepeat((v) => !v),
  });

  // Auto-refine LRCLIB match once real YouTube video duration becomes known (fixes wrong MV/cut timestamps)
  useEffect(() => {
    if (route !== 'studio' || !activeSong) return;
    if (activeSong.videoId.startsWith('demo_') || activeSong.customLyrics) return;
    if (activeSong.syncOffset !== undefined) return;
    if (player.duration <= 15) return;
    if (durationCheckedSongsRef.current.has(activeSong.id)) return;

    const currentDur = activeSong.sourceDuration;
    const currentDiff = currentDur ? Math.abs(player.duration - currentDur) : 999;
    if (activeSong.syncLevel === 'enhanced' && currentDur !== undefined && currentDiff <= 3.5) {
      durationCheckedSongsRef.current.add(activeSong.id);
      return;
    }

    durationCheckedSongsRef.current.add(activeSong.id);
    const targetSongId = activeSong.id;
    const ytDur = player.duration;
    let cancelled = false;

    void findBestLyrics(activeSong.title, activeSong.artist, ytDur, activeSong.videoId).then(
      async ({ bestMatch }) => {
        if (cancelled || !bestMatch?.syncedLyrics) return;
        const matchDiff = bestMatch.duration ? Math.abs(bestMatch.duration - ytDur) : 999;
        const isUpgradingToWordSync =
          activeSong.syncLevel !== 'enhanced' &&
          Boolean(bestMatch.wordSynced) &&
          (bestMatch.duration === undefined || matchDiff <= 4);
        const shouldUpgrade =
          activeSong.syncLevel === 'unsynced' ||
          isUpgradingToWordSync ||
          (matchDiff <= 4 && (currentDur === undefined || matchDiff + 1.5 < currentDiff));

      if (!shouldUpgrade) {
        if (currentDur === undefined) {
          const stamped: Song = { ...activeSong, sourceDuration: bestMatch.duration ?? ytDur };
          await saveSong(stamped);
          setActiveSong((curr) => (curr?.id === targetSongId ? stamped : curr));
        }
        return;
      }

      if (bestMatch.syncedLyrics === activeSong.rawLyrics) {
        const stamped: Song = { ...activeSong, sourceDuration: bestMatch.duration ?? ytDur };
        await saveSong(stamped);
        setActiveSong((curr) => (curr?.id === targetSongId ? stamped : curr));
        return;
      }

      const refinedLang =
        activeSong.language === 'ja' ||
        detectLyricLanguage(bestMatch.syncedLyrics, activeSong.title) === 'ja'
          ? 'ja'
          : 'zh';
      await ensureDictReady(refinedLang);
      if (cancelled) return;

      const parsed = parseLyrics(bestMatch.syncedLyrics, (t) =>
        getLanguageAdapter(refinedLang).tokenize(t)
      );
      if (parsed.syncLevel === 'unsynced' || parsed.lines.length === 0) return;

      const existingTransMap = new Map<string, string>();
      for (const l of activeSong.lines) {
        if (l.translation) existingTransMap.set(l.rawText, l.translation);
      }
      const mergedLines = parsed.lines.map((l) => ({
        ...l,
        translation: existingTransMap.get(l.rawText),
      }));

      const refined: Song = {
        ...activeSong,
        language: refinedLang,
        syncLevel: parsed.syncLevel,
        sourceDuration: bestMatch.duration ?? ytDur,
        rawLyrics: bestMatch.syncedLyrics,
        lines: mergedLines,
      };
      await saveSong(refined);
      setActiveSong((curr) => (curr?.id === targetSongId ? refined : curr));
      await reloadAllData();
      void ensureSongTranslated(refined);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [route, activeSong, player.duration, ensureDictReady, reloadAllData, ensureSongTranslated]);

  const handleStartReviewAll = useCallback(async () => {
    const due = getDueCards(cards);
    const langsNeeded = new Set<'zh' | 'ja'>(
      due.map((c) => c.language ?? songs.find((s) => s.id === c.songId)?.language ?? 'zh')
    );
    if (langsNeeded.size === 0) langsNeeded.add('zh');
    await Promise.all(Array.from(langsNeeded).map((l) => ensureDictReady(l)));
    setActiveDeckId(null);
    setPracticeAllMode(false);
    setReviewSessionId((n) => n + 1);
    const firstVideo = due[0]?.videoId;
    player.loadVideo(firstVideo && !firstVideo.startsWith('demo_') ? firstVideo : null);
    goToRoute('flashcard');
  }, [cards, songs, ensureDictReady, player, goToRoute]);

  const handledPushActionRef = useRef(false);
  useEffect(() => {
    if (handledPushActionRef.current || cards.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'review') {
      handledPushActionRef.current = true;
      params.delete('action');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
      void handleStartReviewAll();
    }
  }, [cards.length, handleStartReviewAll]);

  const handleToggleDeckFavorite = async (deckId: string) => {
    const updated = await toggleDeckFavorite(deckId);
    if (!updated) return;
    await reloadAllData();
    scheduleCloudSync();
  };

  const handleStartReviewDeck = async (deckId: string, practiceAll = false) => {
    void touchDeckReviewed(deckId).then(async (updated) => {
      if (!updated) return;
      await reloadAllData();
      scheduleCloudSync();
    });
    setActiveDeckId(deckId);
    setPracticeAllMode(practiceAll);
    setReviewSessionId((n) => n + 1);
    const latestCards = await listAllCards();
    const deckCards = latestCards.filter((c) => c.deckId === deckId);
    const q = practiceAll ? deckCards : getDueCards(deckCards);
    const langsNeeded = new Set<'zh' | 'ja'>(
      q.map((c) => c.language ?? songs.find((s) => s.id === c.songId)?.language ?? 'zh')
    );
    if (langsNeeded.size === 0) langsNeeded.add('zh');
    await Promise.all(Array.from(langsNeeded).map((l) => ensureDictReady(l)));
    const firstVideo = q[0]?.videoId;
    player.loadVideo(firstVideo && !firstVideo.startsWith('demo_') ? firstVideo : null);
    goToRoute('flashcard');
  };

  // Live real-clock wake-up exactly when the soonest Learn/Review card becomes due
  useEffect(() => {
    const nextDue = getNextDueTimestamp(cards, clockNow);
    if (nextDue === null) return;
    const delayMs = Math.min(Math.max(1000, nextDue - clockNow + 50), 60_000);
    const timer = window.setTimeout(() => {
      setClockNow(Date.now());
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [cards, clockNow]);

  const dueCountTotal = useMemo(() => getDueCards(cards, clockNow).length, [cards, clockNow]);

  const activeDeck = useMemo(
    () => (activeDeckId ? decks.find((d) => d.id === activeDeckId) ?? null : null),
    [activeDeckId, decks]
  );

  const reviewQueue = useMemo(() => {
    if (route !== 'flashcard') return [];
    const scoped = activeDeckId ? cards.filter((c) => c.deckId === activeDeckId) : cards;
    return practiceAllMode ? scoped : getDueCards(scoped, clockNow);
  }, [route, activeDeckId, cards, practiceAllMode, clockNow]);

  const waitingLearnCards = useMemo(() => {
    if (route !== 'flashcard' || practiceAllMode) return [];
    const scoped = activeDeckId ? cards.filter((c) => c.deckId === activeDeckId) : cards;
    return scoped
      .filter((c) => getCardPhase(c) === 'learn' && c.dueAt > clockNow)
      .sort((a, b) => a.dueAt - b.dueAt);
  }, [route, activeDeckId, cards, practiceAllMode, clockNow]);

  const showMiniPlayer = Boolean(player.videoId);

  // Auto-tuck compact MiniPlayer on Flashcard Review once a clip finishes playing
  useEffect(() => {
    if (route !== 'flashcard') {
      setFlashcardPlayerExpanded(false);
      wasPlayingRef.current = player.isPlaying;
      return;
    }
    if (wasPlayingRef.current && !player.isPlaying) {
      setFlashcardPlayerExpanded(false);
    }
    wasPlayingRef.current = player.isPlaying;
  }, [route, player.isPlaying]);

  // Measure active desktop nav tab for smooth gliding pill indicator
  const measureDesktopIndicator = useCallback(() => {
    const navEl = desktopNavRef.current;
    const btnEl = desktopTabRefs.current[route];
    if (!navEl || !btnEl || route === 'flashcard') {
      setTabIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    if (btnEl.offsetWidth === 0) return;
    setTabIndicator({
      left: btnEl.offsetLeft,
      width: btnEl.offsetWidth,
      visible: true,
    });
  }, [route]);

  useLayoutEffect(() => {
    measureDesktopIndicator();
    const raf = window.requestAnimationFrame(measureDesktopIndicator);
    return () => window.cancelAnimationFrame(raf);
  }, [measureDesktopIndicator, playlists.length, decks.length, activeSong]);

  useEffect(() => {
    const navEl = desktopNavRef.current;
    if (!navEl) return;
    const ro = new ResizeObserver(() => measureDesktopIndicator());
    ro.observe(navEl);
    window.addEventListener('resize', measureDesktopIndicator);
    void document.fonts?.ready.then(() => measureDesktopIndicator());
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureDesktopIndicator);
    };
  }, [measureDesktopIndicator]);

  const mobileActiveIdx =
    route === 'home' ? 0 : route === 'playlists' ? 1 : route === 'decks' ? 2 : route === 'flashcard' ? 3 : -1;
  const playHomeEntryIntro = entryIntroAllowed && splashState !== 'visible';
  const showFullScreenEntrySweep = playHomeEntryIntro && !entrySweepDone && route === 'home';

  return (
    <div
      className={
        route === 'flashcard'
          ? 'flex h-[100dvh] flex-col overflow-hidden bg-[#08080A] text-[#F8F8FA]'
          : 'min-h-screen bg-[#08080A] text-[#F8F8FA]'
      }
    >
      {/* Full-screen one-shot top-to-down halftone intro sweep */}
      <FullScreenEntrySweep
        active={showFullScreenEntrySweep}
        onComplete={() => setEntrySweepDone(true)}
      />

      {/* One-time Animated Brand Logo Intro Splash */}
      {splashState !== 'done' && (
        <div
          onClick={() => setSplashState('done')}
          className={`fixed inset-0 z-50 flex items-center justify-center bg-[#08080A] ${
            splashState === 'exiting' ? 'pointer-events-none animate-splash-exit' : 'opacity-100'
          }`}
        >
          <BrandLogo className="h-24 w-24 sm:h-28 sm:w-28" animated />
        </div>
      )}

      {/* Top Sleek Obsidian Bar (hidden during immersive full-screen Song Studio) */}
      {route !== 'studio' && (
      <header
        data-tauri-drag-region={isTauriRuntime() ? true : undefined}
        className={`sticky top-0 z-40 border-b border-white/[0.06] bg-[#08080A]/90 pt-[env(safe-area-inset-top)] backdrop-blur-md ${
          playHomeEntryIntro && route === 'home' ? 'animate-parallax-header' : ''
        }`}
      >
        <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-3 px-4">
          <button
            type="button"
            onClick={handleNavigateHome}
            aria-label="Home"
            className="group flex h-9 items-center text-left"
          >
            <BrandLogo
              className="h-8 w-8 transition-transform duration-300 group-hover:scale-105"
              animated={splashState !== 'done'}
            />
          </button>

          {/* Desktop Minimalist Pill Tabs with Gliding Indicator */}
          <nav
            ref={desktopNavRef}
            className="relative hidden items-center gap-1 rounded-full border border-white/[0.06] bg-[#141417] p-1 sm:flex"
          >
            {/* Gliding Active Pill Backdrop + Glowing LED Dot */}
            <span
              aria-hidden="true"
              style={{
                width: `${tabIndicator.width}px`,
                transform: `translate3d(${tabIndicator.left}px, 0, 0)`,
                opacity: tabIndicator.visible ? 1 : 0,
              }}
              className="nav-indicator-glide pointer-events-none absolute bottom-1 left-0 top-1 rounded-full border border-white/[0.12] bg-[#2B2B31]"
            >
              <span className="absolute -bottom-[1px] left-1/2 h-[2px] w-5 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#22D3EE] via-[#34D399] to-[#818CF8] shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
            </span>

            {(
              [
                { id: 'home', label: 'Home', icon: Home, onClick: handleNavigateHome, disabled: false },
                {
                  id: 'studio',
                  label: 'Studio',
                  icon: Music2,
                  onClick: () => activeSong && goToRoute('studio'),
                  disabled: !activeSong,
                  title: activeSong ? `Buka Studio: ${activeSong.title}` : 'Pilih lagu dulu dari Home',
                },
                {
                  id: 'playlists',
                  label: `Musik${songs.length > 0 ? ` · ${songs.length}` : ''}`,
                  icon: Disc3,
                  onClick: handleNavigatePlaylists,
                  disabled: false,
                },
                {
                  id: 'decks',
                  label: `Decks${decks.length > 0 ? ` · ${decks.length}` : ''}`,
                  icon: Layers,
                  onClick: handleNavigateDecks,
                  disabled: false,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = route === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    desktopTabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  disabled={tab.disabled}
                  title={'title' in tab ? tab.title : undefined}
                  onClick={tab.onClick}
                  className={`oled-pill relative z-10 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
                    isActive ? 'text-[#F8F8FA]' : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right HUD: Dictionary Status, Account & Streak Pill, Due Pill, Settings */}
          <div className="flex items-center gap-2">
            {dictStatus && (
              <span className="hidden items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#141417] px-3 py-1 text-[11px] text-[#22D3EE] lg:inline-flex">
                <Loader2 className="h-3 w-3 animate-spin" />
                {dictStatus}
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                void refreshLocalGuestCount();
                setShowAccountModal(true);
              }}
              title={
                cloudUser
                  ? `Akun Cloud: ${cloudUser.email} · Easy hari ini ${streakSummary.todayEasyCount}/${STREAK_DAILY_TARGET}`
                  : `Mode Lokal: ${activeAccount.name} · Klik untuk Masuk/Daftar Akun Cloud`
              }
              className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#141417] py-1 pl-1.5 pr-2.5 text-xs font-medium text-[#F8F8FA] hover:border-white/[0.16] hover:bg-[#2B2B31]"
            >
              <span className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                <span
                  style={{ borderColor: activeAccount.accentColor || '#22D3EE' }}
                  className="flex h-6 w-6 items-center justify-center rounded-full border bg-[#1D1D22] text-xs"
                >
                  {activeAccount.avatar}
                </span>
                {cloudUser && (
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#141417] ${
                      syncStatus === 'syncing'
                        ? 'bg-[#22D3EE]'
                        : syncStatus === 'error'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#34D399]'
                    }`}
                  />
                )}
              </span>
              <span className="hidden max-w-[84px] truncate md:inline">{activeAccount.name}</span>
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-dotmatrix text-[10px] font-bold ${
                  streakSummary.todayCompleted
                    ? 'bg-[#34D399]/15 text-[#34D399]'
                    : streakSummary.currentStreak > 0
                      ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                      : 'bg-[#1D1D22] text-[#9A9AA6]'
                }`}
              >
                <Flame className="h-3 w-3" />
                <span>
                  {streakSummary.currentStreak > 0
                    ? streakSummary.currentStreak
                    : `${streakSummary.todayEasyCount}/${STREAK_DAILY_TARGET}`}
                </span>
              </span>
            </button>

            <button
              type="button"
              disabled={dueCountTotal === 0}
              onClick={() => void handleStartReviewAll()}
              title="Mulai Review Kartu Jatuh Tempo"
              className={`oled-pill hidden items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium sm:inline-flex disabled:opacity-40 ${
                route === 'flashcard'
                  ? 'border-[#22D3EE]/50 bg-[#2B2B31] text-[#F8F8FA]'
                  : dueCountTotal > 0
                    ? 'border-white/[0.08] bg-[#141417] text-[#F8F8FA] hover:bg-[#2B2B31]'
                    : 'border-white/[0.06] bg-[#141417] text-[#5A5A66]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  dueCountTotal > 0 ? 'bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]' : 'bg-[#34D399]'
                }`}
              />
              <DotMatrixCounter
                value={dueCountTotal}
                chromatic={dueCountTotal > 0}
                animated={false}
                className="text-xs font-bold"
              />
              <span className="text-[#9A9AA6]">due</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Pengaturan & Backup"
              className="oled-pill inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141417] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              <Settings className="h-4 w-4" />
            </button>

            {isTauriRuntime() && (
              <div className="ml-1 hidden items-center rounded-xl border border-white/[0.08] bg-[#141417] p-0.5 sm:inline-flex">
                <button
                  type="button"
                  onClick={() => void minimizeNativeWindow()}
                  aria-label="Minimize"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleMaximizeNativeWindow()}
                  aria-label="Maximize"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void closeNativeWindow()}
                  aria-label="Close"
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#9A9AA6] hover:bg-[#FF455E] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Main Content + Persistent MiniPlayer Container */}
      <div
        className={
          route === 'flashcard'
            ? 'mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden px-4 pt-3 sm:pt-4'
            : route === 'studio'
              ? 'flex flex-col'
              : 'mx-auto flex max-w-6xl flex-col px-4 pt-5 sm:pt-7'
        }
      >
        {dictStatus && route !== 'studio' && (
          <div className="mb-3 flex shrink-0 items-center gap-2 rounded-2xl border border-[#22D3EE]/25 bg-[#141417] px-3.5 py-2 text-xs text-[#22D3EE] sm:hidden">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span>{dictStatus}</span>
          </div>
        )}

        {ytSyncProgress && route !== 'studio' && (
          <div className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-[#FF455E]/35 bg-[#141417] px-4 py-2.5 text-xs text-[#F8F8FA]">
            <div className="flex min-w-0 items-center gap-2.5">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#FF455E]" />
              <div className="min-w-0 truncate">
                <span className="font-semibold">Sinkron YouTube Music: </span>
                <span className="text-[#9A9AA6]">
                  {ytSyncProgress.playlistTotal > 0
                    ? `(${ytSyncProgress.playlistIndex}/${ytSyncProgress.playlistTotal}) ${ytSyncProgress.currentPlaylistTitle ?? ''}`
                    : ytSyncProgress.currentPlaylistTitle || 'Memuat...'}
                </span>
              </div>
            </div>
            {ytSyncProgress.totalTracksFound > 0 && (
              <span className="shrink-0 rounded-full bg-[#22D3EE]/15 px-2.5 py-0.5 font-dotmatrix text-[10px] font-bold text-[#22D3EE]">
                {ytSyncProgress.totalTracksFound} LAGU
              </span>
            )}
          </div>
        )}

        {!ytSyncProgress && ytSyncBanner && route !== 'studio' && (
          <div
            className={`mb-3 flex shrink-0 items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs ${
              ytSyncBanner.kind === 'success'
                ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#D1FAE5]'
                : 'border-[#FF455E]/35 bg-[#FF455E]/10 text-[#FFE4E6]'
            }`}
          >
            <span>{ytSyncBanner.text}</span>
            <button
              type="button"
              onClick={() => setYtSyncBanner(null)}
              aria-label="Tutup pemberitahuan"
              className="shrink-0 cursor-pointer rounded-full p-1 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Persistent non-contents MiniPlayer wrapper so Android Chrome never blacks out the iframe across routes or Song/Video toggles */}
        <div
          className={
            showMiniPlayer ? 'order-3 h-0 overflow-visible lg:h-auto' : 'hidden'
          }
        >
          <MiniPlayer
            containerRef={player.containerRef}
            videoId={player.videoId}
            errorMsg={player.errorMsg}
            isReady={player.isReady}
            isPlaying={player.isPlaying}
            isDemoVideo={Boolean(activeSong?.videoId.startsWith('demo_') && route === 'studio')}
            mode={route === 'flashcard' ? 'flashcard' : route === 'studio' ? 'studio' : 'background'}
            studioMediaMode={studioMediaMode}
            studioAnchorRect={studioAnchorRect}
            songTitle={activeSong?.title}
            songArtist={activeSong?.artist}
            songThumbnailUrl={activeSong?.thumbnailUrl}
            expanded={flashcardPlayerExpanded}
            onMinimize={() => setFlashcardPlayerExpanded(false)}
            onTogglePlay={player.togglePlay}
            onNextTrack={
              canPlaylistNext && activePlaylist
                ? () => {
                    advancePlaylistTrack(1, false, false);
                  }
                : undefined
            }
            onOpenStudio={() => activeSong && goToRoute('studio')}
            onClosePlayer={handleStopBackgroundPlayer}
            onRetry={player.retry}
          />
        </div>

        <main
          className={
            route === 'studio'
              ? 'order-2'
              : route === 'flashcard'
                ? 'order-1 flex min-h-0 flex-1 flex-col overflow-hidden'
                : 'order-1'
          }
        >
          <div
            key={route}
            className={route === 'flashcard' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : ''}
          >
          {route === 'home' && (
            <HomePage
              songs={songs}
              decks={decks}
              cards={cards}
              playlists={playlists}
              streakLogs={streakLogs}
              activeAccountName={activeAccount.name}
              activeSongId={activeSong?.id ?? null}
              isPlaying={player.isPlaying}
              nowMs={clockNow}
              playEntryIntro={entryIntroAllowed}
              introTriggered={playHomeEntryIntro}
              onOpenYouTubeLink={handleOpenYouTubeLink}
              onImportYouTubePlaylist={handleImportYouTubePlaylist}
              onOpenSong={(s, initialMode) => {
                setActivePlaylistId(null);
                void handleOpenSong(s, initialMode);
              }}
              onPlayPlaylist={(pl, idx = 0, shuffle = false) =>
                startPlaylistPlayback(pl, idx, shuffle)
              }
              onOpenAccount={() => {
                void refreshLocalGuestCount();
                setShowAccountModal(true);
              }}
              isCloudSignedIn={Boolean(cloudUser)}
              ytSyncing={Boolean(ytSyncProgress)}
              onSyncYouTubeLibrary={() => void handleQuickSyncYouTube()}
              onToggleFavorite={handleToggleFavorite}
              onSaveToPlaylist={(s) => setPlaylistTargetSong(s)}
              onDeleteSong={async (id) => {
                await deleteSongAndRelated(id);
                if (activeSong?.id === id) setActiveSong(null);
                await reloadAllData();
                scheduleCloudSync();
              }}
              onStartReviewAll={() => void handleStartReviewAll()}
              onStartReviewDeck={(id) => void handleStartReviewDeck(id, false)}
            />
          )}

          {route === 'playlists' && (
            <PlaylistsPage
              playlists={playlists}
              songs={songs}
              initialSelectedId={importedPlaylistFocusId}
              onPlayPlaylist={(pl, idx = 0, shuffle = false) =>
                startPlaylistPlayback(pl, idx, shuffle)
              }
              onOpenSong={(s) => {
                setActivePlaylistId(null);
                void handleOpenSong(s);
              }}
              onToggleFavorite={handleToggleFavorite}
              onSaveToPlaylist={(s) => setPlaylistTargetSong(s)}
              onDeleteSong={async (id) => {
                await deleteSongAndRelated(id);
                if (activeSong?.id === id) setActiveSong(null);
                await reloadAllData();
                scheduleCloudSync();
              }}
              onDeduplicateSongs={async () => {
                const res = await deduplicateSongs();
                if (res.removedSongs > 0) {
                  if (activeSong && res.winnerByLoserId[activeSong.id]) {
                    const winnerId = res.winnerByLoserId[activeSong.id];
                    const nextSongs = await listRecentSongs(500);
                    const winnerSong = nextSongs.find((s) => s.id === winnerId) ?? null;
                    setActiveSong(winnerSong);
                  }
                  await reloadAllData();
                  scheduleCloudSync();
                }
                return res;
              }}
              onChanged={async () => {
                await reloadAllData();
                scheduleCloudSync();
              }}
              ytSyncing={Boolean(ytSyncProgress)}
              onSyncYouTubeLibrary={() => void handleQuickSyncYouTube()}
            />
          )}

          {route === 'decks' && (
            <DecksPage
              decks={decks}
              cards={cards}
              songs={songs}
              nowMs={clockNow}
              onStartReviewDeck={(id) => void handleStartReviewDeck(id, false)}
              onStartPracticeDeck={(id) => void handleStartReviewDeck(id, true)}
              onToggleFavoriteDeck={handleToggleDeckFavorite}
              onDeleteDeck={async (id) => {
                await deleteDeckAndCards(id);
                await reloadAllData();
                scheduleCloudSync();
              }}
              onMergedDecks={async () => {
                await reloadAllData();
                scheduleCloudSync();
              }}
            />
          )}

          {route === 'studio' && activeSong && (
            <SongStudioPage
              song={activeSong}
              decks={decks}
              existingCards={cards}
              settings={settings}
              isPlaying={player.isPlaying}
              currentTime={player.currentTime}
              duration={player.duration}
              playbackRate={player.playbackRate}
              volume={player.volume}
              mediaMode={studioMediaMode}
              onChangeMediaMode={setStudioMediaMode}
              onVideoAnchorChange={setStudioAnchorRect}
              onUpdateSettings={handleUpdateSettings}
              onSongUpdated={(updated) => {
                setActiveSong(updated);
                void reloadAllData();
                scheduleCloudSync();
              }}
              onDeckCreated={async (deckId) => {
                await reloadAllData();
                scheduleCloudSync();
                await handleStartReviewDeck(deckId, false);
              }}
              onCardSaved={async () => {
                await reloadAllData();
                scheduleCloudSync();
              }}
              onToggleFavorite={handleToggleFavorite}
              onSaveToPlaylist={(s) => setPlaylistTargetSong(s)}
              isInAnyPlaylist={playlists.some((pl) => pl.songIds.includes(activeSong.id))}
              playlistQueue={
                activePlaylist && activePlaylistSongs.length > 0
                  ? {
                      name: activePlaylist.name,
                      index: effectivePlaylistPos,
                      total: activePlaylistSongs.length,
                      repeat: playlistRepeat,
                      shuffle: playlistShuffle,
                      onToggleRepeat: () => setPlaylistRepeat((v) => !v),
                      onToggleShuffle: handleTogglePlaylistShuffle,
                      onPrev: () => {
                        advancePlaylistTrack(-1, true, false);
                      },
                      onNext: () => {
                        advancePlaylistTrack(1, true, false);
                      },
                    }
                  : null
              }
              onBack={handleNavigateHome}
              onTogglePlay={player.togglePlay}
              onPause={player.pause}
              onSeekTo={player.seekTo}
              onSetPlaybackRate={player.setPlaybackRate}
              onSetVolume={(v) => {
                player.setVolume(v);
                void handleUpdateSettings({ volume: v });
              }}
              onSetClipLoop={player.setClipLoop}
              audioGraph={audioGraph}
              fetchingLyrics={fetchingLyricsSongId === activeSong.id}
            />
          )}

          {route === 'flashcard' && (
            <FlashcardPage
              key={reviewSessionId}
              deck={activeDeck}
              queue={reviewQueue}
              waitingQueue={waitingLearnCards}
              songs={songs}
              isPlaying={player.isPlaying}
              currentTime={player.currentTime}
              activeVideoId={player.videoId}
              volume={player.volume}
              onPreloadVideo={player.loadVideo}
              onSetVolume={(v) => {
                player.setVolume(v);
                void handleUpdateSettings({ volume: v });
              }}
              onPlayClip={(s, e, vid) => {
                setFlashcardPlayerExpanded(false);
                player.playClip(s, e, false, vid);
              }}
              onPauseVideo={() => {
                setFlashcardPlayerExpanded(false);
                player.pause();
              }}
              onCardReviewed={async () => {
                await reloadAllData();
                scheduleCloudSync();
              }}
              todayEasyCount={streakSummary.todayEasyCount}
              onRecordEasyWord={handleRecordEasyWord}
              onBack={handleNavigateDecks}
              onGoHome={handleNavigateHome}
            />
          )}
          </div>
        </main>
      </div>

      {/* Mobile Floating Dark Capsule Dock with Gliding Pill (hidden during immersive full-screen Studio) */}
      {route !== 'studio' && (
      <nav
        className={`fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 rounded-full border border-white/10 bg-[#141417]/95 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.72)] backdrop-blur-md sm:hidden ${
          playHomeEntryIntro && route === 'home' ? 'animate-parallax-lower' : ''
        }`}
      >
        <div className="relative grid grid-cols-4">
          {/* Gliding Active Capsule */}
          <span
            aria-hidden="true"
            style={{
              transform: `translate3d(${Math.max(0, mobileActiveIdx) * 100}%, 0, 0)`,
              opacity: mobileActiveIdx >= 0 ? 1 : 0,
            }}
            className="nav-indicator-glide pointer-events-none absolute inset-y-0 left-0 w-1/4 rounded-full border border-white/[0.08] bg-[#2B2B31]"
          >
            <span
              className={`absolute bottom-0.5 left-1/2 h-1 w-5 -translate-x-1/2 rounded-full ${
                route === 'flashcard'
                  ? 'bg-gradient-to-r from-[#22D3EE] via-[#34D399] to-[#A78BFA]'
                  : 'bg-gradient-to-r from-[#3B82F6] via-[#2DD4BF] to-[#818CF8]'
              }`}
            />
          </span>

          <button
            type="button"
            onClick={handleNavigateHome}
            className={`oled-pill relative z-10 flex flex-col items-center gap-0.5 rounded-full py-2 text-[10px] font-medium transition-colors duration-200 ${
              route === 'home' ? 'text-[#F8F8FA]' : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={handleNavigatePlaylists}
            className={`oled-pill relative z-10 flex flex-col items-center gap-0.5 rounded-full py-2 text-[10px] font-medium transition-colors duration-200 ${
              route === 'playlists' ? 'text-[#F8F8FA]' : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <Disc3 className="h-4 w-4" />
            <span>Musik</span>
          </button>

          <button
            type="button"
            onClick={handleNavigateDecks}
            className={`oled-pill relative z-10 flex flex-col items-center gap-0.5 rounded-full py-2 text-[10px] font-medium transition-colors duration-200 ${
              route === 'decks' ? 'text-[#F8F8FA]' : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>Decks</span>
          </button>

          <button
            type="button"
            disabled={dueCountTotal === 0}
            onClick={() => void handleStartReviewAll()}
            className={`oled-pill relative z-10 flex flex-col items-center gap-0.5 rounded-full py-2 text-[10px] font-medium transition-colors duration-200 disabled:opacity-35 ${
              route === 'flashcard' ? 'text-[#F8F8FA]' : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <Sparkles className={`h-4 w-4 ${dueCountTotal > 0 ? 'text-[#22D3EE]' : ''}`} />
            <span>{dueCountTotal > 0 ? `Review (${dueCountTotal})` : 'Review'}</span>
          </button>
        </div>
      </nav>
      )}

      {playlistTargetSong && (
        <SaveToPlaylistModal
          song={playlistTargetSong}
          playlists={playlists}
          onChanged={async () => {
            await reloadAllData();
            scheduleCloudSync();
          }}
          onClose={() => setPlaylistTargetSong(null)}
        />
      )}

      {showAccountModal && (
        <AccountModal
          isNeonConfigured={isNeonConfigured}
          cloudUser={cloudUser}
          syncStatus={syncStatus}
          lastSyncedAt={lastSyncedAt}
          syncError={syncError}
          localGuestItemCount={localGuestItemCount}
          accounts={accounts}
          activeAccount={activeAccount}
          streakLogs={streakLogs}
          songsCount={songs.length}
          decksCount={decks.length}
          cardsCount={cards.length}
          onCloudAuthenticated={handleCloudAuthenticated}
          onCloudSignOut={handleCloudSignOut}
          onManualSync={() => runCloudSync()}
          onMigrateLocalToCloud={handleMigrateLocalToCloud}
          onAccountChanged={handleAccountChanged}
          onClose={() => setShowAccountModal(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          dictReady={dictReady}
          jaDictReady={jaDictReady}
          cloudUser={cloudUser}
          onOpenAccount={() => {
            setShowSettings(false);
            void refreshLocalGuestCount();
            setShowAccountModal(true);
          }}
          onUpdateSettings={handleUpdateSettings}
          onDataImported={async () => {
            await reloadAllData();
            scheduleCloudSync();
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

export default App;
