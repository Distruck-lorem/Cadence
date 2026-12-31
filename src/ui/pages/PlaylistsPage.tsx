import React, { useEffect, useMemo, useState } from 'react';
import { Disc3, Music2, Play, Plus, Shuffle, Star, Trash2, X } from 'lucide-react';
import { createPlaylist, deletePlaylist, toggleSongInPlaylist } from '../../core/storage/db';
import type { Playlist, Song } from '../../core/types';
import { DotMatrixCounter } from '../components/DotMatrixPrimitives';

interface PlaylistsPageProps {
  playlists: Playlist[];
  songs: Song[];
  initialSelectedId?: string | null;
  onPlayPlaylist: (playlist: Playlist, startIndex?: number, shuffle?: boolean) => void;
  onOpenSong: (song: Song) => void;
  onToggleFavorite: (songId: string) => Promise<void>;
  onSaveToPlaylist: (song: Song) => void;
  onDeleteSong: (songId: string) => Promise<void>;
  onChanged: () => Promise<void>;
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
  onChanged,
}) => {
  const [musicFilter, setMusicFilter] = useState<'all' | 'favorites'>('all');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    initialSelectedId ?? playlists[0]?.id ?? null
  );

  useEffect(() => {
    if (initialSelectedId && playlists.some((p) => p.id === initialSelectedId)) {
      setSelectedPlaylistId(initialSelectedId);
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

  const visibleSongs = useMemo(
    () => (musicFilter === 'favorites' ? favoriteSongs : songs),
    [musicFilter, favoriteSongs, songs]
  );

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

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-28 lg:pb-10">
      {/* SECTION 1: Daftar Musik Tersimpan (Salin & Tempel) + Favorit */}
      <section className="rounded-[22px] border border-white/[0.07] bg-[#141417] p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#F8F8FA] sm:text-xl">
              <Music2 className="h-5 w-5 text-[#22D3EE]" />
              <span>Daftar Musik</span>
              <DotMatrixCounter
                value={songs.length}
                chromatic={false}
                animated={false}
                className="text-sm text-[#5A5A66]"
              />
            </h1>
            <p className="mt-1 text-xs text-[#9A9AA6]">
              Semua lagu yang pernah kamu salin dan tempel dari YouTube / YouTube Music.
            </p>
          </div>

          <div className="inline-flex self-start rounded-full border border-white/[0.08] bg-[#1D1D22] p-1 text-xs sm:self-auto">
            <button
              type="button"
              onClick={() => setMusicFilter('all')}
              className={`rounded-full px-3.5 py-1.5 font-medium transition ${
                musicFilter === 'all'
                  ? 'bg-[#2B2B31] text-[#F8F8FA]'
                  : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
              }`}
            >
              Semua ({songs.length})
            </button>
            <button
              type="button"
              onClick={() => setMusicFilter('favorites')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition ${
                musicFilter === 'favorites'
                  ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'text-[#9A9AA6] hover:text-[#F59E0B]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${favoriteSongs.length > 0 ? 'fill-current text-[#F59E0B]' : ''}`} />
              <span>Favorit ({favoriteSongs.length})</span>
            </button>
          </div>
        </div>

        {visibleSongs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.08] bg-[#1D1D22]/40 px-6 py-10 text-center">
            <p className="text-sm font-semibold text-[#F8F8FA]">
              {musicFilter === 'favorites'
                ? 'Belum ada lagu favorit.'
                : 'Belum ada musik tersimpan.'}
            </p>
            <p className="mt-1.5 text-xs text-[#9A9AA6]">
              {musicFilter === 'favorites'
                ? 'Tekan ikon bintang pada lagu untuk menambahkannya ke daftar favorit.'
                : 'Tempel link YouTube atau YouTube Music di halaman Home untuk menyimpan lagu ke sini.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {visibleSongs.map((song) => {
              const inAnyPlaylist = playlists.some((pl) => pl.songIds.includes(song.id));
              const isDemo = song.videoId.startsWith('demo_');
              const thumbUrl = !isDemo
                ? song.thumbnailUrl || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`
                : null;
              const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
              const langBadge = (song.language ?? 'zh').toUpperCase();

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
                    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#08080A]">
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
                          title={isSynced ? 'Lirik tersinkronisasi' : 'Lirik belum tersinkronisasi'}
                          className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${
                            isSynced
                              ? 'bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                              : 'bg-[#FF455E]'
                          }`}
                        />
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span className="truncate text-xs font-medium text-[#34D399]">
                          {song.artist || 'YouTube'}
                        </span>
                        <span className="shrink-0 rounded-full border border-white/[0.08] bg-[#141417] px-1.5 py-0.5 font-dotmatrix text-[9px] text-[#9A9AA6]">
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

      {/* SECTION 2: Playlist Sendiri */}
      <section className="space-y-4">
        <div className="flex flex-col gap-4 rounded-[22px] border border-white/[0.07] bg-[#141417] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#F8F8FA] sm:text-xl">
              <Disc3 className="h-5 w-5 text-[#2DD4BF]" />
              <span>Playlist</span>
              <DotMatrixCounter
                value={playlists.length}
                chromatic={false}
                animated={false}
                className="text-sm text-[#5A5A66]"
              />
            </h2>
            <p className="mt-1 text-xs text-[#9A9AA6]">
              Susun lagu-lagu pilihanmu ke dalam playlist dan putar secara berurutan.
            </p>
          </div>

          <form onSubmit={handleCreatePlaylist} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama playlist baru..."
              className="w-full rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#2DD4BF]/50 focus:outline-none sm:w-52"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#2DD4BF]/40 hover:bg-[#383842] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Playlist Baru</span>
            </button>
          </form>
        </div>

        {playlists.length === 0 ? (
          <div className="rounded-[22px] border border-dashed border-white/[0.08] bg-[#141417]/60 p-10 text-center">
            <p className="text-sm font-semibold text-[#F8F8FA]">Belum ada playlist tersimpan.</p>
            <p className="mt-1.5 text-xs text-[#9A9AA6]">
              Buat playlist baru di atas, atau klik ikon disc di daftar musik untuk menyimpannya.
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
                    className={`flex items-center justify-between gap-2 rounded-2xl border bg-[#141417] p-3.5 transition-colors ${
                      isSelected
                        ? 'border-[#2DD4BF]/40'
                        : 'border-white/[0.07] hover:border-white/[0.14]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          isSelected
                            ? 'border-[#2DD4BF]/40 bg-[#2B2B31] text-[#2DD4BF]'
                            : 'border-white/[0.06] bg-[#1D1D22] text-[#9A9AA6]'
                        }`}
                      >
                        <Disc3 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#F8F8FA]">{pl.name}</div>
                        <div className="mt-0.5 font-dotmatrix text-[11px] text-[#9A9AA6]">
                          {plCount} TRACK{plCount === 1 ? '' : 'S'}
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
                        className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.1] bg-[#1D1D22] text-[#9A9AA6] hover:border-[#A78BFA]/50 hover:bg-[#2B2B31] hover:text-[#A78BFA] disabled:opacity-35"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={plCount === 0}
                        onClick={() => onPlayPlaylist(pl, 0, false)}
                        title="Putar Playlist"
                        aria-label="Putar Playlist"
                        className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.1] bg-[#2B2B31] text-[#F8F8FA] hover:border-[#2DD4BF]/50 hover:bg-[#383842] disabled:opacity-35"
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
                        className="oled-pill rounded-xl p-2 text-[#5A5A66] hover:bg-[#1D1D22] hover:text-[#FF455E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Tracklist Card */}
            {activePlaylist && (
              <div className="flex flex-col rounded-[22px] border border-white/[0.07] bg-[#141417] lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
                  <div className="min-w-0">
                    <div className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#2DD4BF]">
                      TRACKLIST
                    </div>
                    <h3 className="truncate text-base font-bold text-[#F8F8FA]">
                      {activePlaylist.name}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeSongs.length === 0}
                      onClick={() => onPlayPlaylist(activePlaylist, 0, true)}
                      className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/35 bg-[#A78BFA]/12 px-3.5 py-2 text-xs font-semibold text-[#E9D5FF] hover:border-[#A78BFA]/60 hover:bg-[#A78BFA]/20 disabled:opacity-35"
                    >
                      <Shuffle className="h-3.5 w-3.5 text-[#A78BFA]" />
                      <span>Putar Acak</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeSongs.length === 0}
                      onClick={() => onPlayPlaylist(activePlaylist, 0, false)}
                      className="oled-pill inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#F59E0B]/45 hover:bg-[#383842] disabled:opacity-35"
                    >
                      <Play className="h-3.5 w-3.5 fill-current text-[#2DD4BF]" />
                      <span>Putar Berurutan</span>
                    </button>
                  </div>
                </div>

                <div className="p-4">
                  {activeSongs.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-white/[0.08] bg-[#1D1D22]/40 py-10 text-center text-xs text-[#5A5A66]">
                      Playlist ini masih kosong. Klik ikon disc pada lagu di Daftar Musik untuk menambahkan.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {activeSongs.map((song, idx) => (
                        <div
                          key={song.id}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-[#1D1D22]/80 px-3.5 py-2.5 transition-colors hover:border-white/[0.14] hover:bg-[#1D1D22]"
                        >
                          <button
                            type="button"
                            onClick={() => onPlayPlaylist(activePlaylist, idx)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <span className="w-6 font-dotmatrix text-xs font-bold text-[#38BDF8]">
                              {(idx + 1).toString().padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-[#F8F8FA] hover:text-[#22D3EE]">
                                {song.title}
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
                              className={`oled-pill rounded-xl p-1.5 transition hover:bg-[#2B2B31] ${
                                song.isFavorite
                                  ? 'text-[#F59E0B]'
                                  : 'text-[#5A5A66] hover:text-[#F59E0B]'
                              }`}
                            >
                              <Star className={`h-3.5 w-3.5 ${song.isFavorite ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPlayPlaylist(activePlaylist, idx)}
                              className="oled-pill rounded-full border border-white/[0.08] bg-[#2B2B31] px-3 py-1 text-[11px] font-medium text-[#9A9AA6] hover:text-[#F8F8FA]"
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
                              className="oled-pill rounded-xl p-1.5 text-[#5A5A66] hover:bg-[#2B2B31] hover:text-[#FF455E]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
