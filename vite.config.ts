import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import config from './site.config.ts'
import { basePath, configProblems } from './src/site.ts'

const problems = configProblems(config)
if (problems.length) throw new Error(`site.config.ts needs fixing:\n${problems.map((p) => `- ${p}`).join('\n')}`)

const escaped = config.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const fill = (html: string) => html.replaceAll('%SITE_NAME%', () => escaped).replaceAll('%SITE_BASE%', () => basePath(config.domain, process.env.GITHUB_REPOSITORY))
const site: Plugin = {
  name: 'site-config',
  transformIndexHtml: fill,
  generateBundle() { this.emitFile({ type: 'asset', fileName: '404.html', source: fill(readFileSync(new URL('404.html', import.meta.url), 'utf8')) }) },
}

// base: './' keeps asset paths relative so the build works on GitHub Pages
// (https://<user>.github.io/<repo>/) and when opened from any folder.
export default defineConfig({ plugins: [react(), site], base: './' })
