import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'data/cedict-compact.json', 'data/hanzi-decomp.json'],
      manifest: {
        name: 'Cadence — Belajar Bahasa via Lagu',
        short_name: 'Cadence',
        description:
          'Belajar bahasa lewat lagu YouTube Music & YouTube dengan lirik tersinkronisasi, bedah kosakata, dan flashcard FSRS.',
        theme_color: '#08080A',
        background_color: '#08080A',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
      },
    }),
  ],
});
