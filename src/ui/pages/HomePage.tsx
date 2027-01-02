import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Layers,
  Loader2,
  Music2,
  Play,
  Search,
  Sparkles,
  Star,
  Video,
  X,
  Youtube,
} from 'lucide-react';
import { parseYouTubeInput } from '../../core/player/youtube';
import { getAnkiPhaseStats } from '../../core/srs/fsrsEngine';
import type { DailyStreakLog, Deck, Flashcard, Playlist, Song } from '../../core/types';
import { DotMatrixCounter } from '../components/DotMatrixPrimitives';
import { StreakCalendarCard } from '../components/StreakCalendarCard';

type HomeFilterChip = 'all' | 'zh' | 'ja' | 'favorites' | 'synced';

interface HomePageProps {
  songs: Song[];
  decks: Deck[];
  cards: Flashcard[];
  playlists: Playlist[];
  streakLogs: DailyStreakLog[];
  activeAccountName: string;
  activeSongId?: string | null;
  isPlaying?: boolean;
  nowMs?: number;
  playEntryIntro?: boolean;
  introTriggered?: boolean;
  onOpenYouTubeLink: (url: string) => Promise<void>;
  onImportYouTubePlaylist: (url: string, onProgress?: (status: string) => void) => Promise<void>;
  onOpenSong: (song: Song, initialMode?: 'song' | 'video') => void;
  onPlayPlaylist: (playlist: Playlist, startIndex?: number, shuffle?: boolean) => void;
  onOpenAccount: () => void;
  isCloudSignedIn?: boolean;
  onSyncYouTubeLibrary?: () => void;
  ytSyncing?: boolean;
  onToggleFavorite: (songId: string) => Promise<void>;
  onSaveToPlaylist: (song: Song) => void;
  onDeleteSong: (songId: string) => Promise<void>;
  onStartReviewAll: () => void;
  onStartReviewDeck: (deckId: string) => void;
}

const FILTER_CHIPS: Array<{ id: HomeFilterChip; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'zh', label: 'Mandarin' },
  { id: 'ja', label: 'Jepang' },
  { id: 'favorites', label: 'Favorit' },
  { id: 'synced', label: 'Punya Lirik' },
];

function getTrackThumb(song: Song, widescreen = false): string | null {
  if (song.videoId.startsWith('demo_')) return null;
  if (widescreen) {
    return `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`;
  }
  return song.thumbnailUrl || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`;
}

function ShelfHeader({
  eyebrow,
  title,
  action,
  onScrollLeft,
  onScrollRight,
}: {
  eyebrow?: string;
  title: string;
  action?: React.ReactNode;
  onScrollLeft?: () => void;
  onScrollRight?: () => void;
}) {
  return (
    <div className="mb-3.5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <div className="truncate text-[11px] font-medium uppercase tracking-[0.08em] text-[#9A9AA6]">
            {eyebrow}
          </div>
        )}
        <h2 className="truncate text-xl font-bold tracking-tight text-[#F8F8FA] sm:text-2xl">
          {title}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {action}
        {onScrollLeft && onScrollRight && (
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={onScrollLeft}
              aria-label={`Geser ${title} ke kiri`}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-[#141417] text-[#E4E4EA] transition hover:bg-[#2B2B31]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onScrollRight}
              aria-label={`Geser ${title} ke kanan`}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-[#141417] text-[#E4E4EA] transition hover:bg-[#2B2B31]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export const HomePage: React.FC<HomePageProps> = ({
  songs,
  decks,
  cards,
  playlists,
  streakLogs,
  activeAccountName,
  activeSongId,
  isPlaying = false,
  nowMs,
  onOpenYouTubeLink,
  onImportYouTubePlaylist,
  onOpenSong,
  onPlayPlaylist,
  onOpenAccount,
  isCloudSignedIn = false,
  onSyncYouTubeLibrary,
  ytSyncing = false,
  onToggleFavorite,
  onStartReviewAll,
  onStartReviewDeck,
}) => {
  const [activeChip, setActiveChip] = useState<HomeFilterChip>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const listenAgainRef = useRef<HTMLDivElement | null>(null);
  const quickPicksRef = useRef<HTMLDivElement | null>(null);
  const musicVideosRef = useRef<HTMLDivElement | null>(null);
  const playlistsRef = useRef<HTMLDivElement | null>(null);

  const scrollShelf = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  const effectiveNowMs = nowMs ?? Date.now();
  const phaseStats = useMemo(() => getAnkiPhaseStats(cards, effectiveNowMs), [cards, effectiveNowMs]);
  const dueCount = phaseStats.due.total;
  const waitingLearnCount = Math.max(0, phaseStats.all.learn - phaseStats.due.learn);

  const songsById = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of songs) map.set(s.id, s);
    return map;
  }, [songs]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      if (activeChip === 'zh' && s.language !== 'zh') return false;
      if (activeChip === 'ja' && s.language !== 'ja') return false;
      if (activeChip === 'favorites' && !s.isFavorite) return false;
      if (activeChip === 'synced' && !(s.syncLevel !== 'unsynced' && s.lines.length > 0)) {
        return false;
      }
      if (q) {
        const hay = `${s.title} ${s.artist}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [songs, activeChip, searchQuery]);

  // 1. "Dengarkan lagi" — sorted strictly by most recently listened
  const listenAgainSongs = useMemo(() => {
    return [...filteredSongs]
      .sort((a, b) => (b.lastOpenedAt || b.createdAt || 0) - (a.lastOpenedAt || a.createdAt || 0))
      .slice(0, 18);
  }, [filteredSongs]);

  // 2. "Pilihan cepat" — YT Music 4-row horizontal columns (favorites + synced + library variety)
  const quickPickColumns = useMemo(() => {
    const prioritized = [...filteredSongs].sort((a, b) => {
      const scoreA =
        (a.isFavorite ? 30 : 0) +
        (a.syncLevel === 'enhanced' ? 20 : a.syncLevel === 'line' ? 12 : 0) +
        (a.lastOpenedAt ? 5 : 0);
      const scoreB =
        (b.isFavorite ? 30 : 0) +
        (b.syncLevel === 'enhanced' ? 20 : b.syncLevel === 'line' ? 12 : 0) +
        (b.lastOpenedAt ? 5 : 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    const slice = prioritized.slice(0, 20);
    const cols: Song[][] = [];
    for (let i = 0; i < slice.length; i += 4) {
      cols.push(slice.slice(i, i + 4));
    }
    return cols;
  }, [filteredSongs]);

  // 3. "Video musik untuk Anda" — Real YouTube videos displayed in 16:9 widescreen shelf
  const musicVideoSongs = useMemo(() => {
    const realVideos = filteredSongs.filter((s) => !s.videoId.startsWith('demo_'));
    if (realVideos.length <= 4) return realVideos;
    // Offset slightly from Listen Again so the video shelf feels fresh while keeping favorites near front
    const rotated = [...realVideos.slice(2), ...realVideos.slice(0, 2)];
    return rotated.slice(0, 14);
  }, [filteredSongs]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;
    const parsed = parseYouTubeInput(raw);
    if (!parsed.videoId && !parsed.playlistId) return;

    setUrlLoading(true);
    setUrlError(null);
    try {
      if (parsed.playlistId && !parsed.videoId) {
        await onImportYouTubePlaylist(raw);
      } else {
        await onOpenYouTubeLink(raw);
      }
      setSearchQuery('');
      setSearchOpen(false);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Gagal membuka tautan YouTube.');
    } finally {
      setUrlLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-36 lg:pb-14">
      {/* Top YT Music Filter Chips + Inline Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
          {FILTER_CHIPS.map((chip) => {
            const selected = activeChip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setActiveChip(chip.id)}
                className={`shrink-0 cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? 'bg-[#F8F8FA] text-[#08080A]'
                    : 'border border-white/[0.1] bg-[#141417] text-[#E4E4EA] hover:bg-[#222228]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {searchOpen ? (
            <form onSubmit={handleSearchSubmit} className="relative flex w-full items-center sm:w-64">
              <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#9A9AA6]" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setUrlError(null);
                }}
                placeholder="Cari lagu atau artis..."
                className="w-full rounded-lg border border-white/[0.14] bg-[#141417] py-1.5 pl-8 pr-8 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#F8F8FA]/40 focus:outline-none"
              />
              {urlLoading ? (
                <Loader2 className="absolute right-2.5 h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                    setUrlError(null);
                  }}
                  aria-label="Tutup pencarian"
                  className="absolute right-2 cursor-pointer p-0.5 text-[#9A9AA6] hover:text-[#F8F8FA]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141417] px-3 py-1.5 text-xs font-medium text-[#D4D4DC] transition hover:bg-[#222228] hover:text-[#F8F8FA]"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Cari</span>
            </button>
          )}

          {onSyncYouTubeLibrary && (
            <button
              type="button"
              disabled={ytSyncing}
              onClick={onSyncYouTubeLibrary}
              title="Sinkronkan semua Lagu Disukai & Playlist dari YouTube Music"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141417] px-3 py-1.5 text-xs font-medium text-[#E4E4EA] transition hover:bg-[#222228] disabled:opacity-50"
            >
              {ytSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF455E]" />
              ) : (
                <Youtube className="h-3.5 w-3.5 text-[#FF455E]" />
              )}
              <span className="hidden sm:inline">{ytSyncing ? 'Sync...' : 'Sync YT'}</span>
            </button>
          )}
        </div>
      </div>

      {urlError && (
        <div className="rounded-xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-4 py-2.5 text-xs text-[#F8F8FA]">
          {urlError}
        </div>
      )}

      {/* Empty Library State (YouTube Music Welcome — zero Paste Link clutter) */}
      {songs.length === 0 ? (
        <section className="rounded-2xl border border-white/[0.08] bg-[#141417] px-6 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF455E]/15 text-[#FF455E]">
            <Youtube className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-[#F8F8FA] sm:text-2xl">
            Pustaka Musikmu Masih Kosong
          </h1>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#9A9AA6] sm:text-sm">
            Hubungkan akun YouTube untuk langsung memuat semua Lagu Disukai dan playlist YouTube
            Music kamu ke halaman depan.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (isCloudSignedIn && onSyncYouTubeLibrary) {
                  onSyncYouTubeLibrary();
                } else {
                  onOpenAccount();
                }
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#F8F8FA] px-5 py-2.5 text-xs font-bold text-[#08080A] transition hover:bg-white/90 sm:text-sm"
            >
              <Youtube className="h-4 w-4 text-[#FF0033]" />
              <span>
                {isCloudSignedIn
                  ? 'Ambil Lagu YouTube Music'
                  : 'Masuk untuk Sinkronisasi YouTube Music'}
              </span>
            </button>
          </div>
        </section>
      ) : filteredSongs.length === 0 ? (
        <section className="rounded-2xl border border-white/[0.08] bg-[#141417] px-6 py-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#1D1D22] text-[#9A9AA6]">
            <Music2 className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#F8F8FA]">
            Tidak ada lagu yang cocok dengan filter ini
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveChip('all');
              setSearchQuery('');
              setSearchOpen(false);
            }}
            className="mt-4 cursor-pointer rounded-full border border-white/[0.14] px-4 py-1.5 text-xs font-semibold text-[#F8F8FA] transition hover:bg-white/10"
          >
            Tampilkan semua lagu
          </button>
        </section>
      ) : (
        <>
          {/* SHELF 1: Dengarkan lagi (Listen Again — Square Album-Art Carousel) */}
          {listenAgainSongs.length > 0 && (
            <section>
              <ShelfHeader
                eyebrow={activeAccountName}
                title="Dengarkan lagi"
                onScrollLeft={() => scrollShelf(listenAgainRef, -1)}
                onScrollRight={() => scrollShelf(listenAgainRef, 1)}
              />
              <div
                ref={listenAgainRef}
                className="flex gap-3.5 overflow-x-auto pb-2 [scroll-snap-type:x_proximity] [&::-webkit-scrollbar]:hidden [scrollbar-width:none] sm:gap-4"
              >
                {listenAgainSongs.map((song) => {
                  const thumb = getTrackThumb(song, false);
                  const isCurrent = activeSongId === song.id;
                  const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;

                  return (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => onOpenSong(song, 'song')}
                      className="group w-[136px] shrink-0 cursor-pointer text-left [scroll-snap-align:start] sm:w-[158px]"
                    >
                      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161A]">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={song.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[#1D1D22] text-[#5A5A66]">
                            <Music2 className="h-10 w-10" />
                          </div>
                        )}
                        <div
                          className={`absolute inset-0 flex items-center justify-center bg-black/45 transition ${
                            isCurrent && isPlaying
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </div>
                        {isSynced && (
                          <span
                            title="Lirik tersinkronisasi"
                            className="absolute bottom-2 right-2 h-2 w-2 rounded-full bg-[#34D399] ring-2 ring-black/70"
                          />
                        )}
                      </div>
                      <div className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-[#F8F8FA] group-hover:text-white">
                        {song.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                        {song.artist || 'YouTube Music'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* SHELF 2: Pilihan cepat (Quick Picks — YT Music 4-Row Multi-Column Shelf) */}
          {quickPickColumns.length > 0 && (
            <section>
              <ShelfHeader
                eyebrow="MULAI PUTAR DARI PUSTAKA"
                title="Pilihan cepat"
                action={
                  listenAgainSongs.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => onOpenSong(listenAgainSongs[0], 'song')}
                      className="cursor-pointer rounded-full border border-white/[0.16] px-3.5 py-1 text-xs font-semibold text-[#F8F8FA] transition hover:bg-white/10"
                    >
                      Putar semua
                    </button>
                  ) : undefined
                }
                onScrollLeft={() => scrollShelf(quickPicksRef, -1)}
                onScrollRight={() => scrollShelf(quickPicksRef, 1)}
              />

              <div
                ref={quickPicksRef}
                className="flex gap-4 overflow-x-auto pb-2 [scroll-snap-type:x_mandatory] [&::-webkit-scrollbar]:hidden [scrollbar-width:none] sm:gap-6"
              >
                {quickPickColumns.map((col, colIdx) => (
                  <div
                    key={colIdx}
                    className="w-[84vw] max-w-[348px] shrink-0 space-y-1.5 [scroll-snap-align:start] sm:w-[348px]"
                  >
                    {col.map((song) => {
                      const thumb = getTrackThumb(song, false);
                      const isCurrent = activeSongId === song.id;
                      const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
                      return (
                        <div
                          key={song.id}
                          className={`group flex items-center gap-3 rounded-lg p-1.5 transition hover:bg-white/[0.06] ${
                            isCurrent ? 'bg-white/[0.08]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenSong(song, 'song')}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                          >
                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-[#16161A]">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={song.title}
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-[#5A5A66]">
                                  <Music2 className="h-5 w-5" />
                                </div>
                              )}
                              <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                                <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`truncate text-sm font-semibold ${
                                    isCurrent ? 'text-[#22D3EE]' : 'text-[#F8F8FA]'
                                  }`}
                                >
                                  {song.title}
                                </span>
                                {isSynced && (
                                  <span
                                    title="Lirik siap"
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34D399]"
                                  />
                                )}
                              </div>
                              <div className="truncate text-xs text-[#9A9AA6]">
                                {song.artist || 'YouTube Music'}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => void onToggleFavorite(song.id)}
                            aria-label={song.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
                            className={`shrink-0 cursor-pointer rounded-full p-2 transition hover:bg-white/10 ${
                              song.isFavorite
                                ? 'text-[#F59E0B]'
                                : 'text-[#5A5A66] opacity-75 hover:text-[#F8F8FA] group-hover:opacity-100'
                            }`}
                          >
                            <Star className={`h-4 w-4 ${song.isFavorite ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SHELF 3: Video musik untuk Anda (16:9 Widescreen Video Shelf — opens directly in Video mode!) */}
          {musicVideoSongs.length > 0 && (
            <section>
              <ShelfHeader
                eyebrow="TONTON LAGI"
                title="Video musik untuk Anda"
                onScrollLeft={() => scrollShelf(musicVideosRef, -1)}
                onScrollRight={() => scrollShelf(musicVideosRef, 1)}
              />
              <div
                ref={musicVideosRef}
                className="flex gap-3.5 overflow-x-auto pb-2 [scroll-snap-type:x_proximity] [&::-webkit-scrollbar]:hidden [scrollbar-width:none] sm:gap-4"
              >
                {musicVideoSongs.map((song) => {
                  const wideThumb = getTrackThumb(song, true);
                  return (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => onOpenSong(song, 'video')}
                      className="group w-[240px] shrink-0 cursor-pointer text-left [scroll-snap-align:start] sm:w-[284px]"
                    >
                      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#16161A]">
                        {wideThumb ? (
                          <img
                            src={wideThumb}
                            alt={song.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#5A5A66]">
                            <Video className="h-8 w-8" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/45">
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition group-hover:scale-105">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </div>
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white/90">
                          <Video className="h-2.5 w-2.5" />
                          Video
                        </span>
                      </div>
                      <div className="mt-2 truncate text-sm font-semibold text-[#F8F8FA] group-hover:text-white">
                        {song.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                        {song.artist || 'YouTube'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* SHELF 4: Playlist Anda (2x2 Album Art Mosaic Carousel) */}
          {playlists.length > 0 && (
            <section>
              <ShelfHeader
                eyebrow="KOLEKSI YOUTUBE & LOKAL"
                title="Playlist Anda"
                onScrollLeft={() => scrollShelf(playlistsRef, -1)}
                onScrollRight={() => scrollShelf(playlistsRef, 1)}
              />
              <div
                ref={playlistsRef}
                className="flex gap-3.5 overflow-x-auto pb-2 [scroll-snap-type:x_proximity] [&::-webkit-scrollbar]:hidden [scrollbar-width:none] sm:gap-4"
              >
                {playlists.map((pl) => {
                  const plSongs = pl.songIds
                    .map((id) => songsById.get(id))
                    .filter((s): s is Song => Boolean(s));
                  const thumbs = plSongs
                    .map((s) => getTrackThumb(s, false))
                    .filter((u): u is string => Boolean(u))
                    .slice(0, 4);

                  return (
                    <button
                      key={pl.id}
                      type="button"
                      disabled={plSongs.length === 0}
                      onClick={() => onPlayPlaylist(pl, 0, false)}
                      className="group w-[142px] shrink-0 cursor-pointer text-left [scroll-snap-align:start] disabled:opacity-45 sm:w-[164px]"
                    >
                      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161A]">
                        {thumbs.length >= 4 ? (
                          <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                            {thumbs.map((src, i) => (
                              <img
                                key={i}
                                src={src}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ))}
                          </div>
                        ) : thumbs.length > 0 ? (
                          <img
                            src={thumbs[0]}
                            alt={pl.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[#1D1D22] text-[#5A5A66]">
                            <Disc3 className="h-10 w-10" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#08080A] shadow-lg">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 truncate text-[13px] font-semibold text-[#F8F8FA]">
                        {pl.name}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                        Playlist · {plSongs.length} lagu
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* SHELF 5: Compact Belajar & FSRS Review Strip (clean, proportional, non-bloated) */}
      <section className="space-y-4 border-t border-white/[0.06] pt-6">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#141417] p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#1D1D22] text-[#22D3EE]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <DotMatrixCounter
                  value={dueCount}
                  animated={false}
                  className="text-2xl font-bold leading-none text-[#F8F8FA]"
                />
                <span className="text-xs font-medium text-[#9A9AA6]">kartu siap review</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#9A9AA6]">
                <span>
                  <strong className="text-[#38BDF8]">{phaseStats.due.new}</strong> New
                </span>
                <span>
                  <strong className="text-[#FFA524]">{phaseStats.due.learn}</strong> Learn
                  {waitingLearnCount > 0 ? ` (+${waitingLearnCount} timer)` : ''}
                </span>
                <span>
                  <strong className="text-[#34D399]">{phaseStats.due.review}</strong> Review
                </span>
                <span>· {decks.length} Deck</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={dueCount === 0 && waitingLearnCount === 0}
            onClick={onStartReviewAll}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#F8F8FA] px-5 text-xs font-bold text-[#08080A] transition hover:bg-white/90 disabled:cursor-not-allowed disabled:bg-[#2B2B31] disabled:text-[#5A5A66]"
          >
            <span>
              {dueCount === 0 && waitingLearnCount > 0
                ? `Lihat Timer (${waitingLearnCount})`
                : 'Mulai Review'}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Compact Decks Horizontal Row */}
        {decks.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
            {decks.slice(0, 6).map((deck) => {
              const deckCards = cards.filter((c) => c.deckId === deck.id);
              const deckPhases = getAnkiPhaseStats(deckCards, effectiveNowMs);
              const mastered = Math.max(0, deckCards.length - deckPhases.due.total);
              const pct =
                deckCards.length > 0 ? Math.round((mastered / deckCards.length) * 100) : 0;

              return (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => onStartReviewDeck(deck.id)}
                  className="group w-[220px] shrink-0 cursor-pointer rounded-xl border border-white/[0.07] bg-[#141417] p-3.5 text-left transition hover:border-white/[0.18] hover:bg-[#1A1A20]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#F8F8FA]">
                      <Layers className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" />
                      <span className="truncate">{deck.title}</span>
                    </span>
                    <span className="shrink-0 font-dotmatrix text-[10px] text-[#9A9AA6]">
                      {deckPhases.due.total}
                    </span>
                  </div>
                  <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[#24242B]">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-[#22D3EE] transition-all duration-300"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <StreakCalendarCard logs={streakLogs} accountName={activeAccountName} />
      </section>
    </div>
  );
};
