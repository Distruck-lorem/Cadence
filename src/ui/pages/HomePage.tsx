import React, { useMemo, useState } from 'react';
import { ArrowRight, Disc3, Layers, Link2, Loader2, Play, Star, Trash2 } from 'lucide-react';
import { parseYouTubeInput } from '../../core/player/youtube';
import { getAnkiPhaseStats } from '../../core/srs/fsrsEngine';
import type { DailyStreakLog, Deck, Flashcard, Playlist, Song } from '../../core/types';
import {
  DitherEdgeCard,
  DotMatrixCounter,
  DotMatrixVisualizer,
  PixelCheckBadge,
} from '../components/DotMatrixPrimitives';
import { StreakCalendarCard } from '../components/StreakCalendarCard';

interface HomePageProps {
  songs: Song[];
  decks: Deck[];
  cards: Flashcard[];
  playlists: Playlist[];
  streakLogs: DailyStreakLog[];
  activeAccountName: string;
  nowMs?: number;
  playEntryIntro?: boolean;
  introTriggered?: boolean;
  onOpenYouTubeLink: (url: string) => Promise<void>;
  onImportYouTubePlaylist: (url: string, onProgress?: (status: string) => void) => Promise<void>;
  onOpenSong: (song: Song) => void;
  onToggleFavorite: (songId: string) => Promise<void>;
  onSaveToPlaylist: (song: Song) => void;
  onDeleteSong: (songId: string) => Promise<void>;
  onStartReviewAll: () => void;
  onStartReviewDeck: (deckId: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  songs,
  decks,
  cards,
  playlists,
  streakLogs,
  activeAccountName,
  nowMs,
  playEntryIntro = false,
  introTriggered = false,
  onOpenYouTubeLink,
  onImportYouTubePlaylist,
  onOpenSong,
  onToggleFavorite,
  onSaveToPlaylist,
  onDeleteSong,
  onStartReviewAll,
  onStartReviewDeck,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const shouldAnimateIntro = playEntryIntro && introTriggered;

  const detectedInput = useMemo(() => parseYouTubeInput(urlInput), [urlInput]);
  const isPlaylistOnly = Boolean(detectedInput.playlistId && !detectedInput.videoId);
  const hasPlaylistWithVideo = Boolean(detectedInput.playlistId && detectedInput.videoId);

  const effectiveNowMs = nowMs ?? Date.now();
  const phaseStats = useMemo(() => getAnkiPhaseStats(cards, effectiveNowMs), [cards, effectiveNowMs]);
  const dueCount = phaseStats.due.total;
  const totalCount = phaseStats.all.total;
  const waitingLearnCount = Math.max(0, phaseStats.all.learn - phaseStats.due.learn);

  const handleImportPlaylist = async () => {
    if (!urlInput.trim()) return;
    setLoading(true);
    setLoadingStatus('Mendeteksi playlist YouTube...');
    setErrorMsg(null);
    try {
      await onImportYouTubePlaylist(urlInput.trim(), (status) => setLoadingStatus(status));
      setUrlInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengimpor playlist dari link tersebut.'
      );
    } finally {
      setLoading(false);
      setLoadingStatus(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    if (isPlaylistOnly) {
      await handleImportPlaylist();
      return;
    }
    setLoading(true);
    setLoadingStatus('Memuat lagu...');
    setErrorMsg(null);
    try {
      await onOpenYouTubeLink(urlInput.trim());
      setUrlInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuka lagu dari link tersebut.'
      );
    } finally {
      setLoading(false);
      setLoadingStatus(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-28 lg:pb-10">
      {/* Top Split Bento Hero (2-Card Prismatic Dot-Matrix Layout) */}
      <div
        className={`grid grid-cols-1 gap-5 md:grid-cols-2 ${
          shouldAnimateIntro ? 'animate-parallax-hero' : ''
        }`}
      >
        {/* Left Card — Review Status (Aurora) */}
        <DitherEdgeCard
          variant="aurora"
          intensity="subtle"
          hoverGlow={false}
          continuous={false}
          sweepOnMount={false}
          direction="down"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <PixelCheckBadge
                  variant={dueCount === 0 && totalCount > 0 ? 'emerald' : dueCount > 0 ? 'amber' : 'cyan'}
                  size="sm"
                  animated={shouldAnimateIntro}
                />
                <div>
                  <div className="text-xs font-medium text-[#9A9AA6]">Status Review FSRS</div>
                  <div className="text-sm font-semibold text-[#F8F8FA]">
                    {dueCount > 0
                      ? 'Kartu siap di-review'
                      : totalCount > 0
                        ? 'Semua tuntas hari ini'
                        : 'Siap mulai belajar'}
                  </div>
                </div>
              </div>
              <span className="rounded-full border border-white/[0.08] bg-[#1D1D22] px-2.5 py-1 font-dotmatrix text-[11px] text-[#9A9AA6]">
                {decks.length} DECK
              </span>
            </div>

            {/* Large Chromatic Counter */}
            <div className="mt-5 flex items-baseline gap-2.5">
              <DotMatrixCounter
                value={dueCount}
                animated={shouldAnimateIntro}
                className="text-4xl font-bold leading-none text-[#F8F8FA] sm:text-5xl"
              />
              <span className="text-sm font-medium text-[#9A9AA6]">due today</span>
            </div>

            {/* 3-Column Anki Phase Strip (New / Learn / Review) */}
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3">
              <div className="text-center" title="Belum sama sekali dipelajari">
                <div className="font-dotmatrix text-base font-bold text-[#38BDF8]">
                  {phaseStats.due.new}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-[#F8F8FA]">New</div>
                <div className="text-[10px] text-[#5A5A66]">Belum dipelajari</div>
              </div>
              <div className="border-x border-white/[0.06] text-center" title="Baru dipelajari, belum hafal">
                <div className="font-dotmatrix text-base font-bold text-[#FFA524]">
                  {phaseStats.due.learn}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-[#F8F8FA]">Learn</div>
                <div className="text-[10px] text-[#5A5A66]">
                  {waitingLearnCount > 0 ? `${waitingLearnCount} timer` : 'Masih belajar'}
                </div>
              </div>
              <div className="text-center" title="Mengulangi kartu yang sudah dipelajari sebelumnya">
                <div className="font-dotmatrix text-base font-bold text-[#34D399]">
                  {phaseStats.due.review}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-[#F8F8FA]">Review</div>
                <div className="text-[10px] text-[#5A5A66]">
                  {phaseStats.all.review > phaseStats.due.review
                    ? `Ulangi · ${phaseStats.all.review} total`
                    : 'Ulangi lagi'}
                </div>
              </div>
            </div>

            {/* Decorative Full-Width Dot-Matrix Barcode Strip */}
            <div className="mt-4 flex items-center gap-3">
              <DotMatrixVisualizer
                isPlaying={false}
                variant="aurora"
                columns={48}
                rows={2}
                fullWidth
                className="flex-1"
              />
              <span className="shrink-0 font-dotmatrix text-[10px] text-[#5A5A66]">
                {totalCount} TOTAL
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={dueCount === 0 && waitingLearnCount === 0}
            onClick={onStartReviewAll}
            className="oled-pill mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-[#2B2B31] px-5 text-sm font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/40 hover:bg-[#383842] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <span>
              {dueCount === 0 && waitingLearnCount > 0
                ? `Lihat Timer (${waitingLearnCount})`
                : 'Mulai Review'}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </DitherEdgeCard>

        {/* Right Card — YouTube / YT Music Loader (Solar Thermal) */}
        <DitherEdgeCard
          variant="solar"
          intensity="subtle"
          hoverGlow={false}
          continuous={false}
          sweepOnMount={false}
          direction="down"
          innerClassName="flex h-full flex-col justify-between p-6 sm:p-7"
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#1D1D22] px-3 py-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]" />
              <span className="font-dotmatrix text-[11px] uppercase tracking-wider text-[#F8F8FA]">
                PASTE LINK
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#F8F8FA] sm:text-[26px]">
              Belajar Bahasa dari Lagu Favoritmu
            </h1>

            <p className="mt-2 text-xs leading-relaxed text-[#9A9AA6] sm:text-sm">
              Tempel link <span className="text-[#F8F8FA]">YouTube Music</span> atau{' '}
              <span className="text-[#F8F8FA]">YouTube</span> untuk lagu{' '}
              <span className="text-[#F8F8FA]">Mandarin</span> (Pinyin) atau{' '}
              <span className="text-[#F8F8FA]">Jepang</span> (Romaji), bedah kata, lalu susun deck FSRS.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-[#1D1D22] px-3.5 transition focus-within:border-[#F59E0B]/60 focus-within:shadow-[0_0_0_3px_rgba(245,158,11,0.12)]">
              <Link2 className="h-4 w-4 shrink-0 text-[#5A5A66]" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Link lagu atau playlist YouTube / YT Music..."
                className="w-full bg-transparent py-3 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:outline-none sm:text-sm"
              />
            </div>

            {detectedInput.playlistId && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-3 py-2 text-xs text-[#F8F8FA]">
                <span className="flex items-center gap-2 font-medium text-[#2DD4BF]">
                  <Disc3 className="h-3.5 w-3.5 shrink-0" />
                  {isPlaylistOnly
                    ? 'Playlist terdeteksi — siap diimpor ke Musik'
                    : 'Link juga berisi Playlist'}
                </span>
                {hasPlaylistWithVideo && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleImportPlaylist()}
                    className="oled-pill shrink-0 rounded-full border border-[#2DD4BF]/45 bg-[#141417] px-3 py-1 text-[11px] font-semibold text-[#2DD4BF] hover:bg-[#2B2B31] disabled:opacity-40"
                  >
                    Impor Playlist
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !urlInput.trim()}
              className="oled-pill inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-[#2B2B31] px-5 text-sm font-semibold text-[#F8F8FA] hover:border-[#F59E0B]/45 hover:bg-[#383842] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#F59E0B]" />
                  <span>{loadingStatus || 'Memuat Lagu...'}</span>
                </>
              ) : isPlaylistOnly ? (
                <>
                  <Disc3 className="h-4 w-4 text-[#2DD4BF]" />
                  <span>Impor Playlist ke Musik</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  <span>Buka di Song Studio</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            {errorMsg && (
              <div className="rounded-2xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-3.5 py-2.5 text-xs text-[#F8F8FA]">
                {errorMsg}
              </div>
            )}
          </form>
        </DitherEdgeCard>
      </div>

      {/* Streak Calendar (active once >= 10 unique words rated Easy/day) */}
      <div className={shouldAnimateIntro ? 'animate-parallax-lower' : ''}>
        <StreakCalendarCard logs={streakLogs} accountName={activeAccountName} />
      </div>

      {/* Lower Sections: Deck Saya & Lagu Terakhir (parallax layer follows slightly slower) */}
      <div
        className={`grid grid-cols-1 items-start gap-5 md:grid-cols-2 ${
          shouldAnimateIntro ? 'animate-parallax-lower' : ''
        }`}
      >
        {/* Deck Saya */}
        <section className="rounded-[22px] border border-white/[0.07] bg-[#141417] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8F8FA]">
              <Layers className="h-4 w-4 text-[#22D3EE]" />
              <span>Deck Saya</span>
              <span className="font-dotmatrix text-xs text-[#5A5A66]">({decks.length})</span>
            </h2>
            <span className="font-dotmatrix text-[10px] uppercase text-[#5A5A66]">FSRS</span>
          </div>

          {decks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] bg-[#1D1D22]/40 p-7 text-center text-xs text-[#5A5A66]">
              Belum ada deck. Buka lagu lalu klik &ldquo;Buat Deck&rdquo; atau simpan kata dari lirik.
            </div>
          ) : (
            <div className="space-y-2.5">
              {decks.slice(0, 5).map((deck) => {
                const deckCards = cards.filter((c) => c.deckId === deck.id);
                const deckPhases = getAnkiPhaseStats(deckCards, effectiveNowMs);
                const deckDue = deckPhases.due.total;
                const mastered = Math.max(0, deckCards.length - deckDue);
                const pct = deckCards.length > 0 ? Math.round((mastered / deckCards.length) * 100) : 0;

                return (
                  <div key={deck.id}>
                    <button
                      type="button"
                      onClick={() => onStartReviewDeck(deck.id)}
                      className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#1D1D22]/75 px-4 py-3.5 text-left transition hover:border-[#22D3EE]/35 hover:bg-[#1D1D22]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-[#F8F8FA] transition group-hover:text-[#22D3EE]">
                            {deck.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 font-dotmatrix text-xs">
                            <span title="New" className="text-[#38BDF8]">
                              {deckPhases.due.new}
                            </span>
                            <span title="Learn (siap sekarang)" className="text-[#FFA524]">
                              {deckPhases.due.learn}
                            </span>
                            <span title="Review" className="text-[#34D399]">
                              {deckPhases.due.review}
                            </span>
                          </span>
                        </div>

                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#141417]">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full rounded-full bg-gradient-to-r from-[#22D3EE] via-[#34D399] to-[#A78BFA] transition-all duration-300"
                          />
                        </div>
                      </div>

                      <ArrowRight className="h-4 w-4 shrink-0 text-[#5A5A66] transition-transform group-hover:translate-x-0.5 group-hover:text-[#F8F8FA]" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Lagu Terakhir */}
        <section className="rounded-[22px] border border-white/[0.07] bg-[#141417] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8F8FA]">
              <Disc3 className="h-4 w-4 text-[#34D399]" />
              <span>Lagu Terakhir</span>
              <span className="font-dotmatrix text-xs text-[#5A5A66]">({songs.length})</span>
            </h2>
            <span className="font-dotmatrix text-[10px] uppercase text-[#5A5A66]">LIBRARY</span>
          </div>

          {songs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.08] bg-[#1D1D22]/40 p-7 text-center text-xs text-[#5A5A66]">
              Riwayat lagu yang pernah dibuka akan muncul di sini.
            </div>
          ) : (
            <div className="space-y-2.5">
              {songs.slice(0, 4).map((song) => {
                const inAnyPlaylist = playlists.some((pl) => pl.songIds.includes(song.id));
                const isDemo = song.videoId.startsWith('demo_');
                const thumbUrl = !isDemo
                  ? song.thumbnailUrl || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`
                  : null;
                const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;

                return (
                  <div
                    key={song.id}
                    className="group flex items-center justify-between gap-2.5 rounded-2xl border border-white/[0.06] bg-[#1D1D22]/75 p-2.5 transition hover:border-white/[0.14] hover:bg-[#1D1D22]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenSong(song)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#08080A]">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={song.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Disc3 className="h-5 w-5 text-[#9A9AA6]" />
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-4 w-4 fill-current text-[#F8F8FA]" />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#F8F8FA] transition group-hover:text-[#22D3EE]">
                            {song.title}
                          </span>
                          <span
                            title={
                              isSynced ? 'Lirik tersinkronisasi' : 'Lirik belum tersinkronisasi'
                            }
                            className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${
                              isSynced
                                ? 'bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                                : 'bg-[#FF455E]'
                            }`}
                          />
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-[#34D399]">
                          {song.artist || 'YouTube'}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void onToggleFavorite(song.id)}
                        title={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
                        className={`oled-pill rounded-xl p-2 transition hover:bg-[#2B2B31] ${
                          song.isFavorite
                            ? 'text-[#F59E0B]'
                            : 'text-[#5A5A66] hover:text-[#F59E0B]'
                        }`}
                      >
                        <Star className={`h-4 w-4 ${song.isFavorite ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveToPlaylist(song)}
                        title="Simpan ke Playlist"
                        className={`oled-pill rounded-xl p-2 transition hover:bg-[#2B2B31] ${
                          inAnyPlaylist
                            ? 'text-[#34D399]'
                            : 'text-[#5A5A66] hover:text-[#F8F8FA]'
                        }`}
                      >
                        <Disc3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteSong(song.id)}
                        title="Hapus lagu"
                        className="oled-pill rounded-xl p-2 text-[#5A5A66] transition hover:bg-[#2B2B31] hover:text-[#FF455E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
