import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { SITE_NAME } from './src/site.ts'

// base: './' keeps asset paths relative so the build works on GitHub Pages
// (https://<user>.github.io/<repo>/) and when opened from any folder.
export default defineConfig({
  plugins: [react(), { name: 'site-name', transformIndexHtml: (html) => html.replaceAll('%SITE_NAME%', SITE_NAME) }],
  base: './',
})
