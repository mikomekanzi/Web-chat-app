import assert from 'node:assert/strict'
import test from 'node:test'
import { compareMessages, mergeNewest, olderThanFilter, prependOlder } from '../src/lib/messages.ts'

function message(id, created_at = '2026-01-01T10:00:00+00:00', conversation_id = 'chat') {
  return { id, created_at, conversation_id, sender_id: 'sender', body: 'text', attachment_path: null }
}

test('orders messages with matching timestamps by id and builds an exclusive cursor', () => {
  const a = message('0001')
  const b = message('0002')
  assert.ok(compareMessages(a, b) < 0)
  assert.equal(olderThanFilter(b), 'created_at.lt.2026-01-01T10:00:00+00:00,and(created_at.eq.2026-01-01T10:00:00+00:00,id.lt.0002)')
})

test('newest refresh preserves older pages and replaces its overlapping window', () => {
  const previous = [message('0001'), message('0002'), message('0003')]
  const newest = [message('0003'), message('0004')]
  assert.deepEqual(mergeNewest(previous, newest, 'chat').map((item) => item.id), ['0001', '0002', '0003', '0004'])
  assert.deepEqual(mergeNewest(previous, [], 'chat'), [])
  assert.deepEqual(mergeNewest([message('0001', undefined, 'other')], newest, 'chat'), newest)
})

test('older pages do not duplicate already loaded messages', () => {
  assert.deepEqual(prependOlder([message('0002'), message('0003')], [message('0001'), message('0002')]).map((item) => item.id), ['0001', '0002', '0003'])
})
