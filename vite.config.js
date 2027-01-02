import { defineConfig } from 'vite';
import { randomUUID } from 'node:crypto';
import { VitePWA } from 'vite-plugin-pwa';

// Fecha y hora (de Argentina) en que se armó esta versión, para mostrarla en la app.
const BUILD_ID = randomUUID();
const VERSION = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  base: '/',
  define: { __VERSION__: JSON.stringify(VERSION) },
  build: {
    rollupOptions: {
      output: {
        // Supabase va aparte: casi nunca cambia, así el celular no lo vuelve a bajar en cada actualización.
        manualChunks: id => (id.includes('node_modules/@supabase/') || id.includes('node_modules/iceberg-js') ? 'supabase' : undefined),
      },
    },
  },
  plugins: [
    {
      // Identifica la versión publicada para no mostrar números de una copia anterior guardada.
      name: 'version-app',
      apply: 'build',
      transformIndexHtml() {
        return [{ tag: 'meta', attrs: { name: 'ld-version', content: BUILD_ID }, injectTo: 'head' }];
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version-app.json', source: JSON.stringify({ version: BUILD_ID }) });
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        id: './',
        name: 'LD Rental',
        categories: ['business', 'productivity'],
        orientation: 'portrait',
        short_name: 'LD Rental',
        description: 'Autos, choferes, cobros y vencimientos en un solo lugar.',
        lang: 'es',
        theme_color: '#FAFAFA',
        background_color: '#FAFAFA',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Al mantener apretado el ícono en el celular (src/atajos.js).
        shortcuts: [
          { name: 'Cobrar', short_name: 'Cobrar', url: './?atajo=cobrar', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Nuevo gasto', short_name: 'Gasto', url: './?atajo=gasto', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Buscar', short_name: 'Buscar', url: './?atajo=buscar', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Agenda de hoy', short_name: 'Agenda', url: './?atajo=agenda', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff2}'],
        // Las librerías pesadas de PDF y Excel no se bajan al instalar: se guardan la primera vez que se usan.
        globIgnores: ['**/xlsx-*.js', '**/jspdf*.js', '**/html2canvas*.js', '**/purify.es-*.js', '**/index.es-*.js'],
        navigateFallback: 'index.html',
        importScripts: ['push-sw.js'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/assets\/(xlsx|jspdf|html2canvas|purify\.es|index\.es)[-.][^/]*\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'librerias', expiration: { maxEntries: 20 } },
          },
          {
            urlPattern: ({ url }) => url.origin.includes('supabase.co'),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
});
