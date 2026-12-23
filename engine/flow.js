/**
 * 쿠팡 구매 화면(주문서)까지 진행하는 자동화 엔진 (Node / playwright-core).
 *
 * 站斧 브라우저의 CDP 포트에 붙어 검색 → 둘러보기 → 품목 선택 → 담기 →
 * 주문서까지 진행한다. go_order 설정이 켜진 경우에만 주문서에서 결제하기를 눌러
 * 무통장입금(가상계좌) 주문을 생성하고 입금 계좌를 기록한다. 站斧 API와 CDP만 사용하므로
 * 별도의 Python 런타임이 필요 없다.
 */
import { writeFileSync } from 'node:fs'
import { chromium } from '../vendor/playwright-core/index.mjs'

export const COUPANG_HOME = 'https://www.coupang.com/'
export const LOGIN_URL = 'https://login.coupang.com/login/login.pang'
export const CART_URL = 'https://cart.coupang.com/cartView.pang'
export const STEP_LABELS = [
  '점포 브라우저 연결',
  '쿠팡 로그인 확인',
  '키워드 검색',
  '검색 결과 둘러보기',
  '대상 상품 확인',
  '품목(판매자) 선택',
  '장바구니 담기',
  '구매 화면(주문서) 진입',
  '주문 완료(무통장입금)',
]

export class FlowError extends Error {
  constructor(code, message, hint = '', details = null) {
    super(message)
    this.name = 'FlowError'
    this.code = code
    this.hint = hint
    this.details = details
  }

  toJSON() {
    return { code: this.code, message: this.message, hint: this.hint, ...(this.details ? { details: this.details } : {}) }
  }
}

export class CancelledError extends Error {
  constructor() {
    super('사용자가 실행을 중지했습니다.')
    this.name = 'CancelledError'
  }
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const randomBetween = (min, max) => min + Math.random() * (max - min)

export function parseCheckoutTotal(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  let amount = null
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^(?:총|최종)\s*결제\s*금액/.test(lines[index])) continue
    const inline = lines[index].match(/([\d,]+)\s*원/)
    if (inline) amount = Number(inline[1].replace(/,/g, ''))
    else if (lines[index + 1]) {
      const next = lines[index + 1].match(/([\d,]+)\s*원/)
      if (next) amount = Number(next[1].replace(/,/g, ''))
    }
  }
  return amount
}

/** 주문서 대신 표시되는 명시적 차단 문구. URL만으로는 성공을 판단하지 않는다. */
export const CHECKOUT_BLOCKED_MARKERS = [
  '주문을 진행할 수 없습니다',
  '주문을 진행하실 수 없습니다',
  '주문이 제한되었습니다',
  '주문이 제한되어 있습니다',
  '주문이 불가능합니다',
  '결제를 진행할 수 없습니다',
  '결제가 제한되었습니다',
  '일시적인 오류로 이용이 불가능합니다',
  '비정상적인 접근',
]

export function checkoutBlockedMarker(text) {
  const body = String(text ?? '')
  return CHECKOUT_BLOCKED_MARKERS.find((marker) => body.includes(marker)) ?? ''
}

/**
 * 주문서 본문과 결제 버튼 존재 여부로 실제 화면 상태를 판정한다.
 * - ready: 결제 버튼과 총 결제 금액이 모두 보임
 * - blocked: 쿠팡이 주문 진행을 거부하는 안내 문구를 표시함
 * - not_ready: 아직 로딩 중이거나 주문서가 아니므로 재확인/복구가 필요함
 */
export function classifyCheckoutState(text, { payButton = false } = {}) {
  const body = String(text ?? '')
  const marker = checkoutBlockedMarker(body)
  const hasPayButton = Boolean(payButton)
  if (marker) return { state: 'blocked', marker, hasPayButton, hasTotal: false }
  const hasTotal = parseCheckoutTotal(body) !== null
  return {
    state: hasPayButton && hasTotal ? 'ready' : 'not_ready',
    marker: '',
    hasPayButton,
    hasTotal,
  }
}

function kstFromEpoch(value) {
  if (value === null || value === undefined || value === '') return null
  const date = new Date(Number(value))
  if (!Number.isFinite(date.getTime())) return null
  return `${new Date(date.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ')} KST`
}

/** 페이지 이동 중 실행 컨텍스트가 사라질 때 나는 오류인지 판별한다. */
function isNavigationError(error) {
  return /Execution context was destroyed|Cannot find context|Target page, context or browser has been closed|frame was detached|Navigation interrupted/i
    .test(String(error?.message ?? error))
}

async function zhanfuCall(port, action, args, browserId) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const body = {
      module: 'WebDriverModule',
      action,
      args: JSON.stringify(args ?? {}),
    }
    if (browserId) body.browserId = String(browserId)
    const response = await fetch(`http://127.0.0.1:${port}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await response.text()
    let payload
    try {
      payload = JSON.parse(text || '{}')
    } catch {
      throw new FlowError('ZHANFU_BAD_RESPONSE', '站斧 API 응답을 해석하지 못했습니다.', text.slice(0, 200))
    }
    if (String(payload.ret) !== '200') {
      throw new FlowError(
        'ZHANFU_ERROR',
        `站斧 API(${action}) 오류`,
        String(payload.error ?? JSON.stringify(payload).slice(0, 300)),
      )
    }
    return payload
  } catch (error) {
    if (error instanceof FlowError) throw error
    throw new FlowError(
      'ZHANFU_UNREACHABLE',
      `站斧 API(127.0.0.1:${port})에 연결할 수 없습니다.`,
      `${error.message} — 站斧 브라우저가 WebDriver 모드로 실행 중인지 확인하세요.`,
    )
  } finally {
    clearTimeout(timer)
  }
}

export class CoupangFlow {
  constructor(config, emit, runDir, isCancelled) {
    this.cfg = config
    this.emit = emit
    this.dir = runDir
    this.isCancelled = isCancelled ?? (() => false)
    this.browser = null
    this.context = null
    this.page = null
    this.started = 0
    this.currentStep = -1
    this.stepStarted = 0
    this.stepTimes = []
    this.screenshots = []
    this.itemSelected = false
    this.cartOk = false
    this.checkoutReached = false
    this.paymentButtonPresent = false
    this.orderSummary = ''
    this.orderInfo = null
    this.imageBlockingActive = false
    this.imageBlockedCount = 0
    this.recoveries = []
    this.lastCheckoutState = null
    this.checkoutWaitMs = 15000
    this.checkoutReloadLimit = 2
  }

  /** 주문까지 진행할 때는 기본적으로 시간을 아끼는 빠른 경로를 사용한다. */
  isFastOrder() {
    return Boolean(this.cfg.go_order && this.cfg.fast_order !== false)
  }

  // ── 로그/유틸 ───────────────────────────────────────────────────────────
  info(message) { this.emit('info', message) }
  ok(message) { this.emit('ok', message) }
  warn(message) { this.emit('warn', message) }

  checkCancel() {
    if (this.isCancelled()) throw new CancelledError()
  }

  step(number, label) {
    const now = Date.now()
    if (this.currentStep >= 0) {
      this.stepTimes.push({
        step: this.currentStep,
        label: STEP_LABELS[this.currentStep] ?? '',
        seconds: Math.round((now - this.stepStarted) / 100) / 10,
      })
    }
    this.currentStep = number
    this.stepStarted = now
    this.emit('step', label, number)
  }

  async nap(low = 0.25, high = 0.75) {
    const end = Date.now() + randomBetween(low, high) * 1000
    while (Date.now() < end) {
      this.checkCancel()
      await sleep(Math.min(80, Math.max(0, end - Date.now())))
    }
  }

  async wait(millis) {
    if (this.page) await this.page.waitForTimeout(Math.max(50, Math.min(millis, 10000)))
    this.checkCancel()
  }

  async bodyText() {
    try {
      return (await this.page.locator('body').innerText({ timeout: 12000 })) ?? ''
    } catch {
      return ''
    }
  }

  async firstVisible(locator) {
    try {
      const count = await locator.count()
      for (let index = 0; index < Math.min(count, 8); index += 1) {
        const candidate = locator.nth(index)
        try {
          if (await candidate.isVisible()) return candidate
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    return null
  }

  recordRecovery(kind, detail) {
    this.recoveries.push({ kind, detail, at: new Date().toISOString() })
  }

  async shot(name) {
    // 빠른 주문 모드에서는 성공 화면과 실패 화면만 남긴다(중간 캡처는 시간이 오래 걸린다).
    if (this.isFastOrder() && name !== '06_order.png' && name !== '99_error.png') return
    const output = `${this.dir}/${name}`
    try {
      await this.page.screenshot({ path: output, fullPage: false, timeout: 10000 })
      this.screenshots.push(name)
      this.emit('artifact', name)
      return
    } catch (error) {
      this.warn(`일반 스크린샷 실패(${name}) — CDP 직접 캡처로 재시도: ${String(error.message).slice(0, 120)}`)
    }
    // 일부 쿠팡 페이지는 웹폰트 로딩이 끝나지 않아 Playwright 캡처가 타임아웃된다.
    // 같은 화면을 Chromium CDP로 직접 캡처해 자동 복구한다.
    let session = null
    try {
      session = await this.context.newCDPSession(this.page)
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false,
      })
      if (!data) throw new Error('빈 이미지 응답')
      writeFileSync(output, Buffer.from(data, 'base64'))
      this.recordRecovery('screenshot_cdp_fallback', name)
      this.info(`CDP 직접 캡처로 저장: ${name}`)
      this.screenshots.push(name)
      this.emit('artifact', name)
    } catch (fallbackError) {
      this.warn(`스크린샷 저장 실패(${name}): ${String(fallbackError.message ?? fallbackError).slice(0, 120)}`)
    } finally {
      await session?.detach().catch(() => {})
    }
  }

  async safeEvaluate(fn, arg, attempts = 4) {
    let lastError = null
    for (let index = 0; index < attempts; index += 1) {
      this.checkCancel()
      try {
        return await this.page.evaluate(fn, arg)
      } catch (error) {
        lastError = error
        if (!isNavigationError(error) || index === attempts - 1) throw error
        this.warn(`페이지 전환 감지 — 잠시 후 재시도 (${index + 1}/${attempts})`)
        await sleep(500 + index * 400)
      }
    }
    throw lastError
  }

  async viewportSize() {
    try {
      return await this.safeEvaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
    } catch {
      return { w: 1280, h: 900 }
    }
  }

  async scrollRead(cycles) {
    const viewport = await this.viewportSize()
    for (let index = 0; index < Math.max(0, cycles); index += 1) {
      this.checkCancel()
      try {
        await this.page.mouse.move(
          randomInt(Math.floor(viewport.w * 0.25), Math.floor(viewport.w * 0.75)),
          randomInt(Math.floor(viewport.h * 0.3), Math.floor(viewport.h * 0.7)),
          { steps: randomInt(4, 10) },
        )
        await this.page.mouse.wheel(0, randomInt(320, 880))
      } catch (error) {
        if (isNavigationError(error)) {
          this.warn('스크롤 중 페이지가 전환되어 스크롤을 중단합니다.')
          break
        }
        throw error
      }
      await this.nap(0.4, 1.0)
      if (Math.random() < 0.3) await this.wanderMouse(2)
    }
    this.info(`스크롤 ${cycles}회 완료`)
  }

  async wanderMouse(times = 3) {
    const viewport = await this.viewportSize()
    for (let index = 0; index < Math.max(0, times); index += 1) {
      this.checkCancel()
      try {
        await this.page.mouse.move(
          randomInt(80, Math.max(120, viewport.w - 80)),
          randomInt(100, Math.max(140, viewport.h - 80)),
          { steps: randomInt(5, 14) },
        )
      } catch (error) {
        if (isNavigationError(error)) return
        throw error
      }
      await this.nap(0.1, 0.35)
    }
  }

  /**
   * 쿠팡이 상품 페이지 대신 오류/차단 안내를 보여주는지 검사한다.
   * 이 화면에서는 '상품정보 더보기'도 '다른 판매자 보기'도 없으므로, 버튼을
   * 못 찾는 원인이 셀렉터가 아니라 페이지 상태임을 구분하기 위해 쓴다.
   */
  blockedPageMarker(bodyText) {
    const markers = [
      '일시적인 오류로 이용이 불가능합니다',
      '처리 중 에러가 발생했습니다',
      '오류가 발생했습니다',
      '접속이 일시적으로 제한',
      '비정상적인 접근',
    ]
    const body = String(bodyText ?? '')
    return markers.find((marker) => body.includes(marker)) ?? ''
  }

  /** 상세 영역이 이미 펼쳐진 상태인지 확인한다(라벨이 '상품정보 접기'로 바뀐다). */
  async detailExpanded() {
    try {
      return /상품정보\s*접기/.test(await this.bodyText())
    } catch {
      return false
    }
  }

  /**
   * '상품정보 더보기' 토글을 텍스트로 찾는다.
   *
   * 쿠팡 상세 페이지는 프레임워크 리뉴얼로 태그·클래스가 자주 바뀐다(현재는
   * `<button><span>상품정보 더보기</span></button>`). 태그 이름에 의존하지 않고
   * button·[role=button]·a·summary를 모두 훑고, 상세 영역이 iframe으로 렌더되는
   * 경우까지 포함해 모든 프레임을 검사한다.
   */
  async findDetailToggle(patternSource) {
    for (const frame of this.page.frames()) {
      try {
        const handle = await frame.evaluateHandle((source) => {
          const pattern = new RegExp(source)
          const norm = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
          for (const node of document.querySelectorAll('button, [role="button"], a, summary')) {
            const text = norm(node.textContent)
            if (!text || text.length > 40 || !pattern.test(text)) continue
            const rect = node.getBoundingClientRect()
            if (rect.width < 2 || rect.height < 2) continue
            return node
          }
          return null
        }, patternSource)
        const element = handle.asElement()
        if (element) return element
        await handle.dispose()
      } catch { /* cross-origin 프레임 등은 건너뛴다 */ }
    }
    return null
  }

  /**
   * 상품정보 상세를 끝까지 펼친다.
   *
   * - 이미 펼쳐져 있으면 다시 누르지 않는다(누르면 접힌다).
   * - 버튼을 찾으면 클릭 후 '상품정보 접기'로 라벨이 바뀌는지로 펼침을 검증한다.
   * - 못 찾거나 펼쳐지지 않으면 스크롤하며 최대 3회 재시도한다.
   */
  async clickMoreInfo() {
    const MORE_INFO = '상품정보\\s*더보기|상품\\s*정보\\s*더보기'
    if (await this.detailExpanded()) {
      this.info("'상품정보 더보기' — 이미 펼쳐져 있어 건너뜁니다.")
      return true
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this.checkCancel()
      const toggle = await this.findDetailToggle(MORE_INFO)
      if (!toggle) {
        if (attempt < 3) {
          // 상세 영역은 스크롤해야 렌더되는 경우가 있어 화면을 내리며 다시 찾는다.
          await this.page.evaluate(() => window.scrollBy(0, Math.round(window.innerHeight * 0.9))).catch(() => {})
          await this.wait(900)
          continue
        }
        const marker = this.blockedPageMarker(await this.bodyText())
        if (marker) {
          this.warn(`'상품정보 더보기' 버튼 없음 — 쿠팡 오류/차단 페이지로 보입니다("${marker}")`)
        } else {
          this.info("'상품정보 더보기' 버튼 없음")
        }
        return false
      }

      await toggle.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {})
      let clicked = false
      for (const options of [{ timeout: 4000 }, { timeout: 4000, force: true }]) {
        try {
          await toggle.click(options)
          clicked = true
          break
        } catch { /* 아래 JS 클릭으로 대체 */ }
      }
      if (!clicked) {
        try {
          await toggle.evaluate((node) => node.click())
          clicked = true
        } catch (error) {
          this.warn(`'상품정보 더보기' 클릭 실패: ${String(error.message).slice(0, 100)}`)
        }
      }
      await this.wait(700)
      if (clicked && await this.detailExpanded()) {
        this.info("'상품정보 더보기' 클릭 — 상세 펼침 확인")
        return true
      }
      this.warn(`'상품정보 더보기' 클릭 후에도 펼쳐지지 않음 (${attempt}/3)`)
      await this.wait(400)
    }
    this.warn("'상품정보 더보기' 토글을 찾았지만 상세를 펼치지 못했습니다.")
    return false
  }

  // ── 실행 ────────────────────────────────────────────────────────────────
  async run() {
    this.started = Date.now()
    try {
      await this.connect()
      await this.openHomeAndLogin()
      await this.search()
      await this.browse()
      await this.openProduct()
      try {
        await this.selectItem()
      } finally {
        await this.disableImageBlocking()
      }
      await this.addToCart()
      await this.checkout()
      if (this.cfg.go_order) {
        if (!this.checkoutReached) {
          throw new FlowError('CHECKOUT_REQUIRED', '주문서에 도착하지 않아 주문을 진행할 수 없습니다.', '구매 화면(주문서) 진입 옵션과 결과를 확인하세요.')
        }
        await this.placeOrder()
      }
      return await this.buildResult()
    } catch (error) {
      if (error instanceof FlowError) {
        error.details = {
          ...(error.details ?? {}),
          checkout_state: this.lastCheckoutState,
          recoveries: this.recoveries.slice(-20),
          screenshots_saved: [...this.screenshots],
        }
      }
      if (!(error instanceof CancelledError) && this.page) {
        try {
          await this.shot('99_error.png')
        } catch { /* ignore */ }
      }
      throw error
    } finally {
      // CDP 연결만 해제한다. 점포 브라우저 자체는 닫지 않는다.
      try { await this.browser?.close() } catch { /* ignore */ }
      this.browser = null
    }
  }

  async connect() {
    this.step(0, '점포 브라우저 연결')
    const cfg = this.cfg
    if (!/^\d{3,20}$/.test(String(cfg.mall_id ?? '').trim())) {
      throw new FlowError(
        'STORE_INVALID',
        '점포를 찾을 수 없습니다.',
        `站斧 점포 ID가 올바르지 않습니다: ${cfg.mall_id ?? ''}`,
      )
    }
    let port = cfg.cdp_port || null
    if (!port) {
      this.info(`站斧 점포 열기: ${cfg.mall_name || '-'} (${cfg.mall_id})`)
      try {
        const opened = await zhanfuCall(cfg.api_port, 'OpenBrowser', {}, cfg.mall_id)
        if (opened?.returnObj === false) this.warn('站斧이 점포 열기를 거부했습니다.')
      } catch (error) {
        // 이미 열려 있는 점포는 OpenBrowser가 실패할 수 있으므로 계속 확인한다.
        this.warn(`점포 열기 응답: ${String(error.message).slice(0, 120)}`)
      }
      this.info('CDP 포트 대기 중…')
      const startedAt = Date.now()
      const deadline = startedAt + 120000
      let bridgeMsg = ''
      let loggedAt = 0
      while (Date.now() < deadline) {
        this.checkCancel()
        try {
          const payload = await zhanfuCall(cfg.api_port, 'GetBrowserWebDriver', {}, cfg.mall_id)
          const value = payload.returnObj
          if (value && value.WebDriverPort) { port = Number(value.WebDriverPort); break }
          if (value && value.success === false && value.msg) bridgeMsg = String(value.msg)
        } catch (error) {
          bridgeMsg = String(error.message).slice(0, 120)
        }
        const seconds = Math.round((Date.now() - startedAt) / 1000)
        if (seconds - loggedAt >= 15) {
          loggedAt = seconds
          this.info(`CDP 포트 대기 (${seconds}초 경과)${bridgeMsg ? ` · 站斧: ${bridgeMsg}` : ''}`)
        }
        await sleep(2000)
      }
      if (!port) {
        if (bridgeMsg) this.warn(`站斧 응답: ${bridgeMsg}`)
        throw new FlowError(
          'CDP_PORT_TIMEOUT',
          '점포 브라우저의 CDP 포트를 확보하지 못했습니다.',
          `120초 동안 포트가 열리지 않았습니다. 점포(${cfg.mall_name || cfg.mall_id})가 정상적으로 열리는지 확인하세요.`,
        )
      }
    }
    this.ok(`CDP 포트 확보: ${port}`)

    await this.waitCdpHttp(port)

    let lastError = null
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this.checkCancel()
      try {
        this.browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20000 })
        break
      } catch (error) {
        lastError = error
        this.warn(`CDP 연결 실패 ${attempt}/3: ${String(error.message).slice(0, 150)}`)
        await sleep(2000)
      }
    }
    if (!this.browser) {
      throw new FlowError('CDP_CONNECT_FAILED', '점포 브라우저에 연결하지 못했습니다.', String(lastError?.message ?? ''))
    }
    const contexts = this.browser.contexts()
    this.context = contexts[0] ?? await this.browser.newContext()
    this.page = await this.findCoupangPage()
    this.page.setDefaultTimeout(15000)
    this.ok('쿠팡 탭 연결 완료')
  }

  async waitCdpHttp(port, timeout = 45000) {
    const deadline = Date.now() + timeout
    let lastError = ''
    while (Date.now() < deadline) {
      this.checkCancel()
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          this.info('CDP 엔드포인트 준비 확인')
          return
        }
      } catch (error) {
        lastError = String(error.message).slice(0, 120)
      }
      await sleep(1000)
    }
    throw new FlowError(
      'CDP_NOT_READY',
      '점포 브라우저의 CDP 엔드포인트가 준비되지 않았습니다.',
      `포트 ${port} 응답 없음 (${lastError})`,
    )
  }

  async findCoupangPage() {
    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      this.checkCancel()
      let fallback = null
      for (const page of this.context.pages()) {
        let url = ''
        try { url = page.url() } catch { continue }
        if (!url.includes('coupang.com')) continue
        if (url.includes('checkout.coupang.com')) { fallback = fallback ?? page; continue }
        return page
      }
      if (fallback) {
        this.info('열린 주문서 탭 대신 새 탭에서 시작합니다.')
        break
      }
      await sleep(1000)
    }
    this.warn('쿠팡 탭을 찾지 못해 새 탭을 엽니다.')
    const page = await this.context.newPage()
    await page.goto(COUPANG_HOME, { waitUntil: 'domcontentloaded', timeout: 30000 })
    return page
  }

  async openHomeAndLogin() {
    this.step(1, '쿠팡 로그인 확인')
    try {
      await this.page.goto(COUPANG_HOME, { waitUntil: 'domcontentloaded', timeout: 30000 })
    } catch {
      this.warn('쿠팡 메인 페이지 로딩이 지연되고 있습니다.')
    }
    await this.wait(1800)

    let text = ''
    for (let attempt = 0; attempt < 3; attempt += 1) {
      text = await this.bodyText()
      if (text.includes('로그아웃')) break
      await this.wait(1200)
    }

    if (text.includes('로그아웃')) {
      const match = /([가-힣]\S{0,2}\*\S{0,3})\s*님/.exec(text)
      this.ok(`로그인 유지 확인 (${match ? match[1] : '계정명 미확인'})`)
      return
    }

    this.info('미로그인 상태 → 站斧 자동 입력으로 로그인 시도')
    await this.openLoginPage()

    let url = this.page.url()
    text = await this.bodyText()
    if (this.isVerificationPage(url, text)) {
      if (await this.waitForManualVerification()) return
      throw new FlowError(
        'LOGIN_VERIFICATION',
        '쿠팡 본인인증이 필요합니다.',
        '해당 점포 브라우저에서 직접 로그인(문자/이메일 인증)을 완료한 뒤 다시 실행하세요.',
      )
    }

    const email = this.page.locator("input[name='email']")
    const password = this.page.locator("input[name='password']")
    if ((await email.count()) === 0 || (await password.count()) === 0) {
      throw new FlowError(
        'LOGIN_FAILED',
        '쿠팡 로그인 화면을 열지 못했습니다.',
        '점포 브라우저에서 쿠팡 로그인 상태를 확인한 뒤 다시 실행하세요.',
      )
    }

    const filled = await this.waitForLoginAutofill(email, password)
    if (!filled) {
      throw new FlowError(
        'LOGIN_REQUIRED',
        '站斧가 쿠팡 아이디/비밀번호를 자동으로 채우지 못했습니다.',
        '站斧 브라우저 창의 아이디 입력란을 클릭하거나 잠시 기다린 뒤 다시 실행하세요.',
      )
    }

    await this.submitLogin()
  }

  isVerificationPage(url, text) {
    return String(url).includes('pincode')
      || String(text).includes('인증방법 선택')
      || String(text).includes('인증번호')
      || String(text).includes('자동입력 방지문자')
  }

  /** 로그인 링크를 눌러 로그인 페이지로 이동한다(열리지 않으면 직접 이동). */
  async openLoginPage() {
    try {
      const loginLink = await this.firstVisible(this.page.getByText('로그인', { exact: true }))
      if (loginLink) {
        await loginLink.click({ timeout: 8000 })
        this.info('로그인 링크 클릭')
      }
    } catch (error) {
      this.warn(`로그인 링크 클릭 실패: ${String(error.message).slice(0, 100)}`)
    }
    await this.wait(1500)
    const form = this.page.locator("input[name='email']")
    try {
      await form.first().waitFor({ state: 'attached', timeout: 12000 })
    } catch {
      this.warn('로그인 폼이 열리지 않아 로그인 주소로 직접 이동합니다.')
      await this.page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {})
      await this.wait(2000)
    }
  }

  /**
   * 站斧가 아이디/비밀번호를 자동 입력할 때까지 기다린다.
   * 자동 입력은 페이지가 활성화된 뒤 몇 초 후에 채워지므로, 창을 앞으로 올리고
   * 입력란을 주기적으로 클릭해 채움을 유도한다.
   */
  async waitForLoginAutofill(email, password, timeout = 60000) {
    try { await this.page.bringToFront() } catch { /* ignore */ }
    const startedAt = Date.now()
    let lastClick = -10000
    while (Date.now() - startedAt < timeout) {
      this.checkCancel()
      const emailValue = String(await email.first().inputValue().catch(() => '')).trim()
      if (emailValue) {
        const passwordValue = String(await password.first().inputValue().catch(() => '')).trim()
        if (!passwordValue) {
          await password.first().click({ timeout: 3000 }).catch(() => {})
          await this.wait(1500)
        }
        this.ok('站斧 자동 입력 확인')
        return true
      }
      const elapsed = Date.now() - startedAt
      if (elapsed - lastClick >= 6000) {
        lastClick = elapsed
        await email.first().click({ timeout: 3000 }).catch(() => {})
        this.info(`站斧 자동 입력 대기 ${Math.round(elapsed / 1000)}초`)
      }
      await this.wait(1500)
    }
    return false
  }

  /**
   * 본인인증 화면이면 점포 브라우저에서 사용자가 인증을 마칠 때까지 기다린다.
   * 문자/이메일 인증은 자동화로 우회할 수 없으므로, 인증 완료를 감지해 이어서 진행한다.
   */
  async waitForManualVerification() {
    const timeout = Math.max(0, Number(this.cfg.verification_wait) || 180000)
    if (timeout <= 0) return false
    this.warn('쿠팡 본인인증이 필요합니다. 열린 점포 브라우저에서 인증을 완료하면 자동으로 계속합니다.')
    const startedAt = Date.now()
    let lastLog = -15
    while (Date.now() - startedAt < timeout) {
      this.checkCancel()
      const text = await this.bodyText()
      if (text.includes('로그아웃')) {
        this.ok('본인인증 완료 확인')
        return true
      }
      const seconds = Math.round((Date.now() - startedAt) / 1000)
      if (seconds - lastLog >= 15) {
        lastLog = seconds
        this.info(`본인인증 대기 ${seconds}초 — 브라우저에서 인증을 완료하세요`)
      }
      await this.wait(3000)
    }
    return false
  }

  /** 로그인 버튼(제출 버튼)을 누른다. */
  async clickLoginSubmit() {
    const submit = this.page.locator("button[type='submit']")
    if ((await submit.count()) > 0) {
      await submit.first().click({ timeout: 10000 }).catch(async () => {
        await this.closeLoginErrorModal()
        await submit.first().click({ timeout: 8000, force: true }).catch(() => {})
      })
    } else {
      let button = await this.firstVisible(this.page.locator("button:has-text('로그인')"))
      if (!button) button = await this.firstVisible(this.page.getByText('로그인', { exact: true }))
      if (button) await button.click({ timeout: 10000 }).catch(() => {})
      else await this.page.keyboard.press('Enter').catch(() => {})
    }
    this.info('로그인 버튼 클릭')
  }

  /** '데이터 요청에 실패' 같은 로그인 오류 모달을 닫는다. */
  async closeLoginErrorModal() {
    const modal = this.page.locator('.mweb-otp-login-v4-modal button').first()
    if ((await modal.count()) > 0) {
      await modal.click({ timeout: 5000 }).catch(() => {})
      await this.wait(800)
      this.warn('쿠팡 로그인 오류 창을 닫았습니다.')
      return true
    }
    return false
  }

  /** 로그인 버튼을 누르고 로그인 완료/추가 인증/실패를 판별한다. */
  async submitLogin() {
    let authStatus = 0
    const onResponse = (response) => {
      try {
        const url = response.url()
        if (url.includes('/login/v2/signin') || url.includes('/login/v2/login')) authStatus = response.status()
      } catch { /* ignore */ }
    }
    this.page.on('response', onResponse)
    try {
      await this.submitLoginLoop(() => authStatus)
    } finally {
      try { this.page.off('response', onResponse) } catch { /* ignore */ }
    }
  }

  async submitLoginLoop(readStatus) {
    await this.clickLoginSubmit()

    const maxAttempts = 3
    const retryInterval = 5000
    const deadline = Date.now() + 60000 + maxAttempts * (retryInterval * 2 + 3000)
    let lastText = ''
    let attempts = 1
    while (Date.now() < deadline) {
      this.checkCancel()
      lastText = await this.bodyText()
      const currentUrl = this.page.url()
      if (lastText.includes('로그아웃')) {
        this.ok('로그인 성공')
        return
      }
      if (this.isVerificationPage(currentUrl, lastText)) {
        if (await this.waitForManualVerification()) return
        throw new FlowError(
          'LOGIN_VERIFICATION',
          '쿠팡 본인인증이 필요합니다.',
          '해당 점포 브라우저에서 직접 로그인(문자/이메일 인증)을 완료한 뒤 다시 실행하세요.',
        )
      }
      if (/데이터 요청에 실패|네트워크 오류|요청에 실패/.test(lastText)) {
        if (attempts >= maxAttempts) {
          if (readStatus() === 403) {
            throw new FlowError(
              'LOGIN_BLOCKED',
              '쿠팡이 로그인 요청을 차단했습니다(HTTP 403 Access Denied).',
              '점포의 프록시/IP가 쿠팡 보안에 막힌 상태입니다. 站斧에서 해당 점포의 IP를 바꾸거나 잠시 후 다시 시도하세요.',
            )
          }
          throw new FlowError(
            'LOGIN_NETWORK_ERROR',
            '쿠팡 로그인 요청이 실패했습니다(데이터 요청 실패).',
            '점포의 프록시/IP 상태를 확인하거나, 점포 브라우저에서 직접 로그인한 뒤 다시 실행하세요.',
          )
        }
        attempts += 1
        this.warn(`쿠팡 로그인 재시도 ${attempts}/${maxAttempts}`)
        await this.closeLoginErrorModal()
        await this.wait(retryInterval)
        await this.clickLoginSubmit()
        await this.wait(retryInterval)
        continue
      }
      if (/아이디 또는 비밀번호가|비밀번호를 확인|일치하지 않습니다|로그인 정보를 확인/.test(lastText)) {
        throw new FlowError(
          'LOGIN_FAILED',
          '쿠팡 로그인에 실패했습니다.',
          '站斧에 저장된 아이디/비밀번호가 맞는지 확인한 뒤 다시 실행하세요.',
        )
      }
      await this.wait(1500)
    }
    const hint = lastText.replace(/\s+/g, ' ').slice(0, 120)
    throw new FlowError(
      'LOGIN_FAILED',
      '쿠팡 로그인 상태를 확인하지 못했습니다.',
      `점포 브라우저에서 쿠팡 로그인 상태를 확인한 뒤 다시 실행하세요.${hint ? ` (화면: ${hint})` : ''}`,
    )
  }

  async search() {
    this.step(2, `키워드 검색: ${this.cfg.keyword}`)
    const box = this.page.locator("input[name='q']:visible")
    if ((await box.count()) > 0) {
      try {
        const target = box.first()
        await target.click()
        await this.nap(0.3, 0.7)
        for (const character of this.cfg.keyword) {
          await this.page.keyboard.insertText(character)
          await this.nap(0.08, 0.3)
        }
        await this.nap(0.3, 0.8)
        await target.press('Enter')
      } catch (error) {
        this.warn(`검색창 입력 실패, URL 검색으로 대체: ${String(error.message).slice(0, 100)}`)
        await this.gotoSearchUrl()
      }
    } else {
      this.warn('검색창을 찾지 못해 URL 검색으로 대체합니다.')
      await this.gotoSearchUrl()
    }

    try {
      await this.page.waitForLoadState('domcontentloaded', { timeout: 20000 })
    } catch { /* ignore */ }
    await this.wait(2200)
    this.ok(`검색 완료: ${this.page.url().slice(0, 120)}`)
    await this.shot('01_search.png')
  }

  async gotoSearchUrl() {
    const query = new URLSearchParams({ q: this.cfg.keyword }).toString()
    await this.page.goto(`${COUPANG_HOME}np/search?${query}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await this.wait(2000)
  }

  async browse() {
    if (!this.cfg.browse || this.isFastOrder()) {
      this.step(3, '검색 결과 둘러보기 (생략)')
      this.info(this.isFastOrder() ? '빠른 주문 모드라 검색 결과 둘러보기를 생략합니다.' : '둘러보기 옵션이 꺼져 있어 검색 결과만 유지합니다.')
      return
    }
    const pages = Math.max(1, Number(this.cfg.pages) || 1)
    this.step(3, `검색 결과 둘러보기 (${pages}페이지)`)
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      this.checkCancel()
      try {
        if (pageNumber > 1) await this.gotoSearchPage(pageNumber)
        this.info(`===== ${pageNumber}페이지 =====`)
        await this.scrollRead(randomInt(3, 6))
        await this.wanderMouse(randomInt(2, 3))

        const links = await this.otherProductLinks()
        links.sort(() => Math.random() - 0.5)
        if (links.length === 0) {
          this.warn('다른 상품 링크를 찾지 못했습니다.')
          continue
        }
        try {
          await this.page.goto(links[0], { waitUntil: 'domcontentloaded', timeout: 30000 })
          await this.wait(randomInt(1200, 2000))
          this.info(`다른 상품 둘러보기: ${(await this.page.title()).slice(0, 60)}`)
          await this.clickMoreInfo()
          await this.scrollRead(randomInt(3, 5))
        } catch (error) {
          if (error instanceof CancelledError) throw error
          this.warn(`다른 상품 방문 실패: ${String(error.message).slice(0, 100)}`)
        }
        try {
          await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: 25000 })
          await this.wait(randomInt(700, 1300))
        } catch (error) {
          this.warn(`검색 결과 복귀 실패: ${String(error.message).slice(0, 100)}`)
        }
      } catch (error) {
        if (error instanceof CancelledError) throw error
        this.warn(`둘러보기 ${pageNumber}페이지 실패 — 계속 진행합니다: ${String(error.message).slice(0, 140)}`)
      }
    }
  }

  async gotoSearchPage(pageNumber) {
    const beforeUrl = this.page.url()
    let clicked = false
    try {
      clicked = await this.safeEvaluate((n) => {
        const links = Array.from(document.querySelectorAll('a'))
        const target = links.find((a) => (a.innerText || '').trim() === String(n)
          && ((a.getAttribute('href') || '').includes('page=')
            || a.closest('.paging, .pagination, .page')))
        if (target) { target.click(); return true }
        return false
      }, pageNumber)
    } catch (error) {
      if (error instanceof CancelledError) throw error
      this.warn(`페이지 번호 클릭 실패, URL 이동으로 대체: ${String(error.message).slice(0, 120)}`)
      clicked = false
    }
    if (clicked) {
      try {
        await this.page.waitForURL((url) => url.toString() !== beforeUrl, { timeout: 8000 })
      } catch { /* URL이 바뀌지 않는 페이지네이션도 있다 */ }
      try {
        await this.page.waitForLoadState('domcontentloaded', { timeout: 15000 })
      } catch { /* ignore */ }
      try {
        await this.safeEvaluate(() => document.readyState, undefined, 3)
      } catch { /* ignore */ }
      await this.wait(randomInt(900, 1600))
      this.info(`→ ${pageNumber}페이지 번호 클릭 이동`)
      return
    }
    const parsed = new URL(this.page.url())
    parsed.searchParams.set('page', String(pageNumber))
    await this.page.goto(parsed.toString(), { waitUntil: 'domcontentloaded', timeout: 30000 })
    await this.wait(randomInt(900, 1600))
    this.info(`→ ${pageNumber}페이지 URL 이동`)
  }

  async otherProductLinks() {
    const hrefs = await this.page.locator("a[href*='/vp/products/']").evaluateAll(
      (els) => els.map((element) => element.getAttribute('href')),
    )
    const found = []
    const seen = new Set()
    for (const href of hrefs) {
      const match = /\/products\/(\d+)/.exec(href || '')
      if (!match) continue
      const productId = match[1]
      if (productId === this.cfg.product || seen.has(productId)) continue
      seen.add(productId)
      found.push(new URL(href, this.page.url()).toString())
    }
    return found
  }

  async enableImageBlocking() {
    try {
      await this.page.route('**/*', (route) => {
        try {
          if (route.request().resourceType() === 'image') {
            this.imageBlockedCount += 1
            return route.abort().catch(() => {})
          }
          return route.continue()
        } catch {
          return route.continue().catch(() => {})
        }
      })
      this.imageBlockingActive = true
      this.info('상품 이미지 로드 차단을 켰습니다.')
    } catch (error) {
      this.imageBlockingActive = false
      this.warn(`상품 이미지 차단을 켜지 못했습니다: ${String(error?.message ?? error).slice(0, 120)}`)
    }
  }

  async disableImageBlocking() {
    if (!this.imageBlockingActive) return
    this.imageBlockingActive = false
    try { await this.page.unroute('**/*') } catch { /* ignore */ }
    this.info(`상품 이미지 로드 차단을 해제했습니다 (${this.imageBlockedCount}건 차단).`)
  }

  async openProduct() {
    this.step(4, `대상 상품 확인: ${this.cfg.product}`)
    if (this.cfg.block_images) await this.enableImageBlocking()
    let href = null
    try {
      href = await this.page.locator(`a[href*='${this.cfg.product}']`).first().getAttribute('href', { timeout: 4000 })
    } catch { /* ignore */ }
    if (href && href.includes(this.cfg.product)) {
      await this.page.goto(new URL(href, this.page.url()).toString(), { waitUntil: 'domcontentloaded', timeout: 30000 })
    } else {
      await this.page.goto(`${COUPANG_HOME}vp/products/${this.cfg.product}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    }
    await this.wait(2500)
    this.info(`상품 페이지: ${(await this.page.title()).slice(0, 90)}`)
    let text = await this.bodyText()
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const marker = this.blockedPageMarker(text)
      if (!marker) break
      if (attempt === 4) {
        throw new FlowError(
          'PAGE_BLOCKED',
          '쿠팡이 상품 페이지 대신 오류/차단 안내 화면을 표시했습니다.',
          `감지 문구: "${marker}" — 점포 IP가 일시적으로 제한되었을 수 있습니다. 잠시 후 다시 실행하세요.`,
        )
      }
      const cooldown = [5000, 10000, 20000][attempt - 1]
      this.warn(`쿠팡 오류/차단 페이지 감지("${marker}") — ${cooldown / 1000}초 후 새로고침 (${attempt}/3)`)
      await sleep(cooldown)
      await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {})
      await this.wait(2500)
      text = await this.bodyText()
    }
    if (text.includes('존재하지 않는 상품') || text.includes('삭제된 상품') || text.includes('판매가 종료')) {
      throw new FlowError(
        'PRODUCT_NOT_FOUND',
        `상품 ${this.cfg.product} 페이지를 찾을 수 없습니다.`,
        '상품번호가 맞는지, 해당 점포에서 판매 중인 상품인지 확인하세요.',
      )
    }
    try {
      await this.page.locator('.prod-atf-loading').waitFor({ state: 'hidden', timeout: 12000 })
    } catch { /* ignore */ }

    if (this.isFastOrder()) {
      this.info('빠른 주문 모드라 상품 상세 연출을 생략하고 옵션 선택으로 이동합니다.')
      return
    }

    await this.clickMoreInfo()
    await this.page.evaluate(() => window.scrollTo(0, 0)).catch(() => {})
    await this.wait(600)
    await this.hoverMainImage()

    const body = await this.bodyText()
    const index = body.indexOf('필수 표기 정보')
    if (index >= 0) {
      this.info(`필수 표기 정보: ${body.slice(index, index + 360).replace(/\n/g, ' | ').slice(0, 320)}`)
    } else {
      this.info('필수 표기 정보 섹션을 찾지 못했습니다.')
    }

    this.info('상세 이미지 스크롤 (품목/판매자 정보 로딩)')
    await this.scrollRead(randomInt(6, 9))
    await this.shot('02_product.png')
  }

  async hoverMainImage() {
    let images = []
    try {
      images = await this.page.locator('img').evaluateAll(
        (els) => els.filter((element) => (element.src || '').includes('coupangcdn.com'))
          .slice(0, 12)
          .map((element) => {
            const rect = element.getBoundingClientRect()
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, top: rect.top }
          }),
      )
    } catch {
      return
    }
    const candidates = images.filter((rect) => rect.width > 150 && rect.top >= 0)
    if (candidates.length === 0) {
      this.info('대표 이미지 후보를 찾지 못했습니다.')
      return
    }
    const rect = candidates[0]
    const centerX = Math.floor(rect.x + rect.width / 2)
    const centerY = Math.floor(rect.y + rect.height / 2)
    for (let index = 0; index < randomInt(8, 12); index += 1) {
      this.checkCancel()
      await this.page.mouse.move(centerX + randomInt(-25, 25), centerY + randomInt(-25, 25), { steps: randomInt(3, 8) })
      await this.nap(0.08, 0.25)
    }
    await this.wait(800)
    this.info('대표 이미지 확대/마우스 이동 완료')
  }

  async expandOptions() {
    this.checkCancel()
    try {
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await this.wait(800)
    } catch { /* ignore */ }
    const moreOptions = await this.firstVisible(this.page.getByText('모든 옵션 보기'))
    if (moreOptions) {
      try {
        await moreOptions.click({ force: true, timeout: 6000 })
        await this.wait(1200)
        this.info("'모든 옵션 보기' 클릭")
      } catch { /* ignore */ }
    }
    try {
      await this.clickMoreInfo()
    } catch { /* ignore */ }
    try {
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await this.wait(1000)
    } catch { /* ignore */ }
    const seller = await this.firstVisible(this.page.getByText('다른 판매자 보기'))
    if (seller) {
      try {
        await seller.scrollIntoViewIfNeeded({ timeout: 4000 })
        await seller.click({ force: true, timeout: 8000 })
        await this.wait(1800)
      } catch { /* ignore */ }
    }
    await this.scrollRead(2)
  }

  async selectItem() {
    this.step(5, `품목(판매자) 선택: ${this.cfg.item}`)
    const row = this.page.locator(`tr[data-row-key="${this.cfg.item}"]`)

    const rowReady = async () => {
      try {
        return (await row.count()) > 0 && await row.first().isVisible()
      } catch {
        return false
      }
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (await rowReady()) break
      this.info(`품목 행 탐색 ${attempt}/3 (판매자 목록 펼치기)`)
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {})
      await this.wait(1200)
      const sellerButton = await this.firstVisible(this.page.getByText('다른 판매자 보기'))
      if (sellerButton) {
        try {
          await sellerButton.scrollIntoViewIfNeeded({ timeout: 4000 })
          await sellerButton.click({ force: true, timeout: 8000 })
          await this.wait(1600)
          this.info("'다른 판매자 보기' 클릭")
        } catch (error) {
          this.warn(`'다른 판매자 보기' 클릭 실패: ${String(error.message).slice(0, 100)}`)
        }
      } else {
        this.warn("'다른 판매자 보기' 버튼을 찾지 못했습니다.")
      }
      if (!(await rowReady())) await this.scrollRead(2)
    }

    // 자동 복구 1: 옵션/판매자 목록을 한 번 더 확장한다.
    if (!(await rowReady())) {
      this.warn('판매자 목록에서 품목을 찾지 못해 옵션 확장을 다시 시도합니다.')
      await this.expandOptions()
      if (!(await rowReady())) {
        // 자동 복구 2: 상품 페이지를 새로고침하고 처음부터 다시 시도한다.
        this.warn('상품 페이지를 새로고침해 품목을 다시 찾습니다.')
        try {
          await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
          await this.wait(2500)
          await this.clickMoreInfo()
          await this.scrollRead(5)
          await this.expandOptions()
        } catch (error) {
          this.warn(`상품 페이지 새로고침 복구 실패: ${String(error.message).slice(0, 120)}`)
        }
      }
    }

    if (!(await rowReady())) {
      let candidates = []
      try {
        const keys = await this.page.locator('tr[data-row-key]').evaluateAll(
          (els) => els.map((element) => element.getAttribute('data-row-key')),
        )
        candidates = keys.filter(Boolean).slice(0, 12)
      } catch { /* ignore */ }
      let hint = '이 상품 페이지에서 해당 품목번호를 찾지 못했습니다. 품목번호가 다른 상품의 옵션이거나, 이 점포에서 판매하지 않는 품목일 수 있습니다. 화면 캡처(02_product.png)로 상품을 확인하세요.'
      if (candidates.length) hint += ' 페이지에서 발견된 품목번호 예시: ' + candidates.join(', ')
      throw new FlowError('ITEM_NOT_FOUND', `품목 ${this.cfg.item}을(를) 찾지 못했습니다.`, hint)
    }

    await row.first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {})
    const radio = row.first().locator("input[type='radio']")
    try {
      if ((await radio.count()) > 0 && await radio.first().isChecked()) {
        this.info('이미 선택된 품목입니다.')
      } else {
        try {
          await radio.first().click({ timeout: 6000 })
        } catch {
          await radio.first().click({ force: true, timeout: 6000 })
        }
      }
    } catch (error) {
      this.warn(`품목 라디오 클릭 실패, 행 클릭으로 재시도: ${String(error.message).slice(0, 100)}`)
      try {
        await row.first().click({ force: true, timeout: 6000 })
      } catch (secondError) {
        throw new FlowError('ITEM_SELECT_FAILED', `품목 ${this.cfg.item} 선택에 실패했습니다.`, String(secondError.message))
      }
    }
    await this.wait(1800)
    await this.closeSellerPopup()

    try {
      const rowText = await row.first().innerText({ timeout: 5000 })
      this.ok(`품목 선택 완료: ${rowText.replace(/\n/g, ' | ').slice(0, 180)}`)
    } catch {
      this.ok('품목 선택 완료')
    }
    this.itemSelected = true
    await this.shot('03_item.png')
  }

  // '다른 판매자 보기' 팝업은 옵션을 골라도 그대로 남아 있어 뒤쪽의 담기 버튼 클릭을 가로챈다.
  async closeSellerPopup() {
    const popup = this.page.locator('.rds-popup-v2--visible')
    try {
      if ((await popup.count()) === 0) return false
      if (!(await popup.first().isVisible().catch(() => false))) return false
      const close = popup.first().locator('.rds-popup-v2__header__icon').first()
      if (await close.count()) await close.click({ timeout: 3000 })
      else await this.page.keyboard.press('Escape')
      await this.wait(500)
      return true
    } catch {
      try {
        await this.page.keyboard.press('Escape')
        await this.wait(500)
      } catch { /* ignore */ }
      return false
    }
  }

  async addToCart() {
    if (!this.cfg.add_to_cart) {
      this.step(6, '장바구니 담기 (생략)')
      this.info('담기 옵션이 꺼져 있어 장바구니 단계를 건너뜁니다.')
      return
    }
    this.step(6, '장바구니 담기')
    await this.closeSellerPopup()
    let button = await this.firstVisible(this.page.getByText('장바구니 담기', { exact: true }))
    if (!button) button = await this.firstVisible(this.page.locator("button:has-text('장바구니 담기')"))
    if (!button) {
      throw new FlowError(
        'CART_BUTTON_NOT_FOUND',
        "'장바구니 담기' 버튼을 찾지 못했습니다.",
        '품목 선택 후 버튼이 나타납니다. 화면 캡처(03_item.png)를 확인하세요.',
      )
    }
    try {
      if (!(await button.isEnabled())) await this.wait(1500)
    } catch { /* ignore */ }
    try {
      await button.click({ timeout: 10000 })
    } catch (error) {
      throw new FlowError('CART_CLICK_FAILED', "'장바구니 담기' 클릭에 실패했습니다.", String(error.message))
    }
    await this.wait(2200)
    this.info('장바구니 담기 클릭 완료')

    const goCart = await this.firstVisible(this.page.getByText('장바구니 보기'))
    if (goCart) await goCart.click({ timeout: 8000 }).catch(() => {})
    if (!this.page.url().includes('cart.coupang.com')) {
      await this.page.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
    }
    try {
      await this.page.waitForLoadState('domcontentloaded', { timeout: 20000 })
    } catch { /* ignore */ }
    await this.wait(2500)

    let html = await this.page.content()
    if (!html.includes(this.cfg.item)) {
      await this.wait(1800)
      try {
        await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
        await this.wait(2500)
      } catch { /* ignore */ }
      html = await this.page.content()
    }
    if (!html.includes(this.cfg.item)) {
      throw new FlowError(
        'CART_ITEM_MISSING',
        '장바구니에서 품목을 확인하지 못했습니다.',
        '장바구니 페이지에 상품이 담기지 않았을 수 있습니다. 화면 캡처(04_cart.png)를 확인하세요.',
      )
    }
    this.ok(`장바구니 확인 완료: ${this.page.url().slice(0, 100)}`)
    await this.setCartQuantity()
    this.cartOk = true
    await this.shot('04_cart.png')
  }

  async setCartQuantity() {
    const target = String(Math.max(1, Math.min(99, Number(this.cfg.quantity) || 1)))
    const inputs = this.page.locator('input.cart-quantity-input')

    const findField = async () => {
      let count = 0
      try { count = await inputs.count() } catch { return null }
      if (count <= 0) return null
      if (count === 1) return inputs.first()
      for (let index = 0; index < Math.min(count, 8); index += 1) {
        const field = inputs.nth(index)
        try {
          if (!(await field.isVisible())) continue
          const rowHtml = await field.locator('xpath=ancestor::*[self::tr or self::li or self::div][1]')
            .evaluate((element) => element.innerHTML)
            .catch(() => '')
          if (rowHtml.includes(this.cfg.item)) return field
        } catch { /* ignore */ }
      }
      return null
    }

    const field = await findField()
    if (!field) {
      throw new FlowError(
        'CART_QUANTITY_NOT_FOUND',
        '장바구니에서 수량 입력란을 찾지 못했습니다.',
        '장바구니 화면 캡처(04_cart.png)를 확인하세요.',
      )
    }

    let current = ''
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this.checkCancel()
      try {
        current = ((await field.inputValue()) ?? '').trim()
        if (current === target) {
          this.ok(`장바구니 수량 확인: ${target}개`)
          return
        }
        await field.click()
        await field.fill(target)
        await field.press('Enter')
        await this.wait(1800)
      } catch (error) {
        this.warn(`장바구니 수량 입력 실패 (${attempt}/3): ${String(error.message).slice(0, 100)}`)
        await this.wait(800)
      }
    }

    let finalValue = ''
    try {
      finalValue = ((await (await findField())?.inputValue()) ?? '').trim()
    } catch { finalValue = '' }
    if (finalValue !== target) {
      throw new FlowError(
        'CART_QUANTITY_FAILED',
        `장바구니 수량을 ${target}개로 설정하지 못했습니다.`,
        `현재 수량: ${finalValue || '?'} · 장바구니 화면 캡처(04_cart.png)를 확인하세요.`,
      )
    }
    this.ok(`장바구니 수량을 ${target}개로 설정했습니다 (이전 ${current || '?'})`)
  }

  checkoutPageUrls() {
    const urls = new Set()
    for (const page of this.context.pages()) {
      try {
        if (page.url().includes('checkout.coupang.com')) urls.add(page.url())
      } catch { /* ignore */ }
    }
    return urls
  }

  isCheckoutForItem(page) {
    let url = ''
    try { url = decodeURIComponent(page.url()) } catch { return false }
    if (!url.includes('checkout.coupang.com')) return false
    return url.includes(`item[]=${this.cfg.item}`)
  }

  async adoptCheckoutPage(timeout = 20, exclude = new Set(), allowStale = false) {
    let stale = null
    const deadline = Date.now() + timeout * 1000
    while (Date.now() < deadline) {
      this.checkCancel()
      for (const page of this.context.pages()) {
        if (!this.isCheckoutForItem(page)) continue
        let url = ''
        try { url = page.url() } catch { continue }
        if (exclude.has(url)) { stale = stale ?? page; continue }
        if (page !== this.page) {
          this.page = page
          this.page.setDefaultTimeout(15000)
          this.info(`새 탭에서 주문서가 열렸습니다: ${url.slice(0, 120)}`)
          try {
            await this.page.waitForLoadState('domcontentloaded', { timeout: 15000 })
          } catch { /* ignore */ }
          await this.wait(1500)
        }
        return true
      }
      await sleep(500)
    }
    if (allowStale && stale) {
      try {
        const url = stale.url()
        this.warn('기존에 열려 있던 주문서 탭을 새로고침해 사용합니다.')
        await stale.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
        this.page = stale
        this.page.setDefaultTimeout(15000)
        await this.wait(1500)
        this.info(`주문서 탭 재사용: ${url.slice(0, 120)}`)
        return true
      } catch (error) {
        this.warn(`기존 주문서 탭 새로고침 실패: ${String(error.message).slice(0, 100)}`)
      }
    }
    return false
  }

  async checkout() {
    if (!this.cfg.go_checkout) {
      this.step(7, '구매 화면(주문서) 진입 (생략)')
      this.info('구매 화면 옵션이 꺼져 있어 주문서로 이동하지 않습니다.')
      return
    }
    this.step(7, '구매 화면(주문서) 진입')
    if (!this.page.url().includes('cart.coupang.com')) {
      await this.page.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await this.wait(2200)
    }

    const existing = this.checkoutPageUrls()
    if (existing.size) this.info(`실행 전 열려 있던 주문서 탭 ${existing.size}개는 건너뜁니다.`)

    if (await this.tryPurchase(existing)) { await this.finishCheckout(); return }

    // 자동 복구: 장바구니를 새로 열어 처음부터 다시 시도한다.
    this.warn('주문서 진입에 실패해 장바구니를 새로고침한 뒤 자동으로 다시 시도합니다.')
    try {
      await this.page.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await this.wait(2500)
    } catch (error) {
      this.warn(`장바구니 새로고침 실패: ${String(error.message).slice(0, 120)}`)
    }
    if (await this.tryPurchase(new Set())) { await this.finishCheckout(); return }

    throw new FlowError(
      'CHECKOUT_NOT_REACHED',
      '주문서 화면으로 이동하지 못했습니다.',
      `현재 URL: ${this.page.url().slice(0, 160)} — 장바구니 단계에서 멈췄을 수 있습니다.`,
    )
  }

  async tryPurchase(existing) {
    let buy = await this.firstVisible(this.page.getByText(/총\s*\d+\s*개\s*상품\s*구매하기/))
    if (!buy) buy = await this.firstVisible(this.page.getByText('구매하기', { exact: true }))
    if (!buy) buy = await this.firstVisible(this.page.locator("button:has-text('구매하기')"))
    if (!buy) {
      this.warn("'구매하기' 버튼을 찾지 못했습니다.")
      return false
    }
    try {
      await buy.click({ timeout: 10000 })
    } catch (error) {
      this.warn(`'구매하기' 클릭 실패: ${String(error.message).slice(0, 100)}`)
      return false
    }
    try {
      await this.page.waitForLoadState('domcontentloaded', { timeout: 20000 })
    } catch { /* ignore */ }
    await this.wait(2500)
    this.info(`구매하기 클릭 후 URL: ${this.page.url().slice(0, 120)}`)
    if (await this.adoptCheckoutPage(6, existing)) return true

    const wow = await this.firstVisible(this.page.getByText('와우할인 없이 구매'))
    if (wow) {
      try {
        await wow.click({ timeout: 8000 })
        await this.wait(2200)
        this.info('와우할인 제안 건너뛰기')
      } catch (error) {
        this.warn(`와우할인 건너뛰기 실패: ${String(error.message).slice(0, 100)}`)
      }
      if (await this.adoptCheckoutPage(8, existing)) return true
    }

    const direct = await this.firstVisible(this.page.getByText('바로구매', { exact: true }))
    if (direct) {
      try {
        await direct.click({ timeout: 8000 })
        await this.wait(2500)
        this.info("'바로구매' 클릭")
      } catch (error) {
        this.warn(`'바로구매' 클릭 실패: ${String(error.message).slice(0, 100)}`)
      }
      if (await this.adoptCheckoutPage(12, existing)) return true
    }

    return await this.adoptCheckoutPage(6, existing, true)
  }

  async inspectCheckoutState() {
    const text = await this.bodyText().catch(() => '')
    const payButton = (await this.page.getByText('결제하기').count().catch(() => 0)) > 0
    return { ...classifyCheckoutState(text, { payButton }), text }
  }

  async waitForCheckoutState(timeoutMs = this.checkoutWaitMs) {
    const deadline = Date.now() + timeoutMs
    let snapshot = { state: 'not_ready', marker: '', hasPayButton: false, hasTotal: false, text: '' }
    while (Date.now() < deadline) {
      this.checkCancel()
      snapshot = await this.inspectCheckoutState()
      if (snapshot.state !== 'not_ready') return snapshot
      await sleep(Math.min(500, Math.max(10, deadline - Date.now())))
    }
    return snapshot
  }

  checkoutBlockedError(marker) {
    return new FlowError(
      'CHECKOUT_BLOCKED',
      '쿠팡이 주문을 진행할 수 없는 화면을 표시했습니다. 주문서 진입 성공으로 처리하지 않았습니다.',
      `감지 문구: "${marker}" — 해당 점포·계정의 주문 제한이거나 쿠팡의 일시적인 차단일 수 있습니다. 다른 정상 점포로 확인하거나 쿠팡 고객센터에 문의하세요.`,
    )
  }

  async finishCheckout() {
    const url = this.page.url()
    let snapshot = await this.waitForCheckoutState()
    let reloads = 0
    while (snapshot.state === 'not_ready' && reloads < this.checkoutReloadLimit) {
      reloads += 1
      this.warn(`주문서 준비 상태를 확인하지 못했습니다. 새로고침 후 다시 확인합니다. (${reloads}/${this.checkoutReloadLimit})`)
      try {
        await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 })
      } catch (error) {
        this.warn(`주문서 새로고침 실패: ${String(error.message ?? error).slice(0, 120)}`)
      }
      snapshot = await this.waitForCheckoutState()
      this.recordRecovery('checkout_reload', `attempt=${reloads};state=${snapshot.state}`)
    }
    this.lastCheckoutState = {
      state: snapshot.state,
      marker: snapshot.marker || '',
      hasPayButton: snapshot.hasPayButton,
      hasTotal: snapshot.hasTotal,
    }
    if (snapshot.state === 'blocked') throw this.checkoutBlockedError(snapshot.marker)
    if (snapshot.state !== 'ready') {
      throw new FlowError(
        'CHECKOUT_NOT_READY',
        '주문서가 준비되지 않아 주문서 진입을 완료로 처리하지 않았습니다.',
        '결제하기 버튼과 총 결제금액을 확인하지 못했습니다. 장바구니·주문서 화면과 캡처(05_checkout.png)를 확인한 뒤 다시 실행하세요.',
      )
    }
    this.checkoutReached = true
    this.paymentButtonPresent = snapshot.hasPayButton
    this.ok(`주문서 진입 완료: ${url.slice(0, 140)}`)
    for (const keyword of ['총 결제금액', '최종 결제 금액', '결제 금액', '총 결제 금액']) {
      const index = snapshot.text.indexOf(keyword)
      if (index >= 0) {
        this.orderSummary = snapshot.text.slice(index, index + 220).replace(/\n/g, ' | ')
        break
      }
    }
    this.info(`결제하기 버튼 존재: ${this.paymentButtonPresent}`)
    this.ok('주문서 자동 검증 완료 — 결제하기 버튼과 총 결제금액을 확인했습니다.')
    await this.shot('05_checkout.png')
  }

  async waitForCheckoutReady(timeoutMs = 25000) {
    const deadline = Date.now() + timeoutMs
    let text = ''
    while (Date.now() < deadline) {
      this.checkCancel()
      text = await this.bodyText().catch(() => '')
      if (text.includes('결제하기') && !/점검\s*중입니다|서비스\s*점검/.test(text) && /총\s*결제\s*금액|최종\s*결제\s*금액/.test(text)) return text
      await sleep(500)
    }
    return text
  }

  async readOrderList() {
    let page = null
    try {
      page = await this.context.newPage()
      await page.goto('https://mc.coupang.com/ssr/desktop/order/list', { waitUntil: 'domcontentloaded', timeout: 60000 })
      await sleep(1500)
      // 찬 점포 브라우저에서는 주문목록 첫 응답이 늦을 수 있어 넉넉히 기다린다.
      for (let attempt = 0; attempt < 40; attempt += 1) {
        this.checkCancel()
        let orders = null
        try {
          orders = await page.evaluate(() => {
            try {
              const node = document.getElementById('__NEXT_DATA__')
              if (!node) return null
              const data = JSON.parse(node.textContent)
              const list = data?.props?.pageProps?.domains?.desktopOrder?.orderList
              if (!Array.isArray(list)) return null
              return list.map((order) => ({ orderId: String(order.orderId) }))
            } catch { return null }
          })
        } catch { /* navigation may still be settling; retry the read */ }
        if (Array.isArray(orders)) return orders
        await sleep(500)
      }
    } catch (error) {
      if (error instanceof CancelledError) throw error
      this.warn(`주문 목록 확인 실패: ${String(error?.message ?? error).slice(0, 120)}`)
    } finally {
      try { await page?.close() } catch { /* ignore */ }
    }
    return null
  }

  async readOrderDetail(orderId) {
    let page = null
    try {
      page = await this.context.newPage()
      await page.goto(`https://mc.coupang.com/ssr/desktop/order/${orderId}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
      for (let attempt = 0; attempt < 24; attempt += 1) {
        this.checkCancel()
        let info = null
        try {
          info = await page.evaluate((id) => {
            try {
              const node = document.getElementById('__NEXT_DATA__')
              if (!node) return null
              const data = JSON.parse(node.textContent)
              const props = data?.props?.pageProps
              const payment = props?.domains?.payment?.entities?.[id]
              const order = props?.domains?.order?.entity?.entities?.[id]
              if (!payment || !order) return null
              const group = order.deliveryGroupList?.[0] || {}
              return {
                orderId: String(order.orderId ?? id),
                title: order.title ?? '',
                orderedAt: order.orderedAt ?? null,
                totalProductPrice: order.totalProductPrice ?? null,
                deliveryPrice: order.baseDeliveryPrice ?? null,
                status: group.groupStatus?.status ?? '',
                notPayed: group.groupStatus?.notPayed ?? null,
                products: (group.productList || []).map((product) => ({
                  productId: String(product.productId ?? ''),
                  vendorItemId: String(product.vendorItemId ?? ''),
                  productName: product.productName ?? '',
                  vendorItemName: product.vendorItemName ?? '',
                  quantity: product.quantity ?? null,
                  unitPrice: product.unitPrice ?? null,
                  combinedUnitPrice: product.combinedUnitPrice ?? null,
                })),
                payment: {
                  mainPayType: payment.mainPayType ?? null,
                  payed: Boolean(payment.payed),
                  totalPayedAmount: payment.totalPayedAmount ?? null,
                  totalOrderAmount: payment.totalOrderAmount ?? null,
                  notPayedPayment: payment.notPayedPayment ?? null,
                },
              }
            } catch { return null }
          }, String(orderId))
        } catch { /* navigation may still be settling; retry the read */ }
        if (info) return info
        await sleep(500)
      }
    } catch (error) {
      if (error instanceof CancelledError) throw error
      this.warn(`주문 상세 확인 실패: ${String(error?.message ?? error).slice(0, 120)}`)
    } finally {
      try { await page?.close() } catch { /* ignore */ }
    }
    return null
  }

  async waitForNewOrder(beforeIds, timeoutMs = 60000) {
    const startedAt = Date.now()
    let maintenance = false
    let lastListCheck = 0
    while (Date.now() - startedAt < timeoutMs) {
      this.checkCancel()
      for (const page of this.context.pages()) {
        let url = ''
        try { url = page.url() } catch { continue }
        const thanks = url.match(/\/thank-you\?[^#]*\borderId=(\d+)/)
        if (thanks && !beforeIds.has(thanks[1])) return { orderId: thanks[1], via: 'thank-you', maintenance: false }
        const detail = url.match(/\/ssr\/desktop\/order\/(\d+)/)
        if (detail && !beforeIds.has(detail[1])) return { orderId: detail[1], via: 'order-detail', maintenance: false }
      }
      const text = await this.bodyText().catch(() => '')
      if (/점검\s*중입니다|서비스\s*점검/.test(text)) {
        maintenance = true
        break
      }
      if (Date.now() - startedAt > 5000 && Date.now() - lastListCheck > 5000) {
        lastListCheck = Date.now()
        const orders = await this.readOrderList()
        const fresh = orders?.find((order) => !beforeIds.has(order.orderId))
        if (fresh) return { orderId: fresh.orderId, via: 'order-list', maintenance: false }
      }
      await sleep(1000)
    }
    const orders = await this.readOrderList()
    const fresh = orders?.find((order) => !beforeIds.has(order.orderId))
    if (fresh) return { orderId: fresh.orderId, via: 'order-list', maintenance: false }
    return { orderId: '', via: '', maintenance }
  }

  async placeOrder() {
    this.step(8, '주문 완료(무통장입금)')
    let text = await this.waitForCheckoutReady(15000)
    const blockedMarker = checkoutBlockedMarker(text)
    if (blockedMarker) throw this.checkoutBlockedError(blockedMarker)
    if (!text.includes('결제하기') || /점검\s*중입니다|서비스\s*점검/.test(text)) {
      throw new FlowError('CHECKOUT_NOT_READY', '주문서가 준비되지 않아 주문을 진행하지 않았습니다.', '결제 전에 주문서 화면과 캡처(05_checkout.png)를 확인하세요.')
    }
    if (!/무통장입금|가상계좌/.test(text)) {
      throw new FlowError('PAYMENT_METHOD_CHANGED', '무통장입금(가상계좌) 결제수단을 확인하지 못했습니다.', '이 자동화는 무통장입금(가상계좌) 주문만 진행합니다. 주문서의 결제수단을 확인하세요.')
    }
    const total = parseCheckoutTotal(text)
    this.info(total !== null ? `결제 전 확인 — 총 결제 금액 ${total.toLocaleString('en-US')}원 · 무통장입금(가상계좌)` : '결제 전 확인 — 무통장입금(가상계좌)')

    const beforeOrders = await this.readOrderList()
    if (!beforeOrders) {
      throw new FlowError('ORDER_LIST_UNAVAILABLE', '주문 목록을 확인하지 못해 주문을 진행하지 않았습니다.', '쿠팡 로그인 상태를 확인한 뒤 다시 시도하세요.')
    }
    const beforeIds = new Set(beforeOrders.map((order) => order.orderId))
    let orderId = ''
    let via = ''
    let maintenance = false

    for (let attempt = 1; attempt <= 2 && !orderId; attempt += 1) {
      this.checkCancel()
      if (attempt > 1) {
        this.warn('주문서를 새로고침한 뒤 한 번만 다시 시도합니다.')
        try {
          await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
        } catch { /* ignore */ }
        text = await this.waitForCheckoutReady(30000)
        const retryTotal = parseCheckoutTotal(text)
        if (!text.includes('결제하기') || /점검\s*중입니다|서비스\s*점검/.test(text)) break
        if (!/무통장입금|가상계좌/.test(text)) break
        if (total !== null && retryTotal !== null && retryTotal !== total) {
          throw new FlowError('CHECKOUT_CHANGED', '주문서 새로고침 후 결제 금액이 달라졌습니다.', `이전 ${total}원 → 현재 ${retryTotal}원. 다시 확인한 뒤 실행하세요.`)
        }
        const afterReloadOrders = await this.readOrderList()
        const appearedLate = afterReloadOrders?.find((order) => !beforeIds.has(order.orderId))
        if (appearedLate) { orderId = appearedLate.orderId; via = 'order-list'; break }
      }

      const button = this.page.getByRole('button', { name: '결제하기', exact: true })
      const count = await button.count().catch(() => 0)
      if (!count) {
        this.warn('결제하기 버튼을 찾지 못했습니다.')
        break
      }
      await button.first().scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {})
      try {
        await button.first().click({ timeout: 15000 })
      } catch (error) {
        throw new FlowError('PAY_CLICK_FAILED', '결제하기 클릭에 실패했습니다.', String(error?.message ?? error).slice(0, 500))
      }
      this.info('결제하기 클릭 — 신규 주문을 확인합니다.')
      const found = await this.waitForNewOrder(beforeIds, 60000)
      if (found.orderId) { orderId = found.orderId; via = found.via; break }
      maintenance = found.maintenance
      if (!maintenance) break
      this.warn('쿠팡 점검 화면이 표시되어 신규 주문 여부를 확인한 뒤 재시도합니다.')
    }

    if (!orderId) {
      throw new FlowError(
        maintenance ? 'PAYMENT_MAINTENANCE' : 'ORDER_NOT_CONFIRMED',
        maintenance ? '결제 클릭 후 쿠팡이 점검 화면을 반환했고 신규 주문은 확인되지 않았습니다.' : '결제 후 신규 주문이 확인되지 않았습니다.',
        '주문 목록을 확인하고, 신규 주문이 없을 때만 다시 실행하세요.',
      )
    }

    const detail = await this.readOrderDetail(orderId)
    if (!detail) {
      this.warn(`주문 ${orderId}은(는) 생성됐지만 상세 정보를 읽지 못했습니다.`)
      this.orderInfo = { orderId, status: 'unknown', via }
    } else {
      const unpaid = detail.payment?.notPayedPayment
      const deposit = unpaid && unpaid.accountNumber
        ? {
          bankName: unpaid.bankName ?? null,
          bankCode: unpaid.bankCode ?? null,
          accountNumber: String(unpaid.accountNumber),
          depositor: unpaid.depositor ?? null,
          amount: unpaid.depositPrice ?? detail.payment?.totalOrderAmount ?? null,
          deadlineEpoch: unpaid.expirationDate ?? null,
          deadlineIso: unpaid.expirationDate ? new Date(unpaid.expirationDate).toISOString() : null,
          deadlineKst: kstFromEpoch(unpaid.expirationDate),
        }
        : null
      const status = deposit ? 'waiting_deposit' : detail.payment?.payed ? 'paid' : 'unknown'
      this.orderInfo = {
        orderId,
        status,
        orderStatus: detail.status,
        orderTitle: detail.title,
        orderedAt: detail.orderedAt ?? null,
        orderedAtKst: detail.orderedAt ? kstFromEpoch(detail.orderedAt) : null,
        totalOrderAmount: detail.payment?.totalOrderAmount ?? null,
        totalPayedAmount: detail.payment?.totalPayedAmount ?? null,
        totalProductPrice: detail.totalProductPrice ?? null,
        deliveryPrice: detail.deliveryPrice ?? null,
        mainPayType: detail.payment?.mainPayType ?? null,
        products: detail.products ?? [],
        bankName: deposit?.bankName ?? null,
        accountNumber: deposit?.accountNumber ?? null,
        depositor: deposit?.depositor ?? null,
        depositAmount: deposit?.amount ?? null,
        deadlineKst: deposit?.deadlineKst ?? null,
        deadlineIso: deposit?.deadlineIso ?? null,
        orderUrl: `https://mc.coupang.com/ssr/desktop/order/${orderId}`,
        via,
      }
      if (deposit) {
        this.ok(`주문 생성 완료: ${orderId} · 입금대기중`)
        this.ok(`입금 계좌: ${deposit.bankName} ${deposit.accountNumber} · 예금주 ${deposit.depositor} · 입금금액 ${deposit.amount}원 · 기한 ${deposit.deadlineKst}`)
      } else if (status === 'paid') {
        this.ok(`주문 생성 완료: ${orderId} · 결제완료`)
      } else {
        this.warn(`주문 ${orderId}은(는) 생성됐지만 입금 계좌를 확인하지 못했습니다.`)
      }
    }
    await this.shot('06_order.png').catch(() => {})
  }

  async buildResult() {
    if (this.currentStep >= 0) {
      this.stepTimes.push({
        step: this.currentStep,
        label: STEP_LABELS[this.currentStep] ?? '',
        seconds: Math.round((Date.now() - this.stepStarted) / 100) / 10,
      })
    }
    let title = ''
    try { title = (await this.page?.title()) ?? '' } catch { /* ignore */ }
    return {
      ok: true,
      keyword: this.cfg.keyword,
      product: this.cfg.product,
      item: this.cfg.item,
      quantity: Math.max(1, Math.min(99, Number(this.cfg.quantity) || 1)),
      mall_id: this.cfg.mall_id,
      mall_name: this.cfg.mall_name,
      final_url: this.page?.url() ?? '',
      title,
      item_selected: this.itemSelected,
      cart_ok: this.cartOk,
      checkout_reached: this.checkoutReached,
      payment_button_present: this.paymentButtonPresent,
      order_summary: this.orderSummary,
      order: this.orderInfo,
      image_blocked_count: this.imageBlockedCount || 0,
      screenshots: this.screenshots,
      checkout_state: this.lastCheckoutState,
      recoveries: this.recoveries,
      steps: this.stepTimes,
      elapsed_sec: Math.round((Date.now() - this.started) / 100) / 10,
      finished_at: new Date().toISOString(),
    }
  }
}
