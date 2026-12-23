import assert from 'node:assert/strict'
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
})
