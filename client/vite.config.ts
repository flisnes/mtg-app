import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { ocrAssets } from './ocrAssets';

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets
// VITE_BASE=/<repo>/; dev and local preview default to '/'. Because Pages has
// no SPA rewrite, the app uses hash-based routing (see src/main.tsx).
const base = process.env.VITE_BASE ?? '/';

// App build version embedded for the update-prompt beacon (beta plan §3.1).
const appVersion = process.env.npm_package_version ?? '0.0.0';

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    // HTTPS dev server for camera testing from a phone (getUserMedia needs a
    // secure context off localhost): VITE_HTTPS=1 npm run dev -- --host
    ...(process.env.VITE_HTTPS ? [basicSsl()] : []),
    // Tesseract's worker, core and trained data under ocr/<hash>/ (ocrAssets.ts).
    ocrAssets(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null, // registration handled explicitly in src/pwa.ts
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // The EDH defaults chunk is 400+ KB that only the deck-analysis page
        // reads (a lazy JSON import in @mtg/sim). Precaching it would download
        // it on every install whether or not anyone opens analysis, so it is
        // cached on first use instead — see the runtime rule below.
        // pdf.js (~110 KB gzipped, plus a worker) is the same story: only a
        // purchase import from a PDF receipt loads it.
        // The OCR engine under ocr/ is about 15 MB that only a scan needs.
        globIgnores: ['**/edhDefaults-*.js', '**/pdf-*.js', '**/pdf.worker*', '**/pdfText-*.js', 'ocr/**'],
        // Card imagery is hotlinked from Scryfall's CDN; cache it bounded &
        // cache-first so the collection stays browsable offline (beta plan §3).
        // maxEntries here is the ceiling, not the setting: it is baked in at
        // build time, while the user's own budget (Settings -> Card images) is
        // enforced from the app in src/util/imageCache.ts. Keep the 10000 in
        // step with IMAGE_CACHE_CEILING there.
        runtimeCaching: [
          // The EDH defaults chunk excluded from precache above. The filename
          // is content-hashed, so CacheFirst is safe; maxEntries 2 keeps the
          // previous version until the new one has been fetched once.
          {
            urlPattern: ({ url }) => /\/edhDefaults-[^/]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'analysis-defaults',
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // pdf.js and its worker, excluded from precache above for the same
          // reason. Three content-hashed files per build; room for two builds
          // so a PDF import still works offline right after an update.
          {
            urlPattern: ({ url }) => /\/(pdf-[^/]+\.js|pdf\.worker[^/]*|pdfText-[^/]+\.js)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdf-reader',
              expiration: { maxEntries: 6 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // The OCR engine (ocrAssets.ts): the worker script, one WASM core and
          // the trained data, fetched on the first scan and kept from then on
          // so OCR starts offline. The directory name is a hash of the files,
          // so CacheFirst is safe. A device uses three of them; six leaves
          // room for the previous set until the new one has been fetched.
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/ocr\/[0-9a-f]{12}\/[^/]+$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ocr-engine',
              expiration: { maxEntries: 6 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.hostname.endsWith('scryfall.io') || url.hostname.endsWith('scryfall.com'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'scryfall-images',
              expiration: {
                maxEntries: 10000,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Sealed box shots come from TCGplayer's product CDN — the only
          // public source of sealed product imagery (Scryfall and MTGJSON have
          // none). Far fewer of these than card images, so a smaller bound.
          // Note a missing product answers 403, which must not be cached.
          {
            urlPattern: ({ url }) => url.hostname === 'tcgplayer-cdn.tcgplayer.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'sealed-images',
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        name: 'MTG Collection & Trade',
        short_name: 'MTG Trade',
        description: 'Track your Magic: The Gathering collection and trade in person — local-first.',
        theme_color: '#1a1a1e',
        background_color: '#1a1a1e',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
});
