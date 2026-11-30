import assert from 'node:assert/strict'
import test from 'node:test'
import { watchSignedImageUrl } from '../src/lib/signed-image-url.ts'

test('renews signed images and stops scheduling after disposal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  const urls = []
  let requests = 0
  const watcher = watchSignedImageUrl(async () => `url-${++requests}`, (url) => urls.push(url), assert.fail)
  await Promise.resolve()
  assert.deepEqual(urls, ['url-1'])

  t.mock.timers.tick(50 * 60 * 1000)
  await Promise.resolve()
  assert.deepEqual(urls, ['url-1', 'url-2'])
  watcher.stop()
  t.mock.timers.tick(50 * 60 * 1000)
  assert.equal(requests, 2)
})

test('reports failures and retries, including after a suspended tab resumes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  const errors = []
  const urls = []
  let requests = 0
  const watcher = watchSignedImageUrl(async () => {
    if (++requests === 1) throw new Error('unavailable')
    return 'renewed'
  }, (url) => urls.push(url), (error) => errors.push(error.message))
  await Promise.resolve()
  assert.deepEqual(errors, ['unavailable'])

  t.mock.timers.setTime(60 * 1000)
  watcher.refreshIfDue()
  await Promise.resolve()
  assert.deepEqual(urls, ['renewed'])
  watcher.stop()
})

test('does not update the page when a pending request completes after disposal', async () => {
  let resolve
  const pending = new Promise((done) => { resolve = done })
  const urls = []
  const watcher = watchSignedImageUrl(() => pending, (url) => urls.push(url), assert.fail)
  watcher.refreshNow()
  watcher.stop()
  resolve('late-url')
  await Promise.resolve()
  assert.deepEqual(urls, [])
})
