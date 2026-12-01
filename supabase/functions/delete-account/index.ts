// Supabase Edge Function: lets a signed-in user delete their own account.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' })

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return respond(401, { error: 'Sign in first' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  // The user id comes from the verified token, never from the request body.
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData.user) return respond(401, { error: 'Invalid session' })
  const userId = userData.user.id

  const { data: files, error: filesError } = await admin.rpc('account_deletion_files', { p_user: userId })
  if (filesError) return respond(500, { error: 'Could not list files' })

  const paths = (files as { path: string }[]).map((file) => file.path)
  for (let start = 0; start < paths.length; start += 100) {
    const { error: removeError } = await admin.storage.from('chat-images').remove(paths.slice(start, start + 100))
    if (removeError) return respond(500, { error: 'Could not remove files' })
  }

  const { error: prepareError } = await admin.rpc('prepare_account_deletion', { p_user: userId })
  if (prepareError) return respond(500, { error: 'Could not remove data' })

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
  if (deleteError) return respond(500, { error: 'Could not delete the account' })

  return respond(200, { deleted: true })
})
