import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { startPlugin } from '../testing/harness.mjs'

test('update check and manual update endpoint use the official release tarball through DSH', async (t) => {
  let feedOrigin = ''
  const feed = http.createServer((req, res) => {
    if (req.url !== '/latest') { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      tag_name: 'v1.11.0',
      html_url: 'https://github.com/ydj317/coupang-automation/releases/tag/v1.11.0',
      draft: false,
      prerelease: false,
      published_at: '2026-12-25T00:00:00Z',
      assets: [{ name: 'local-coupang-automation-1.11.0.tgz', browser_download_url: `${feedOrigin}/release/local-coupang-automation-1.11.0.tgz` }],
    }))
  })
  await new Promise((resolve, reject) => { feed.once('error', reject); feed.listen(0, '127.0.0.1', resolve) })
  t.after(() => new Promise((resolve) => { feed.close(resolve); feed.closeAllConnections?.() }))
  feedOrigin = `http://127.0.0.1:${feed.address().port}`

  const installCalls = []
  const services = {
    pluginManager: {
      async listBundles() { return [{ name: '@local/coupang-automation', source: 'github:ydj317/coupang-automation#v1.10.0' }] },
      async installBundle(spec, options) {
        installCalls.push({ spec, options })
        return { application: 'applied', stage: 'install', version: '1.11.0', changed: true }
      },
    },
  }
  const app = await startPlugin({ updateFeed: `${feedOrigin}/latest`, services })
  t.after(() => app.close())

  const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const initial = await app.get('/api/update')
  assert.equal(initial.status, 200)
  assert.equal(initial.json.update.installedVersion, pkg.version)
  assert.equal(initial.json.update.autoUpdate, true)
  assert.equal(initial.json.update.available, false)

  const checked = await app.post('/api/update/check')
  assert.equal(checked.status, 200)
  assert.equal(checked.json.update.latestVersion, '1.11.0')
  assert.equal(checked.json.update.available, true)
  assert.equal(checked.json.update.assetUrl, `${feedOrigin}/release/local-coupang-automation-1.11.0.tgz`)

  const settings = (await app.get('/api/settings')).json.settings
  const disabled = await app.put('/api/settings', { settings: { ...settings, auto_update: false } })
  assert.equal(disabled.json.settings.auto_update, false)
  assert.equal((await app.get('/api/update')).json.update.autoUpdate, false)

  const applied = await app.post('/api/update/apply')
  assert.equal(applied.status, 200)
  assert.equal(applied.json.update.available, false)
  assert.equal(applied.json.update.lastAppliedVersion, '1.11.0')
  assert.equal(applied.json.update.lastError, '')
  assert.equal(installCalls.length, 1)
  assert.equal(installCalls[0].spec, `${feedOrigin}/release/local-coupang-automation-1.11.0.tgz`)
  assert.deepEqual(installCalls[0].options.expected, { name: '@local/coupang-automation', version: '1.11.0' })
  assert.ok(installCalls[0].options.requestId)

  // After the installed version has advanced, enabling automatic updates or
  // pressing Update now again must not reinstall the same release.
  const enabled = await app.put('/api/settings', { settings: { ...disabled.json.settings, auto_update: true } })
  assert.equal(enabled.json.settings.auto_update, true)
  await new Promise((resolve) => setTimeout(resolve, 100))
  const again = await app.post('/api/update/apply')
  assert.equal(again.json.update.available, false)
  assert.equal(installCalls.length, 1)
})

test('version comparison and release parsing reject prereleases and foreign asset URLs', async () => {
  const { compareVersions, parseReleaseInfo } = await import('../index.js')
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1)
  assert.equal(compareVersions('v1.10.0', '1.10.0'), 0)
  assert.equal(compareVersions('1.10.0', '1.11.0'), -1)
  assert.equal(compareVersions('1.10.0', '1.10.0-rc.1'), 1)
  assert.equal(compareVersions('not-a-version', '1.0.0'), null)

  const release = {
    tag_name: 'v1.11.0', draft: false, prerelease: false, html_url: 'https://github.com/ydj317/coupang-automation/releases/tag/v1.11.0',
    assets: [{ name: 'local-coupang-automation-1.11.0.tgz', browser_download_url: 'https://github.com/ydj317/coupang-automation/releases/download/v1.11.0/local-coupang-automation-1.11.0.tgz' }],
  }
  const previousFeed = process.env.COUPANG_UPDATE_FEED
  delete process.env.COUPANG_UPDATE_FEED
  try {
    assert.equal(parseReleaseInfo(release).version, '1.11.0')
    assert.throws(() => parseReleaseInfo({ ...release, draft: true }))
    assert.throws(() => parseReleaseInfo({ ...release, prerelease: true }))
    assert.throws(() => parseReleaseInfo({ ...release, assets: [{ ...release.assets[0], browser_download_url: 'https://example.com/evil.tgz' }] }))
  } finally {
    if (previousFeed === undefined) delete process.env.COUPANG_UPDATE_FEED
    else process.env.COUPANG_UPDATE_FEED = previousFeed
  }
})
