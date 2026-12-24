import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

const FIXTURE = [
  '\uFEFFmall_id,mall_name,platform_name,ip_address,mall_account,remark,created_at,updated_at,ip_bound',
  '9000001,demo-store-1,Coupang,,demo-account-1,,,,Y',
  '9000002,demo-store-2,Coupang,,demo-account-2,,,,N',
  '9000003,9003,Coupang,,demo-account-3,,,,N',
  '',
].join('\r\n')

test('a user-supplied catalog is loaded from COUPANG_STORES_CSV and remains searchable', async (t) => {
  const app = await startPlugin({ storesCsv: FIXTURE })
  t.after(() => app.close())

  const byName = await app.get('/api/stores?q=demo')
  assert.equal(byName.status, 200)
  assert.equal(byName.json.total, 3)
  assert.equal(byName.json.items[0].name, 'demo-store-1')
  assert.equal(byName.json.items[0].id, '9000001')
  assert.equal(byName.json.items[0].ipBound, true)

  const byId = await app.get('/api/stores?q=9000002')
  assert.equal(byId.status, 200)
  assert.equal(byId.json.items[0].name, 'demo-store-2')
  assert.equal(byId.json.items[0].ipBound, false)

  const numericName = await app.get('/api/stores?q=9003')
  assert.equal(numericName.status, 200)
  assert.equal(numericName.json.items.length, 1)
  assert.equal(numericName.json.items[0].id, '9000003', 'name match should win for a numeric store name')

  writeFileSync(app.zhanfuMallListFile, JSON.stringify({
    updated_at: '2026-12-24 12:00:00',
    mall_list: [
      { mall_id: 9000001, mall_name: 'zhanfu-name-should-not-override-manual', platform_name: 'Coupang', mall_account: 'zhanfu-a' },
      { mall_id: 9000004, mall_name: 'zhanfu-only-store', platform_name: 'Coupang', mall_account: 'zhanfu-d' },
    ],
  }), 'utf8')
  const merged = await app.post('/api/stores/refresh')
  assert.equal(merged.json.total, 4)
  assert.equal(merged.json.sync.autoCount, 2)
  assert.equal(merged.json.sync.manualCount, 3)
  const mergedManual = await app.get('/api/stores?q=9000001&limit=10')
  assert.equal(mergedManual.json.items[0].name, 'demo-store-1', 'manual CSV fields take priority over the auto catalog')
  const mergedAuto = await app.get('/api/stores?q=zhanfu-only&limit=10')
  assert.equal(mergedAuto.json.items[0].id, '9000004')
})
