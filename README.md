# Cadence

Web app / PWA **local-first** untuk belajar bahasa **Mandarin (`zh`)** dan **Jepang (`ja`)** langsung dari lagu **YouTube** / **YouTube Music** — lengkap dengan lirik tersinkronisasi, terjemahan bahasa Indonesia, bedah kata & radikal huruf, playlist berurutan, flashcard spaced-repetition berbasis timer nyata, streak harian, serta autentikasi & sinkronisasi lintas perangkat via **Neon**.

**Live Demo:** https://cadence-two-blond.vercel.app

---

## Fitur Utama

### Song Studio & Lirik Tersinkronisasi
- **Input Lagu & Playlist YouTube / YT Music:** Tempel URL video atau playlist untuk memuat audio via YouTube IFrame Player (tetap bisa diputar di latar belakang saat pindah tab).
- **Auto-Fetch Lirik Multi-Sumber:** Mencari lirik otomatis dari **LRCLIB** → normalisasi metadata via **iTunes Search API** → fallback teks **Lyrics.ovh**, serta editor lirik manual (cari ulang, tempel `.lrc` / teks, dan link pencarian web 1-klik).
- **Dukungan Multi-Bahasa (`zh` & `ja`):**
  - **Mandarin:** Pinyin, kamus CC-CEDICT (Simplified & Traditional), dekomposisi radikal & komponen Hanzi.
  - **Jepang:** Hepburn Romaji, kamus JMdict, KANJIDIC, dan komponen Kanji.
- **Sinkronisasi & Deteksi Melodi:** Sweep per-baris / per-kata, kontrol offset sync (`-0.5s` / `-0.1s` / `+0.1s` / `+0.5s`), deteksi bagian intro/interlude/outro, serta opsi **Audio FFT** (Web Audio API `AnalyserNode` via Tab Audio Capture pada browser desktop).
- **Drag-to-Translate:** Seret beberapa huruf/kata bersebelahan di lirik maupun di mode flashcard untuk menggabungkannya dan melihat arti frasa gabungan serta rincian radikal/komponennya.
- **Kontrol Pemutaran & Mobile UX:** Loop per baris, atur kecepatan (`0.5x`–`1.0x`), slider volume, Media Session API (kontrol layar kunci), serta dukungan tombol **Back** native di HP setelah menutup sheet/modal hasil drag.

### Musik, Favorit & Playlist
- **Daftar Musik & Favorit:** Menyimpan riwayat lagu yang pernah dibuka dan menandai lagu favorit (bintang).
- **Playlist Berurutan (Auto-Next):** Buat playlist sendiri atau impor playlist YouTube, lengkap dengan **auto-next** sinkron (ramah autoplay mobile), mode **Repeat**, dan auto-skip jika ada video yang diblokir embed.

### Flashcard SRS, Timer Nyata & Streak
- **Deck Builder & Merge:** Buat deck **Kosakata** atau **Kalimat** dari lagu (otomatis filter duplikat) atau gabungkan beberapa deck secara seimbang (`Gabung Deck`).
- **Tiga Fase Belajar (`New` / `Learn` / `Review`):**
  - **`Again`** → timer nyata **1 menit** (`60 detik`).
  - **`Hard`** → **5 menit** di `New`/`Learn`, `×1.2` hari di `Review`.
  - **`Good`** → **10 menit** di `New`, lulus ke **1 hari** dari `Learn`, `×1.8` hari di `Review`.
  - **`Easy`** → progres inkremental: **1 hr → 3 hr → 7 hr → 14 hr → 1 bln (30 hr) → 2 bln (60 hr) → ×1.6** (maks 365 hari).
- **Live Timer Queue:** Kartu jangka pendek menunggu berdasarkan jam nyata (`dueAt`), dengan hitungan mundur live di header dan layar tunggu otomatis (plus tombol **Ulangi Sekarang** jika ingin mempercepat).
- **Prioritas Antrean:** `Learn` (timer habis dulu) → `Review` → `New`.
- **Anti-Cheat & Audio Review:** Klip lagu asli dan TTS lambat baru muncul setelah menekan **Tampilkan Arti**; tersedia juga mode **Latihan Bebas**.
- **Streak Calendar:** Hari aktif terhitung setelah menghafal **10 kata unik** yang diberi rating **`Easy`**.

### Akun Cloud & Backup Lokal
- **Mode Lokal (Offline-First):** Semua lagu, deck, flashcard, playlist, pengaturan, dan streak tersimpan di IndexedDB (`Dexie`). Tersedia juga **Export / Import JSON** di menu Pengaturan.
- **Neon Auth & Cloud Sync (Opsional):** Masuk / Daftar dengan email & password menggunakan **Neon Managed Better Auth + Data API** untuk sinkronisasi lintas perangkat (laptop ↔ HP) dengan penggabungan *Last-Write-Wins*, *tombstone* hapus, dan union streak harian.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, `lucide-react`
- **PWA:** `vite-plugin-pwa` (Workbox precache & Media Session API)
- **Storage Lokal:** IndexedDB via `dexie`
- **SRS Engine:** `ts-fsrs` dengan penjadwalan timer nyata & progres `Easy` inkremental
- **Cloud Auth & Sync:** `@neon/neon-js` (Neon Auth + Postgres Data API + RLS)
- **Testing:** Vitest

---

## Struktur Folder

```text
├── public/
│   ├── data/              # Dataset kamus & dekomposisi lokal (zh/ja)
│   └── icon.svg
├── scripts/
│   └── prepare-datasets.mjs
└── src/
    ├── core/
    │   ├── audio/         # Web Audio Graph FFT & DSP analyzer
    │   ├── cloud/         # Neon client, sync metadata, LWW merge & sync engine
    │   ├── deck-builder/  # Pembuat deck & balanced deck merger
    │   ├── language/      # Adapter Mandarin & Jepang, radikal, konversi Romaji
    │   ├── lyrics/        # Parser LRC, multi-source fetcher, translator
    │   ├── player/        # Parser URL & metadata YouTube / YouTube Music
    │   ├── srs/           # Penjadwalan SRS timer nyata & streak engine
    │   ├── storage/       # IndexedDB (Dexie)
    │   ├── tts/           # Web Speech API TTS
    │   └── __tests__/     # Unit test (Vitest)
    └── ui/
        ├── components/    # Player, WordInspector, modal akun/pengaturan/lirik/deck
        ├── hooks/         # YouTube player, audio graph, drag-merge, back-button, media session
        └── pages/         # Home, Song Studio, Musik/Playlist, Decks, Flashcard
```

---

## Menjalankan Secara Lokal

### Prasyarat
- Node.js 18+ (disarankan Node 20+)
- npm

### Instalasi

```bash
npm install
```

### Environment Variables (Opsional — untuk Akun Cloud & Sync)

Salin `.env.example` menjadi `.env`, lalu isi endpoint Neon Auth dan Neon Data API milikmu:

```env
VITE_NEON_AUTH_URL=https://ep-xxx.neonauth.ap-southeast-1.aws.neon.tech/neondb/auth
VITE_NEON_DATA_API_URL=https://ep-xxx.apirest.ap-southeast-1.aws.neon.tech/neondb/rest/v1
```

> Aplikasi tetap berjalan penuh secara **lokal (offline-first)** tanpa file `.env` — tab **Profil Lokal** dan fitur Export/Import JSON tetap tersedia. Jangan commit file `.env` ke repository.

### Perintah Tersedia

| Perintah | Deskripsi |
| :--- | :--- |
| `npm run dev` | Menjalankan server pengembangan Vite |
| `npm run build` | Type-check (`tsc -b`) dan build production + PWA |
| `npm run preview` | Pratinjau hasil build production secara lokal |
| `npm test` | Menjalankan unit test dengan Vitest |
| `npm run prepare-data` | Menyiapkan dataset kamus & radikal lokal (`scripts/prepare-datasets.mjs`) |

---

## Deploy ke Vercel

1. Hubungkan repository ini ke **Vercel** (preset framework: `Vite`).
2. Jika menggunakan fitur akun cloud, tambahkan environment variables berikut di **Project Settings → Environment Variables** (`Production` / `Preview` / `Development`):
   - `VITE_NEON_AUTH_URL`
   - `VITE_NEON_DATA_API_URL`
3. Daftarkan domain production Vercel ke **Trusted Domains** di dashboard **Neon Auth**.
4. Deploy / push ke branch `main`.
