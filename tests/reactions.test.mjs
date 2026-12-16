import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeReactions } from '../src/lib/reactions.ts'

test('summarizes reactions for one message and identifies the current user', () => {
  const reactions = [
    { message_id: 'a', user_id: 'one', emoji: '👍' },
    { message_id: 'a', user_id: 'two', emoji: '👍' },
    { message_id: 'a', user_id: 'three', emoji: '😂' },
    { message_id: 'b', user_id: 'one', emoji: '😂' },
  ]
  assert.deepEqual(summarizeReactions(reactions, 'a', 'one'), [
    { emoji: '👍', label: 'Thumbs up', count: 2, mine: true },
    { emoji: '😂', label: 'Laugh', count: 1, mine: false },
  ])
  assert.deepEqual(summarizeReactions(reactions, 'missing', 'one'), [])
})
