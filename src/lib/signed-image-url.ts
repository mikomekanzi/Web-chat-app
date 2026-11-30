const REFRESH_INTERVAL_MS = 50 * 60 * 1000
const RETRY_INTERVAL_MS = 60 * 1000

export function watchSignedImageUrl(
  load: () => Promise<string>,
  onUrl: (url: string) => void,
  onError: (error: unknown) => void,
) {
  let active = true
  let pending = false
  let dueAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function schedule(delay: number) {
    dueAt = Date.now() + delay
    timer = setTimeout(() => { void refresh() }, delay)
  }

  async function refresh() {
    if (!active || pending) return
    clearTimeout(timer)
    pending = true
    try {
      const url = await load()
      if (!active) return
      onUrl(url)
      schedule(REFRESH_INTERVAL_MS)
    } catch (error) {
      if (!active) return
      onError(error)
      schedule(RETRY_INTERVAL_MS)
    } finally {
      pending = false
    }
  }

  void refresh()
  return {
    refreshNow: () => { void refresh() },
    refreshIfDue: () => { if (Date.now() >= dueAt) void refresh() },
    stop: () => { active = false; clearTimeout(timer) },
  }
}
