import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('a fresh install automatically learns stores from ZhanFu mall_list.json without a CSV', async (t) => {
  const app = await startPlugin()
  t.after(() => app.close())

  const empty = await app.get('/api/stores?q=demo&limit=20')
  assert.equal(empty.status, 200)
  assert.equal(empty.json.total, 0)
  assert.deepEqual(empty.json.items, [])
  assert.equal(empty.json.sync.pending, true)

  writeFileSync(app.zhanfuMallListFile, JSON.stringify({
    updated_at: '2026-12-24 12:00:00',
    mall_list: [
      { mall_id: 9000001, mall_name: 'zhanfu-demo-store', platform_name: 'Coupang', ip_address: '', mall_account: 'demo-a' },
      { mall_id: 9000002, mall_name: '9002', platform_name: 'Coupang', ip_address: '', mall_account: 'demo-b' },
    ],
  }), 'utf8')

  // The real ZhanFu start triggers /api/zhanfu/status and /api/health. Those calls
  // resync the catalog through server-side throttling even without pressing refresh.
  await sleep(5100)
  const byName = await app.get('/api/stores?q=zhanfu-demo&limit=20')
  assert.equal(byName.status, 200)
  assert.equal(byName.json.total, 2)
  assert.equal(byName.json.items[0].id, '9000001')
  assert.equal(byName.json.items[0].name, 'zhanfu-demo-store')
  assert.equal(byName.json.sync.ok, true)
  assert.equal(byName.json.sync.autoCount, 2)
  assert.equal(byName.json.sync.totalCount, 2)
  assert.equal(byName.json.sync.updatedAt, '2026-12-24 12:00:00')

  const numericName = await app.get('/api/stores?q=9002&limit=20')
  assert.equal(numericName.json.items[0].name, '9002')

  // Explicit refresh picks up a newly written ZhanFu cache immediately.
  writeFileSync(app.zhanfuMallListFile, JSON.stringify({
    updated_at: '2026-12-24 12:05:00',
    mall_list: [{ mall_id: 9000003, mall_name: 'fresh-store', platform_name: 'Coupang', mall_account: 'demo-c' }],
  }), 'utf8')
  const refreshed = await app.post('/api/stores/refresh')
  assert.equal(refreshed.status, 200)
  assert.equal(refreshed.json.total, 1)
  assert.equal(refreshed.json.sync.autoCount, 1)
  assert.equal(refreshed.json.sync.updatedAt, '2026-12-24 12:05:00')
  const oldGone = await app.get('/api/stores?q=zhanfu-demo&limit=20')
  assert.deepEqual(oldGone.json.items, [])
})
