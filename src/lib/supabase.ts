import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export const supabaseConfigError =
  !url || !publicKey
    ? 'Add your Supabase project URL and public key to .env.local.'
    : !isHttpUrl(url)
      ? 'VITE_SUPABASE_URL must be a valid HTTP or HTTPS URL.'
      : null

// A configured client does not imply the project is reachable or authenticated.
export const supabase =
  !supabaseConfigError && url && publicKey
    ? createClient(url, publicKey)
    : null
