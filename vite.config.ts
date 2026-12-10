import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    nodePolyfills({
      include: [
        'buffer',
        'process',
        'stream',
        'events',
        'string_decoder',
        'util',
      ],
      globals: { Buffer: true, global: true, process: true },
    }),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'worker',
      filename: 'sw.js',
      injectRegister: 'script',
      manifest: {
        id: '/',
        name: 'Folia — Music Archive',
        short_name: 'Folia',
        description: 'A local music archive with five immersive lyric stages.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#101110',
        theme_color: '#101110',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        globPatterns: [
          '**/*.{html,js,css,webmanifest,svg,png,webp,jpg,jpeg,ttf,otf,woff,woff2,mp3,ogg,m4a,wav,flac}',
        ],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
      },
    }),
  ],
})
