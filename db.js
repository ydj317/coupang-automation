/**
 * 요청정보·결과정보 SQLite 저장소.
 *
 * node:sqlite(DatabaseSync)만 사용하며, 스크린샷/로그 파일은 기존처럼
 * 실행 폴더에 두고 메타데이터만 DB에 보관한다.
 */
import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  store TEXT DEFAULT '',
  keyword TEXT DEFAULT '',
  product TEXT DEFAULT '',
  item TEXT DEFAULT '',
  quantity INTEGER DEFAULT 1,
  status TEXT DEFAULT 'idle',
  message TEXT DEFAULT '',
  last_run_id TEXT DEFAULT '',
  updated_at TEXT DEFAULT '',
  created_at TEXT DEFAULT '',
  ord INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS results (
  id TEXT PRIMARY KEY,
  request_id TEXT DEFAULT '',
  mall_id TEXT DEFAULT '',
  mall_name TEXT DEFAULT '',
  keyword TEXT DEFAULT '',
  product TEXT DEFAULT '',
  item TEXT DEFAULT '',
  quantity INTEGER DEFAULT 1,
  status TEXT DEFAULT '',
  elapsed REAL DEFAULT 0,
  error_code TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  error_hint TEXT DEFAULT '',
  final_url TEXT DEFAULT '',
  title TEXT DEFAULT '',
  checkout_reached INTEGER DEFAULT 0,
  payment_button_present INTEGER DEFAULT 0,
  order_summary TEXT DEFAULT '',
  order_info TEXT DEFAULT '',
  screenshots TEXT DEFAULT '[]',
  artifacts TEXT DEFAULT '[]',
  agent_notice TEXT DEFAULT '',
  created_at INTEGER DEFAULT 0,
  started_at INTEGER DEFAULT 0,
  finished_at INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_results_created ON results (created_at DESC);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`

export class CoupangDb {
  constructor(file) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec(SCHEMA)
    this.ensureColumn('results', 'agent_notice', "TEXT DEFAULT ''")
    this.ensureColumn('results', 'order_info', "TEXT DEFAULT ''")
  }

  /** 기존 DB에 새 컬럼을 안전하게 추가한다. */
  ensureColumn(table, column, definition) {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all()
    if (columns.some((entry) => entry.name === column)) return
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }

  // ── requests ───────────────────────────────────────────────────────────
  loadRequests() {
    return this.db.prepare('SELECT * FROM requests ORDER BY ord ASC, created_at ASC').all().map((row) => ({
      id: String(row.id),
      store: String(row.store ?? ''),
      keyword: String(row.keyword ?? ''),
      product: String(row.product ?? ''),
      item: String(row.item ?? ''),
      quantity: Number(row.quantity) || 1,
      status: String(row.status ?? 'idle'),
      message: String(row.message ?? ''),
      last_run_id: String(row.last_run_id ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }))
  }

  replaceRequests(rows) {
    const insert = this.db.prepare(
      `INSERT INTO requests
        (id, store, keyword, product, item, quantity, status, message, last_run_id, updated_at, created_at, ord)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    this.db.exec('BEGIN')
    try {
      this.db.exec('DELETE FROM requests')
      rows.forEach((row, index) => {
        insert.run(
          String(row.id),
          String(row.store ?? ''),
          String(row.keyword ?? ''),
          String(row.product ?? ''),
          String(row.item ?? ''),
          Number(row.quantity) || 1,
          String(row.status ?? 'idle'),
          String(row.message ?? ''),
          String(row.last_run_id ?? ''),
          String(row.updated_at ?? ''),
          String(row.created_at ?? new Date().toISOString()),
          index,
        )
      })
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // ── results ────────────────────────────────────────────────────────────
  insertResult(row) {
    this.db.prepare(
      `INSERT OR REPLACE INTO results
        (id, request_id, mall_id, mall_name, keyword, product, item, quantity, status, elapsed,
         error_code, error_message, error_hint, final_url, title, checkout_reached,
         payment_button_present, order_summary, order_info, screenshots, artifacts, agent_notice, created_at, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      String(row.id),
      String(row.request_id ?? ''),
      String(row.mall_id ?? ''),
      String(row.mall_name ?? ''),
      String(row.keyword ?? ''),
      String(row.product ?? ''),
      String(row.item ?? ''),
      Number(row.quantity) || 1,
      String(row.status ?? ''),
      Number(row.elapsed) || 0,
      String(row.error_code ?? ''),
      String(row.error_message ?? ''),
      String(row.error_hint ?? ''),
      String(row.final_url ?? ''),
      String(row.title ?? ''),
      row.checkout_reached ? 1 : 0,
      row.payment_button_present ? 1 : 0,
      String(row.order_summary ?? ''),
      String(row.order_info ?? ''),
      String(row.screenshots ?? '[]'),
      String(row.artifacts ?? '[]'),
      String(row.agent_notice ?? ''),
      Number(row.created_at) || 0,
      Number(row.started_at) || 0,
      Number(row.finished_at) || 0,
    )
  }

  listResults(limit = 100) {
    return this.db.prepare('SELECT * FROM results ORDER BY created_at DESC, finished_at DESC LIMIT ?').all(limit)
  }

  countResults() {
    return Number(this.db.prepare('SELECT COUNT(*) AS count FROM results').get().count) || 0
  }

  clearResults() {
    this.db.exec('DELETE FROM results')
  }

  // ── meta ───────────────────────────────────────────────────────────────
  getMeta(key) {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key)
    return row ? String(row.value) : ''
  }

  setMeta(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, String(value))
  }

  close() {
    try { this.db.close() } catch { /* ignore */ }
  }
}

export function openCoupangDb(file) {
  return new CoupangDb(file)
}

export function parseJsonArray(text) {
  try {
    const value = JSON.parse(text || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/** DB 결과 행을 API/UI가 쓰는 실행 결과 형태로 변환한다. */
export function resultRowToRun(row) {
  const screenshots = parseJsonArray(row.screenshots)
  const artifacts = parseJsonArray(row.artifacts)
  let agentNotice = null
  try {
    agentNotice = row.agent_notice ? JSON.parse(row.agent_notice) : null
  } catch {
    agentNotice = null
  }
  let orderInfo = null
  try {
    orderInfo = row.order_info ? JSON.parse(row.order_info) : null
  } catch {
    orderInfo = null
  }
  const succeeded = row.status === 'succeeded'
  return {
    id: String(row.id),
    status: String(row.status),
    elapsed: Number(row.elapsed) || 0,
    createdAt: Number(row.created_at) || 0,
    params: {
      keyword: String(row.keyword ?? ''),
      product: String(row.product ?? ''),
      item: String(row.item ?? ''),
      quantity: Number(row.quantity) || 1,
      mall_id: String(row.mall_id ?? ''),
      mall_name: String(row.mall_name ?? ''),
      request_id: String(row.request_id ?? ''),
    },
    result: succeeded
      ? {
        ok: true,
        final_url: String(row.final_url ?? ''),
        title: String(row.title ?? ''),
        checkout_reached: Boolean(row.checkout_reached),
        payment_button_present: Boolean(row.payment_button_present),
        order_summary: String(row.order_summary ?? ''),
        order: orderInfo,
        screenshots,
        elapsed_sec: Number(row.elapsed) || 0,
      }
      : null,
    error: row.error_message
      ? {
        code: String(row.error_code ?? ''),
        message: String(row.error_message),
        hint: String(row.error_hint ?? ''),
      }
      : null,
    artifacts,
    agent_notice: agentNotice,
  }
}
