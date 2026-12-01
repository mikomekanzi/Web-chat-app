// Supabase Edge Function: scheduled cleanup of chat images that no message references.
// Called by a Supabase Cron job with the x-cleanup-secret header; the secret is stored as the
// CLEANUP_SECRET function secret and never committed. Files must be a day old, so uploads in progress are safe.
import { createClient } from 'npm:@supabase/supabase-js@2'

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (request) => {
  const expected = Deno.env.get('CLEANUP_SECRET')
  const provided = request.headers.get('x-cleanup-secret') ?? ''
  if (request.method !== 'POST' || !expected || expected.length < 24 || !sameSecret(provided, expected)) {
    return respond(401, { error: 'Not allowed' })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data, error } = await admin.rpc('orphaned_chat_files', { p_min_age: '1 day', p_limit: 500 })
  if (error) return respond(500, { error: 'Could not list orphaned files' })

  const paths = (data as { path: string }[]).map((file) => file.path)
  if (paths.length) {
    const { error: removeError } = await admin.storage.from('chat-images').remove(paths)
    if (removeError) return respond(500, { error: 'Could not remove files' })
  }
  return respond(200, { removed: paths.length })
})
