import type { SupabaseClient } from '@supabase/supabase-js'

const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim()

// Push needs a service worker, the Push API, a secure origin and our public VAPID key.
export const pushSupported =
  !!vapidPublicKey && typeof window !== 'undefined' && 'serviceWorker' in navigator &&
  'PushManager' in window && typeof Notification !== 'undefined'

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  return { registration, subscription: await registration.pushManager.getSubscription() }
}

async function store(client: SupabaseClient, subscription: PushSubscription) {
  const json = subscription.toJSON()
  const { error } = await client.rpc('save_push_subscription', {
    p_endpoint: json.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth,
  })
  if (error) throw new Error(error.message)
}

// Remembered per browser so turning alerts off survives reloads and sign-ins.
const optOutKey = 'push-opt-out'
export const pushOptedOut = () => localStorage.getItem(optOutKey) === '1'
export const setPushOptOut = (value: boolean) => { if (value) localStorage.setItem(optOutKey, '1'); else localStorage.removeItem(optOutKey) }

// Re-registers (or creates) this browser's subscription for the signed-in user once permission is granted.
export async function syncPush(client: SupabaseClient): Promise<boolean> {
  if (!pushSupported || Notification.permission !== 'granted' || pushOptedOut()) return false
  const { registration, subscription } = await currentSubscription()
  const active = subscription ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(vapidPublicKey!),
  })
  await store(client, active)
  return true
}

export async function enablePush(client: SupabaseClient): Promise<NotificationPermission> {
  if (!pushSupported) return 'denied'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission
  setPushOptOut(false)
  const { registration, subscription } = await currentSubscription()
  const active = subscription ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(vapidPublicKey!),
  })
  await store(client, active)
  return permission
}

// Stops alerts for this browser, e.g. when signing out.
export async function disablePush(client: SupabaseClient) {
  if (!pushSupported) return
  const { subscription } = await currentSubscription()
  if (!subscription) return
  await client.rpc('remove_push_subscription', { p_endpoint: subscription.endpoint })
  await subscription.unsubscribe()
}
