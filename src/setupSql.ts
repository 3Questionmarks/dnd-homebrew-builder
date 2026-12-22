const files = import.meta.glob<string>('/supabase/migrations/*.sql', { query: '?raw', import: 'default' })

/** Everything an empty Supabase project needs, as one script: each migration in order. */
export async function setupSql(): Promise<string> {
  const parts = await Promise.all(Object.keys(files).sort().map(async (f) => `-- ${f.split('/').pop()}\n\n${await files[f]()}`))
  return parts.join('\n\n')
}
