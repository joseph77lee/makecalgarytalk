/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { SECURITY_HEADERS } from './src/app/securityHeaders.ts';

// `npm run dev:phone` (mode "phone", dev only): HTTPS with a self-signed certificate on the local
// network so a phone on the same Wi-Fi can open the site (and later use its GPS, which browsers
// allow only on https). Supabase is reached through this server (/supabase → local API; the npm
// script sets VITE_SUPABASE_URL=/supabase), so the page stays https.
const LOCAL_SUPABASE = 'http://127.0.0.1:55421';

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'phone' ? [basicSsl()] : []),
    // PWA (requirement §14, §19.1): installable, the app shell cached; 3D models and terrain are
    // cached on first use (never precached: they are large). No service worker in development.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'MakeCalgaryTalk',
        short_name: 'CalgaryTalk',
        description: 'Calgary neighbours sharing local news, answering a daily question and trading safely, on a city that grows with every post.',
        theme_color: '#c23b2c',
        background_color: '#d8ecf7',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['models/**', 'og.png'],
        maximumFileSizeToCacheInBytes: 4_000_000,
        // Links with ?post= etc. are served by the Pages middleware for previews; the app shell
        // still answers navigations offline.
        navigateFallback: '/index.html',
        // The legal pages are their own HTML files, never the app shell.
        navigateFallbackDenylist: [/^\/(terms|privacy|credits)(\.html)?$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/models/'),
            handler: 'CacheFirst',
            options: { cacheName: 'models', expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 60 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  server: {
    // Port 5180 matches supabase/config.toml site_url and the email-link redirect list.
    port: mode === 'phone' ? 5181 : 5180,
    strictPort: true,
    ...(mode === 'phone'
      ? {
          host: true,
          // ws: Realtime (live trade chat) reaches Supabase through this proxy too.
          proxy: { '/supabase': { target: LOCAL_SUPABASE, changeOrigin: true, ws: true, rewrite: (path: string) => path.replace(/^\/supabase/, '') } },
        }
      : {}),
  },
  // `npm run preview` answers with the production security headers, plus the local Supabase.
  preview: {
    headers: {
      ...SECURITY_HEADERS,
      'Strict-Transport-Security': 'max-age=0',
      'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace('connect-src', `connect-src ${LOCAL_SUPABASE} ws://127.0.0.1:55421`).replace('img-src', `img-src ${LOCAL_SUPABASE}`),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/modules/map/terrain.testSetup.ts'],
  },
}));
