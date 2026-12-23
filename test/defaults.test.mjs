import assert from 'node:assert/strict'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

test('fresh install without a store catalog defaults to checkout only', async (t) => {
  const app = await startPlugin()
  t.after(() => app.close())

  const settingsResponse = await app.get('/api/settings')
  assert.equal(settingsResponse.status, 200)
  const settings = settingsResponse.json.settings
  assert.equal(settings.go_order, false, 'ordering must be opt-in')
  assert.equal(settings.go_checkout, true)
  assert.equal(settings.add_to_cart, true)
  assert.equal(settings.fast_order, true)
  assert.equal(settings.api_port, 12678)

  const storesResponse = await app.get('/api/stores?q=&limit=10')
  assert.equal(storesResponse.status, 200)
  assert.equal(storesResponse.json.total, 0)
  assert.deepEqual(storesResponse.json.items, [])

  const requestsResponse = await app.get('/api/requests')
  assert.equal(requestsResponse.status, 200)
  assert.deepEqual(requestsResponse.json.rows, [])

  const template = await app.get('/api/requests/template.xlsx')
  assert.equal(template.status, 200)
  assert.equal(template.buffer.subarray(0, 2).toString('ascii'), 'PK')
  assert.match(template.buffer.toString('utf8'), /demo-store-1/)
  assert.match(template.buffer.toString('utf8'), /example keyword/)
})

test('ordering can only be turned on explicitly and respects prerequisite options', async (t) => {
  const app = await startPlugin()
  t.after(() => app.close())

  const initial = (await app.get('/api/settings')).json.settings
  assert.equal(initial.go_order, false)

  const enabledResponse = await app.put('/api/settings', {
    settings: { ...initial, go_order: true },
  })
  assert.equal(enabledResponse.status, 200)
  assert.equal(enabledResponse.json.settings.go_order, true, 'an explicit true must be saved')

  const invalidResponse = await app.put('/api/settings', {
    settings: { ...enabledResponse.json.settings, add_to_cart: false },
  })
  assert.equal(invalidResponse.status, 200)
  assert.equal(invalidResponse.json.settings.go_checkout, false)
  assert.equal(invalidResponse.json.settings.go_order, false)

  const offResponse = await app.put('/api/settings', {
    settings: { ...invalidResponse.json.settings, add_to_cart: true, go_checkout: true, go_order: false },
  })
  assert.equal(offResponse.status, 200)
  assert.equal(offResponse.json.settings.go_order, false)
})
