// Service worker: shows push notifications even when the site is closed.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // The open, visible app already shows the message live.
    if (windows.some((client) => client.visibilityState === 'visible')) return
    await self.registration.showNotification(data.title || 'New message', {
      body: data.body || '',
      icon: '/favicon.svg',
      tag: data.conversationId || 'message',
      renotify: true,
      data: { conversationId: data.conversationId || null },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const conversationId = event.notification.data && event.notification.data.conversationId
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.length) {
      const client = windows[0]
      await client.focus()
      if (conversationId) client.postMessage({ type: 'open-conversation', conversationId })
      return
    }
    await self.clients.openWindow(conversationId ? `/?c=${encodeURIComponent(conversationId)}` : '/')
  })())
})
