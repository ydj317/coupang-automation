/**
 * Host half of the Coupang automation bundle.
 *
 * Registers same-origin endpoints on the DSH web server
 * (`/coupang-automation/...`), runs the Node/playwright-core engine in-process,
 * and keeps run logs / screenshots / results on disk. No Python runtime is
 * involved: playwright-core is vendored inside this bundle.
 */
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

import { CancelledError, CoupangFlow, FlowError } from './engine/flow.js'
import { localize } from './engine/localize.js'
import { openCoupangDb, resultRowToRun } from './db.js'
import {
  CHECK_TIMEOUT_MS, DEFAULT_ZHANFU_EXE, RESTART_LIMIT_MS, ZhanfuError, imageNameOf, isPortListening, restartZhanfu, withTimeout, zhanfuStatus,
} from './engine/zhanfu.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const BASE = '/coupang-automation'
const DATA_ROOT = process.env.COUPANG_RUNS_DIR
  ? dirname(process.env.COUPANG_RUNS_DIR)
  : join(os.homedir(), '.dsh', 'coupang-automation')
const RUNS_ROOT = process.env.COUPANG_RUNS_DIR || join(DATA_ROOT, 'runs')
// 점포 목록은 개인정보가 될 수 있으므로 저장소에 포함하지 않는다. 사용자가 직접
// 로컬 CSV를 두거나 COUPANG_STORES_CSV로 경로를 지정한다. 없으면 빈 목록으로 시작한다.
const STORE_CSV = process.env.COUPANG_STORES_CSV
  ? resolve(process.env.COUPANG_STORES_CSV)
  : join(DATA_ROOT, 'stores.csv')
const PLUGIN_PACKAGE = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8'))
const PLUGIN_NAME = PLUGIN_PACKAGE.name
const PLUGIN_VERSION = PLUGIN_PACKAGE.version
const UPDATE_REPO = 'ydj317/coupang-automation'
const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
const REQUESTS_FILE = join(DATA_ROOT, 'requests.json')
const SETTINGS_FILE = join(DATA_ROOT, 'settings.json')
const PLAN_FILE = join(DATA_ROOT, 'plan.json')
// 站斧 재시작 진단 로그. ctx.logger 는 DSH 호스트 stdout 으로만 가고(호스트가 죽을 때만 crash 로그에 남음) 파일로 남지 않는다.
const ZHANFU_LOG_FILE = join(DATA_ROOT, 'logs', 'zhanfu-restart.log')
const DB_FILE = process.env.COUPANG_DB_FILE || join(DATA_ROOT, 'coupang.db')
const MAX_ACTIVE = 4
const MAX_HISTORY = 100
const DEFAULT_SETTINGS = {
  browse: true,
  pages: 1,
  add_to_cart: true,
  go_checkout: true,
  // 실제 주문을 생성하는 동작은 새 설치에서 기본적으로 꺼 둔다.
  go_order: false,
  fast_order: true,
  block_images: false,
  api_port: 12678,
  concurrency: 2,
  zhanfu_exe: DEFAULT_ZHANFU_EXE,
  auto_update: true,
}

const PLAYWRIGHT_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(HERE, 'vendor', 'playwright-core', 'package.json'), 'utf8')).version
  } catch {
    return 'unknown'
  }
})()

export const inject = ['webServer']

class HttpError extends Error {
  constructor(status, message, hint = '') {
    super(message)
    this.status = status
    this.hint = hint
  }
}

/* ── small helpers ───────────────────────────────────────────────────────── */

function clockText() {
  const date = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolveBody, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, '요청 본문이 너무 큽니다.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        resolveBody(text ? JSON.parse(text) : {})
      } catch (error) {
        reject(new HttpError(400, 'JSON 형식이 올바르지 않습니다.', String(error)))
      }
    })
    req.on('error', (error) => { reject(error) })
  })
}

/** Minimal CSV parser (quoted fields, CRLF). */
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (ch !== '\r') field += ch
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  return rows
}

function normalizeStoreRecord(record) {
  const id = String(record?.mall_id ?? record?.id ?? '').trim()
  if (!id) return null
  const ip = String(record?.ip_address ?? record?.ip ?? '').trim()
  const rawBound = record?.ip_bound
  const ipBound = rawBound === undefined || rawBound === null || rawBound === ''
    ? Boolean(ip)
    : /^(?:y|yes|true|1)$/i.test(String(rawBound).trim())
  return {
    id,
    name: String(record?.mall_name ?? record?.name ?? '').trim() || id,
    platform: String(record?.platform_name ?? record?.platform ?? '').trim(),
    account: String(record?.mall_account ?? record?.account ?? '').trim(),
    ip,
    ipBound,
  }
}

function sortStores(stores) {
  return stores.sort((a, b) => Number(b.ipBound) - Number(a.ipBound) || a.name.localeCompare(b.name, 'ko'))
}

function mergeStores(...groups) {
  const byId = new Map()
  for (const group of groups) {
    for (const store of group ?? []) {
      if (!store?.id) continue
      const previous = byId.get(store.id)
      if (!previous) {
        byId.set(store.id, store)
        continue
      }
      const merged = { ...previous }
      for (const key of ['name', 'platform', 'account', 'ip']) {
        if (store[key]) merged[key] = store[key]
      }
      merged.ipBound = Boolean(store.ipBound || previous.ipBound)
      byId.set(store.id, merged)
    }
  }
  return sortStores([...byId.values()])
}

function zhanfuMallListCandidates() {
  const candidates = []
  if (process.env.ZHANFU_MALL_LIST_FILE) return [resolve(process.env.ZHANFU_MALL_LIST_FILE)]
  const localAppData = process.env.LOCALAPPDATA || join(os.homedir(), 'AppData', 'Local')
  if (localAppData) candidates.push(join(localAppData, 'zhanfu', 'mall_list.json'))
  if (process.env.APPDATA) candidates.push(join(process.env.APPDATA, 'ZhanFu', 'mall_list.json'))
  return [...new Set(candidates)]
}

/**
 * 站斧는 로그인한 PC의 %LOCALAPPDATA%\zhanfu\mall_list.json에 전체 점포 캐시를 둔다.
 * 이 파일을 읽기 전용으로 동기화하며, 점포명·계정·IP는 플러그인 저장소/로그로 내보내지 않는다.
 */
function readZhanfuMallList() {
  const candidates = zhanfuMallListCandidates()
  let lastMissing = null
  for (const file of candidates) {
    let text
    try {
      text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    } catch (error) {
      if (error?.code === 'ENOENT') { lastMissing = error; continue }
      throw error
    }
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error(`站斧 점포 캐시를 해석하지 못했습니다: ${file}`)
    }
    const raw = Array.isArray(data) ? data : data?.mall_list
    if (!Array.isArray(raw)) throw new Error(`站斧 점포 캐시에 mall_list 배열이 없습니다: ${file}`)
    const stores = raw.map(normalizeStoreRecord).filter(Boolean)
    return {
      file,
      stamp: `${statSync(file).mtimeMs}:${statSync(file).size}`,
      updatedAt: String(data?.updated_at ?? ''),
      stores: sortStores(stores),
    }
  }
  const error = lastMissing ?? new Error('站斧 점포 캐시를 찾지 못했습니다.')
  error.code = 'ENOENT'
  throw error
}

function loadStores() {
  let text
  try {
    text = readFileSync(STORE_CSV, 'utf8').replace(/^\uFEFF/, '')
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const rows = parseCsv(text)
  const header = rows.shift() ?? []
  const at = Object.fromEntries(header.map((name, index) => [name.trim(), index]))
  if (at.mall_id === undefined || at.mall_name === undefined) {
    throw new Error(`점포 CSV에 mall_id, mall_name 열이 필요합니다: ${STORE_CSV}`)
  }
  const stores = []
  for (const row of rows) {
    const id = String(row[at.mall_id] ?? '').trim()
    if (!id) continue
    const store = normalizeStoreRecord({
      mall_id: id,
      mall_name: row[at.mall_name],
      platform_name: row[at.platform_name],
      mall_account: row[at.mall_account],
      ip_address: row[at.ip_address],
      ip_bound: row[at.ip_bound],
    })
    if (store) stores.push(store)
  }
  return sortStores(stores)
}

function syncZhanfuStores(jobContext, { force = false, throttleMs = 5000 } = {}) {
  const now = Date.now()
  if (!force && jobContext.storeSyncAttemptAt && now - jobContext.storeSyncAttemptAt < throttleMs) return jobContext.storeSync
  jobContext.storeSyncAttemptAt = now
  try {
    const catalog = readZhanfuMallList()
    if (!force && jobContext.zhanfuCatalogStamp === catalog.stamp && jobContext.storeSyncLastOk) {
      jobContext.storeSync = { ...jobContext.storeSync, at: now, stale: false }
      return jobContext.storeSync
    }
    jobContext.autoStores = catalog.stores
    jobContext.stores = mergeStores(catalog.stores, jobContext.manualStores)
    jobContext.zhanfuCatalogStamp = catalog.stamp
    jobContext.storeSyncLastOk = true
    jobContext.storeSync = {
      ok: true,
      at: now,
      autoCount: catalog.stores.length,
      manualCount: jobContext.manualStores.length,
      totalCount: jobContext.stores.length,
      updatedAt: catalog.updatedAt,
      stale: false,
      error: '',
    }
    jobContext.ctx?.logger?.info?.(`coupang-automation: 站斧 점포 ${catalog.stores.length}개를 자동 동기화했습니다.`)
  } catch (error) {
    const missing = error?.code === 'ENOENT'
    const failed = !missing && jobContext.storeSyncLastError !== String(error?.message ?? error)
    jobContext.storeSyncLastOk = false
    jobContext.storeSyncLastError = String(error?.message ?? error)
    jobContext.storeSync = {
      ok: false,
      pending: missing,
      at: now,
      autoCount: jobContext.autoStores.length,
      manualCount: jobContext.manualStores.length,
      totalCount: jobContext.stores.length,
      updatedAt: jobContext.storeSync?.updatedAt ?? '',
      stale: Boolean(jobContext.autoStores.length),
      error: missing ? '站斧 점포 목록을 아직 찾지 못했습니다. 站斧에 로그인한 뒤 다시 확인하세요.' : String(error?.message ?? error),
    }
    if (failed) jobContext.ctx?.logger?.warn?.(new Error(`coupang-automation: ${jobContext.storeSync.error}`))
  }
  return jobContext.storeSync
}

function loadJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function saveJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
}

// 설정 화면에서 임의 프로그램을 실행하지 못하도록 파일 이름은 站斧.exe 로 고정한다(폴더만 바꿀 수 있다).
function cleanZhanfuExe(value) {
  const text = String(value ?? '').trim().replace(/^"(.*)"$/, '$1')
  if (!text) return DEFAULT_ZHANFU_EXE
  return isZhanfuExePath(text) ? text : DEFAULT_ZHANFU_EXE
}

function isZhanfuExePath(text) {
  return /^[A-Za-z]:[\\/]/.test(text) && imageNameOf(text).toLowerCase() === '站斧.exe'
}

function normalizeSettings(input) {
  const source = input && typeof input === 'object' ? input : {}
  const pages = Math.max(1, Math.min(5, Number.parseInt(String(source.pages ?? 1), 10) || 1))
  const concurrency = Math.max(1, Math.min(MAX_ACTIVE, Number.parseInt(String(source.concurrency ?? 2), 10) || 2))
  const apiPort = Number.parseInt(String(source.api_port ?? 12678), 10) || 12678
  const addToCart = source.add_to_cart !== false
  const goCheckout = addToCart ? (source.go_checkout !== false) : false
  const goOrder = goCheckout ? source.go_order === true : false
  const fastOrder = source.fast_order !== false
  const blockImages = source.block_images === true
  const zhanfuExe = cleanZhanfuExe(source.zhanfu_exe)
  return {
    browse: source.browse !== false,
    pages,
    add_to_cart: addToCart,
    go_checkout: goCheckout,
    go_order: goOrder,
    fast_order: fastOrder,
    block_images: blockImages,
    api_port: apiPort,
    concurrency,
    zhanfu_exe: zhanfuExe,
    auto_update: source.auto_update !== false,
  }
}

function normalizeQuantity(value, fallback = 1) {
  return Math.max(1, Math.min(99, Number.parseInt(String(value ?? fallback), 10) || fallback))
}

function normalizeRequests(input) {
  const rows = Array.isArray(input) ? input : []
  return rows.map((row, index) => ({
    id: String(row?.id || `req-${Date.now()}-${index}-${Math.random().toString(16).slice(2, 6)}`),
    store: String(row?.store ?? '').trim(),
    keyword: String(row?.keyword ?? '').trim(),
    product: String(row?.product ?? '').trim(),
    item: String(row?.item ?? '').trim(),
    quantity: normalizeQuantity(row?.quantity, 1),
    status: String(row?.status ?? 'idle'),
    message: String(row?.message ?? ''),
    last_run_id: row?.last_run_id ? String(row.last_run_id) : '',
    updated_at: row?.updated_at ? String(row.updated_at) : '',
  }))
}

/**
 * 점포 값(이름 또는 站斧 점포 ID)을 실제 점포로 변환한다.
 *
 * 점포명이 숫자로만 된 경우가 있어, 숫자 값을 곧바로 점포 ID로
 * 취급하면 站斧에 없는 ID로 브라우저를 열려다 CDP 포트를 못 받는다.
 * 그래서 이름 일치 → ID 일치 → 이름 부분 일치 순서로 찾는다.
 */
export function resolveStore(jobContext, value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const normalized = normalizeStoreSearch(text)
  const stores = jobContext.stores
  const byName = stores.find((store) => normalizeStoreSearch(store.name) === normalized)
  if (byName) return byName
  const byId = stores.find((store) => store.id === text)
  if (byId) return byId
  const byPartialName = /^\d+$/.test(text)
    ? null
    : stores.find((store) => normalizeStoreSearch(store.name).includes(normalized))
  if (byPartialName) return byPartialName
  // 목록에 없는 값이라도 站斧 점포 ID 형식(6자리 이상 숫자)이면 그대로 시도한다.
  if (/^\d{6,20}$/.test(text)) return { id: text, name: text, platform: '', account: '', ip: '', ipBound: false }
  return null
}

function planNextRun(plan) {
  if (!plan?.enabled || !/^\d{2}:\d{2}$/.test(String(plan.time ?? ''))) return null
  const [hour, minute] = plan.time.split(':').map((value) => Number.parseInt(value, 10))
  const now = new Date()
  const next = new Date(now)
  next.setHours(hour, minute, 0, 0)
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1)
  return next.toISOString()
}

/* ── 실패 시 대화 에이전트 호출 ─────────────────────────────────────────── */

/** 현재 살아 있는 에이전트(대화 세션) 목록. */
function liveAgents(ctx) {
  try {
    return ctx.get('agents')?.list?.() ?? []
  } catch {
    return []
  }
}

/**
 * 보관(사용자가 삭제한) 세션 id 집합.
 *
 * DSH는 보관된 세션의 모델 호출을 `archived-session-gate`로 거부한다. 그런 세션에
 * followup을 넣으면 메시지는 로그에 남지만 턴이 `blocked`로 끝나 아무도 읽지 않는다.
 * 게다가 보관된 세션은 레지스트리에 살아 있는 채로 남으므로, 목록만 보고 고르면
 * 지운 대화로 계속 알림이 새어 들어간다. 그래서 대상에서 먼저 걸러낸다.
 */
function archivedSessionIds(ctx) {
  try {
    const ids = ctx.get('workspaceRegistry')?.archivedSessionIds
    return Array.isArray(ids) ? new Set(ids) : new Set()
  } catch {
    return new Set()
  }
}

/** 알림 후보: 살아 있고, 아직 보관되지 않은 대화 세션. */
function notifyTargets(ctx) {
  const archived = archivedSessionIds(ctx)
  return liveAgents(ctx).filter((agent) => {
    const id = agent?.id
    return typeof id === 'string' && id !== '' && !archived.has(id)
  })
}

/** 알림 대상: 최근 대화한 세션 → 실행 중인 세션 → 마지막 세션 순. */
function pickChatAgent(ctx, jobContext) {
  const agents = notifyTargets(ctx)
  if (!agents.length) return null
  const byId = jobContext?.lastSessionId
    ? agents.find((agent) => agent.id === jobContext.lastSessionId)
    : null
  if (byId) return byId
  const running = agents.find((agent) => agent.status === 'running')
  if (running) return running
  return agents[agents.length - 1]
}

/** 새 대화를 만들 작업 폴더: 살아 있는 세션의 cwd → 기본 작업 폴더 순. */
function notifyCwd(ctx, jobContext) {
  const agents = liveAgents(ctx)
  const preferred = agents.find((agent) => agent.id === jobContext.lastSessionId) ?? agents[0]
  const cwd = preferred?.session?.header?.cwd
  if (typeof cwd === 'string' && cwd) return cwd
  const fallback = ctx.get('workingDirectory')?.defaultDirectory
  return typeof fallback === 'string' ? fallback : ''
}

/**
 * 알릴 대화가 하나도 없을 때(전부 보관·삭제) 새 대화를 만들어 알림 대상을 확보한다.
 * 새 세션은 워크스페이스 목록에 붙여야 사이드바에 보이므로 attachSession까지 한다.
 */
async function createNotifySession(jobContext) {
  const ctx = jobContext.ctx
  const agents = ctx.get('agents')
  if (typeof agents?.create !== 'function') return null
  const cwd = notifyCwd(ctx, jobContext)
  if (!cwd) return null

  // 일반 대화와 같은 프리셋/모델로 만들어야 그 세션이 실제로 원인을 확인할 수 있다.
  const presets = ctx.get('agentPresets')
  let preset
  try {
    preset = presets ? await presets.resolve(undefined) : undefined
  } catch {
    preset = undefined
  }
  const selection = ctx.get('agentDefaultModel')?.currentSelection?.() ?? {}
  const agentOptions = {}
  if (selection.provider) agentOptions.provider = selection.provider
  if (selection.model) agentOptions.model = selection.model
  if (selection.reasoningEffort) agentOptions.reasoningEffort = selection.reasoningEffort

  const sessionId = `session-${randomUUID()}`
  const handle = await agents.create({
    sessionId,
    agentOptions,
    meta: { cwd, ...(preset?.id ? { agentPreset: preset.id } : {}) },
    ...(presets && preset?.id
      ? { setup: async (agentCtx) => { await presets.mount(agentCtx, preset.id) } }
      : {}),
  })
  const agent = handle?.agent ?? handle
  if (!agent?.id) return null

  try {
    const registry = ctx.get('workspaceRegistry')
    const entity = await registry?.resolveByPath?.(cwd)
    await entity?.attachSession?.(agent.id)
  } catch (error) {
    ctx.logger?.warn?.(`coupang-automation: 새 알림 세션을 워크스페이스에 붙이지 못했습니다 — ${String(error?.message ?? error)}`)
  }
  return agent
}

/**
 * 실패한 실행을 사용자가 대화 중인 에이전트 세션에 알린다.
 * agent.followup()은 메시지를 큐에 넣고 에이전트를 깨워 다음 턴을 시작한다.
 */
async function notifyChatAgent(jobContext, job, options = {}) {
  const at = new Date().toISOString()
  // 배치에서 같은 실패가 연속될 때 대화가 도배되지 않도록 20초에 1회만 알린다.
  const now = Date.now()
  if (jobContext.lastNotifyAt && now - jobContext.lastNotifyAt < 20000) {
    return { at, ok: false, sessionId: jobContext.lastSessionId ?? '', error: '20초 내 중복 알림 생략' }
  }

  let agent = options.forceNew === true ? null : pickChatAgent(jobContext.ctx, jobContext)
  let created = false
  if (!agent) {
    // 보관·삭제로 알릴 대화가 하나도 없으면 새 대화를 만들어 그쪽으로 알린다.
    try {
      agent = await createNotifySession(jobContext)
    } catch (error) {
      const message = String(error?.message ?? error).slice(0, 200)
      jobContext.ctx.logger?.warn?.(`coupang-automation: 알림용 세션 생성 실패 — ${message}`)
      return { at, ok: false, sessionId: '', error: `알림할 세션을 만들지 못했습니다: ${message}` }
    }
    created = Boolean(agent)
    if (agent) jobContext.lastSessionId = agent.id
  }
  if (!agent) {
    const error = liveAgents(jobContext.ctx).length
      ? '알림할 대화 세션이 없습니다. (보관된 세션은 제외됩니다.)'
      : '실행 중인 세션이 없습니다.'
    return { at, ok: false, sessionId: '', error }
  }
  jobContext.lastNotifyAt = now
  const params = job.params ?? {}
  const error = job.error ?? {}
  const text = [
    `[쿠팡 자동화] 실행이 실패했습니다.`,
    `실행 ID: ${job.id}`,
    `점포: ${params.mall_name ?? ''}(${params.mall_id ?? ''})`,
    `단계: ${job.stepLabel || '-'}`,
    `오류: ${error.code ? `[${error.code}] ` : ''}${error.message ?? ''}`,
    error.hint ? `힌트: ${error.hint}` : '',
    `로그: ${join(job.dir, 'log.txt')}`,
    `오류 JSON: ${join(job.dir, 'error.json')}`,
    `스크린샷: ${job.dir}`,
    ...(error.details ? [`복구·진단 정보: ${JSON.stringify(error.details).slice(0, 1200)}`] : []),
    '원인을 확인하고, 필요하면 복구한 뒤 다시 실행해 주세요. (자동 알림)',
  ].filter(Boolean).join('\n')
  try {
    agent.followup({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    })
    return { at, ok: true, sessionId: agent.id, error: '', ...(created ? { created: true } : {}) }
  } catch (error_) {
    const message = String(error_?.message ?? error_).slice(0, 200)
    jobContext.ctx.logger?.warn?.(`coupang-automation: agent 알림 실패 — ${message}`)
    return { at, ok: false, sessionId: agent.id, error: message, ...(created ? { created: true } : {}) }
  }
}

/* ── Excel/CSV import ─────────────────────────────────────────────────────── */

const HEADER_ALIASES = {
  store: ['점포', '구매점포', 'store', 'mall', 'mallid', '스토어', '店铺', '购买店铺', '店铺名', '店铺编号'],
  keyword: ['키워드', 'keyword', '검색어', '关键词', '关键字'],
  product: ['상품번호', 'product', 'productno', '商品编号', '商品号'],
  item: ['품목번호', '옵션번호', 'item', 'itemno', '选项编号', '选项号'],
  quantity: ['수량', '구매수량', 'quantity', 'qty', '数量'],
}

function normalizeHeader(value) {
  return String(value ?? '').toLowerCase().replace(/[\s_\-./()[\]{}#]/g, '')
}

function decodeXml(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function readZipEntries(buffer) {
  let eocd = -1
  const stop = Math.max(0, buffer.length - 65557)
  for (let index = buffer.length - 22; index >= stop; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { eocd = index; break }
  }
  if (eocd < 0) throw new HttpError(400, '엑셀(xlsx) 파일 형식이 아닙니다.')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) break
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    try {
      entries.set(name, method === 8 ? inflateRawSync(raw) : raw)
    } catch { /* skip unreadable entry */ }
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function parseSharedStrings(xml) {
  const out = []
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g
  let match
  while ((match = siRe.exec(xml))) {
    const texts = [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => decodeXml(item[1]))
    out.push(texts.join(''))
  }
  return out
}

function columnIndex(letters) {
  let index = 0
  for (const character of letters) index = index * 26 + (character.charCodeAt(0) - 64)
  return index - 1
}

function parseSheetMatrix(xml, shared) {
  const rows = []
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g
  let rowMatch
  while ((rowMatch = rowRe.exec(xml))) {
    const cells = []
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g
    let cellMatch
    while ((cellMatch = cellRe.exec(rowMatch[1]))) {
      const attributes = cellMatch[1] ?? ''
      const inner = cellMatch[2] ?? ''
      const ref = /r="([A-Z]+)\d+"/.exec(attributes)
      const type = /t="([^"]+)"/.exec(attributes)?.[1]
      let value = ''
      if (type === 's') {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        value = shared[Number(raw)] ?? ''
      } else if (type === 'inlineStr') {
        value = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => item[1]).join('')
      } else {
        value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? ''
      }
      const column = ref ? columnIndex(ref[1]) : cells.length
      cells[column] = decodeXml(String(value))
    }
    rows.push(cells)
  }
  return rows
}

function parseXlsxMatrix(buffer) {
  const entries = readZipEntries(buffer)
  const sheetName = [...entries.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0]
  if (!sheetName) throw new HttpError(400, '엑셀에서 시트를 찾지 못했습니다.')
  const shared = entries.has('xl/sharedStrings.xml')
    ? parseSharedStrings(entries.get('xl/sharedStrings.xml').toString('utf8'))
    : []
  return parseSheetMatrix(entries.get(sheetName).toString('utf8'), shared)
}

function parseCsvMatrix(text) {
  const cleaned = text.replace(/^\uFEFF/, '')
  const firstLine = cleaned.split(/\r?\n/)[0] ?? ''
  if (firstLine.includes('\t') && !firstLine.includes(',')) {
    return cleaned.split(/\r?\n/).map((line) => line.split('\t').map((cell) => cell.trim()))
  }
  return parseCsv(cleaned)
}

function rowsFromMatrix(matrix) {
  const rows = (matrix || []).filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim()))
  if (!rows.length) return []
  const header = rows[0].map(normalizeHeader)
  const index = {}
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    index[key] = header.findIndex((cell) => aliases.some((alias) => {
      const normalized = normalizeHeader(alias)
      return cell === normalized || (normalized.length > 1 && cell.includes(normalized))
    }))
  }
  const hasHeader = Object.values(index).some((value) => value >= 0)
  const cellOf = (row, key, fallback) => row[index[key] >= 0 ? index[key] : fallback] ?? ''
  const start = hasHeader ? 1 : 0
  const out = []
  for (let rowIndex = start; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]
    const rowData = {
      store: String(cellOf(row, 'store', 0)).trim(),
      keyword: String(cellOf(row, 'keyword', 1)).trim(),
      product: String(cellOf(row, 'product', 2)).trim(),
      item: String(cellOf(row, 'item', 3)).trim(),
      quantity: normalizeQuantity(cellOf(row, 'quantity', 4), 1),
    }
    if (!rowData.store && !rowData.keyword && !rowData.product && !rowData.item) continue
    out.push(rowData)
  }
  return out
}

function csvEscape(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/* ── Excel template ───────────────────────────────────────────────────────── */

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(files) {
  const localChunks = []
  const centralChunks = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const data = Buffer.from(file.data, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    localChunks.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centralChunks.push(central, name)

    offset += 30 + name.length + data.length
  }
  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...localChunks, ...centralChunks, end])
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildTemplateXlsx() {
  const rows = [
    ['购买店铺', '关键词', '商品编号', '选项编号', '数量'],
    ['demo-store-1', 'example keyword', '1000000001', '2000000001', '1'],
  ]
  const sheetRows = rows.map((cells, rowIndex) => {
    const rowNumber = rowIndex + 1
    const cellXml = cells.map((value, cellIndex) => {
      const column = String.fromCharCode(65 + cellIndex)
      const ref = `${column}${rowNumber}`
      if (/^\d+$/.test(value)) return `<c r="${ref}"><v>${value}</v></c>`
      return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
    }).join('')
    return `<row r="${rowNumber}">${cellXml}</row>`
  }).join('')

  const files = [
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + '</Types>',
    },
    {
      name: '_rels/.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        + '</Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + '<sheets><sheet name="requests" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        + '</Relationships>',
    },
    {
      name: 'xl/styles.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
        + '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
        + '<borders count="1"><border/></borders>'
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        + '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
        + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        + '</styleSheet>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + `<sheetData>${sheetRows}</sheetData></worksheet>`,
    },
  ]
  return buildZip(files)
}

function resultsCsv(jobContext) {  const pad = (value) => String(value).padStart(2, '0')
  const stamp = (value) => {
    const date = new Date(value ?? Date.now())
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  }
  const header = ['실행시간', '购买店铺', '关键词', '商品编号', '选项编号', '数量', '状态', '耗时(초)', '실패 원인', '주문번호', '주문 상태', '입금 은행', '입금 계좌', '예금주', '입금 금액', '입금기한', '주문 URL', 'AI 호출', '截图数', '실행ID']
  const lines = [header.map(csvEscape).join(',')]
  for (const run of collectResults(jobContext, MAX_HISTORY)) {
    const params = run.params || {}
    const result = run.result || {}
    const order = result.order || {}
    const shots = result.screenshots?.length ? result.screenshots : (run.artifacts || [])
    const reason = run.error ? [run.error.message, run.error.hint].filter(Boolean).join(' — ') : ''
    const notice = run.agent_notice
    const noticeText = notice?.at
      ? `${stamp(notice.at)} ${notice.ok ? '전송' : '실패'} ${notice.sessionId || ''}${notice.ok ? '' : ` (${notice.error || ''})`}`
      : ''
    lines.push([
      stamp(run.createdAt),
      params.mall_name || params.mall_id || '',
      params.keyword || '',
      params.product || '',
      params.item || '',
      params.quantity ?? 1,
      run.status || '',
      run.elapsed ?? result.elapsed_sec ?? '',
      reason,
      order.orderId || '',
      order.status || '',
      order.bankName || '',
      order.accountNumber || '',
      order.depositor || '',
      order.depositAmount ?? '',
      order.deadlineKst || '',
      order.orderUrl || '',
      noticeText,
      shots.length,
      run.id,
    ].map(csvEscape).join(','))
  }
  return `\uFEFF${lines.join('\r\n')}`
}


/** 점포명 검색용 정규화: 전각/반각, 대소문자, 공백과 하이픈·밑줄 차이를 무시한다. */
export function normalizeStoreSearch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.·\u2010-\u2015\u2212]+/gu, '')
}

export function searchStores(stores, query, limit) {
  const q = normalizeStoreSearch(query)
  if (!q) return stores.slice(0, limit)
  const scored = []
  for (const store of stores) {
    const name = normalizeStoreSearch(store.name)
    const id = normalizeStoreSearch(store.id)
    const account = normalizeStoreSearch(store.account)
    let score = -1
    if (name === q || id === q) score = 100
    else if (name.startsWith(q)) score = 80
    else if (id.startsWith(q)) score = 70
    else if (name.includes(q)) score = 50
    else if (id.includes(q)) score = 40
    else if (account.includes(q)) score = 20
    if (score >= 0) scored.push({ store, score: score + (store.ipBound ? 5 : 0) })
  }
  scored.sort((a, b) => b.score - a.score || a.store.name.localeCompare(b.store.name, 'ko'))
  return scored.slice(0, limit).map((entry) => entry.store)
}

/* ── 站斧 probe ──────────────────────────────────────────────────────────── */

function probeZhanfu(jobContext, port) {
  const cached = jobContext.zhanfuCache
  if (cached && Date.now() - cached.at < 5000) return Promise.resolve(cached.value)
  return new Promise((resolveProbeRaw) => {
    let settled = false
    const resolveProbe = (value) => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      resolveProbeRaw(value)
    }
    // 응답 헤더만 오고 본문이 안 끝나는 경우 등, 어떤 경우에도 4초 안에 끝낸다.
    const hardTimer = setTimeout(() => {
      try { request.destroy() } catch { /* ignore */ }
      resolveProbe({ ok: false, port, error: `127.0.0.1:${port} 응답 시간 초과. 站斧 브라우저를 WebDriver 모드로 실행하세요.` })
    }, 4000)
    const body = JSON.stringify({
      module: 'WebDriverModule',
      action: 'GetBrowserList',
      args: JSON.stringify({ page: 1, limit: 1 }),
    })
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/',
        timeout: 3000,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      (response) => {
        let text = ''
        response.setEncoding('utf8')
        response.on('error', () => { /* hardTimer 또는 request error 가 처리 */ })
        response.on('data', (chunk) => { text += chunk })
        response.on('end', () => {
          let value = { ok: false, error: `HTTP ${response.statusCode}` }
          try {
            const parsed = JSON.parse(text)
            if (String(parsed.ret) === '200') value = { ok: true, port }
            else value = { ok: false, error: String(parsed.error ?? '站斧 응답 오류'), port }
          } catch { /* keep */ }
          jobContext.zhanfuCache = { at: Date.now(), value }
          resolveProbe(value)
        })
      },
    )
    request.on('timeout', () => { request.destroy(new Error('timeout')) })
    request.on('error', (error) => {
      const value = {
        ok: false,
        port,
        error: `127.0.0.1:${port} 연결 실패 (${error.code ?? error.message}). 站斧 브라우저를 WebDriver 모드로 실행하세요.`,
      }
      jobContext.zhanfuCache = { at: Date.now(), value }
      resolveProbe(value)
    })
    request.end(body)
  })
}

/* ── 站斧 재시작 ─────────────────────────────────────────────────────────── */

function activeRunCount(jobContext) {
  return [...jobContext.jobs.values()].filter((job) => ['queued', 'running', 'cancelling'].includes(job.status)).length
}

function zhanfuRestarting(jobContext) {
  return jobContext.zhanfuRestart?.status === 'running'
}

function assertNotRestarting(jobContext) {
  if (zhanfuRestarting(jobContext)) {
    throw new HttpError(409, '站斧를 다시 켜는 중입니다.', '站斧 재시작이 끝난 뒤 다시 실행하세요.')
  }
}

function startZhanfuRestart(jobContext) {
  if (zhanfuRestarting(jobContext)) return jobContext.zhanfuRestart
  const active = activeRunCount(jobContext)
  if (active > 0 || jobContext.batch?.status === 'running') {
    throw new HttpError(
      409,
      '자동화가 실행 중이라 站斧를 다시 켤 수 없습니다.',
      `실행 중 ${active}건${jobContext.batch?.status === 'running' ? ' (배치 진행 중)' : ''}. 실행이 끝나거나 중지한 뒤 다시 시도하세요.`,
    )
  }
  const settings = jobContext.settings
  const state = {
    id: randomUUID(),
    status: 'running',
    phase: 'starting',
    message: '站斧 재시작 준비 중…',
    hint: '',
    port: settings.api_port,
    startedAt: Date.now(),
    finishedAt: 0,
  }
  jobContext.zhanfuRestart = state
  const log = (line) => zhanfuLog(jobContext, state, line)
  log(`재시작 시작 (port ${settings.api_port}, 실행 중 ${active}건)`)

  const finish = (status, fields) => {
    if (state.status !== 'running') return false
    Object.assign(state, fields, { status, finishedAt: Date.now() })
    jobContext.zhanfuCache = null
    log(`재시작 ${status} — ${state.message}`)
    return true
  }

  restartZhanfu({
    exe: settings.zhanfu_exe,
    port: settings.api_port,
    onPhase: (phase, message) => { if (state.status === 'running') { state.phase = phase; state.message = message } },
    log,
  }).then((result) => {
    finish('succeeded', { phase: 'done', message: result.message, hint: '쿠팡 자동화를 다시 실행하면 됩니다.' })
  }, (error) => {
    finish('failed', {
      phase: 'failed',
      code: error instanceof ZhanfuError ? error.code : 'ZHANFU_RESTART_FAILED',
      message: error instanceof ZhanfuError ? error.message : `站斧 재시작 실패: ${String(error?.message ?? error)}`,
      hint: error instanceof ZhanfuError ? error.hint : '',
      ...(error?.exitCode !== undefined ? { exitCode: error.exitCode } : {}),
    })
  })

  // 안전장치: 무슨 일이 있어도 RESTART_LIMIT_MS 안에 끝낸다. 그때 포트가 열려 있으면 성공으로 본다.
  const guard = setTimeout(async () => {
    if (state.status !== 'running') return
    log(`안전장치 발동: ${RESTART_LIMIT_MS / 1000}초 동안 끝나지 않음 (마지막 단계 ${state.phase})`)
    const open = await isPortListening(settings.api_port, 2000).catch(() => false)
    if (open) {
      finish('succeeded', {
        phase: 'done',
        message: `站斧가 WebDriver 모드로 켜졌습니다 (127.0.0.1:${settings.api_port}).`,
        hint: '쿠팡 자동화를 다시 실행하면 됩니다.',
      })
    } else {
      finish('failed', {
        phase: 'failed',
        code: 'ZHANFU_RESTART_TIMEOUT',
        message: `站斧 재시작이 ${RESTART_LIMIT_MS / 1000}초 안에 끝나지 않았습니다 (포트 ${settings.api_port} 닫힘).`,
        hint: '站斧 로그인 화면을 확인하고, 계속되면 로그 파일을 확인하세요.',
      })
    }
  }, RESTART_LIMIT_MS)
  guard.unref?.()
  return state
}

function zhanfuLog(jobContext, state, line) {
  const stamp = new Date().toISOString()
  const elapsed = state ? `+${((Date.now() - state.startedAt) / 1000).toFixed(1)}s` : ''
  const text = `${stamp} ${state ? state.id.slice(0, 8) : '-'} ${elapsed} ${line}`
  try {
    mkdirSync(dirname(ZHANFU_LOG_FILE), { recursive: true })
    try {
      if (statSync(ZHANFU_LOG_FILE).size > 1024 * 1024) renameSync(ZHANFU_LOG_FILE, `${ZHANFU_LOG_FILE}.old`)
    } catch { /* 아직 없음 */ }
    appendFileSync(ZHANFU_LOG_FILE, `${text}\n`, 'utf8')
  } catch { /* 로그 실패는 무시 */ }
  jobContext.ctx?.logger?.info?.(`coupang-automation zhanfu: ${line}`)
}

/* ── runs ────────────────────────────────────────────────────────────────── */

function makeRunId() {
  const stamp = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  const id = `${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}`
  return `${id}-${Math.random().toString(16).slice(2, 6)}`
}

function publicParams(params) {
  return {
    keyword: params.keyword,
    product: params.product,
    item: params.item,
    quantity: params.quantity,
    request_id: params.request_id ?? '',
    mall_id: params.mall_id,
    mall_name: params.mall_name,
    api_port: params.api_port,
    browse: params.browse,
    pages: params.pages,
    add_to_cart: params.add_to_cart,
    go_checkout: params.go_checkout,
    go_order: params.go_order,
    fast_order: params.fast_order,
    block_images: params.block_images,
  }
}

function validateRun(body) {
  const locale = ['ko', 'en', 'zh'].includes(String(body.locale)) ? String(body.locale) : 'ko'
  const tr = (message) => localize(message, locale)
  const errors = []
  const keyword = String(body.keyword ?? '').trim()
  const product = String(body.product ?? '').trim()
  const item = String(body.item ?? '').trim()
  const mallId = String(body.mall_id ?? '').trim()
  const mallName = String(body.mall_name ?? '').trim()
  if (!keyword) errors.push(tr('키워드를 입력하세요.'))
  if (keyword.length > 120) errors.push(tr('키워드가 너무 깁니다(120자 이하).'))
  if (!/^\d{4,20}$/.test(product)) errors.push(tr('상품번호는 4~20자리 숫자여야 합니다.'))
  if (!/^\d{4,20}$/.test(item)) errors.push(tr('품목번호는 4~20자리 숫자여야 합니다.'))
  if (!/^\d{3,20}$/.test(mallId)) errors.push(tr('점포를 선택하세요.'))
  if (errors.length) throw new HttpError(400, errors[0], errors.join(' '))
  const browse = body.browse !== false
  const addToCart = body.add_to_cart !== false
  const goCheckout = body.go_checkout !== false
  const goOrder = body.go_order === true
  const fastOrder = body.fast_order !== false
  const blockImages = body.block_images === true
  if (!addToCart && goCheckout) throw new HttpError(400, tr('구매 화면까지 진행하려면 장바구니 담기가 필요합니다.'))
  if (goOrder && (!addToCart || !goCheckout)) {
    throw new HttpError(400, tr('주문까지 진행하려면 장바구니 담기와 구매 화면 진행이 모두 필요합니다.'))
  }
  const pages = Math.max(1, Math.min(5, Number.parseInt(String(body.pages ?? 3), 10) || 3))
  const quantity = Math.max(1, Math.min(99, Number.parseInt(String(body.quantity ?? 1), 10) || 1))
  const apiPort = Number.parseInt(String(body.api_port ?? 12678), 10) || 12678
  const cdpPort = body.cdp_port ? Number.parseInt(String(body.cdp_port), 10) : null
  return {
    keyword,
    product,
    item,
    quantity,
    mall_id: mallId,
    mall_name: mallName || mallId,
    api_port: apiPort,
    browse,
    pages,
    add_to_cart: addToCart,
    go_checkout: goCheckout,
    go_order: goOrder,
    fast_order: fastOrder,
    block_images: blockImages,
    cdp_port: cdpPort && cdpPort > 0 && cdpPort < 65536 ? cdpPort : null,
    locale,
    request_id: String(body.request_id ?? '').slice(0, 80),
  }
}

class RunJob {
  constructor(id, dir, params) {
    this.id = id
    this.dir = dir
    this.params = params
    this.status = 'queued'
    this.step = -1
    this.stepLabel = '대기 중'
    this.logs = []
    this.seq = 0
    this.subs = new Set()
    this.result = null
    this.error = null
    this.artifacts = []
    this.createdAt = Date.now()
    this.startedAt = null
    this.finishedAt = null
    this.cancelled = false
    this.cancelRequested = false
    this.finalized = false
    this.lastActivity = Date.now()
    this.watchdog = null
    this.flow = null
    this.done = new Promise((resolveDone) => { this.resolveDone = resolveDone })
  }

  push(level, message, step = null) {
    this.lastActivity = Date.now()
    this.seq += 1
    const entry = { seq: this.seq, t: clockText(), level, msg: message }
    if (step !== null) entry.step = step
    this.logs.push(entry)
    if (this.logs.length > 2000) this.logs.splice(0, this.logs.length - 2000)
    try {
      appendFileSync(join(this.dir, 'log.txt'), `${entry.t} [${level.toUpperCase()}] ${message}\n`, 'utf8')
    } catch { /* ignore */ }
    this.broadcast({ type: 'log', ...entry })
  }

  broadcast(payload) {
    if (this.subs.size === 0) return
    const data = `data: ${JSON.stringify(payload)}\n\n`
    for (const res of this.subs) {
      try { res.write(data) } catch { this.subs.delete(res) }
    }
  }

  snapshot(includeLogs = true) {
    const body = {
      id: this.id,
      status: this.status,
      step: this.step,
      step_label: this.stepLabel,
      params: publicParams(this.params),
      createdAt: this.createdAt,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      elapsed: this.elapsed(),
      result: this.result,
      error: this.error,
      artifacts: this.artifacts,
    }
    if (includeLogs) body.logs = this.logs
    return body
  }

  elapsed() {
    if (!this.startedAt) return 0
    const end = this.finishedAt ?? Date.now()
    return Math.max(0, Math.round((end - this.startedAt) / 1000))
  }

  finish(status, error = null) {
    if (this.finalized) return
    this.finalized = true
    if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null }
    this.status = status
    this.error = error
    this.finishedAt = Date.now()
    try { this.onFinish?.(this) } catch { /* ignore */ }
    this.broadcast({
      type: 'done',
      status,
      result: this.result,
      error: this.error,
      elapsed: this.elapsed(),
    })
    for (const res of this.subs) {
      try { res.end() } catch { /* ignore */ }
    }
    this.subs.clear()
    try { this.resolveDone?.(this) } catch { /* ignore */ }
  }
}

function readRunFromDisk(runsRoot, id) {
  const dir = join(runsRoot, id)
  const jobPath = join(dir, 'job.json')
  if (!existsSync(jobPath)) return null
  try {
    const meta = JSON.parse(readFileSync(jobPath, 'utf8'))
    const resultPath = join(dir, 'result.json')
    const errorPath = join(dir, 'error.json')
    const result = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : null
    const error = existsSync(errorPath) ? JSON.parse(readFileSync(errorPath, 'utf8')) : null
    let status = 'unknown'
    if (result?.ok) status = 'succeeded'
    else if (error) status = 'failed'
    return {
      id,
      status,
      params: meta.params ?? {},
      createdAt: meta.createdAt ? Date.parse(meta.createdAt) : null,
      finishedAt: null,
      result,
      error,
      elapsed: result?.elapsed_sec ?? null,
    }
  } catch {
    return null
  }
}

function listHistory(runsRoot) {
  let entries = []
  try {
    entries = readdirSync(runsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  } catch { return [] }
  const runs = []
  for (const name of entries) {
    const run = readRunFromDisk(runsRoot, name)
    if (run) runs.push(run)
  }
  runs.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  return runs.slice(0, MAX_HISTORY)
}

/* ── execution ───────────────────────────────────────────────────────────── */

async function runJob(jobContext, job, params) {
  const tr = (message) => localize(String(message ?? ''), params.locale)
  job.status = 'running'
  job.startedAt = Date.now()
  job.push('info', tr(`실행 시작 — ${params.mall_name}(${params.mall_id}) · playwright-core ${PLAYWRIGHT_VERSION}`))
  job.broadcast({ type: 'status', status: job.status, step: job.step, step_label: job.stepLabel, elapsed: 0 })

  const emit = (level, message, step = null) => {
    if (job.finalized) return
    const text = tr(message)
    if (level === 'step') {
      job.step = Number(step ?? job.step)
      job.stepLabel = String(text)
      job.push('step', text, job.step)
      job.broadcast({
        type: 'status', status: job.status, step: job.step, step_label: job.stepLabel, elapsed: job.elapsed(),
      })
      return
    }
    if (level === 'artifact') {
      const name = String(message)
      job.artifacts.push(name)
      job.push('info', tr(`스크린샷 저장: ${name}`))
      job.broadcast({ type: 'artifact', name })
      return
    }
    job.push(level, text)
  }

  const flow = new CoupangFlow(params, emit, job.dir, () => job.cancelRequested || job.cancelled)
  job.flow = flow

  job.watchdog = setInterval(() => {
    if (job.finalized) { clearInterval(job.watchdog); job.watchdog = null; return }
    if (Date.now() - job.lastActivity > 300000) {
      job.push('error', tr('5분 동안 엔진 응답이 없어 실행을 중지합니다.'))
      cancelJob(job)
    }
  }, 30000)

  try {
    const result = await flow.run()
    job.result = result
    writeFileSync(join(job.dir, 'result.json'), JSON.stringify(result, null, 2), 'utf8')
    if (result.order?.orderId) job.push('ok', tr(`완료 — 주문 ${result.order.orderId} / ${result.elapsed_sec}초`))
    else job.push('ok', tr(`완료 — 주문서 진입 ${result.checkout_reached} / ${result.elapsed_sec}초`))
    job.finish('succeeded')
  } catch (error) {
    if (error instanceof CancelledError || job.cancelRequested) {
      job.push('warn', tr('실행이 중지되었습니다.'))
      job.finish('cancelled')
    } else if (error instanceof FlowError) {
      const payload = {
        code: error.code,
        message: tr(error.message),
        hint: tr(error.hint),
        details: error.details ?? null,
      }
      writeFileSync(join(job.dir, 'error.json'), JSON.stringify(payload, null, 2), 'utf8')
      job.push('error', payload.message)
      if (payload.hint) job.push('info', tr(`힌트: ${payload.hint}`))
      job.finish('failed', payload)
    } else {
      const payload = {
        code: 'UNEXPECTED',
        message: tr('실행 중 예상치 못한 오류가 발생했습니다.'),
        hint: String(error?.stack ?? error).slice(0, 1200),
      }
      writeFileSync(join(job.dir, 'error.json'), JSON.stringify(payload, null, 2), 'utf8')
      job.push('error', payload.message)
      job.push('info', tr(`상세: ${String(error?.message ?? error).slice(0, 300)}`))
      job.finish('failed', payload)
    }
  } finally {
    jobContext.activeByMall.delete(params.mall_id)
  }
}

function startJob(jobContext, body) {
  assertNotRestarting(jobContext)
  const settings = jobContext.settings
  const store = resolveStore(jobContext, body.mall_id) ?? resolveStore(jobContext, body.mall_name)
  const locale = body.locale ?? 'zh'
  if (!store) {
    const tr = (message) => localize(message, locale)
    throw new HttpError(
      400,
      tr(`점포를 찾을 수 없습니다: ${String(body.mall_id ?? body.mall_name ?? '').trim()}`),
      tr('점포명을 정확히 입력하거나 站斧 점포 목록에서 선택하세요.'),
    )
  }
  const merged = {
    ...body,
    mall_id: store.id,
    mall_name: store.name || store.id,
    browse: body.browse ?? settings.browse,
    pages: body.pages ?? settings.pages,
    add_to_cart: body.add_to_cart ?? settings.add_to_cart,
    go_checkout: body.go_checkout ?? settings.go_checkout,
    go_order: body.go_order ?? settings.go_order,
    fast_order: body.fast_order ?? settings.fast_order,
    block_images: body.block_images ?? settings.block_images,
    api_port: body.api_port ?? settings.api_port,
    locale,
  }
  const params = validateRun(merged)
  const tr = (message) => localize(message, params.locale)
  if (jobContext.activeByMall.has(params.mall_id)) {
    throw new HttpError(409, tr('이 점포에서 이미 실행 중입니다.'), tr('실행이 끝난 뒤 다시 시도하세요.'))
  }
  const active = [...jobContext.jobs.values()]
    .filter((job) => ['queued', 'running', 'cancelling'].includes(job.status))
  const limit = Math.max(1, Math.min(MAX_ACTIVE, Number(jobContext.settings.concurrency) || 1))
  if (active.length >= limit) {
    throw new HttpError(429, tr('동시 실행 한도를 초과했습니다.'), tr(`최대 ${limit}개까지 동시에 실행할 수 있습니다.`))
  }

  const id = makeRunId()
  const dir = join(RUNS_ROOT, id)
  mkdirSync(dir, { recursive: true })
  const job = new RunJob(id, dir, params)
  job.onFinish = (finished) => {
    const store = () => {
      try { jobContext.db.insertResult(jobToResultRow(finished)) } catch { /* ignore */ }
    }
    if (finished.status !== 'failed') {
      store()
      return
    }
    // 알림은 세션을 새로 만들 수도 있어 비동기다. 결과 저장은 알림 결과를 기다린 뒤 한다.
    void Promise.resolve(notifyChatAgent(jobContext, finished))
      .then((notice) => { finished.agentNotice = notice })
      .catch(() => { /* 알림 실패는 결과 저장을 막지 않는다 */ })
      .finally(store)
  }
  writeFileSync(
    join(dir, 'job.json'),
    JSON.stringify({ id, params: publicParams(params), createdAt: new Date().toISOString() }, null, 2),
    'utf8',
  )
  writeFileSync(join(dir, 'config.json'), JSON.stringify(params, null, 2), 'utf8')
  jobContext.jobs.set(id, job)
  jobContext.activeByMall.set(params.mall_id, id)
  void runJob(jobContext, job, params)
  return job
}

function cancelJob(job) {
  if (job.finalized || !['queued', 'running'].includes(job.status)) return false
  job.cancelRequested = true
  job.cancelled = true
  job.status = 'cancelling'
  job.push('warn', localize('중지 요청 — 현재 단계가 끝나는 대로 종료합니다.', job.params.locale))
  job.broadcast({ type: 'status', status: job.status, step: job.step, step_label: job.stepLabel, elapsed: job.elapsed() })
  setTimeout(() => {
    if (!job.finalized) job.finish('cancelled')
  }, 20000)
  return true
}

/* ── batch / plan ─────────────────────────────────────────────────────────── */

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

function touchRequest(jobContext, id, patch) {
  const row = jobContext.requests.find((entry) => entry.id === id)
  if (!row) return
  Object.assign(row, patch, { updated_at: new Date().toISOString() })
  jobContext.db.replaceRequests(jobContext.requests)
}

/** 실행을 시작하지 못한 요청(점포 없음 등)도 결과 화면에 남긴다. */
function insertFailedResult(jobContext, row, code, message) {
  const now = Date.now()
  try {
    jobContext.db.insertResult({
      id: `noid-${now}-${Math.random().toString(16).slice(2, 6)}`,
      request_id: row.id,
      mall_id: String(row.store ?? ''),
      mall_name: String(row.store ?? ''),
      keyword: String(row.keyword ?? ''),
      product: String(row.product ?? ''),
      item: String(row.item ?? ''),
      quantity: row.quantity ?? 1,
      status: 'failed',
      elapsed: 0,
      error_code: code,
      error_message: message,
      error_hint: '',
      screenshots: '[]',
      artifacts: '[]',
      created_at: now,
      started_at: now,
      finished_at: now,
    })
  } catch { /* ignore */ }
}

function jobToResultRow(job) {
  const params = job.params || {}
  const result = job.result || {}
  return {
    id: job.id,
    request_id: params.request_id ?? '',
    mall_id: params.mall_id ?? '',
    mall_name: params.mall_name ?? '',
    keyword: params.keyword ?? '',
    product: params.product ?? '',
    item: params.item ?? '',
    quantity: params.quantity ?? 1,
    status: job.status,
    elapsed: job.elapsed(),
    error_code: job.error?.code ?? '',
    error_message: job.error?.message ?? '',
    error_hint: job.error?.hint ?? '',
    final_url: result.final_url ?? '',
    title: result.title ?? '',
    checkout_reached: result.checkout_reached ? 1 : 0,
    payment_button_present: result.payment_button_present ? 1 : 0,
    order_summary: result.order_summary ?? '',
    order_info: result.order ? JSON.stringify(result.order) : '',
    screenshots: JSON.stringify(result.screenshots ?? []),
    artifacts: JSON.stringify(job.artifacts ?? []),
    agent_notice: JSON.stringify(job.agentNotice ?? null),
    created_at: job.createdAt ?? 0,
    started_at: job.startedAt ?? 0,
    finished_at: job.finishedAt ?? 0,
  }
}

function runToResultRow(run) {
  const params = run.params || {}
  const result = run.result || {}
  const error = run.error || {}
  return {
    id: run.id,
    request_id: params.request_id ?? '',
    mall_id: params.mall_id ?? '',
    mall_name: params.mall_name ?? '',
    keyword: params.keyword ?? '',
    product: params.product ?? '',
    item: params.item ?? '',
    quantity: params.quantity ?? 1,
    status: run.status ?? '',
    elapsed: run.elapsed ?? result.elapsed_sec ?? 0,
    error_code: error.code ?? '',
    error_message: error.message ?? '',
    error_hint: error.hint ?? '',
    final_url: result.final_url ?? '',
    title: result.title ?? '',
    checkout_reached: result.checkout_reached ? 1 : 0,
    payment_button_present: result.payment_button_present ? 1 : 0,
    order_summary: result.order_summary ?? '',
    order_info: result.order ? JSON.stringify(result.order) : '',
    screenshots: JSON.stringify(result.screenshots ?? []),
    artifacts: JSON.stringify(run.artifacts ?? []),
    agent_notice: JSON.stringify(run.agentNotice ?? null),
    created_at: run.createdAt ?? 0,
    started_at: 0,
    finished_at: 0,
  }
}

function collectResults(jobContext, limit = MAX_HISTORY) {
  const live = [...jobContext.jobs.values()]
    .filter((job) => ['queued', 'running', 'cancelling'].includes(job.status))
    .map((job) => job.snapshot(false))
  const stored = jobContext.db.listResults(limit).map(resultRowToRun)
  return [...live, ...stored]
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, limit)
}

async function runBatchRow(jobContext, batch, row) {
  const settings = jobContext.settings
  const store = resolveStore(jobContext, row.store)
  if (!store) {
    const message = `找不到购买店铺：${row.store || '(空)'}。请填写站斧里的店铺名称或店铺编号。`
    touchRequest(jobContext, row.id, { status: 'failed', message })
    insertFailedResult(jobContext, row, 'STORE_NOT_FOUND', message)
    batch.completed += 1
    batch.failed += 1
    return
  }
  touchRequest(jobContext, row.id, { status: 'running', message: '', store: store.name || row.store })
  const body = {
    keyword: row.keyword,
    product: row.product,
    item: row.item,
    quantity: row.quantity,
    mall_id: store.id,
    mall_name: store.name,
    browse: settings.browse,
    pages: settings.pages,
    add_to_cart: settings.add_to_cart,
    go_checkout: settings.go_checkout,
    go_order: settings.go_order,
    fast_order: settings.fast_order,
    block_images: settings.block_images,
    api_port: settings.api_port,
    locale: 'zh',
    request_id: row.id,
  }

  let job = null
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      job = startJob(jobContext, body)
      break
    } catch (error) {
      if (error instanceof HttpError && error.status === 429) { await sleep(2500); continue }
      throw error
    }
  }
  if (!job) {
    touchRequest(jobContext, row.id, { status: 'failed', message: '未能获得并发执行名额。' })
    batch.completed += 1
    batch.failed += 1
    return
  }
  await job.done
  const ok = job.status === 'succeeded'
  touchRequest(jobContext, row.id, {
    status: ok ? 'succeeded' : job.status === 'cancelled' ? 'cancelled' : 'failed',
    message: job.error?.message || job.result?.order?.orderUrl || job.result?.final_url || '',
    last_run_id: job.id,
  })
  batch.completed += 1
  if (!ok) batch.failed += 1
}

function startBatch(jobContext, ids) {
  assertNotRestarting(jobContext)
  if (jobContext.batch?.status === 'running') {
    throw new HttpError(409, '이미 실행 중인 배치가 있습니다.', '완료된 뒤 다시 시도하세요.')
  }
  const wanted = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null
  const rows = jobContext.requests
    .filter((row) => !wanted || wanted.has(row.id))
    .filter((row) => row.status !== 'succeeded')
  if (!rows.length) {
    throw new HttpError(
      400,
      '재실행할 요청이 없습니다.',
      '성공한 요청은 건너뜁니다. 내용을 수정하면 다시 실행 대상이 됩니다.',
    )
  }

  const limit = Math.max(1, Math.min(MAX_ACTIVE, Number(jobContext.settings.concurrency) || 1))
  const batch = {
    id: makeRunId(),
    status: 'running',
    total: rows.length,
    completed: 0,
    failed: 0,
    concurrency: limit,
    startedAt: Date.now(),
    finishedAt: null,
  }
  jobContext.batch = batch
  const queue = rows.slice()
  let active = 0
  const maybeFinish = () => {
    if (queue.length === 0 && active === 0 && batch.status === 'running') {
      batch.status = 'finished'
      batch.finishedAt = Date.now()
      saveJson(join(DATA_ROOT, 'last-batch.json'), batch)
    }
  }
  const pump = () => {
    while (active < limit && queue.length > 0) {
      const row = queue.shift()
      active += 1
      void runBatchRow(jobContext, batch, row)
        .catch((error) => {
          batch.completed += 1
          batch.failed += 1
          touchRequest(jobContext, row.id, { status: 'failed', message: String(error?.message ?? error).slice(0, 300) })
        })
        .finally(() => {
          active -= 1
          pump()
          maybeFinish()
        })
    }
    maybeFinish()
  }
  pump()
  return batch
}

function startScheduler(jobContext, logger) {
  const timer = setInterval(() => {
    try {
      const plan = jobContext.plan
      if (!plan?.enabled || jobContext.batch?.status === 'running') return
      if (!/^\d{2}:\d{2}$/.test(String(plan.time ?? ''))) return
      const now = new Date()
      const pad = (value) => String(value).padStart(2, '0')
      const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`
      const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
      if (plan.last_run_date === today || hhmm !== plan.time) return
      plan.last_run_date = today
      saveJson(PLAN_FILE, plan)
      const pending = jobContext.requests.filter((row) => row.status !== 'running' && row.status !== 'succeeded')
      if (!pending.length) return
      startBatch(jobContext, pending.map((row) => row.id))
      logger?.info?.(`coupang-automation plan started (${pending.length} rows)`)
    } catch (error) {
      logger?.warn?.(error instanceof Error ? error : new Error(String(error)))
    }
  }, 20000)
  return () => clearInterval(timer)
}

function collectRuns(jobContext, limit = MAX_HISTORY) {
  const memory = [...jobContext.jobs.values()].map((job) => job.snapshot(false))
  const history = listHistory(RUNS_ROOT).filter((run) => !jobContext.jobs.has(run.id))
  return [...memory, ...history]
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, limit)
}

/* ── update check / opt-in self-update ───────────────────────────────────── */

const UPDATE_CHECK_TTL_MS = 10 * 60 * 1000
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
const UPDATE_INITIAL_DELAY_MS = 15000

export function compareVersions(a, b) {
  const parse = (value) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value ?? '').trim())
    if (!match) return null
    return { nums: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ?? '' }
  }
  const left = parse(a)
  const right = parse(b)
  if (!left || !right) return null
  for (let index = 0; index < 3; index += 1) {
    if (left.nums[index] !== right.nums[index]) return left.nums[index] > right.nums[index] ? 1 : -1
  }
  if (left.pre === right.pre) return 0
  if (!left.pre) return 1
  if (!right.pre) return -1
  return left.pre.localeCompare(right.pre, 'en', { numeric: true })
}

export function parseReleaseInfo(release) {
  if (!release || typeof release !== 'object') throw new Error('GitHub 릴리스 응답이 비어 있습니다.')
  if (release.draft || release.prerelease) throw new Error('초안 또는 사전 릴리스는 자동 업데이트하지 않습니다.')
  const tag = String(release.tag_name ?? '').trim()
  const version = tag.replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`지원하지 않는 릴리스 태그입니다: ${tag || '(없음)'}`)
  const assetName = `local-coupang-automation-${version}.tgz`
  const asset = Array.isArray(release.assets) ? release.assets.find((entry) => entry?.name === assetName) : null
  if (!asset?.browser_download_url) throw new Error(`릴리스에서 ${assetName} 설치 파일을 찾지 못했습니다.`)
  const feed = process.env.COUPANG_UPDATE_FEED || UPDATE_API_URL
  const allowedPrefix = process.env.COUPANG_UPDATE_FEED
    ? `${new URL(feed).origin}/`
    : `https://github.com/${UPDATE_REPO}/releases/download/`
  if (!String(asset.browser_download_url).startsWith(allowedPrefix)) throw new Error('업데이트 파일 주소가 공식 릴리스 주소가 아닙니다.')
  return {
    version,
    tag,
    releaseUrl: String(release.html_url ?? ''),
    assetUrl: String(asset.browser_download_url),
    assetName,
    publishedAt: String(release.published_at ?? ''),
  }
}

async function fetchLatestRelease() {
  const feed = process.env.COUPANG_UPDATE_FEED || UPDATE_API_URL
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(feed, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': `coupang-automation-dsh/${PLUGIN_VERSION}`,
      },
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`업데이트 확인 실패 (GitHub HTTP ${response.status})`)
    return parseReleaseInfo(await response.json())
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('업데이트 확인 시간 초과')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function updateSnapshot(jobContext) {
  return {
    ...jobContext.updateState,
    installedVersion: jobContext.updateState.installedVersion || PLUGIN_VERSION,
    autoUpdate: jobContext.settings.auto_update !== false,
    active: activeRunCount(jobContext),
  }
}

function checkForUpdate(jobContext, { force = false } = {}) {
  if (jobContext.updateCheckPromise) return jobContext.updateCheckPromise
  const now = Date.now()
  const state = jobContext.updateState
  if (!force && state.lastCheckedAt && now - state.lastCheckedAt < UPDATE_CHECK_TTL_MS) return Promise.resolve(updateSnapshot(jobContext))
  const run = (async () => {
    state.checking = true
    state.lastError = ''
    try {
      const latest = await fetchLatestRelease()
      // 설치 직후 HMR이 아직 이전 모듈을 유지하는 짧은 순간에도 같은 버전을 반복 설치하지 않는다.
      const comparison = compareVersions(latest.version, state.installedVersion || PLUGIN_VERSION)
      if (comparison === null) throw new Error('버전 형식을 비교하지 못했습니다.')
      state.latestVersion = latest.version
      state.releaseUrl = latest.releaseUrl
      state.assetUrl = latest.assetUrl
      state.assetName = latest.assetName
      state.publishedAt = latest.publishedAt
      state.available = comparison > 0
      state.lastCheckedAt = Date.now()
    } catch (error) {
      state.lastError = String(error?.message ?? error)
    } finally {
      state.checking = false
    }
    return updateSnapshot(jobContext)
  })()
  jobContext.updateCheckPromise = run
  return run.finally(() => { if (jobContext.updateCheckPromise === run) jobContext.updateCheckPromise = null })
}

function hasRunningAutomation(jobContext) {
  const runningJob = [...jobContext.jobs.values()].some((job) => ['queued', 'running', 'cancelling'].includes(job.status))
  return runningJob || jobContext.batch?.status === 'running' || jobContext.zhanfuRestart?.status === 'running'
}

async function canAutoUpdate(jobContext) {
  try {
    const manager = jobContext.ctx?.get?.('pluginManager')
    if (typeof manager?.listBundles !== 'function') return false
    const bundles = await manager.listBundles({ names: [PLUGIN_NAME] })
    const bundle = Array.isArray(bundles) ? bundles.find((entry) => entry?.name === PLUGIN_NAME) : null
    const source = String(bundle?.source ?? '')
    // 로컬 link:/file: 개발 복사본은 자동으로 덮어쓰지 않는다. 공식 Git/tarball 설치만 자동 갱신한다.
    return source.startsWith(`github:${UPDATE_REPO}`)
      || source.includes(`github.com/${UPDATE_REPO}/`)
      || source.includes(`github.com/${UPDATE_REPO}.git`)
  } catch {
    return false
  }
}

function applyAvailableUpdate(jobContext, { manual = false } = {}) {
  if (jobContext.updateApplyPromise) return jobContext.updateApplyPromise
  const run = (async () => {
    const state = jobContext.updateState
    if (hasRunningAutomation(jobContext)) {
      if (manual) throw new HttpError(409, '자동화 실행 중에는 업데이트할 수 없습니다.', '실행이 끝난 뒤 다시 시도하세요.')
      return updateSnapshot(jobContext)
    }
    if (state.applying) return updateSnapshot(jobContext)
    if (!state.available || !state.assetUrl || !state.latestVersion) return updateSnapshot(jobContext)
    if (!manual && !(await canAutoUpdate(jobContext))) {
      state.lastError = '로컬 개발 설치본은 자동 업데이트하지 않습니다. 수동으로 업데이트해 주세요.'
      return updateSnapshot(jobContext)
    }
    const manager = jobContext.ctx?.get?.('pluginManager')
    if (typeof manager?.installBundle !== 'function') {
      state.lastError = 'DSH 플러그인 관리자를 사용할 수 없어 업데이트하지 못했습니다.'
      return updateSnapshot(jobContext)
    }
    state.applying = true
    state.lastError = ''
    state.lastAppliedVersion = ''
    try {
      const targetVersion = state.latestVersion
      const result = await manager.installBundle(state.assetUrl, {
        requestId: randomUUID(),
        expected: { name: PLUGIN_NAME, version: targetVersion },
      })
      if (result?.application === 'applied' || result?.application === 'restart-required') {
        state.installedVersion = targetVersion
        state.lastAppliedVersion = targetVersion
        state.lastAppliedAt = Date.now()
        state.available = false
        state.lastResult = { application: result.application, stage: result.stage, version: result.version || targetVersion }
      } else {
        state.lastError = result?.error?.diagnostic || result?.error?.code || `업데이트를 적용하지 못했습니다 (${result?.application || 'unknown'}).`
        state.lastResult = { application: result?.application || 'failed', stage: result?.stage || '' }
      }
    } catch (error) {
      state.lastError = String(error?.message ?? error)
    } finally {
      state.applying = false
    }
    return updateSnapshot(jobContext)
  })()
  jobContext.updateApplyPromise = run
  return run.finally(() => { if (jobContext.updateApplyPromise === run) jobContext.updateApplyPromise = null })
}

async function autoUpdateTick(jobContext) {
  if (!jobContext.settings.auto_update || hasRunningAutomation(jobContext)) return updateSnapshot(jobContext)
  const info = await checkForUpdate(jobContext)
  if (info.available && jobContext.settings.auto_update && !hasRunningAutomation(jobContext)) {
    return applyAvailableUpdate(jobContext, { manual: false })
  }
  return info
}

function startUpdateScheduler(jobContext) {
  const manager = jobContext.ctx?.get?.('pluginManager')
  if (typeof manager?.installBundle !== 'function') return () => {}
  let stopped = false
  const tick = () => {
    if (stopped) return
    void autoUpdateTick(jobContext).catch(() => { /* update errors are reported in /api/update */ })
  }
  const initial = setTimeout(tick, UPDATE_INITIAL_DELAY_MS)
  const interval = setInterval(tick, UPDATE_INTERVAL_MS)
  initial.unref?.()
  interval.unref?.()
  return () => {
    stopped = true
    clearTimeout(initial)
    clearInterval(interval)
  }
}

/* ── HTTP ────────────────────────────────────────────────────────────────── */

function serveScreenshot(res, job, name) {
  if (!/^[A-Za-z0-9_.-]+\.png$/.test(name)) { json(res, 400, { error: '잘못된 파일 이름입니다.' }); return }
  const full = normalize(join(job.dir, name))
  if (!full.startsWith(resolve(job.dir) + sep) || !existsSync(full)) {
    json(res, 404, { error: '스크린샷이 없습니다.' })
    return
  }
  res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' })
  createReadStream(full).pipe(res)
}

function serveLog(res, job) {
  const full = join(job.dir, 'log.txt')
  if (!existsSync(full)) { json(res, 404, { error: '로그가 없습니다.' }); return }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  createReadStream(full).pipe(res)
}

function streamJob(req, res, job) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })
  res.write(': connected\n\n')
  res.write(`data: ${JSON.stringify({
    type: 'status', status: job.status, step: job.step, step_label: job.stepLabel,
    elapsed: job.elapsed(), startedAt: job.startedAt,
  })}\n\n`)
  for (const log of job.logs) {
    res.write(`data: ${JSON.stringify({ type: 'log', ...log })}\n\n`)
  }
  if (job.finalized) {
    res.write(`data: ${JSON.stringify({ type: 'done', status: job.status, result: job.result, error: job.error, elapsed: job.elapsed() })}\n\n`)
    res.end()
    return
  }
  job.subs.add(res)
  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n') } catch { /* ignore */ }
  }, 20000)
  const cleanup = () => {
    clearInterval(heartbeat)
    job.subs.delete(res)
  }
  req.on('close', cleanup)
  res.on('close', cleanup)
}

function readLogsFromDisk(dir) {
  try {
    return readFileSync(join(dir, 'log.txt'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-400)
      .map((line, index) => {
        const match = /^(\d{2}:\d{2}:\d{2})\s+\[([A-Z]+)\s*\]\s?(.*)$/.exec(line)
        if (!match) return { seq: index + 1, t: '', level: 'info', msg: line }
        const [, time, rawLevel, message] = match
        const level = rawLevel === 'ERROR' ? 'error' : rawLevel === 'WARN' ? 'warn' : rawLevel === 'OK' ? 'ok' : 'info'
        return { seq: index + 1, t: time, level, msg: message }
      })
  } catch {
    return []
  }
}

async function handleRequest(req, res, jobContext) {
  const url = new URL(req.url ?? '/', 'http://local')
  if (!url.pathname.startsWith(BASE)) { json(res, 404, { error: 'not found' }); return }
  const rest = url.pathname.slice(BASE.length) || '/'
  const method = req.method ?? 'GET'

  if (method === 'GET' && rest === '/api/health') {
    syncZhanfuStores(jobContext)
    const zhanfu = await probeZhanfu(jobContext, Number.parseInt(url.searchParams.get('port') ?? String(jobContext.settings.api_port), 10) || 12678)
    const active = [...jobContext.jobs.values()].filter((job) => ['queued', 'running', 'cancelling'].includes(job.status)).length
    json(res, 200, {
      ok: true,
      version: 4,
      engine: { ok: true, name: 'playwright-core', version: PLAYWRIGHT_VERSION },
      zhanfu,
      stores: jobContext.stores.length,
      storeSync: jobContext.storeSync,
      update: updateSnapshot(jobContext),
      active,
      runsRoot: RUNS_ROOT,
    })
    return
  }

  if (method === 'GET' && rest === '/api/stores') {
    syncZhanfuStores(jobContext)
    const q = url.searchParams.get('q') ?? ''
    const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit') ?? '50', 10) || 50))
    json(res, 200, { total: jobContext.stores.length, items: searchStores(jobContext.stores, q, limit), sync: jobContext.storeSync })
    return
  }

  if (method === 'POST' && rest === '/api/stores/refresh') {
    const sync = syncZhanfuStores(jobContext, { force: true })
    json(res, 200, { total: jobContext.stores.length, sync })
    return
  }

  if (method === 'GET' && rest === '/api/requests') {
    json(res, 200, { rows: jobContext.requests })
    return
  }

  if (method === 'PUT' && rest === '/api/requests') {
    const body = await readBody(req)
    const rows = normalizeRequests(Array.isArray(body) ? body : body.rows)
    jobContext.requests = rows
    jobContext.db.replaceRequests(rows)
    json(res, 200, { rows })
    return
  }

  if (method === 'GET' && rest === '/api/zhanfu/status') {
    const port = Number.parseInt(url.searchParams.get('port') ?? String(jobContext.settings.api_port), 10) || jobContext.settings.api_port
    const startedAt = Date.now()
    const status = await zhanfuStatus({ exe: jobContext.settings.zhanfu_exe, port })
    const webdriver = status.listening
      ? await withTimeout(probeZhanfu(jobContext, port), CHECK_TIMEOUT_MS, () => ({ ok: false, port, error: 'probe timeout' }))
      : { ok: false, port }
    const took = Date.now() - startedAt
    if (took > 3000 || status.partial) {
      zhanfuLog(jobContext, null, `status 느림 ${took}ms (partial=${status.partial}, listening=${status.listening}, webdriver=${webdriver.ok})`)
    }
    if (webdriver.ok) syncZhanfuStores(jobContext)
    json(res, 200, {
      checkedAt: Date.now(),
      took,
      ...status,
      webdriver: webdriver.ok,
      active: activeRunCount(jobContext),
      batchRunning: jobContext.batch?.status === 'running',
      restart: jobContext.zhanfuRestart,
      stores: jobContext.stores.length,
      storeSync: jobContext.storeSync,
    })
    return
  }

  if (method === 'POST' && rest === '/api/zhanfu/restart') {
    const state = startZhanfuRestart(jobContext)
    json(res, 202, { restart: state })
    return
  }

  if (method === 'GET' && rest === '/api/settings') {
    json(res, 200, { settings: jobContext.settings })
    return
  }

  if (method === 'GET' && rest === '/api/update') {
    json(res, 200, { update: updateSnapshot(jobContext) })
    return
  }

  if (method === 'POST' && rest === '/api/update/check') {
    const update = await checkForUpdate(jobContext, { force: true })
    json(res, 200, { update })
    return
  }

  if (method === 'POST' && rest === '/api/update/apply') {
    let update = await checkForUpdate(jobContext, { force: true })
    if (update.available) update = await applyAvailableUpdate(jobContext, { manual: true })
    json(res, 200, { update })
    return
  }

  if (method === 'GET' && rest === '/api/agent') {
    const archived = archivedSessionIds(jobContext.ctx)
    const agents = liveAgents(jobContext.ctx).map((agent) => ({
      id: agent.id,
      status: agent.status ?? '',
      archived: archived.has(agent.id),
    }))
    const target = pickChatAgent(jobContext.ctx, jobContext)
    json(res, 200, { lastSessionId: jobContext.lastSessionId, target: target?.id ?? '', agents })
    return
  }

  if (method === 'PUT' && rest === '/api/settings') {
    const body = await readBody(req)
    const incomingExe = String((body.settings ?? body)?.zhanfu_exe ?? '').trim().replace(/^"(.*)"$/, '$1')
    if (incomingExe && !isZhanfuExePath(incomingExe)) {
      throw new HttpError(400, '站斧 실행 파일 경로가 올바르지 않습니다.', '드라이브 경로로 시작하고 파일 이름이 站斧.exe 여야 합니다. 예: C:\\Program Files\\ZhanFu\\站斧.exe')
    }
    jobContext.settings = normalizeSettings({ ...jobContext.settings, ...(body.settings ?? body) })
    saveJson(SETTINGS_FILE, jobContext.settings)
    if (jobContext.settings.auto_update) void autoUpdateTick(jobContext).catch(() => { /* status is exposed by /api/update */ })
    json(res, 200, { settings: jobContext.settings })
    return
  }

  if (method === 'GET' && rest === '/api/plan') {
    json(res, 200, { plan: jobContext.plan, next_run: planNextRun(jobContext.plan) })
    return
  }

  if (method === 'PUT' && rest === '/api/plan') {
    const body = await readBody(req)
    const input = body.plan ?? body
    const time = String(input.time ?? '09:00')
    if (!/^\d{2}:\d{2}$/.test(time) || Number(time.slice(0, 2)) > 23 || Number(time.slice(3, 5)) > 59) {
      throw new HttpError(400, '실행 시각은 HH:MM 형식이어야 합니다.')
    }
    const previous = jobContext.plan
    jobContext.plan = {
      enabled: Boolean(input.enabled),
      time,
      last_run_date: previous?.time === time ? String(previous?.last_run_date ?? '') : '',
    }
    saveJson(PLAN_FILE, jobContext.plan)
    json(res, 200, { plan: jobContext.plan, next_run: planNextRun(jobContext.plan) })
    return
  }

  if (method === 'GET' && rest === '/api/batch') {
    json(res, 200, { batch: jobContext.batch })
    return
  }

  if (method === 'POST' && rest === '/api/batch/run') {
    const body = await readBody(req)
    const batch = startBatch(jobContext, Array.isArray(body.ids) ? body.ids : null)
    json(res, 202, { batch })
    return
  }

  if (method === 'GET' && rest === '/api/requests/template.xlsx') {
    const buffer = buildTemplateXlsx()
    res.writeHead(200, {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="coupang-requests-template.xlsx"',
      'content-length': buffer.length,
      'cache-control': 'no-store',
    })
    res.end(buffer)
    return
  }

  if (method === 'POST' && rest === '/api/requests/import') {
    const body = await readBody(req, 12 * 1024 * 1024)
    const filename = String(body.filename ?? '')
    const encoded = String(body.data ?? '')
    if (!encoded) throw new HttpError(400, '업로드한 파일이 비어 있습니다.')
    const buffer = Buffer.from(encoded, 'base64')
    let matrix
    if (/\.(csv|txt)$/i.test(filename)) matrix = parseCsvMatrix(buffer.toString('utf8'))
    else matrix = parseXlsxMatrix(buffer)
    const rows = rowsFromMatrix(matrix)
    if (!rows.length) throw new HttpError(400, '가져올 요청 행을 찾지 못했습니다.', '첫 줄에 점포·키워드·상품번호·품목번호·수량 열이 있는지 확인하세요.')
    json(res, 200, { rows: normalizeRequests(rows) })
    return
  }

  if (method === 'GET' && rest === '/api/results/export.csv') {
    const csv = resultsCsv(jobContext)
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="coupang-results.csv"',
      'cache-control': 'no-store',
    })
    res.end(csv)
    return
  }

  if (method === 'DELETE' && rest === '/api/results') {
    const active = [...jobContext.jobs.values()]
      .filter((job) => ['queued', 'running', 'cancelling'].includes(job.status))
    if (active.length) {
      throw new HttpError(409, '실행 중에는 결과를 삭제할 수 없습니다.', '실행이 끝난 뒤 다시 시도하세요.')
    }
    jobContext.db.clearResults()
    for (const job of jobContext.jobs.values()) {
      try { rmSync(job.dir, { recursive: true, force: true }) } catch { /* ignore */ }
    }
    jobContext.jobs.clear()
    jobContext.activeByMall.clear()
    jobContext.batch = null
    let entries = []
    try { entries = readdirSync(RUNS_ROOT) } catch { entries = [] }
    for (const name of entries) {
      try { rmSync(join(RUNS_ROOT, name), { recursive: true, force: true }) } catch { /* ignore */ }
    }
    json(res, 200, { ok: true })
    return
  }

  if (method === 'GET' && rest === '/api/results') {
    const limit = Math.max(1, Math.min(MAX_HISTORY, Number.parseInt(url.searchParams.get('limit') ?? '100', 10) || 100))
    json(res, 200, { items: collectResults(jobContext, limit) })
    return
  }

  if (method === 'GET' && rest === '/api/runs') {
    const snapshots = [...jobContext.jobs.values()].map((job) => job.snapshot(false))
    const live = snapshots.filter((snapshot) => ['queued', 'running', 'cancelling'].includes(snapshot.status))
    const finished = snapshots.filter((snapshot) => ['succeeded', 'failed', 'cancelled'].includes(snapshot.status))
    const history = [...finished, ...listHistory(RUNS_ROOT).filter((run) => !jobContext.jobs.has(run.id))]
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
      .slice(0, MAX_HISTORY)
    json(res, 200, { live, history })
    return
  }

  if (method === 'POST' && rest === '/api/runs') {
    const body = await readBody(req)
    const job = startJob(jobContext, body)
    json(res, 202, { id: job.id, status: job.status })
    return
  }

  const match = /^\/api\/runs\/([A-Za-z0-9._-]+)(\/stream|\/cancel|\/log|\/screenshot\/([A-Za-z0-9_.-]+\.png))?$/.exec(rest)
  if (match) {
    const id = match[1]
    const action = match[2] ?? ''
    const job = jobContext.jobs.get(id)
    if (!job) {
      const stored = readRunFromDisk(RUNS_ROOT, id)
      if (!stored) { json(res, 404, { error: '실행 기록을 찾을 수 없습니다.' }); return }
      if (method === 'GET' && action === '') {
        json(res, 200, { ...stored, logs: readLogsFromDisk(join(RUNS_ROOT, id)) })
        return
      }
      if (method === 'GET' && action === '/log') { serveLog(res, { dir: join(RUNS_ROOT, id) }); return }
      if (method === 'GET' && match[3]) { serveScreenshot(res, { dir: join(RUNS_ROOT, id) }, match[3]); return }
      json(res, 409, { error: '실행이 종료되어 스트리밍할 수 없습니다.' })
      return
    }
    if (method === 'GET' && action === '') { json(res, 200, job.snapshot(true)); return }
    if (method === 'GET' && action === '/stream') { streamJob(req, res, job); return }
    if (method === 'GET' && action === '/log') { serveLog(res, job); return }
    if (method === 'GET' && match[3]) { serveScreenshot(res, job, match[3]); return }
    if (method === 'POST' && action === '/cancel') {
      const cancelled = cancelJob(job)
      json(res, cancelled ? 202 : 409, { ok: cancelled, status: job.status })
      return
    }
  }

  if (method === 'POST' && rest === '/api/agent/notify-test') {
    const body = await readBody(req).catch(() => ({}))
    const job = {
      id: 'notify-test',
      dir: RUNS_ROOT,
      params: { mall_id: '1000001', mall_name: 'demo-store-1' },
      stepLabel: 'AI 알림 연결 테스트',
      error: { code: 'AI_NOTIFY_TEST', message: String(body.message ?? 'AI 알림 연결 테스트입니다.'), hint: '' },
    }
    // forceNew: 대상이 하나도 없을 때의 경로(새 대화 생성)를 강제로 시험한다.
    const notice = await notifyChatAgent(jobContext, job, { forceNew: body.forceNew === true })
    let archived = false
    // archive: 방금 만든 시험용 세션만 보관 처리한다(다른 세션에는 절대 손대지 않는다).
    if (body.archive === true && notice.created && notice.sessionId) {
      try {
        await jobContext.ctx.get('workspaceRegistry')?.archiveSession?.(notice.sessionId, { stopActivity: true })
        archived = true
      } catch (error) {
        jobContext.ctx.logger?.warn?.(`coupang-automation: 시험용 세션 보관 실패 — ${String(error?.message ?? error)}`)
      }
    }
    json(res, 200, { ...notice, target: notice.sessionId, archived })
    return
  }

  json(res, 404, { error: 'not found' })
}

export function apply(ctx) {
  mkdirSync(RUNS_ROOT, { recursive: true })
  const db = openCoupangDb(DB_FILE)
  const manualStores = loadStores()
  const jobContext = {
    jobs: new Map(),
    activeByMall: new Map(),
    manualStores,
    autoStores: [],
    stores: manualStores,
    storeSync: { ok: false, pending: true, at: 0, autoCount: 0, manualCount: manualStores.length, totalCount: manualStores.length, updatedAt: '', stale: false, error: '' },
    storeSyncAttemptAt: 0,
    storeSyncLastOk: false,
    storeSyncLastError: '',
    zhanfuCatalogStamp: '',
    updateState: {
      installedVersion: PLUGIN_VERSION, latestVersion: '', available: false, releaseUrl: '', assetUrl: '',
      checking: false, applying: false, lastCheckedAt: 0, lastError: '', lastAppliedVersion: '', lastNote: '',
    },
    updateCheckPromise: null,
    updateApplyPromise: null,
    zhanfuCache: null,
    zhanfuRestart: null,
    ctx,
    db,
    requests: db.loadRequests(),
    lastSessionId: '',
    lastNotifyAt: 0,
    settings: normalizeSettings(loadJson(SETTINGS_FILE, DEFAULT_SETTINGS)),
    plan: loadJson(PLAN_FILE, { enabled: false, time: '09:00', last_run_date: '' }),
    batch: null,
  }
  syncZhanfuStores(jobContext, { force: true })

  // 기존 JSON/실행 폴더 데이터를 SQLite로 1회 이관한다.
  if (!db.getMeta('legacy_requests')) {
    if (jobContext.requests.length === 0) {
      const legacy = normalizeRequests(loadJson(REQUESTS_FILE, []))
      if (legacy.length) {
        jobContext.requests = legacy
        db.replaceRequests(legacy)
      }
    }
    db.setMeta('legacy_requests', '1')
  }
  if (!db.getMeta('legacy_results')) {
    if (db.countResults() === 0) {
      for (const run of listHistory(RUNS_ROOT, MAX_HISTORY)) {
        try { db.insertResult(runToResultRow(run)) } catch { /* ignore */ }
      }
    }
    db.setMeta('legacy_results', '1')
  }

  const stopScheduler = startScheduler(jobContext, ctx.logger)
  const stopUpdateScheduler = startUpdateScheduler(jobContext)

  // 대화 중인 세션을 기억해 두었다가 실패 알림 대상으로 사용한다.
  try {
    ctx.on('agent/inbox/claimed', (payload) => {
      const id = payload?.agent?.id ?? payload?.agent?.session?.id
      if (id) jobContext.lastSessionId = id
    })
    ctx.on('session/event', (session, event) => {
      const id = session?.header?.id ?? session?.id
      if (!id || !event?.type) return
      if (event.type === 'turn/start' || event.type === 'user/message' || event.type === 'assistant/message') {
        jobContext.lastSessionId = id
      }
    })
    // 사용자가 세션을 삭제(보관)하면 기억을 버린다. 다시는 그 대화로 알림을 보내지 않는다.
    ctx.on('workspace/session-archived', (payload) => {
      const id = payload?.sessionId
      if (id && jobContext.lastSessionId === id) jobContext.lastSessionId = ''
    })
  } catch { /* 선택 기능: 구독할 수 없으면 실행 중/마지막 세션으로 대체한다 */ }

  const disposeRoute = ctx.webServer.register({
    kind: 'prefix',
    path: BASE,
    handler: (req, res) => {
      handleRequest(req, res, jobContext).catch((error) => {
        if (res.headersSent) { res.destroy(); return }
        if (error instanceof HttpError) {
          json(res, error.status, { error: error.message, hint: error.hint })
          return
        }
        ctx.logger?.warn?.(error instanceof Error ? error : new Error(String(error)))
        json(res, 500, { error: '서버 내부 오류', hint: String(error?.message ?? error) })
      })
    },
  })

  ctx.effect(() => () => {
    stopScheduler()
    stopUpdateScheduler()
    if (jobContext.batch?.status === 'running') jobContext.batch.status = 'cancelled'
    disposeRoute()
    for (const job of jobContext.jobs.values()) {
      job.cancelRequested = true
      job.cancelled = true
      for (const res of job.subs) {
        try { res.end() } catch { /* ignore */ }
      }
      job.subs.clear()
    }
    jobContext.jobs.clear()
    jobContext.activeByMall.clear()
    try { jobContext.db.close() } catch { /* ignore */ }
  }, 'coupang-automation: routes and runs')

  ctx.logger?.info?.(`coupang-automation ready at ${BASE} (engine: playwright-core ${PLAYWRIGHT_VERSION}, runs: ${RUNS_ROOT})`)
}

// hmr refresh marker for parallel test setup

// host reload after parallel test cleanup
