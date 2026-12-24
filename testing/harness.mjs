import http from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Boot the real plugin host half against a temporary data directory and a loopback
 * HTTP server. Nothing here starts 站斧, opens Coupang or places an order.
 */
export async function startPlugin({ storesCsv, updateFeed, services } = {}) {
  const dataRoot = mkdtempSync(join(tmpdir(), 'coupang-automation-test-'))
  const previousEnv = {
    runs: process.env.COUPANG_RUNS_DIR,
    db: process.env.COUPANG_DB_FILE,
    csv: process.env.COUPANG_STORES_CSV,
    mallList: process.env.ZHANFU_MALL_LIST_FILE,
    updateFeed: process.env.COUPANG_UPDATE_FEED,
  }
  const envNames = {
    runs: 'COUPANG_RUNS_DIR', db: 'COUPANG_DB_FILE', csv: 'COUPANG_STORES_CSV',
    mallList: 'ZHANFU_MALL_LIST_FILE', updateFeed: 'COUPANG_UPDATE_FEED',
  }
  const restoreEnv = () => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[envNames[key]]
      else process.env[envNames[key]] = value
    }
  }

  try {
    process.env.COUPANG_RUNS_DIR = join(dataRoot, 'runs')
    delete process.env.COUPANG_DB_FILE
    const zhanfuMallListFile = join(dataRoot, 'zhanfu-mall.json')
    process.env.ZHANFU_MALL_LIST_FILE = zhanfuMallListFile
    if (updateFeed === undefined) delete process.env.COUPANG_UPDATE_FEED
    else process.env.COUPANG_UPDATE_FEED = updateFeed
    if (storesCsv === undefined) {
      delete process.env.COUPANG_STORES_CSV
    } else {
      const csvFile = join(dataRoot, 'stores.test.csv')
      writeFileSync(csvFile, storesCsv, 'utf8')
      process.env.COUPANG_STORES_CSV = csvFile
    }

    const handlers = []
    const cleanups = []
    const ctx = {
      webServer: {
        register(route) {
          if (route.path !== '/coupang-automation' || route.kind !== 'prefix') {
            throw new Error('Unexpected route registration')
          }
          handlers.push(route.handler)
          return () => {}
        },
      },
      effect(callback) {
        const dispose = callback()
        if (typeof dispose === 'function') cleanups.push(dispose)
      },
      on() { return () => {} },
      get(name) { return services?.[name] },
      logger: { info() {}, warn() {} },
    }

    const { apply } = await import('../index.js')
    apply(ctx)
    if (handlers.length !== 1) throw new Error('Plugin did not register its route')

    const server = http.createServer((req, res) => { handlers[0](req, res) })
    await new Promise((resolveServer, rejectServer) => {
      server.once('error', rejectServer)
      server.listen(0, '127.0.0.1', resolveServer)
    })
    const address = server.address()
    const base = `http://127.0.0.1:${address.port}/coupang-automation`

    async function request(method, path, body) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const buffer = Buffer.from(await response.arrayBuffer())
      const text = buffer.toString('utf8')
      let json = null
      try { json = JSON.parse(text) } catch { /* binary or plain text response */ }
      return { status: response.status, headers: response.headers, buffer, text, json }
    }

    let closed = false
    async function close() {
      if (closed) return
      closed = true
      await new Promise((resolveServer) => {
        server.close(resolveServer)
        server.closeAllConnections?.()
      })
      for (const cleanup of cleanups.reverse()) {
        try { cleanup() } catch { /* best effort while shutting down */ }
      }
      restoreEnv()
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
      rmSync(dataRoot, { recursive: true, force: true })
    }

    return {
      base,
      dataRoot,
      zhanfuMallListFile,
      close,
      get: (path) => request('GET', path),
      put: (path, body) => request('PUT', path, body),
      post: (path, body) => request('POST', path, body),
    }
  } catch (error) {
    restoreEnv()
    rmSync(dataRoot, { recursive: true, force: true })
    throw error
  }
}
