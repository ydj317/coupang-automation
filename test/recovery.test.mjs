import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  CoupangFlow,
  FlowError,
  classifyCheckoutState,
  parseCheckoutTotal,
} from '../engine/flow.js'

test('checkout classifier accepts only a rendered checkout with pay button and total', () => {
  const readyText = '주문/결제\n총 결제금액\n10,000원\n무통장입금(가상계좌)\n결제하기'
  assert.deepEqual(classifyCheckoutState(readyText, { payButton: true }), {
    state: 'ready', marker: '', hasPayButton: true, hasTotal: true,
  })
  assert.equal(classifyCheckoutState(readyText, { payButton: false }).state, 'not_ready')
  assert.equal(classifyCheckoutState('주문/결제\n총 결제금액\n무통장입금(가상계좌)', { payButton: true }).state, 'not_ready')
  assert.equal(classifyCheckoutState('', { payButton: false }).state, 'not_ready')
})

test('blocked checkout page is a failure even though its URL contains checkout and item ids', () => {
  const blocked = '주문/결제 장바구니 주문/결제 주문완료 주문을 진행할 수 없습니다. 고객센터에 문의하세요. 확인'
  assert.deepEqual(classifyCheckoutState(blocked, { payButton: false, url: 'https://checkout.coupang.com/cart/checkout/123?item[]=456:1' }), {
    state: 'blocked', marker: '주문을 진행할 수 없습니다', hasPayButton: false, hasTotal: false,
  })
  const error = new FlowError('CHECKOUT_BLOCKED', 'blocked', 'hint', { checkout_state: 'blocked' })
  assert.deepEqual(error.toJSON(), {
    code: 'CHECKOUT_BLOCKED', message: 'blocked', hint: 'hint', details: { checkout_state: 'blocked' },
  })
})

test('checkout amount parser handles inline and following-line totals', () => {
  assert.equal(parseCheckoutTotal('총 결제금액 12,340원\n결제하기'), 12340)
  assert.equal(parseCheckoutTotal('최종 결제 금액\n9,900원'), 9900)
  assert.equal(parseCheckoutTotal('총 결제금액\n9,900원'), 9900)
})

test('screenshot falls back to Chromium CDP when Playwright font wait times out', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'coupang-capture-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const events = []
  const flow = new CoupangFlow(
    { go_order: false, keyword: 'test', product: '1000', item: '2000', quantity: 1, mall_id: '1', mall_name: 'test' },
    (level, message) => events.push({ level, message }),
    dir,
    () => false,
  )
  flow.page = {
    screenshot: async () => { throw new Error('Timeout 10000ms exceeded. waiting for fonts to load') },
  }
  let sessionDetached = false
  let screenshotRequest = null
  flow.context = {
    newCDPSession: async () => ({
      send: async (method, params) => {
        screenshotRequest = { method, params }
        return { data: Buffer.from('fake-png-from-cdp').toString('base64') }
      },
      detach: async () => { sessionDetached = true },
    }),
  }

  await flow.shot('05_checkout.png')

  assert.deepEqual(readFileSync(join(dir, '05_checkout.png')), Buffer.from('fake-png-from-cdp'))
  assert.deepEqual(flow.screenshots, ['05_checkout.png'])
  assert.equal(screenshotRequest.method, 'Page.captureScreenshot')
  assert.equal(screenshotRequest.params.format, 'png')
  assert.equal(sessionDetached, true)
  assert.equal(flow.recoveries.length, 1)
  assert.equal(flow.recoveries[0].kind, 'screenshot_cdp_fallback')
  assert.ok(events.some((entry) => entry.level === 'warn' && entry.message.includes('CDP 직접 캡처로 재시도')))
  assert.ok(events.some((entry) => entry.level === 'info' && entry.message.includes('CDP 직접 캡처로 저장')))
})

function makeCheckoutFlow() {
  const flow = new CoupangFlow(
    { go_order: false, keyword: 'test', product: '1000', item: '2000', quantity: 1, mall_id: '1', mall_name: 'test' },
    () => {},
    tmpdir(),
    () => false,
  )
  flow.checkoutWaitMs = 20
  let reloads = 0
  flow.page = {
    url: () => 'https://checkout.coupang.com/cart/checkout/123?item[]=2000:1',
    reload: async () => { reloads += 1 },
  }
  flow.shot = async () => {}
  return { flow, reloads: () => reloads }
}

test('checkout automatically reloads a not-ready page and succeeds once verified', async () => {
  const { flow, reloads } = makeCheckoutFlow()
  let inspected = 0
  flow.inspectCheckoutState = async () => {
    inspected += 1
    if (reloads() > 0) {
      return {
        state: 'ready', marker: '', hasPayButton: true, hasTotal: true,
        text: '총 결제금액\n10,000원\n결제하기',
      }
    }
    return { state: 'not_ready', marker: '', hasPayButton: false, hasTotal: false, text: '로딩 중' }
  }
  await flow.finishCheckout()
  assert.ok(inspected >= 2)
  assert.equal(reloads(), 1)
  assert.equal(flow.checkoutReached, true)
  assert.equal(flow.paymentButtonPresent, true)
  assert.match(flow.orderSummary, /10,000원/)
  assert.deepEqual(flow.recoveries.map((entry) => entry.kind), ['checkout_reload'])
  assert.equal(flow.lastCheckoutState.state, 'ready')
})

test('checkout fails as CHECKOUT_NOT_READY after two reloads and never claims success', async () => {
  const { flow, reloads } = makeCheckoutFlow()
  flow.inspectCheckoutState = async () => ({
    state: 'not_ready', marker: '', hasPayButton: false, hasTotal: false, text: '로딩 중',
  })
  await assert.rejects(flow.finishCheckout(), (error) => error instanceof FlowError && error.code === 'CHECKOUT_NOT_READY')
  assert.equal(reloads(), 2)
  assert.equal(flow.checkoutReached, false)
  assert.equal(flow.recoveries.length, 2)
  assert.equal(flow.lastCheckoutState.state, 'not_ready')
})

test('blocked checkout fails immediately without pointless reloads', async () => {
  const { flow, reloads } = makeCheckoutFlow()
  let inspected = 0
  flow.inspectCheckoutState = async () => {
    inspected += 1
    return {
      state: 'blocked', marker: '주문을 진행할 수 없습니다', hasPayButton: false, hasTotal: false,
      text: '주문을 진행할 수 없습니다. 고객센터에 문의하세요.',
    }
  }
  await assert.rejects(flow.finishCheckout(), (error) => error instanceof FlowError && error.code === 'CHECKOUT_BLOCKED')
  assert.equal(inspected, 1)
  assert.equal(reloads(), 0)
  assert.equal(flow.checkoutReached, false)
  assert.equal(flow.lastCheckoutState.state, 'blocked')
})
