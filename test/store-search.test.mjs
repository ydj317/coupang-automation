import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

test('store search finds hyphenated names and tolerates width, case and separator differences', async (t) => {
  const app = await startPlugin()
  t.after(() => app.close())
  writeFileSync(app.zhanfuMallListFile, JSON.stringify({
    updated_at: '2026-12-24 14:00:00',
    mall_list: [
      { mall_id: 3578232, mall_name: '1000-1', platform_name: 'Coupang', ip_address: '10.0.0.1', mall_account: 'account-a' },
      { mall_id: 3578241, mall_name: '1000-10', platform_name: 'Coupang', ip_address: '', mall_account: 'account-b' },
      { mall_id: 3578233, mall_name: '1000-2', platform_name: 'Coupang', ip_address: '', mall_account: 'account-c' },
      { mall_id: 2766973, mall_name: '1502-2', platform_name: 'Coupang', ip_address: '', mall_account: 'account-d' },
      { mall_id: 9000010, mall_name: 'Store ABC', platform_name: 'Coupang', ip_address: '', mall_account: 'account-e' },
    ],
  }), 'utf8')
  const synced = await app.post('/api/stores/refresh')
  assert.equal(synced.json.total, 5)

  for (const query of ['1000-1', '1000 - 1', '10001', '1000_1', '1000－1', '１０００－１']) {
    const response = await app.get(`/api/stores?q=${encodeURIComponent(query)}&limit=30`)
    assert.equal(response.status, 200)
    assert.equal(response.json.items[0]?.name, '1000-1', `exact hyphenated store should rank first for ${query}`)
    assert.ok(response.json.items.some((store) => store.name === '1000-10'), 'prefix matches should still be available')
    assert.ok(!response.json.items.some((store) => store.name === '1000-2'), 'different hyphen suffix must not match')
  }

  const byName = await app.get(`/api/stores?q=${encodeURIComponent('store abc')}&limit=10`)
  assert.equal(byName.json.items[0].name, 'Store ABC')
  const noHyphen = await app.get('/api/stores?q=1000&limit=30')
  assert.equal(noHyphen.json.items.length, 3)
  const generic = await app.get('/api/stores?q=1502-2&limit=10')
  assert.equal(generic.json.items[0].id, '2766973')

  const { resolveStore } = await import('../index.js')
  const stores = (await app.get('/api/stores?q=&limit=30')).json.items
  for (const name of ['1000-1', '1000 - 1', '１０００－１']) {
    assert.equal(resolveStore({ stores }, name).id, '3578232', `batch request store resolution should accept ${name}`)
  }
  assert.equal(resolveStore({ stores }, 'store abc').id, '9000010')
  assert.equal(resolveStore({ stores }, '1000-999'), null, 'unknown hyphenated name must not be mistaken for a numeric store ID')
})
