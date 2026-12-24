import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('automatic update mode installs a newer official release through DSH when idle', async (t) => {
  let feedOrigin = ''
  const feed = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      tag_name: 'v1.11.0', draft: false, prerelease: false,
      html_url: 'https://github.com/ydj317/coupang-automation/releases/tag/v1.11.0',
      assets: [{ name: 'local-coupang-automation-1.11.0.tgz', browser_download_url: `${feedOrigin}/release/local-coupang-automation-1.11.0.tgz` }],
    }))
  })
  await new Promise((resolve, reject) => { feed.once('error', reject); feed.listen(0, '127.0.0.1', resolve) })
  t.after(() => new Promise((resolve) => { feed.close(resolve); feed.closeAllConnections?.() }))
  feedOrigin = `http://127.0.0.1:${feed.address().port}`

  const installCalls = []
  const services = {
    pluginManager: {
      async listBundles() { return [{ name: '@local/coupang-automation', source: 'https://github.com/ydj317/coupang-automation/releases/download/v1.10.0/local-coupang-automation-1.10.0.tgz' }] },
      async installBundle(spec, options) {
        installCalls.push({ spec, options })
        return { application: 'applied', stage: 'install', version: '1.11.0', changed: true }
      },
    },
  }
  const app = await startPlugin({ updateFeed: `${feedOrigin}/latest`, services })
  t.after(() => app.close())

  const settings = (await app.get('/api/settings')).json.settings
  assert.equal(settings.auto_update, true)
  // Saving settings with automatic updates enabled runs the same background
  // auto-update tick that the startup and six-hour schedulers use.
  await app.put('/api/settings', { settings })

  let info = null
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(100)
    info = (await app.get('/api/update')).json.update
    if (info.lastAppliedVersion || info.lastError) break
  }
  assert.equal(info.lastError, '')
  assert.equal(info.lastAppliedVersion, '1.11.0')
  assert.equal(info.installedVersion, '1.11.0')
  assert.equal(info.applying, false)
  assert.equal(installCalls.length, 1)
  assert.equal(installCalls[0].spec, `${feedOrigin}/release/local-coupang-automation-1.11.0.tgz`)
})
