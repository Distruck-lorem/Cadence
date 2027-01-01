<div align="center">
  <img src="src-tauri/icons/128x128.png" alt="Cadence" width="88" height="88" />
  <h1>Cadence</h1>
  <p>
    Aplikasi belajar bahasa <strong>Mandarin (ZH)</strong> dan <strong>Jepang (JA)</strong> lewat lirik lagu YouTube &amp; YouTube Music dengan kamus bahasa Indonesia, bedah karakter, dan flashcard SRS lintas perangkat.
  </p>

  <p>
    <a href="https://cadence-two-blond.vercel.app">
      <img src="https://img.shields.io/badge/Web%20App-Buka%20Sekarang-22D3EE?style=flat-square&logo=googlechrome&logoColor=08080A" alt="Buka Web App" />
    </a>
    <a href="https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml">
      <img src="https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml/badge.svg" alt="Build Status" />
    </a>
    <img src="https://img.shields.io/badge/version-0.1.0-18181B?style=flat-square" alt="Version 0.1.0" />
    <img src="https://img.shields.io/badge/platform-Web%20%7C%20Windows%20%7C%20Android-18181B?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/bahasa-Mandarin%20%7C%20Jepang-18181B?style=flat-square" alt="Languages" />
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
    <a href="#dukungan--kontribusi">Kontribusi</a>
  </p>
</div>

---

## Download & Instalasi

Cadence dapat digunakan langsung melalui browser maupun diinstal sebagai aplikasi native di Windows dan Android. Semua data belajar tersimpan otomatis secara lokal dan bisa disinkronkan antar perangkat dengan akun.

| Platform | Paket | Cara Instalasi |
| :--- | :--- | :--- |
| **Web / PWA** | Browser Desktop & Mobile | Buka [cadence-two-blond.vercel.app](https://cadence-two-blond.vercel.app), lalu pilih **Install App** atau **Add to Home Screen** |
| **Windows** | Installer `.exe` / `.msi` (64-bit) | Unduh dari halaman [Releases](https://github.com/Distruck-lorem/Cadence/releases) atau artefak terbaru `Cadence-Windows-Installer` di [Actions](https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml) |
| **Android** | Paket `.apk` (`arm64`) | Unduh dari halaman [Releases](https://github.com/Distruck-lorem/Cadence/releases) atau artefak terbaru `Cadence-Android-APK` di [Actions](https://github.com/Distruck-lorem/Cadence/actions/workflows/build-apps.yml) |

> **Catatan instalasi Android:** Setelah mengunduh file `.apk`, buka file tersebut dan aktifkan izin *Install unknown apps* jika diminta oleh sistem Android.

---

## Fitur

### Music Player & Lirik Tersinkronisasi
- Tampilan full-screen dengan latar belakang adaptif dari sampul album serta switch cepat **Song | Video** tanpa memutus pemutaran musik.
- Pencarian lirik tersinkronisasi otomatis untuk lagu YouTube dan YouTube Music, dilengkapi editor manual (`.lrc` atau teks) bila diperlukan.
- Sorotan gelombang per kata/huruf yang mengikuti ritme lagu, pengatur geser sinkronisasi (`-0.5s` hingga `+0.5s`), deteksi bagian intro/interlude, loop per baris, dan pengatur kecepatan putar (`0.5x` sampai `1.0x`).

### Kamus Bahasa Indonesia & Bedah Karakter
- Dukungan **Mandarin (`ZH`)** lengkap dengan Pinyin bernada, arti dalam bahasa Indonesia, serta rincian radikal dan komponen penyusun Hanzi.
- Dukungan **Jepang (`JA`)** lengkap dengan Hepburn Romaji, arti dalam bahasa Indonesia, serta pemecahan komponen Kanji.
- Klik satu huruf atau seret beberapa karakter bersebelahan (*drag-to-translate*) di layar lirik maupun flashcard untuk menggabungkan frasa dan langsung melihat artinya.

### Pustaka Musik & Playlist
- Tampilan terpisah untuk **Musik**, **Playlist**, dan **Favorit** dengan pencarian cepat judul atau artis.
- Deteksi otomatis lagu duplikat yang memprioritaskan versi dengan lirik tersinkronisasi.
- Pemutaran berurutan otomatis (*auto-next*), mode **Shuffle**, mode **Repeat**, serta impor lagu atau playlist YouTube langsung dari tautan maupun akun Google / YouTube.

### Flashcard SRS & Streak Harian
- Buat deck kosakata atau kalimat dari lagu apa saja, kelompokkan berdasarkan `Recent`, `Favorite`, `Mandarin`, dan `Jepang`, atau gabungkan beberapa deck secara seimbang melalui **Gabung Deck**.
- Sistem belajar tiga tahap (`New`, `Learn`, `Review`) dengan timer nyata, klip audio lagu asli di latar belakang, TTS lambat, serta mode **Latihan Bebas**.
- **Streak Calendar** melacak konsistensi belajar harian dan aktif otomatis setelah menghafal 10 kata unik dengan penilaian `Easy`.

| Penilaian | Fase `New` | Fase `Learn` | Fase `Review` |
| :--- | :--- | :--- | :--- |
| `Again` | 1 menit | 1 menit | 1 menit |
| `Hard` | 5 menit | 5 menit | `1 hr`, lalu `×1.2` hari |
| `Good` | 10 menit | 1 hari | `2 hr -> 4 hr -> ×1.8` hari |
| `Easy` | 1 hari | 1 hari | `3 -> 7 -> 14 -> 30 -> 60 hr -> ×1.6` (maks 365 hr) |

### Sinkronisasi Akun & Backup
- Mendukung mode lokal penuh (offline-first) dengan fitur **Export / Import JSON** di menu Pengaturan.
- Login opsional dengan email atau akun **Google / YouTube** untuk menyinkronkan lagu, deck, jadwal review, dan streak antara laptop dan HP, lengkap dengan pengingat review harian.

---

## Pintasan Keyboard

| Halaman | Tombol | Aksi |
| :--- | :--- | :--- |
| **Song Studio** | `Space` | Putar / Jeda musik |
| **Flashcard Review** | `Space` / `Enter` | Tampilkan arti kartu |
| **Flashcard Review** | `1` / `2` / `3` / `4` | Nilai kartu: `Again` / `Hard` / `Good` / `Easy` |

---

## Kompatibilitas

| Platform | Kebutuhan Minimum |
| :--- | :--- |
| **Web / PWA** | Chrome, Edge, Safari, atau Firefox versi terbaru |
| **Windows** | Windows 10 / 11 (64-bit) |
| **Android** | Android 8.0+ (perangkat 64-bit / `arm64`) |

---

## Dukungan & Kontribusi

Menemukan bug, kendala lirik, atau punya saran fitur baru? Silakan laporkan lewat halaman [Issues](https://github.com/Distruck-lorem/Cadence/issues) atau ajukan [Pull Request](https://github.com/Distruck-lorem/Cadence/pulls).
