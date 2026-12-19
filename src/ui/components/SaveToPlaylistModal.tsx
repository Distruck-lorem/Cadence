import React, { useState } from 'react';
import { Check, Disc3, Plus } from 'lucide-react';
import { createPlaylist, toggleSongInPlaylist } from '../../core/storage/db';
import type { Playlist, Song } from '../../core/types';
import { OledModalShell } from './DotMatrixPrimitives';

interface SaveToPlaylistModalProps {
  song: Song;
  playlists: Playlist[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}

export const SaveToPlaylistModal: React.FC<SaveToPlaylistModalProps> = ({
  song,
  playlists,
  onChanged,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const handleToggle = async (playlistId: string) => {
    await toggleSongInPlaylist(playlistId, song.id);
    await onChanged();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await createPlaylist(newName.trim(), [song.id]);
      setNewName('');
      await onChanged();
    } finally {
      setCreating(false);
    }
  };

  return (
    <OledModalShell
      title="Simpan ke Playlist"
      subtitle={song.title}
      icon={<Disc3 className="h-4 w-4" />}
      variant="spectrum"
      onClose={onClose}
      maxWidthClass="sm:max-w-md"
    >
      <div className="flex-1 space-y-3.5 overflow-y-auto p-5">
        {playlists.length === 0 ? (
          <p className="py-5 text-center text-xs text-[#5A5A66]">
            Belum ada playlist. Buat playlist pertamamu di bawah ini!
          </p>
        ) : (
          <div className="space-y-2">
            {playlists.map((pl) => {
              const inPlaylist = pl.songIds.includes(song.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => void handleToggle(pl.id)}
                  className={`animate-stagger-in flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                    inPlaylist
                      ? 'border-[#34D399]/40 bg-[#1D1D22]'
                      : 'border-white/[0.06] bg-[#141417] hover:border-white/[0.14]'
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                      inPlaylist
                        ? 'border-[#34D399]/60 bg-[#34D399]/20 text-[#34D399] shadow-[0_0_8px_rgba(52,211,153,0.45)]'
                        : 'border-white/[0.12] bg-[#08080A]'
                    }`}
                  >
                    {inPlaylist && <Check className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#F8F8FA]">{pl.name}</div>
                    <div className="font-dotmatrix text-[11px] text-[#9A9AA6]">
                      {pl.songIds.length} LAGU
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleCreate} className="flex gap-2 border-t border-white/[0.07] pt-3.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Buat playlist baru..."
            className="flex-1 rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#2DD4BF]/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating || !newName.trim()}
            className="oled-pill inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#2DD4BF]/45 hover:bg-[#383842] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Buat</span>
          </button>
        </form>
      </div>
    </OledModalShell>
  );
};
