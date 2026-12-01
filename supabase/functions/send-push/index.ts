// Supabase Edge Function: sends a Web Push notification to the other members of a conversation.
// Called only by the database trigger with the x-push-secret header (PUSH_SECRET function secret).
// Required function secrets: PUSH_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: address).
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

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
  const expected = Deno.env.get('PUSH_SECRET')
  const provided = request.headers.get('x-push-secret') ?? ''
  if (request.method !== 'POST' || !expected || expected.length < 24 || !sameSecret(provided, expected)) {
    return respond(401, { error: 'Not allowed' })
  }
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) return respond(500, { error: 'Push keys are not configured' })
  webpush.setVapidDetails(subject, publicKey, privateKey)

  const { message_id: messageId } = await request.json().catch(() => ({}))
  if (typeof messageId !== 'string') return respond(400, { error: 'message_id required' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: message } = await admin.from('messages')
    .select('id, conversation_id, sender_id, body, attachment_path').eq('id', messageId).maybeSingle()
  if (!message) return respond(200, { sent: 0 })

  const [{ data: sender }, { data: conversation }, { data: members }] = await Promise.all([
    admin.from('profiles').select('display_name').eq('id', message.sender_id).maybeSingle(),
    admin.from('conversations').select('kind, name').eq('id', message.conversation_id).maybeSingle(),
    admin.from('conversation_members').select('user_id').eq('conversation_id', message.conversation_id)
      .neq('user_id', message.sender_id).eq('archived', false),
  ])
  const recipients = (members ?? []).map((member) => member.user_id as string)
  if (!recipients.length) return respond(200, { sent: 0 })

  const { data: subscriptions } = await admin.from('push_subscriptions')
    .select('endpoint, p256dh, auth').in('user_id', recipients)
  if (!subscriptions?.length) return respond(200, { sent: 0 })

  const senderName = sender?.display_name ?? 'Someone'
  const preview = message.body.trim() ? message.body.trim().slice(0, 120) : 'Sent a photo'
  const payload = JSON.stringify({
    title: conversation?.kind === 'group' ? `${conversation.name} · ${senderName}` : senderName,
    body: preview,
    conversationId: message.conversation_id,
  })

  const expired: string[] = []
  let sent = 0
  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload,
        { TTL: 60 * 60 * 24, urgency: 'high' },
      )
      sent++
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) expired.push(subscription.endpoint)
    }
  }))
  if (expired.length) await admin.from('push_subscriptions').delete().in('endpoint', expired)
  return respond(200, { sent, removed: expired.length })
})
