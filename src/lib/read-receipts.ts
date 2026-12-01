import type { Message } from './messages'

export type ReadPosition = {
  conversation_id: string
  user_id: string
  last_seen_message_at: string | null
  last_seen_message_id: string | null
}

function microseconds(timestamp: string): number {
  const fraction = timestamp.match(/\.(\d+)/)?.[1] ?? ''
  return Date.parse(timestamp) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6))
}

export function messageSeenCount(message: Message, members: ReadPosition[]): number {
  const sentAt = microseconds(message.created_at)
  return members.filter((member) => {
    if (member.conversation_id !== message.conversation_id || member.user_id === message.sender_id ||
        !member.last_seen_message_at || !member.last_seen_message_id) return false
    const seenAt = microseconds(member.last_seen_message_at)
    return seenAt > sentAt || (seenAt === sentAt && member.last_seen_message_id >= message.id)
  }).length
}

export function messageSeenByAnother(message: Message, members: ReadPosition[]): boolean {
  return messageSeenCount(message, members) > 0
}
