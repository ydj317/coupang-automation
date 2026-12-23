import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')
const pkg = JSON.parse(read('package.json'))

test('package manifest declares a DSH bundle and does not publish a private catalog', () => {
  assert.equal(pkg.name, '@local/coupang-automation')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.private, true)
  assert.ok(pkg.files.includes('data/stores.example.csv'))
  assert.ok(!pkg.files.includes('data/stores.csv'))
  assert.ok(!pkg.files.includes('test'))
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(existsSync(join(root, pkg.dsh.bundle.patch)))
  assert.equal(existsSync(join(root, 'data/stores.csv')), false, 'never ship a real store catalog in the repo')
  assert.ok(existsSync(join(root, 'data/stores.example.csv')))
})

test('locale metadata resolves to a detail document for each language', () => {
  for (const language of ['ko', 'en', 'zh']) {
    const locale = JSON.parse(read(`locale/${language}.json`))
    assert.ok(locale.meta.title.length > 0)
    assert.ok(locale.meta.description.length > 0)
    assert.ok(existsSync(join(root, locale.meta.detail)), locale.meta.detail)
  }
})

test('plugin source, client, engine and vendored entry point parse successfully', () => {
  const files = [
    'index.js', 'db.js', 'client.js', 'engine/flow.js', 'engine/localize.js',
    'engine/zhanfu.js', 'vendor/playwright-core/index.mjs',
  ]
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', join(root, file)], { encoding: 'utf8' })
    assert.equal(result.status, 0, `${file}: ${result.stderr}`)
  }
})

test('bundle names stay aligned across the host patch and client module loader', () => {
  assert.match(read('cordis.patch.yml'), new RegExp(`name: '${pkg.name.replace('/', '\\/')}'`))
  assert.match(read('client.js'), new RegExp(`id: '${pkg.name.replace('/', '\\/')}'`))
})
