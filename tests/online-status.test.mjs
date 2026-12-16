import assert from 'node:assert/strict'
import test from 'node:test'
import { onlineStatusLabel } from '../src/lib/online-status.ts'

test('only labels people online or offline when status data is available and sharing is enabled', () => {
  const statuses = [{ user_id: 'a', online: true }, { user_id: 'b', online: false }]
  assert.equal(onlineStatusLabel(true, statuses, 'a'), 'Online')
  assert.equal(onlineStatusLabel(true, statuses, 'b'), 'Offline')
  assert.equal(onlineStatusLabel(true, statuses, 'c'), 'Status unavailable')
  assert.equal(onlineStatusLabel(true, null, 'a'), 'Status unavailable')
  assert.equal(onlineStatusLabel(false, statuses, 'a'), 'Status hidden')
  assert.equal(onlineStatusLabel(null, statuses, 'a'), 'Status unavailable')
})
