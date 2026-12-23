/**
 * 站斧(ZhanFu) 프로세스 관리: 상태 확인과 WebDriver 모드 재시작.
 *
 * 站斧는 자동 업데이트 뒤 일반 모드(--updated)로 다시 켜져 WebDriver HTTP 포트가 닫힌다.
 * restartZhanfu()는 站斧.exe 프로세스를 모두 닫고(먼저 정상 종료, 8초 뒤 강제 종료)
 * `--run_type=web_driver --ipc_type=http --httpport=<port>` 로 다시 켠 뒤 포트가 열릴 때까지 기다린다.
 *
 * 비ASCII 경로(站斧.exe)는 셸 문자열 없이 spawn/execFile 인자 배열로만 넘긴다.
 * 외부 명령은 deps 로 주입할 수 있어 단위 테스트에서 실제 프로세스를 건드리지 않는다.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { basename, dirname } from 'node:path'

export const DEFAULT_ZHANFU_EXE = 'C:\\Program Files\\ZhanFu\\站斧.exe'
export const GRACEFUL_WAIT_MS = 8000
export const FORCE_WAIT_MS = 10000
export const PORT_WAIT_MS = 60000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function imageNameOf(exe) {
  return basename(String(exe || DEFAULT_ZHANFU_EXE).replace(/\//g, '\\').split('\\').pop() || '站斧.exe')
}

/** tasklist CSV 출력에서 PID만 뽑는다(이미지 이름은 콘솔 코드페이지 때문에 깨질 수 있어 쓰지 않는다). */
export function parseTasklistPids(output) {
  const pids = []
  for (const line of String(output ?? '').split(/\r?\n/)) {
    const match = /^"[^"]*","(\d+)"/.exec(line.trim())
    if (match) pids.push(Number(match[1]))
  }
  return pids
}

export const CHECK_TIMEOUT_MS = 5000
export const RESTART_LIMIT_MS = 90000

/** promise 가 ms 안에 끝나지 않으면 fallback() 결과로 끝낸다(원래 promise 는 무시). */
export function withTimeout(promise, ms, fallback) {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        try { resolve(fallback()) } catch (error) { reject(error) }
      }, ms)
    }),
  ])
}

/**
 * 외부 명령 실행. execFile 은 stdout 파이프가 닫혀야(close) 콜백을 부르므로, 파이프 핸들이
 * 다른 프로세스(예: 동시에 띄운 站斧)로 새어 나가면 영원히 끝나지 않을 수 있다.
 * 그래서 프로세스 exit 를 기준으로 끝내고, 그래도 안 끝나면 timeoutMs 뒤에 강제로 끝낸다.
 */
export function runCommand(file, args, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child
    const finish = (code) => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      resolve({ code, stdout, stderr })
    }
    const hardTimer = setTimeout(() => {
      try { child?.kill() } catch { /* ignore */ }
      finish('ETIMEDOUT')
    }, timeoutMs)
    try {
      child = execFile(file, args, { windowsHide: true, timeout: timeoutMs }, (error) => {
        finish(error ? (error.code ?? 1) : 0)
      })
    } catch (error) {
      finish(error?.code ?? 'ESPAWN')
      return
    }
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => { stdout += chunk })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk) => { stderr += chunk })
    // 프로세스가 끝났는데 파이프가 안 닫히면 잠깐 기다렸다가 모은 출력으로 끝낸다.
    child.once('exit', (code) => { setTimeout(() => finish(code ?? 0), 300) })
  })
}

export async function listPids(exe) {
  const result = await runCommand('tasklist', ['/FO', 'CSV', '/NH', '/FI', `IMAGENAME eq ${imageNameOf(exe)}`])
  return parseTasklistPids(result.stdout)
}

function pidArgs(pids) {
  return pids.flatMap((pid) => ['/PID', String(pid)])
}

/** /F 없이 taskkill → 창에 WM_CLOSE 를 보낸다(정상 종료 요청). */
export async function closeGracefully(pids) {
  if (pids.length) await runCommand('taskkill', pidArgs(pids))
}

export async function forceKill(pids) {
  if (pids.length) await runCommand('taskkill', ['/F', ...pidArgs(pids)])
}

export function isPortListening(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false
    let socket
    const done = (value) => {
      if (settled) return
      settled = true
      clearTimeout(hardTimer)
      try { socket?.destroy() } catch { /* ignore */ }
      resolve(value)
    }
    // 소켓 idle 타이머와 별개로 전역 타이머를 둬서 어떤 경우에도 timeoutMs 안에 끝난다.
    const hardTimer = setTimeout(() => done(false), timeoutMs)
    try {
      socket = net.connect({ host: '127.0.0.1', port })
    } catch {
      done(false)
      return
    }
    socket.on('error', () => done(false))
    socket.once('connect', () => done(true))
  })
}

/**
 * DSH 데스크톱 호스트는 Electron 실행 파일을 ELECTRON_RUN_AS_NODE=1 로 띄운 Node 프로세스다.
 * 그 환경을 그대로 물려주면 站斧.exe(Electron 앱)도 Node 로 실행되어 곧바로 종료된다(exit code 9).
 * Electron/Node/Chromium 관련 변수를 지운 환경으로 站斧를 띄운다.
 */
const STRIP_ENV_EXACT = new Set([
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_CHANNEL_FD',
  'NODE_CHANNEL_SERIALIZATION_MODE',
  'NODE_UNIQUE_ID',
  'NODE_EXTRA_CA_CERTS',
  'NODE_NO_WARNINGS',
  'NODE_PENDING_DEPRECATION',
  'NODE_REPL_EXTERNAL_MODULE',
  'UV_THREADPOOL_SIZE',
  'CHROME_CRASHPAD_PIPE_NAME',
  'CHROME_DEVEL_SANDBOX',
  'GOOGLE_API_KEY',
  'ORIGINAL_XDG_CURRENT_DESKTOP',
])
const STRIP_ENV_PREFIX = ['ELECTRON_', 'NODE_DEBUG', 'CHROME_', 'NODE_V8_', 'NODE_TEST_', 'NODE_COMPILE_CACHE']

export function cleanSpawnEnv(env = process.env) {
  const clean = {}
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value === undefined) continue
    const upper = key.toUpperCase()
    if (STRIP_ENV_EXACT.has(upper)) continue
    if (STRIP_ENV_PREFIX.some((prefix) => upper.startsWith(prefix))) continue
    clean[key] = value
  }
  return clean
}

export function webDriverArgs(port) {
  return ['--run_type=web_driver', '--ipc_type=http', `--httpport=${port}`]
}

/**
 * DSH가 꺼져도 살아 있도록 detached + unref 로 띄운다.
 * 결과의 exit 는 자식이 끝나면 { code, signal } 로 채워진다(조기 종료 감지용).
 */
export function spawnZhanfu(exe, port, env = cleanSpawnEnv(process.env)) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(exe, webDriverArgs(port), {
        cwd: dirname(exe),
        env,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
        shell: false,
      })
    } catch (error) {
      reject(error)
      return
    }
    const info = { pid: 0, exit: null }
    child.once('exit', (code, signal) => { info.exit = { code, signal } })
    child.once('error', reject)
    child.once('spawn', () => {
      child.removeListener('error', reject)
      child.on('error', () => { /* ignore after spawn */ })
      child.unref()
      info.pid = child.pid
      resolve(info)
    })
  })
}

export const defaultDeps = {
  exists: existsSync,
  listPids,
  closeGracefully,
  forceKill,
  isPortListening,
  spawnZhanfu,
  sleep,
  now: () => Date.now(),
}

export class ZhanfuError extends Error {
  constructor(code, message, hint = '') {
    super(message)
    this.code = code
    this.hint = hint
  }
}

async function waitUntil(deps, timeoutMs, intervalMs, check, label = 'check', log = () => {}) {
  const deadline = deps.now() + timeoutMs
  const checkTimeout = deps.timing?.check ?? CHECK_TIMEOUT_MS
  for (let round = 1; ; round += 1) {
    const started = deps.now()
    const ok = await withTimeout(check(), checkTimeout, () => {
      log(`${label} #${round}: ${checkTimeout}ms 안에 끝나지 않음 → 실패로 보고 계속`)
      return false
    })
    if (ok) {
      log(`${label} #${round}: ok (${deps.now() - started}ms)`)
      return true
    }
    if (round === 1 || round % 10 === 0) log(`${label} #${round}: 아직 (${deps.now() - started}ms)`)
    if (deps.now() >= deadline) return false
    await deps.sleep(intervalMs)
  }
}

/**
 * 站斧 상태: 실행 여부(프로세스)와 WebDriver 포트 리스닝 여부.
 */
export async function zhanfuStatus({ exe = DEFAULT_ZHANFU_EXE, port }, deps = defaultDeps) {
  const checkTimeout = deps.timing?.check ?? CHECK_TIMEOUT_MS
  let partial = false
  const [pids, listening] = await Promise.all([
    withTimeout(deps.listPids(exe).catch(() => []), checkTimeout, () => { partial = true; return [] }),
    withTimeout(deps.isPortListening(port).catch(() => false), checkTimeout, () => { partial = true; return false }),
  ])
  return {
    exe,
    exeExists: Boolean(deps.exists(exe)),
    running: pids.length > 0,
    processes: pids.length,
    port,
    listening,
    partial,
  }
}

/**
 * 站斧를 WebDriver 모드로 다시 켠다. onPhase(phase, message) 로 진행 단계를 알린다.
 * 성공하면 { ok: true, message }, 실패하면 ZhanfuError 를 던진다.
 */
export async function restartZhanfu({ exe = DEFAULT_ZHANFU_EXE, port, onPhase = () => {}, log = () => {} }, deps = defaultDeps) {
  const timing = { graceful: GRACEFUL_WAIT_MS, force: FORCE_WAIT_MS, port: PORT_WAIT_MS, poll: 500, ...(deps.timing ?? {}) }
  const phase = (name, message) => { log(`phase ${name}: ${message}`); onPhase(name, message) }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ZhanfuError('ZHANFU_BAD_PORT', `站斧 API 포트가 올바르지 않습니다: ${port}`, '공통설정에서 站斧 API 포트를 확인하세요.')
  }
  if (!deps.exists(exe)) {
    throw new ZhanfuError('ZHANFU_EXE_MISSING', `站斧 실행 파일을 찾지 못했습니다: ${exe}`, '공통설정의 站斧 실행 파일 경로를 확인하세요.')
  }

  const checkTimeout = timing.check ?? CHECK_TIMEOUT_MS
  const pidsOrUnknown = () => withTimeout(deps.listPids(exe), checkTimeout, () => null)
  let pids = await deps.listPids(exe)
  log(`exe=${exe} port=${port} 실행 중인 站斧 프로세스 ${pids.length}개`)
  if (pids.length) {
    phase('closing', `站斧 종료 중 (${pids.length}개 프로세스)…`)
    await deps.closeGracefully(pids)
    const closed = await waitUntil(deps, timing.graceful, timing.poll, async () => (await pidsOrUnknown())?.length === 0, 'close-wait', log)
    if (!closed) {
      pids = await deps.listPids(exe)
      phase('killing', `站斧가 응답하지 않아 강제 종료합니다 (${pids.length}개 프로세스)…`)
      await deps.forceKill(pids)
      const killed = await waitUntil(deps, timing.force, timing.poll, async () => (await pidsOrUnknown())?.length === 0, 'kill-wait', log)
      if (!killed) {
        throw new ZhanfuError('ZHANFU_KILL_FAILED', '站斧 프로세스를 종료하지 못했습니다.', '작업 관리자에서 站斧를 직접 종료한 뒤 다시 시도하세요.')
      }
    }
  }

  phase('starting', '站斧를 WebDriver 모드로 실행하는 중…')
  let launched
  try {
    launched = await deps.spawnZhanfu(exe, port)
    log(`spawn ok pid=${launched?.pid ?? '?'}`)
  } catch (error) {
    log(`spawn 실패: ${error?.message ?? error}`)
    throw new ZhanfuError('ZHANFU_SPAWN_FAILED', `站斧를 실행하지 못했습니다: ${error?.message ?? error}`, exe)
  }

  phase('waiting', `포트 ${port} 가 열리기를 기다리는 중… (최대 ${Math.round(timing.port / 1000)}초)`)
  // 띄운 프로세스가 끝났는데 포트도 안 열렸으면 60초를 기다리지 않고 바로 실패를 알린다.
  // 정상 종료(code 0)는 다른 站斧 프로세스에 넘겨주고 끝난 경우일 수 있어, 남은 站斧 가 없을 때만 실패로 본다.
  let exited = null
  const open = await waitUntil(deps, timing.port, Math.max(timing.poll, 1000), async () => {
    if (await deps.isPortListening(port)) return true
    const exit = launched?.exit
    if (exit && !exited) {
      log(`띄운 站斧 종료 감지 code=${exit.code} signal=${exit.signal}`)
      const others = exit.code === 0 ? ((await pidsOrUnknown()) ?? [1]) : []
      if (exit.code !== 0 || others.length === 0) {
        exited = exit
        return true
      }
    }
    return false
  }, 'port-wait', log)
  if (exited) {
    const code = exited.code ?? exited.signal ?? '?'
    const error = new ZhanfuError(
      'ZHANFU_EXITED',
      `站斧가 실행 직후 바로 종료되었습니다 (code ${code}).`,
      '站斧를 직접 한 번 실행해 보고, 업데이트 창이나 오류 창이 뜨는지 확인하세요.',
    )
    error.exitCode = code
    throw error
  }
  if (!open) {
    throw new ZhanfuError(
      'ZHANFU_PORT_TIMEOUT',
      `站斧는 켰지만 ${Math.round(timing.port / 1000)}초 안에 포트 ${port} 가 열리지 않았습니다.`,
      '站斧 로그인 화면이 떠 있으면 로그인한 뒤 상태를 다시 확인하세요.',
    )
  }
  return { ok: true, port, message: `站斧가 WebDriver 모드로 켜졌습니다 (127.0.0.1:${port}).` }
}
