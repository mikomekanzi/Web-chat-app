import assert from 'node:assert/strict'
import test from 'node:test'
import { messageSeenByAnother, messageSeenCount } from '../src/lib/read-receipts.ts'

const message = {
  id: '0002', conversation_id: 'chat', sender_id: 'sender',
  body: 'hello', attachment_path: null, created_at: '2026-01-01T10:00:00.123456+00:00',
}
const member = {
  conversation_id: 'chat', user_id: 'recipient',
  last_seen_message_at: message.created_at, last_seen_message_id: message.id,
}

test('marks a sent message viewed only by another member of that conversation', () => {
  assert.equal(messageSeenByAnother(message, []), false)
  assert.equal(messageSeenByAnother(message, [{ ...member, user_id: 'sender' }]), false)
  assert.equal(messageSeenByAnother(message, [{ ...member, conversation_id: 'other' }]), false)
  assert.equal(messageSeenByAnother(message, [{ ...member, last_seen_message_at: null }]), false)
  assert.equal(messageSeenByAnother(message, [member]), true)
})

test('counts distinct other members who viewed the message', () => {
  const other = { ...member, user_id: 'second' }
  const unseen = { ...member, user_id: 'third', last_seen_message_at: null }
  assert.equal(messageSeenCount(message, [member, other, unseen, { ...member, user_id: 'sender' }]), 2)
})

test('compares precise timestamps and uses the message id for equal timestamps', () => {
  assert.equal(messageSeenByAnother(message, [{ ...member, last_seen_message_at: '2026-01-01T10:00:00.123455+00:00', last_seen_message_id: '9999' }]), false)
  assert.equal(messageSeenByAnother(message, [{ ...member, last_seen_message_at: '2026-01-01T10:00:00.123457+00:00', last_seen_message_id: '0001' }]), true)
  assert.equal(messageSeenByAnother(message, [{ ...member, last_seen_message_id: '0001' }]), false)
  assert.equal(messageSeenByAnother(message, [{ ...member, last_seen_message_id: '0003' }]), true)
})
