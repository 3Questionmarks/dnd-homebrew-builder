import config from '../../site.config.ts'

// The Supabase project online saves use, from site.config.ts. Both values are public by design: what a player can
// reach is decided by the database's own rules (supabase/migrations), not by keeping these secret.
export const SUPABASE_URL: string = import.meta.env?.VITE_SUPABASE_URL ?? config.database.url
export const SUPABASE_KEY: string = import.meta.env?.VITE_SUPABASE_KEY ?? config.database.key
/** Whether this copy of the site has a database. Without one there are no accounts or campaigns. */
export const HAS_ACCOUNTS = !!SUPABASE_URL && !!SUPABASE_KEY

/** The save format this version of the app writes. Raise it when an older app would damage a newer save. */
export const FORMAT = 1

/** Pictures each online character can hold, as set in the database (private.may_add_picture). */
export const PICTURE_LIMIT = 20 * 1024 * 1024
/** Pictures in the general settings and homebrew, which belong to no character. Set in the same place. */
export const ACCOUNT_PICTURE_LIMIT = 20 * 1024 * 1024

/** Backups a player can make of each character, as set in the database (public.make_backup). */
export const BACKUP_LIMIT = 10
/** Automatic backups kept of each character, set in private.add_version. */
export const AUTO_BACKUP_LIMIT = 10
