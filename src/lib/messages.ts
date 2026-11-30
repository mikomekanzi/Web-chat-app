export type Message = {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  attachment_path: string | null
  created_at: string
}

export const MESSAGE_PAGE_SIZE = 50

export function compareMessages(a: Message, b: Message): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1
}

export function mergeNewest(previous: Message[], newest: Message[], conversationId: string): Message[] {
  const oldest = newest[0]
  const older = oldest
    ? previous.filter((message) => message.conversation_id === conversationId && compareMessages(message, oldest) < 0)
    : []
  return [...older, ...newest]
}

export function prependOlder(previous: Message[], older: Message[]): Message[] {
  const existing = new Set(previous.map((message) => message.id))
  return [...older.filter((message) => !existing.has(message.id)), ...previous]
}

export function olderThanFilter(message: Message): string {
  return `created_at.lt.${message.created_at},and(created_at.eq.${message.created_at},id.lt.${message.id})`
}
