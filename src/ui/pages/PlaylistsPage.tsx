import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Loader2,
  Music2,
  Play,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import {
  createPlaylist,
  deletePlaylist,
  toggleSongInPlaylist,
  type DeduplicateSongsResult,
} from '../../core/storage/db';
import {
  findDuplicateSongGroups,
  getSongLyricsQualityLabel,
} from '../../core/storage/songDedupe';
import type { Playlist, Song } from '../../core/types';

type MusicPageTab = 'songs' | 'playlists' | 'favorites';

interface PlaylistsPageProps {
  playlists: Playlist[];
  songs: Song[];
  initialSelectedId?: string | null;
  onPlayPlaylist: (playlist: Playlist, startIndex?: number, shuffle?: boolean) => void;
  onOpenSong: (song: Song) => void;
  onToggleFavorite: (songId: string) => Promise<void>;
  onSaveToPlaylist: (song: Song) => void;
  onDeleteSong: (songId: string) => Promise<void>;
  onDeduplicateSongs: () => Promise<DeduplicateSongsResult>;
  onChanged: () => Promise<void>;
  ytSyncing?: boolean;
  onSyncYouTubeLibrary?: () => void;
}

export const PlaylistsPage: React.FC<PlaylistsPageProps> = ({
  playlists,
  songs,
  initialSelectedId,
  onPlayPlaylist,
  onOpenSong,
  onToggleFavorite,
  onSaveToPlaylist,
  onDeleteSong,
  onDeduplicateSongs,
  onChanged,
  ytSyncing = false,
  onSyncYouTubeLibrary,
}) => {
  const [activeTab, setActiveTab] = useState<MusicPageTab>(
    initialSelectedId ? 'playlists' : 'songs'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    initialSelectedId ?? playlists[0]?.id ?? null
  );

  useEffect(() => {
    if (initialSelectedId && playlists.some((p) => p.id === initialSelectedId)) {
      setSelectedPlaylistId(initialSelectedId);
      setActiveTab('playlists');
    }
  }, [initialSelectedId, playlists]);

  useEffect(() => {
    if (playlists.length === 0) {
      setSelectedPlaylistId(null);
    } else if (!selectedPlaylistId || !playlists.some((p) => p.id === selectedPlaylistId)) {
      setSelectedPlaylistId(playlists[0].id);
    }
  }, [playlists, selectedPlaylistId]);

  const favoriteSongs = useMemo(() => songs.filter((s) => Boolean(s.isFavorite)), [songs]);

  const duplicateGroups = useMemo(() => findDuplicateSongGroups(songs), [songs]);
  const duplicateExtraCount = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + g.losers.length, 0),
    [duplicateGroups]
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleSongs = useMemo(() => {
    const base = activeTab === 'favorites' ? favoriteSongs : songs;
    if (!normalizedSearch) return base;
    return base.filter(
      (s) =>
        s.title.toLowerCase().includes(normalizedSearch) ||
        (s.artist || '').toLowerCase().includes(normalizedSearch)
    );
  }, [activeTab, favoriteSongs, songs, normalizedSearch]);

  const songsById = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of songs) map.set(s.id, s);
    return map;
  }, [songs]);

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null,
    [playlists, selectedPlaylistId]
  );

  const activeSongs = useMemo(() => {
    if (!activePlaylist) return [];
    return activePlaylist.songIds
      .map((id) => songsById.get(id))
      .filter((s): s is Song => Boolean(s));
  }, [activePlaylist, songsById]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const created = await createPlaylist(newName.trim());
      setNewName('');
      setSelectedPlaylistId(created.id);
      await onChanged();
    } finally {
      setCreating(false);
    }
  };

  const handleRunDedupe = async () => {
    setDeduping(true);
    setDedupeNotice(null);
    try {
      const res = await onDeduplicateSongs();
      if (res.removedSongs > 0) {
        setDedupeNotice(
          `${res.removedSongs} lagu duplikat digabungkan ke versi lirik terbaik` +
            (res.updatedPlaylists > 0 || res.updatedDecks > 0
              ? ' (Playlist, Favorit, dan Deck tetap aman).'
              : '.')
        );
      }
    } finally {
      setDeduping(false);
    }
  };

  const renderSongRow = (song: Song) => {
    const inAnyPlaylist = playlists.some((pl) => pl.songIds.includes(song.id));
    const isDemo = song.videoId.startsWith('demo_');
    const thumbUrl = !isDemo
      ? song.thumbnailUrl || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`
      : null;
    const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
    const isWordSync = song.syncLevel === 'enhanced' && song.lines.length > 0;
    const langBadge = (song.language ?? 'zh').toUpperCase();

    return (
      <div
        key={song.id}
        className="group flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#1A1A20]/85 p-2.5 transition hover:border-white/[0.18] hover:bg-[#1E1E26]"
      >
        <button
          type="button"
          onClick={() => onOpenSong(song)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        >
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.08] bg-[#08080A]">
            {thumbUrl ? (
              <img src={thumbUrl} alt={song.title} className="h-full w-full object-cover" />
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
                  isWordSync
                    ? 'Lirik Word-Sync (Karaoke)'
                    : isSynced
                      ? 'Lirik tersinkronisasi'
                      : 'Lirik belum tersinkronisasi'
                }
                className={`h-2 w-2 shrink-0 rounded-[2px] ${
                  isWordSync
                    ? 'bg-[#22D3EE] shadow-[0_0_6px_rgba(34,211,238,0.8)]'
                    : isSynced
                      ? 'bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                      : 'bg-[#FF455E]'
                }`}
              />
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="truncate text-xs font-medium text-[#34D399]">
                {song.artist || 'YouTube'}
              </span>
              <span className="shrink-0 rounded border border-white/[0.12] bg-[#141417] px-1.5 py-0.5 font-dotmatrix text-[9px] font-bold text-[#D4D4DC]">
                {langBadge}
              </span>
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void onToggleFavorite(song.id)}
            title={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
            aria-label={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
            className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-transparent transition hover:border-white/[0.1] hover:bg-[#2B2B31] ${
              song.isFavorite ? 'text-[#F59E0B]' : 'text-[#5A5A66] hover:text-[#F59E0B]'
            }`}
          >
            <Star className={`h-4 w-4 ${song.isFavorite ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onSaveToPlaylist(song)}
            title="Simpan ke Playlist"
            aria-label="Simpan ke Playlist"
            className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-transparent transition hover:border-white/[0.1] hover:bg-[#2B2B31] ${
              inAnyPlaylist ? 'text-[#34D399]' : 'text-[#5A5A66] hover:text-[#F8F8FA]'
            }`}
          >
            <Disc3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void onDeleteSong(song.id)}
            title="Hapus lagu"
            aria-label="Hapus lagu"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-transparent text-[#5A5A66] transition hover:border-white/[0.1] hover:bg-[#2B2B31] hover:text-[#FF455E]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-28 lg:pb-10">
      {/* Bold Top Page Switcher (Non-Capsule: Musik | Playlist | Favorit) */}
      <div
        role="tablist"
        aria-label="Halaman Musik"
        className="grid grid-cols-3 gap-1.5 rounded-xl border-2 border-white/[0.14] bg-[#0B0B0F] p-1.5 sm:gap-2 sm:p-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'songs'}
          onClick={() => setActiveTab('songs')}
          className={`flex min-h-[60px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] sm:min-h-[62px] sm:items-stretch sm:justify-between sm:gap-0 sm:px-4 sm:py-2.5 sm:text-left ${
            activeTab === 'songs'
              ? 'border-[#22D3EE] bg-[#22D3EE] text-[#08080A]'
              : 'border-white/[0.1] bg-[#16161C] text-[#F8F8FA] hover:border-white/[0.28] hover:bg-[#1E1E26]'
          }`}
        >
          <div className="flex items-center justify-center gap-1.5 sm:w-full sm:justify-between">
            <span className="inline-flex items-center gap-1.5">
              <Music2
                className={`h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${
                  activeTab === 'songs' ? 'text-[#08080A]' : 'text-[#22D3EE]'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-extrabold leading-none sm:text-sm">Musik</span>
            </span>
            <span
              className={`hidden rounded-md border px-1.5 py-0.5 font-dotmatrix text-[11px] font-bold sm:inline-flex ${
                activeTab === 'songs'
                  ? 'border-[#08080A]/20 bg-[#08080A]/15 text-[#08080A]'
                  : 'border-white/[0.12] bg-[#0B0B0F] text-[#F8F8FA]'
              }`}
            >
              {songs.length}
            </span>
          </div>
          <span
            className={`font-dotmatrix text-xs font-bold leading-none sm:hidden ${
              activeTab === 'songs' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            {songs.length}
          </span>
          <span
            className={`mt-1 hidden text-[11px] font-semibold sm:block ${
              activeTab === 'songs' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            Semua lagu tersimpan
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'playlists'}
          onClick={() => setActiveTab('playlists')}
          className={`flex min-h-[60px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF] sm:min-h-[62px] sm:items-stretch sm:justify-between sm:gap-0 sm:px-4 sm:py-2.5 sm:text-left ${
            activeTab === 'playlists'
              ? 'border-[#2DD4BF] bg-[#2DD4BF] text-[#08080A]'
              : 'border-white/[0.1] bg-[#16161C] text-[#F8F8FA] hover:border-white/[0.28] hover:bg-[#1E1E26]'
          }`}
        >
          <div className="flex items-center justify-center gap-1.5 sm:w-full sm:justify-between">
            <span className="inline-flex items-center gap-1.5">
              <Disc3
                className={`h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${
                  activeTab === 'playlists' ? 'text-[#08080A]' : 'text-[#2DD4BF]'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-extrabold leading-none sm:text-sm">Playlist</span>
            </span>
            <span
              className={`hidden rounded-md border px-1.5 py-0.5 font-dotmatrix text-[11px] font-bold sm:inline-flex ${
                activeTab === 'playlists'
                  ? 'border-[#08080A]/20 bg-[#08080A]/15 text-[#08080A]'
                  : 'border-white/[0.12] bg-[#0B0B0F] text-[#F8F8FA]'
              }`}
            >
              {playlists.length}
            </span>
          </div>
          <span
            className={`font-dotmatrix text-xs font-bold leading-none sm:hidden ${
              activeTab === 'playlists' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            {playlists.length}
          </span>
          <span
            className={`mt-1 hidden text-[11px] font-semibold sm:block ${
              activeTab === 'playlists' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            Putar urut &amp; acak
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'favorites'}
          onClick={() => setActiveTab('favorites')}
          className={`flex min-h-[60px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-2 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B] sm:min-h-[62px] sm:items-stretch sm:justify-between sm:gap-0 sm:px-4 sm:py-2.5 sm:text-left ${
            activeTab === 'favorites'
              ? 'border-[#F59E0B] bg-[#F59E0B] text-[#08080A]'
              : 'border-white/[0.1] bg-[#16161C] text-[#F8F8FA] hover:border-white/[0.28] hover:bg-[#1E1E26]'
          }`}
        >
          <div className="flex items-center justify-center gap-1.5 sm:w-full sm:justify-between">
            <span className="inline-flex items-center gap-1.5">
              <Star
                className={`h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${
                  activeTab === 'favorites'
                    ? 'fill-current text-[#08080A]'
                    : favoriteSongs.length > 0
                      ? 'fill-current text-[#F59E0B]'
                      : 'text-[#F59E0B]'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-extrabold leading-none sm:text-sm">Favorit</span>
            </span>
            <span
              className={`hidden rounded-md border px-1.5 py-0.5 font-dotmatrix text-[11px] font-bold sm:inline-flex ${
                activeTab === 'favorites'
                  ? 'border-[#08080A]/20 bg-[#08080A]/15 text-[#08080A]'
                  : 'border-white/[0.12] bg-[#0B0B0F] text-[#F8F8FA]'
              }`}
            >
              {favoriteSongs.length}
            </span>
          </div>
          <span
            className={`font-dotmatrix text-xs font-bold leading-none sm:hidden ${
              activeTab === 'favorites' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            {favoriteSongs.length}
          </span>
          <span
            className={`mt-1 hidden text-[11px] font-semibold sm:block ${
              activeTab === 'favorites' ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
            }`}
          >
            Lagu berbintang
          </span>
        </button>
      </div>

      {/* PAGE 1 & 3: Daftar Musik / Favorit */}
      {activeTab !== 'playlists' && (
        <section className="space-y-4">
          {/* Smart Duplicate Detector Banner */}
          {duplicateGroups.length > 0 && (
            <div className="rounded-xl border-2 border-[#F59E0B]/55 bg-[#F59E0B]/10 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#F8F8FA]">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                    <span>
                      Terdeteksi {duplicateExtraCount} lagu duplikat ({duplicateGroups.length} judul)
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#D4D4DC]">
                    Otomatis memilih versi dengan kualitas lirik terbaik (Word-Sync / Lirik Sync),
                    lalu memindahkan Playlist, Favorit, dan Deck dengan aman.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {duplicateGroups.slice(0, 4).map((group) => (
                      <span
                        key={group.winner.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#F59E0B]/35 bg-[#141417] px-2 py-0.5 text-[11px] text-[#F8F8FA]"
                      >
                        <span className="max-w-[140px] truncate font-semibold">
                          {group.winner.title}
                        </span>
                        <span className="text-[#9A9AA6]">
                          ({group.losers.length + 1}x)
                        </span>
                        <span className="font-dotmatrix text-[9px] font-bold text-[#34D399]">
                          {getSongLyricsQualityLabel(group.winner)}
                        </span>
                      </span>
                    ))}
                    {duplicateGroups.length > 4 && (
                      <span className="rounded-md border border-white/[0.1] bg-[#141417] px-2 py-0.5 text-[11px] text-[#9A9AA6]">
                        +{duplicateGroups.length - 4} lainnya
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={deduping}
                  onClick={() => void handleRunDedupe()}
                  className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-[#F59E0B] bg-[#F59E0B] px-4 py-2 text-xs font-extrabold text-[#08080A] transition-colors hover:bg-[#FBBF24] disabled:opacity-50"
                >
                  {deduping ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{deduping ? 'Merapikan...' : 'Rapikan & Ambil Lirik Terbaik'}</span>
                </button>
              </div>
            </div>
          )}

          {dedupeNotice && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#34D399]/45 bg-[#34D399]/10 px-4 py-3 text-xs font-medium text-[#D1FAE5]">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                <span>{dedupeNotice}</span>
              </span>
              <button
                type="button"
                onClick={() => setDedupeNotice(null)}
                aria-label="Tutup pemberitahuan"
                className="cursor-pointer rounded p-1 text-[#34D399] hover:bg-[#34D399]/15"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Header & Quick Search */}
          <div className="rounded-2xl border border-white/[0.1] bg-[#141417] p-4 sm:p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-[#F8F8FA] sm:text-xl">
                  {activeTab === 'favorites' ? (
                    <Star className="h-5 w-5 fill-current text-[#F59E0B]" aria-hidden="true" />
                  ) : (
                    <Music2 className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
                  )}
                  <span>{activeTab === 'favorites' ? 'Lagu Favorit' : 'Daftar Musik'}</span>
                  <span className="rounded-md border border-white/[0.12] bg-[#1D1D22] px-2 py-0.5 font-dotmatrix text-xs text-[#D4D4DC]">
                    {visibleSongs.length}
                  </span>
                </h1>
                <p className="mt-1 text-xs text-[#9A9AA6]">
                  {activeTab === 'favorites'
                    ? 'Lagu-lagu yang sudah kamu tandai bintang.'
                    : 'Semua lagu yang pernah kamu salin dan tempel dari YouTube / YouTube Music.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onSyncYouTubeLibrary && activeTab === 'songs' && (
                  <button
                    type="button"
                    disabled={ytSyncing}
                    onClick={onSyncYouTubeLibrary}
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#FF455E]/40 bg-[#FF455E]/12 px-3 py-1.5 text-xs font-semibold text-[#F8F8FA] transition hover:bg-[#FF455E]/22 disabled:opacity-50"
                  >
                    {ytSyncing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF455E]" />
                    ) : (
                      <Youtube className="h-3.5 w-3.5 text-[#FF455E]" />
                    )}
                    <span>{ytSyncing ? 'Sync YouTube...' : 'Sync YouTube'}</span>
                  </button>
                )}
                {(activeTab === 'songs' ? songs.length : favoriteSongs.length) > 4 && (
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9A9AA6]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari judul atau artis..."
                    className="w-full rounded-lg border border-white/[0.14] bg-[#1D1D22] py-2 pl-9 pr-8 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE] focus:outline-none"
                  />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian"
                          className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-[#9A9AA6] hover:text-[#F8F8FA]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
              </div>
            </div>

            {visibleSongs.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-white/[0.1] bg-[#1A1A20]/50 px-6 py-10 text-center">
                <p className="text-sm font-bold text-[#F8F8FA]">
                  {normalizedSearch
                    ? `Tidak ada lagu yang cocok dengan "${searchQuery}".`
                    : activeTab === 'favorites'
                      ? 'Belum ada lagu favorit.'
                      : 'Belum ada musik tersimpan.'}
                </p>
                <p className="mt-1.5 text-xs text-[#9A9AA6]">
                  {normalizedSearch
                    ? 'Coba kata kunci judul atau nama artis lainnya.'
                    : activeTab === 'favorites'
                      ? 'Tekan ikon bintang pada lagu di Daftar Musik untuk menambahkannya ke sini.'
                      : 'Tempel link YouTube atau YouTube Music di halaman Home untuk menyimpan lagu.'}
                </p>
                {activeTab === 'favorites' && songs.length > 0 && !normalizedSearch && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('songs')}
                    className="mt-4 inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-white/[0.18] bg-[#24242C] px-4 py-2 text-xs font-bold text-[#F8F8FA] hover:border-[#22D3EE]"
                  >
                    <Music2 className="h-3.5 w-3.5 text-[#22D3EE]" />
                    <span>Buka Daftar Musik ({songs.length})</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {visibleSongs.map(renderSongRow)}
              </div>
            )}
          </div>
        </section>
      )}

      {/* PAGE 2: Dedicated Playlist Page (Immediately Visible at Top!) */}
      {activeTab === 'playlists' && (
        <section className="space-y-4">
          <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.1] bg-[#141417] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[#F8F8FA] sm:text-xl">
                <Disc3 className="h-5 w-5 text-[#2DD4BF]" aria-hidden="true" />
                <span>Playlist</span>
                <span className="rounded-md border border-white/[0.12] bg-[#1D1D22] px-2 py-0.5 font-dotmatrix text-xs text-[#D4D4DC]">
                  {playlists.length}
                </span>
              </h1>
              <p className="mt-1 text-xs text-[#9A9AA6]">
                Susun lagu pilihanmu dan putar secara berurutan maupun acak (shuffle).
              </p>
            </div>

            <form onSubmit={handleCreatePlaylist} className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama playlist baru..."
                className="w-full rounded-lg border border-white/[0.14] bg-[#1D1D22] px-3.5 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#2DD4BF] focus:outline-none sm:w-56"
              />
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#2DD4BF] bg-[#2DD4BF] px-4 py-2 text-xs font-extrabold text-[#08080A] transition-colors hover:bg-[#5EEAD4] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Buat</span>
              </button>
            </form>
          </div>

          {playlists.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-white/[0.12] bg-[#141417]/70 p-10 text-center">
              <p className="text-sm font-bold text-[#F8F8FA]">Belum ada playlist tersimpan.</p>
              <p className="mt-1.5 text-xs text-[#9A9AA6]">
                Buat playlist baru di atas, tempel link playlist YouTube di Home, atau klik ikon
                disc pada lagu di Daftar Musik.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left: Playlist Cards */}
              <div className="space-y-2.5 lg:col-span-5">
                {playlists.map((pl) => {
                  const plCount = pl.songIds.filter((id) => songsById.has(id)).length;
                  const isSelected = activePlaylist?.id === pl.id;

                  return (
                    <div
                      key={pl.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border-2 bg-[#141417] p-3.5 transition-colors ${
                        isSelected
                          ? 'border-[#2DD4BF] bg-[#181B20]'
                          : 'border-white/[0.09] hover:border-white/[0.22]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                            isSelected
                              ? 'border-[#2DD4BF] bg-[#2DD4BF] text-[#08080A]'
                              : 'border-white/[0.1] bg-[#1D1D22] text-[#9A9AA6]'
                          }`}
                        >
                          <Disc3 className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#F8F8FA]">{pl.name}</div>
                          <div className="mt-0.5 font-dotmatrix text-[11px] text-[#9A9AA6]">
                            {plCount} LAGU
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={plCount === 0}
                          onClick={() => onPlayPlaylist(pl, 0, true)}
                          title="Putar Playlist Acak"
                          aria-label="Putar Playlist Acak"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-[#1D1D22] text-[#D4D4DC] hover:border-[#A78BFA] hover:text-[#A78BFA] disabled:opacity-35"
                        >
                          <Shuffle className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={plCount === 0}
                          onClick={() => onPlayPlaylist(pl, 0, false)}
                          title="Putar Playlist"
                          aria-label="Putar Playlist"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#2DD4BF]/50 bg-[#2DD4BF]/15 text-[#2DD4BF] hover:bg-[#2DD4BF] hover:text-[#08080A] disabled:opacity-35"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deletePlaylist(pl.id);
                            await onChanged();
                          }}
                          title="Hapus playlist"
                          aria-label="Hapus playlist"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-transparent text-[#5A5A66] hover:border-[#FF455E]/40 hover:bg-[#1D1D22] hover:text-[#FF455E]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right: Selected Playlist Tracklist */}
              {activePlaylist && (
                <div className="flex flex-col rounded-2xl border border-white/[0.1] bg-[#141417] lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
                    <div className="min-w-0">
                      <div className="font-dotmatrix text-[10px] font-bold uppercase tracking-wider text-[#2DD4BF]">
                        TRACKLIST · {activeSongs.length} LAGU
                      </div>
                      <h2 className="truncate text-base font-extrabold text-[#F8F8FA]">
                        {activePlaylist.name}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={activeSongs.length === 0}
                        onClick={() => onPlayPlaylist(activePlaylist, 0, true)}
                        className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#A78BFA]/55 bg-[#A78BFA]/15 px-3.5 py-2 text-xs font-bold text-[#E9D5FF] hover:bg-[#A78BFA] hover:text-[#08080A] disabled:opacity-35"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                        <span>Putar Acak</span>
                      </button>
                      <button
                        type="button"
                        disabled={activeSongs.length === 0}
                        onClick={() => onPlayPlaylist(activePlaylist, 0, false)}
                        className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#2DD4BF] bg-[#2DD4BF] px-4 py-2 text-xs font-extrabold text-[#08080A] hover:bg-[#5EEAD4] disabled:opacity-35"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Putar Berurutan</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-4">
                    {activeSongs.length === 0 ? (
                      <p className="rounded-xl border-2 border-dashed border-white/[0.1] bg-[#1A1A20]/50 py-10 text-center text-xs text-[#9A9AA6]">
                        Playlist ini masih kosong. Buka tab Musik lalu klik ikon disc pada lagu
                        untuk menambahkannya.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activeSongs.map((song, idx) => {
                          const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
                          return (
                            <div
                              key={song.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#1A1A20]/85 px-3.5 py-2.5 transition-colors hover:border-white/[0.18] hover:bg-[#1E1E26]"
                            >
                              <button
                                type="button"
                                onClick={() => onPlayPlaylist(activePlaylist, idx, false)}
                                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                              >
                                <span className="w-6 font-dotmatrix text-xs font-bold text-[#38BDF8]">
                                  {(idx + 1).toString().padStart(2, '0')}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="truncate text-sm font-semibold text-[#F8F8FA] hover:text-[#22D3EE]">
                                      {song.title}
                                    </span>
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${
                                        isSynced ? 'bg-[#34D399]' : 'bg-[#FF455E]'
                                      }`}
                                    />
                                  </div>
                                  <div className="truncate text-xs text-[#34D399]">
                                    {song.artist || 'YouTube'}
                                  </div>
                                </div>
                              </button>

                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void onToggleFavorite(song.id)}
                                  title={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
                                  aria-label={
                                    song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'
                                  }
                                  className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[#2B2B31] ${
                                    song.isFavorite
                                      ? 'text-[#F59E0B]'
                                      : 'text-[#5A5A66] hover:text-[#F59E0B]'
                                  }`}
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${song.isFavorite ? 'fill-current' : ''}`}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayPlaylist(activePlaylist, idx, false)}
                                  className="cursor-pointer rounded-lg border border-white/[0.12] bg-[#24242C] px-2.5 py-1 text-[11px] font-semibold text-[#D4D4DC] hover:border-[#22D3EE]/50 hover:text-[#F8F8FA]"
                                >
                                  Studio
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await toggleSongInPlaylist(activePlaylist.id, song.id);
                                    await onChanged();
                                  }}
                                  title="Hapus dari playlist"
                                  aria-label="Hapus dari playlist"
                                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#5A5A66] hover:bg-[#2B2B31] hover:text-[#FF455E]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
