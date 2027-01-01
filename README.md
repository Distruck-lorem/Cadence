<div align="center">
  <img src="src-tauri/icons/128x128.png" alt="Cadence" width="88" height="88" />
  <h1>Cadence</h1>
  <p>
    Aplikasi belajar bahasa <strong>Mandarin (zh)</strong> dan <strong>Jepang (ja)</strong> berbasis lirik lagu YouTube &amp; YouTube Music dengan flashcard FSRS, kamus Indonesia offline, dan dukungan multi-platform (Web PWA, Windows Desktop, dan Android).
  </p>

  <p>
    <a href="https://cadence-two-blond.vercel.app">
      <img src="https://img.shields.io/badge/Web%20App-Live%20Demo-22D3EE?style=flat-square&logo=vercel&logoColor=08080A" alt="Live Demo" />
    </a>
    <a href="https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml">
      <img src="https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml/badge.svg" alt="Build Apps Status" />
    </a>
    <img src="https://img.shields.io/badge/version-0.1.0-18181B?style=flat-square" alt="Version 0.1.0" />
    <img src="https://img.shields.io/badge/platform-Web%20%7C%20Windows%20%7C%20Android-18181B?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React%2019-18181B?style=flat-square&logo=tauri&logoColor=22D3EE" alt="Tauri v2" />
  </p>

  <p>
    <a href="https://cadence-two-blond.vercel.app">Buka Web App</a>
    &nbsp;&middot;&nbsp;
    <a href="#download--instalasi">Download</a>
    &nbsp;&middot;&nbsp;
    <a href="#fitur">Fitur</a>
    &nbsp;&middot;&nbsp;
    <a href="#pintasan-keyboard">Shortcut</a>
    &nbsp;&middot;&nbsp;
    <a href="#build-dari-source">Build dari Source</a>
  </p>
</div>

---

## Download & Instalasi

Cadence berjalan secara **offline-first** tanpa perlu server pribadi. Semua lagu, playlist, deck, dan progres belajar tersimpan di perangkat, dengan opsi sinkronisasi cloud lintas perangkat.

| Platform | Format | Cara Mendapatkan |
| :--- | :--- | :--- |
| **Web / PWA** | Browser (Desktop & Mobile) | Buka [cadence-two-blond.vercel.app](https://cadence-two-blond.vercel.app), lalu pilih **Install App** atau **Add to Home Screen** |
| **Windows Desktop** | `.exe` / `.msi` (x64, Tauri v2) | Unduh artefak `Cadence-Windows-Installer` dari [GitHub Actions](https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml) atau halaman [Releases](https://github.com/Distruck-lorem/Cadence/releases) |
| **Android** | `.apk` (arm64 / `aarch64`) | Unduh artefak `Cadence-Android-APK` dari [GitHub Actions](https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml) atau halaman [Releases](https://github.com/Distruck-lorem/Cadence/releases) |

> **Instalasi Android:** Buka file `.apk` hasil unduhan dan izinkan *Install unknown apps* jika diminta sistem. Build Windows dan Android dikompilasi otomatis lewat GitHub Actions pada perubahan aplikasi native atau rilis tag `v*`.

---

## Fitur

### Music Player & Song Studio
- Tampilan full-screen dengan latar belakang adaptif dari sampul album dan toggle **Song | Video** yang tidak memutus pemutaran audio.
- Pencarian lirik paralel multi-sumber:
  - Backend native Rust (Windows & Android) mengambil kandidat dari **LyricsPlus**, **SimpMusic**, **NetEase Cloud Music**, **QQ Music**, dan **LRCLIB**.
  - Web API (`/api/lyrics`) menggabungkan **LyricsPlus**, **Unison**, **SimpMusic**, **NetEase**, **QQ Music**, **YouTube Music**, dan **KuGou**, dengan fallback **LRCLIB**, normalisasi metadata **iTunes Search API**, serta **Lyrics.ovh**.
- Sorotan gelombang per kata/huruf, penggeser sync offset (`-0.5s` hingga `+0.5s`), deteksi bagian melodi intro/interlude, loop per baris, kecepatan `0.5x` sampai `1.0x`, dan analisis **Tab Audio FFT** pada browser desktop.
- Editor lirik bawaan untuk memilih kandidat lain, menempel file `.lrc` atau teks manual, serta mencari sumber eksternal.

### Kamus Indonesia Offline & Bedah Karakter
- Dukungan **Mandarin (`zh`)** dengan Pinyin bernada, kamus **CC-CEDICT** (Simplified & Traditional), dekomposisi radikal Kangxi berbahasa Indonesia, dan pemecahan komponen Hanzi.
- Dukungan **Jepang (`ja`)** dengan Hepburn Romaji, kamus **JMdict**, **KANJIDIC**, dan rincian komponen Kanji.
- Klik satu huruf atau seret beberapa karakter bersebelahan (*drag-to-translate*) di Song Studio maupun Flashcard Review untuk menggabungkan frasa dan memeriksa artinya dalam bahasa Indonesia.

### Pustaka Musik, Playlist & Impor YouTube
- Tampilan terpisah untuk **Musik**, **Playlist**, dan **Favorit** dengan pencarian judul/artis.
- Deteksi duplikat lagu otomatis yang memprioritaskan versi dengan lirik tersinkronisasi.
- Pemutaran playlist berurutan (*auto-next*), mode **Shuffle**, mode **Repeat**, dan *auto-skip* saat video diblokir embed.
- Tempel URL video atau playlist YouTube langsung, atau masuk dengan akun **Google / YouTube** untuk mengimpor daftar putar pribadi dan *Liked Music*.

### Flashcard FSRS & Streak Calendar
- Buat deck kosakata atau kalimat dari lagu (filter duplikat otomatis), kelompokkan berdasarkan `Recent`, `Favorite`, `Mandarin`, dan `Jepang`, atau gabungkan beberapa deck secara seimbang melalui **Gabung Deck**.
- Antrean review memprioritaskan kartu `Learn` yang timernya sudah habis, lalu `Review`, baru kemudian `New`.
- Klip audio lagu asli (diputar di latar belakang tanpa menutupi kartu pada layar mobile) dan TTS lambat muncul setelah menekan **Tampilkan Arti**. Mode **Latihan Bebas** juga tersedia tanpa mengubah jadwal SRS.
- **Streak Calendar** menandai hari aktif setelah menghafal 10 kata unik dengan penilaian `Easy`.

| Rating | Fase `New` | Fase `Learn` / `Relearning` | Fase `Review` |
| :--- | :--- | :--- | :--- |
| `Again` | 1 menit (timer nyata) | 1 menit (timer nyata) | 1 menit (kembali ke `Relearning`) |
| `Hard` | 5 menit | 5 menit | `1 hr`, lalu `×1.2` hari |
| `Good` | 10 menit | 1 hari (lulus ke `Review`) | `2 hr -> 4 hr -> ×1.8` hari |
| `Easy` | 1 hari (lulus ke `Review`) | 1 hari (lulus ke `Review`) | `3 -> 7 -> 14 -> 30 -> 60 hr -> ×1.6` (maks 365 hr) |

### Akun Cloud, Backup & Notifikasi
- Data lokal disimpan di IndexedDB (`Dexie`) dengan fitur **Export / Import JSON** di menu Pengaturan.
- Login opsional dengan Email/Password atau **Google / YouTube** via **Neon Better Auth** untuk sinkronisasi lintas perangkat (*Last-Write-Wins*, *tombstone* hapus, dan gabungan streak harian).
- Pengingat review harian opsional melalui Web Push dan Vercel Schedules (`api/push-cron.ts`).

---

## Pintasan Keyboard

| Halaman | Tombol | Aksi |
| :--- | :--- | :--- |
| **Song Studio** | `Space` | Putar / Jeda audio |
| **Flashcard Review** | `Space` / `Enter` | Tampilkan arti kartu |
| **Flashcard Review** | `1` / `2` / `3` / `4` | Nilai kartu: `Again` / `Hard` / `Good` / `Easy` |

---

## Tech Stack

| Lapisan | Teknologi |
| :--- | :--- |
| **Frontend & UI** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4, Lucide Icons |
| **Desktop & Mobile Native** | Rust, Tauri v2 (`reqwest` + `rustls`, `tokio`) |
| **Offline Storage & PWA** | Dexie (IndexedDB), `vite-plugin-pwa` (Workbox), Media Session API |
| **Spaced Repetition** | `ts-fsrs` dengan penjadwalan timer nyata |
| **Cloud & API (Opsional)** | Vercel Functions & Schedules, Neon Postgres, `@neon/neon-js`, `web-push` |
| **Pengujian & CI** | Vitest, Cargo Test, GitHub Actions |

---

## Build dari Source

### Prasyarat
- **Web / PWA:** Node.js 20+ dan npm.
- **Windows Desktop:** Rust (`rustup`) dan Visual Studio Build Tools (C++ & Windows 10/11 SDK).
- **Android APK:** Java 21 (Temurin), Android SDK (API 36/37), NDK `27.2.12479018`, dan Rust target `aarch64-linux-android`.

### Menjalankan Versi Web

```bash
git clone https://github.com/Distruck-lorem/Cadence.git
cd Cadence
npm install
npm run dev
```

### Build Aplikasi Native (Tauri v2)

```bash
# Mode development desktop
npm run tauri:dev

# Build installer Windows (.exe / .msi)
npm run tauri:build

# Inisialisasi & build Android APK (arm64)
npm run tauri:android:init
npm run tauri:android:build
```

### Pengujian

```bash
# Unit test frontend & SRS engine (Vitest)
npm test

# Type-check & production bundle
npm run build

# Unit test backend lirik native (Rust)
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

---

<details>
<summary><strong>Konfigurasi Environment Variables &amp; Deploy</strong></summary>

Aplikasi tetap berjalan penuh secara lokal tanpa file `.env`. Variabel di bawah hanya diperlukan untuk mengaktifkan sinkronisasi cloud, impor playlist YouTube Data API v3, atau pengingat Web Push.

Salin `.env.example` menjadi `.env`:

| Variabel | Scope | Kegunaan |
| :--- | :--- | :--- |
| `VITE_NEON_AUTH_URL` | Client & CI Vars | Endpoint Neon Managed Better Auth |
| `VITE_NEON_DATA_API_URL` | Client & CI Vars | Endpoint Neon Postgres REST Data API |
| `VITE_GOOGLE_CLIENT_ID` | Client & CI Vars (Opsional) | OAuth Client ID untuk impor playlist via YouTube Data API v3 |
| `VITE_VAPID_PUBLIC_KEY` | Client (Opsional) | Public key langganan Web Push |
| `VAPID_PRIVATE_KEY` | Server Only (Vercel) | Private key pengiriman Web Push (jangan masuk ke bundle client) |
| `VAPID_SUBJECT` | Server Only (Vercel) | Identitas pengirim Web Push (mis. `https://domain-anda.vercel.app`) |
| `DATABASE_URL` | Server Only (Vercel) | Connection string Postgres untuk cron pengingat Web Push |

**Deploy Web ke Vercel:**
1. Import repository ke Vercel dengan preset **Vite**.
2. Isi variabel environment di atas pada **Project Settings -> Environment Variables**.
3. Daftarkan domain production Vercel (serta `http://tauri.localhost` dan `https://tauri.localhost` untuk aplikasi Tauri) di **Trusted Domains** pada dashboard Neon Auth.

**Menyertakan Cloud Sync pada Build APK / EXE (GitHub Actions):**
Tambahkan `VITE_NEON_AUTH_URL`, `VITE_NEON_DATA_API_URL`, dan `VITE_GOOGLE_CLIENT_ID` di **Settings -> Secrets and variables -> Actions -> Variables**, lalu jalankan ulang workflow **Build Cadence Apps**.

</details>

<details>
<summary><strong>Struktur Proyek</strong></summary>

```text
├── .github/workflows/     # CI otomatis build Android APK & Windows EXE
├── api/                   # Vercel Functions (multi-source lyrics proxy & Web Push cron)
├── public/
│   ├── data/              # Dataset kamus & dekomposisi lokal (zh/ja)
│   └── icon.svg
├── scripts/
│   └── prepare-datasets.mjs
├── src/
│   ├── core/
│   │   ├── audio/         # Web Audio Graph FFT & DSP analyzer
│   │   ├── cloud/         # Neon Auth/Sync (LWW), Google & YouTube OAuth helper
│   │   ├── deck-builder/  # Pembuat deck & balanced deck merger
│   │   ├── language/      # Adapter Mandarin & Jepang, radikal Indonesia, Romaji
│   │   ├── lyrics/        # Parser LRC, fetcher multi-sumber, kamus & gloss Indonesia
│   │   ├── platform/      # Bridge deteksi & command native Tauri v2
│   │   ├── player/        # Parser YouTube/YT Music, kontrol layout Studio
│   │   ├── srs/           # Penjadwalan FSRS timer nyata & streak engine
│   │   ├── storage/       # IndexedDB (Dexie)
│   │   ├── tts/           # Web Speech API TTS
│   │   └── __tests__/     # Unit test (Vitest)
│   └── ui/
│       ├── components/    # MiniPlayer, LyricLineRow, WordInspector, modals
│       ├── hooks/         # YouTube player, audio FFT, drag-merge, back-button, Media Session
│       └── pages/         # Home, Song Studio, Musik/Playlist, Decks, Flashcard
└── src-tauri/             # Aplikasi native Rust Tauri v2 (Desktop & Android)
    ├── capabilities/      # Izin runtime Tauri (default & desktop)
    ├── icons/             # Ikon aplikasi multi-resolusi
    ├── src/
    │   ├── lib.rs         # Command Tauri (lyrics native, login YT, window controls)
    │   ├── lyrics.rs      # Fetcher lirik paralel Rust + unit test
    │   └── main.rs
    └── tauri.conf.json
```

</details>
