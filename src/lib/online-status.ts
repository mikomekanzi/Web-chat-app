export type OnlineStatus = { user_id: string; online: boolean }

export function onlineStatusLabel(
  sharing: boolean | null,
  statuses: OnlineStatus[] | null,
  userId: string | undefined,
): string {
  if (sharing === null || (sharing && statuses === null)) return 'Status unavailable'
  if (!sharing) return 'Status hidden'
  const status = statuses?.find((item) => item.user_id === userId)
  if (!status) return 'Status unavailable'
  return status.online ? 'Online' : 'Offline'
}
