export const REACTION_OPTIONS = [
  { emoji: '👍', label: 'Thumbs up' },
  { emoji: '❤️', label: 'Heart' },
  { emoji: '😂', label: 'Laugh' },
  { emoji: '😮', label: 'Surprised' },
  { emoji: '😢', label: 'Sad' },
] as const

export type ReactionEmoji = typeof REACTION_OPTIONS[number]['emoji']
export type Reaction = { message_id: string; user_id: string; emoji: ReactionEmoji }

export function summarizeReactions(reactions: Reaction[], messageId: string, userId: string) {
  return REACTION_OPTIONS.map(({ emoji, label }) => {
    const matches = reactions.filter((reaction) => reaction.message_id === messageId && reaction.emoji === emoji)
    return { emoji, label, count: matches.length, mine: matches.some((reaction) => reaction.user_id === userId) }
  }).filter((reaction) => reaction.count > 0)
}
