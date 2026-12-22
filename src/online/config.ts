// The Supabase project online saves use. Both values are public by design: what a player can reach is decided
// by the database's own rules (supabase/migrations), not by keeping these secret.
export const SUPABASE_URL: string = import.meta.env?.VITE_SUPABASE_URL ?? 'https://owaopwhbbfgktiadpkja.supabase.co'
export const SUPABASE_KEY: string = import.meta.env?.VITE_SUPABASE_KEY ?? 'sb_publishable_LIKPmWOOSH_78rDAzw7YDQ_x2IQ82Fw'

/** The save format this version of the app writes. Raise it when an older app would damage a newer save. */
export const FORMAT = 1

/** Pictures each online character can hold, as set in the database (private.may_add_picture). */
export const PICTURE_LIMIT = 20 * 1024 * 1024
