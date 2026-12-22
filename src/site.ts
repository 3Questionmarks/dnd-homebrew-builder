import config from '../site.config.ts'

export interface SiteConfig { name: string; database: { url: string; key: string }; domain: string }

/** The site's name, everywhere it's shown: the bar, the homepage and the browser tab. */
export const SITE_NAME = config.name

/** What a Supabase key made as a token says it's for. */
function roleOf(key: string): string {
  try { return JSON.parse(atob(key.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).role } catch { return '' }
}

/** What's wrong with site.config.ts, in words. The site isn't built until it's put right (vite.config.ts). */
export function configProblems({ name, database: { url, key }, domain }: SiteConfig): string[] {
  const out: string[] = []
  if (!name.trim()) out.push('name is empty.')
  if (key.startsWith('sb_secret_') || roleOf(key) === 'service_role') out.push("database.key is a SECRET key, which would give anyone full control of your database. If you've committed it, delete that key in Supabase (Settings > API Keys) now. Use the publishable key instead.")
  if (!url !== !key) out.push('database needs both url and key, or neither to run without a database.')
  if (url && !/^https?:\/\/[^/\s]+$/.test(url)) out.push('database.url should look like https://abcdefghijklmnop.supabase.co, with nothing after it.')
  if (/^https?:\/\/(www\.)?supabase\.com$/.test(url)) out.push("database.url is Supabase's own address. Use your project's, which ends in .supabase.co.")
  if (domain && !/^[^/\s:]+\.[^/\s:]+$/.test(domain)) out.push('domain should be only the address, such as dnd.example.com, without https:// or a slash.')
  return out
}

/** Where the site sits on its host, for 404.html. Empty when the build can't tell. `repository` is owner/name, from GitHub Actions. */
export function basePath(domain: string, repository = ''): string {
  if (domain) return '/'
  const [owner, repo] = repository.split('/')
  if (!repo) return ''
  return repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '/' : `/${repo}/`
}
