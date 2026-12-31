import React, { useMemo, useState } from 'react';
import { ClipboardPaste, ExternalLink, FileText, Globe, Loader2, Search } from 'lucide-react';
import {
  buildWebLyricsSearchUrls,
  searchLyricsMultiSource,
  type LrcLibTrack,
} from '../../core/lyrics/lrclib';
import { OledModalShell } from './DotMatrixPrimitives';

interface LyricsEditorModalProps {
  initialTitle: string;
  initialArtist: string;
  initialRawLyrics: string;
  videoId?: string;
  videoDuration?: number;
  onClose: () => void;
  onApplyLyrics: (
    rawLyrics: string,
    updatedMeta?: { title: string; artist: string; duration?: number }
  ) => void;
}

const SOURCE_BADGES: Record<string, { label: string; className: string }> = {
  lyricsplus: {
    label: 'LYRICS+',
    className: 'border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#F59E0B]',
  },
  simpmusic: {
    label: 'SIMP',
    className: 'border-[#2DD4BF]/45 bg-[#2DD4BF]/12 text-[#2DD4BF]',
  },
  'netease-word': {
    label: 'NETEASE',
    className: 'border-[#FF455E]/40 bg-[#FF455E]/10 text-[#FF455E]',
  },
  netease: {
    label: 'NETEASE',
    className: 'border-[#FF455E]/30 bg-[#FF455E]/10 text-[#FF455E]',
  },
  qqmusic: {
    label: 'QQ',
    className: 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]',
  },
  ytm: {
    label: 'YTM',
    className: 'border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]',
  },
  unison: {
    label: 'UNISON',
    className: 'border-[#A78BFA]/40 bg-[#A78BFA]/10 text-[#A78BFA]',
  },
  kugou: {
    label: 'KUGOU',
    className: 'border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]',
  },
  lrclib: {
    label: 'LRCLIB',
    className: 'border-white/[0.14] bg-[#141417] text-[#9A9AA6]',
  },
  'lrclib-itunes': {
    label: 'iTUNES',
    className: 'border-[#A78BFA]/35 bg-[#A78BFA]/10 text-[#A78BFA]',
  },
  'lrclib-retimed': {
    label: 'RETIMED',
    className: 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]',
  },
  'lyrics.ovh': {
    label: 'WEB',
    className: 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]',
  },
};

function getFirstLyricSample(track: LrcLibTrack): { preview: string; lineCount: number } {
  const raw = track.syncedLyrics || track.plainLyrics || '';
  const cleanLines = raw
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/\[[^\]]*\]/g, '')
        .replace(/<[^>]*>/g, '')
        .trim()
    )
    .filter((l) => l.length > 0);
  return {
    preview: cleanLines[0] ?? '',
    lineCount: cleanLines.length,
  };
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const LyricsEditorModal: React.FC<LyricsEditorModalProps> = ({
  initialTitle,
  initialArtist,
  initialRawLyrics,
  videoId,
  videoDuration,
  onClose,
  onApplyLyrics,
}) => {
  const [tab, setTab] = useState<'search' | 'paste'>('search');
  const [titleQuery, setTitleQuery] = useState(initialTitle);
  const [artistQuery, setArtistQuery] = useState(initialArtist);
  const [results, setResults] = useState<LrcLibTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [pasteText, setPasteText] = useState(initialRawLyrics);
  const [clipboardMsg, setClipboardMsg] = useState<string | null>(null);

  const webUrls = useMemo(
    () => buildWebLyricsSearchUrls(titleQuery || initialTitle, artistQuery || initialArtist),
    [titleQuery, artistQuery, initialTitle, initialArtist]
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setSearchError(null);
    setHasSearched(true);
    try {
      const tracks = await searchLyricsMultiSource({
        trackName: titleQuery.trim() || undefined,
        artistName: artistQuery.trim() || undefined,
        query: !artistQuery.trim() ? titleQuery.trim() : undefined,
        videoId,
        targetDuration: videoDuration,
      });
      setResults(tracks.slice(0, 15));
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Gagal mencari lirik di database web.');
    } finally {
      setSearching(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    setClipboardMsg(null);
    try {
      if (!navigator.clipboard?.readText) {
        setClipboardMsg('Browser tidak mendukung baca clipboard otomatis. Tekan Ctrl+V di kotak.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardMsg('Clipboard masih kosong. Salin lirik atau isi file .lrc terlebih dahulu.');
        return;
      }
      setPasteText(text);
      setTab('paste');
    } catch {
      setClipboardMsg('Izin clipboard diblokir browser. Tekan Ctrl+V di kotak di bawah.');
    }
  };

  const handlePickTrack = (track: LrcLibTrack) => {
    const raw = track.syncedLyrics || track.plainLyrics || '';
    if (!raw.trim()) return;
    onApplyLyrics(raw, {
      title: track.trackName || titleQuery,
      artist: track.artistName || artistQuery,
      duration: track.duration,
    });
  };

  return (
    <OledModalShell
      title="Cari / Edit Lirik"
      subtitle="Lyrics+ · Unison · SimpMusic · NetEase · QQ · YTM · KuGou · LRCLIB"
      icon={<FileText className="h-4 w-4" />}
      variant="spectrum"
      onClose={onClose}
      maxWidthClass="sm:max-w-xl"
    >
      {/* Clean Segmented Pill Tabs */}
      <div className="border-b border-white/[0.07] px-5 py-3">
        <div className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.06] bg-[#1D1D22] p-1">
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`oled-pill inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
              tab === 'search'
                ? 'bg-[#2B2B31] text-[#F8F8FA]'
                : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <Search className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>Cari Multi-Sumber</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('paste')}
            className={`oled-pill inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold ${
              tab === 'paste'
                ? 'bg-[#2B2B31] text-[#F8F8FA]'
                : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <FileText className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>Tempel .LRC / Teks</span>
          </button>
        </div>
      </div>

      {tab === 'search' ? (
        <div className="flex flex-1 flex-col overflow-hidden p-5">
          <form onSubmit={handleSearch} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <input
              type="text"
              placeholder="Judul lagu (mis. 晴天)"
              value={titleQuery}
              onChange={(e) => setTitleQuery(e.target.value)}
              className="rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2.5 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/50 focus:outline-none sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Artis (mis. Jay Chou)"
              value={artistQuery}
              onChange={(e) => setArtistQuery(e.target.value)}
              className="rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2.5 text-xs text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/50 focus:outline-none sm:col-span-2"
            />
            <button
              type="submit"
              disabled={searching || !titleQuery.trim()}
              className="oled-pill inline-flex items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-[#2B2B31] px-4 py-2.5 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
              ) : (
                <Search className="h-3.5 w-3.5 text-[#22D3EE]" />
              )}
              <span>Cari</span>
            </button>
          </form>

          {searchError && (
            <p className="mt-3 rounded-2xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-3.5 py-2.5 text-xs text-[#F8F8FA]">
              {searchError}
            </p>
          )}

          <div className="mt-3.5 flex-1 space-y-2 overflow-y-auto">
            {videoDuration && videoDuration > 0 ? (
              <div className="rounded-2xl border border-white/[0.06] bg-[#1D1D22]/70 px-3.5 py-2 text-xs text-[#9A9AA6]">
                Durasi video YouTube ini:{' '}
                <span className="font-dotmatrix font-bold text-[#38BDF8]">
                  {formatDuration(videoDuration)}
                </span>{' '}
                (pilih lirik dengan durasi terdekat agar sinkron)
              </div>
            ) : null}

            {!hasSearched && (
              <p className="py-6 text-center text-xs text-[#9A9AA6]">
                Cari otomatis di 9 sumber: Lyrics+ (Apple/QQ/Musixmatch), Unison, SimpMusic,
                NetEase, QQ Music, YouTube Music, KuGou, LRCLIB, dan iTunes. Kamu juga bisa tulis
                format &ldquo;Artis - Judul&rdquo; langsung di kolom judul.
              </p>
            )}
            {hasSearched && !searching && results.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#1D1D22]/45 p-5 text-center">
                <p className="text-xs font-medium text-[#F8F8FA]">
                  Belum ketemu di 9 sumber lirik (Lyrics+, Unison, SimpMusic, NetEase, QQ, YTM,
                  KuGou, LRCLIB).
                </p>
                <p className="mt-1 text-[11px] text-[#9A9AA6]">
                  Cari langsung di web lalu salin liriknya &amp; klik Tempel Clipboard:
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <a
                    href={webUrls.lrcGoogleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3.5 py-1.5 text-xs font-medium text-[#22D3EE] hover:bg-[#22D3EE]/20"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>Cari .LRC di Google</span>
                    <ExternalLink className="h-3 w-3 opacity-75" />
                  </a>
                  <a
                    href={webUrls.lyricsGoogleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-3.5 py-1.5 text-xs font-medium text-[#F8F8FA] hover:bg-[#383842]"
                  >
                    <Search className="h-3.5 w-3.5 text-[#9A9AA6]" />
                    <span>Cari Teks di Web</span>
                    <ExternalLink className="h-3 w-3 opacity-75" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard()}
                    className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-1.5 text-xs font-medium text-[#34D399] hover:bg-[#34D399]/20"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>Tempel Clipboard</span>
                  </button>
                </div>
              </div>
            )}
            {results.map((track) => {
              const hasSync = Boolean(track.syncedLyrics);
              const hasPlain = Boolean(track.plainLyrics);
              const isWord =
                Boolean(track.wordSynced) ||
                Boolean(track.syncedLyrics && /<\s*(?:\d{1,2}:)?\d{1,3}:\d{2}/.test(track.syncedLyrics));
              const isDurationMatch =
                hasSync &&
                Boolean(videoDuration && videoDuration > 0 && track.duration && Math.abs(track.duration - videoDuration) <= 3.5);
              const srcBadge = track.source ? SOURCE_BADGES[track.source] : undefined;
              const sample = getFirstLyricSample(track);
              return (
                <button
                  key={track.id}
                  type="button"
                  disabled={!hasSync && !hasPlain}
                  onClick={() => handlePickTrack(track)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[#1D1D22]/80 px-4 py-3 text-left transition hover:border-[#22D3EE]/35 hover:bg-[#1D1D22] disabled:opacity-35"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#F8F8FA]">
                      {track.trackName}
                    </div>
                    <div className="truncate text-xs text-[#9A9AA6]">
                      {track.artistName}
                      {track.albumName ? ` · ${track.albumName}` : ''}
                      {sample.lineCount > 0 ? ` · ${sample.lineCount} baris` : ''}
                    </div>
                    {sample.preview && (
                      <div className="hanzi-font mt-1 truncate text-[11px] text-[#5A5A66]">
                        {sample.preview}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                    <div className="flex items-center gap-1">
                      {isDurationMatch && (
                        <span className="rounded-md border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-1.5 py-0.5 font-dotmatrix text-[9px] font-bold text-[#22D3EE]">
                          COCOK
                        </span>
                      )}
                      {srcBadge && (
                        <span
                          className={`rounded-md border px-1.5 py-0.5 font-dotmatrix text-[9px] font-bold ${srcBadge.className}`}
                        >
                          {srcBadge.label}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-dotmatrix text-xs text-[#5A5A66]">
                        {formatDuration(track.duration)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-dotmatrix text-[10px] font-bold ${
                          isWord
                            ? 'border-[#22D3EE]/45 bg-[#22D3EE]/15 text-[#22D3EE]'
                            : hasSync
                              ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                              : 'border-white/[0.08] bg-[#141417] text-[#9A9AA6]'
                        }`}
                      >
                        {hasSync && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isWord
                                ? 'bg-[#22D3EE] shadow-[0_0_6px_#22D3EE]'
                                : 'bg-[#34D399] shadow-[0_0_6px_#34D399]'
                            }`}
                          />
                        )}
                        {isWord ? 'WORD' : hasSync ? 'SYNCED' : 'PLAIN'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {results.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-[#9A9AA6]">
                <span>Hasil kurang pas?</span>
                <div className="flex items-center gap-2">
                  <a
                    href={webUrls.lrcGoogleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#22D3EE] hover:underline"
                  >
                    <span>Cari .LRC di Google</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <span>·</span>
                  <a
                    href={webUrls.lyricsGoogleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#9A9AA6] hover:text-[#F8F8FA] hover:underline"
                  >
                    <span>Web Lyrics</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3.5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#9A9AA6]">
              Tempel lirik format <code className="font-mono-hud text-[#22D3EE]">.lrc</code> (mis.{' '}
              <code className="font-mono-hud text-[#F8F8FA]">[00:12.30]故事的小黄花</code>) atau teks
              biasa:
            </p>
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="oled-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3 py-1.5 text-[11px] font-medium text-[#22D3EE] hover:bg-[#22D3EE]/20"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Tempel dari Clipboard</span>
            </button>
          </div>
          {clipboardMsg && (
            <p className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-1.5 text-[11px] text-[#F59E0B]">
              {clipboardMsg}
            </p>
          )}
          <textarea
            rows={10}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="[00:12.30]故事的小黄花&#10;[00:16.50]从出生那一天就飘着"
            className="w-full flex-1 rounded-2xl border border-white/[0.08] bg-[#0D0D10] p-3.5 font-mono-hud text-xs leading-relaxed text-[#F8F8FA] placeholder-[#5A5A66] focus:border-[#22D3EE]/50 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="oled-pill rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!pasteText.trim()}
              onClick={() => onApplyLyrics(pasteText)}
              className="oled-pill rounded-full border border-white/[0.12] bg-[#2B2B31] px-5 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
            >
              Terapkan Lirik
            </button>
          </div>
        </div>
      )}
    </OledModalShell>
  );
};
