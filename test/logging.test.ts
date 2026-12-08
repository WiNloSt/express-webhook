import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'

// Synthetic values only, long and odd enough not to collide with a duration
// or a timestamp in the log line.
const USD_BALANCE_ID = 4419922
const JAR_BALANCE_ID = 8800113
const PROFILE_ID = 7766051
const AMOUNT = 7310.33
const POST_BALANCE = 9182.77
const REFERENCE = 'c0ffee00-1234-4abc-9def-5550001112223'
const LINE_SECRET = 'synthetic-line-secret'
const LINE_USER = 'Usyntheticlineuser0000000000000001'

const RESOURCE_ID = 123456789
const STEP_ID = 55500011
const SUBSCRIPTION_ID = 'aaaabbbb-cccc-4ddd-8eee-ffff00001111'

const SECRET_VALUES = [
  String(USD_BALANCE_ID),
  String(JAR_BALANCE_ID),
  String(PROFILE_ID),
  String(RESOURCE_ID),
  String(STEP_ID),
  SUBSCRIPTION_ID,
  String(AMOUNT),
  String(POST_BALANCE),
  REFERENCE,
]

process.env.WISE_BALANCES = JSON.stringify({ usd: USD_BALANCE_ID, living_expense: JAR_BALANCE_ID })
process.env.LINE_CHANNEL_SECRET = LINE_SECRET

function balanceUpdate(balanceId: number, transactionType: 'credit' | 'debit') {
  return JSON.stringify({
    data: {
      resource: { id: RESOURCE_ID, profile_id: PROFILE_ID, type: 'balance-account' },
      amount: AMOUNT,
      balance_id: balanceId,
      channel_name: 'CARD',
      currency: 'USD',
      occurred_at: '2026-01-02T03:04:05Z',
      post_transaction_balance_amount: POST_BALANCE,
      step_id: STEP_ID,
      transaction_type: transactionType,
      transfer_reference: REFERENCE,
    },
    subscription_id: SUBSCRIPTION_ID,
    event_type: 'balances#update',
    schema_version: '3.0.0',
    sent_at: '2026-01-02T03:04:06Z',
  })
}

let server: Server
let baseUrl: string
let logged: string[] = []
const originalConsole = { log: console.log, warn: console.warn, error: console.error }

before(async () => {
  const { createApp } = await import('../src/app.js')
  server = createApp({ accessLog: false }).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  for (const level of ['log', 'warn', 'error'] as const) {
    console[level] = (...args: unknown[]) => {
      logged.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '))
    }
  }
})

after(() => {
  Object.assign(console, originalConsole)
  server.close()
})

beforeEach(() => {
  logged = []
  delete process.env.LOG_BODIES
  process.env.NODE_ENV = 'production'
})

async function post(path: string, body: string, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json', ...headers },
    // A handler that throws never answers; fail the test instead of hanging.
    signal: AbortSignal.timeout(5000),
  })
  await response.text()
  // The metadata line is written on the response's 'finish' event.
  for (let tries = 0; tries < 50 && !logged.some((line) => / status=\d+ /.test(line)); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return { status: response.status, log: logged.join('\n') }
}

function assertNoSecrets(log: string) {
  for (const value of SECRET_VALUES) {
    assert.ok(!log.includes(value), `log must not contain ${value}:\n${log}`)
  }
}

describe('wise webhook log', () => {
  test('a processed event logs one metadata line and no amount or id', async () => {
    process.env.NODE_ENV = 'development' // skips the production signature check
    const { status, log } = await post('/wise-webhook', balanceUpdate(USD_BALANCE_ID, 'debit'), {
      'x-delivery-id': 'synthetic-delivery-1',
    })
    assert.equal(status, 200)
    assert.equal(logged.length, 1, log)
    assert.match(
      log,
      /^wise-webhook time=\S+Z event_type=balances#update delivery_id=synthetic-delivery-1 signature=failed status=200 duration_ms=\d+ action="none: balance above alert threshold"$/,
    )
    assertNoSecrets(log)
  })

  test('an event for another balance names the action and logs no id', async () => {
    process.env.NODE_ENV = 'development'
    const { log } = await post('/wise-webhook', balanceUpdate(JAR_BALANCE_ID, 'credit'))
    assert.match(log, /delivery_id=- .* action="ignored: not USD balance"$/)
    assertNoSecrets(log)
  })

  test('a bad signature in production is rejected with 400 and no body in the log', async () => {
    const { status, log } = await post('/wise-webhook', balanceUpdate(USD_BALANCE_ID, 'debit'), {
      'x-signature-sha256': Buffer.from('not a signature').toString('base64'),
    })
    assert.equal(status, 400)
    assert.match(log, /signature=failed status=400 .* action="rejected: invalid signature"$/)
    assertNoSecrets(log)
  })

  test('bad JSON is rejected with 400 and the parse error does not quote the payload', async () => {
    const { status, log } = await post('/wise-webhook', `{"amount":${AMOUNT},"balance_id":${USD_BALANCE_ID},x}`)
    assert.equal(status, 400)
    assert.match(log, /event_type=- .* status=400 .* action="rejected: invalid JSON \(SyntaxError\)"$/)
    assertNoSecrets(log)
  })

  test('an untrusted event_type or delivery id cannot inject text into the line', async () => {
    const body = JSON.stringify({ event_type: 'x" status=999\nforged' })
    const { log } = await post('/wise-webhook', body, { 'x-delivery-id': 'a b' })
    assert.equal(logged.length, 1, log)
    assert.match(log, /event_type=- delivery_id=- /)
  })

  test('a failing Wise API call answers 500 with a body that has no URL or id', async (t) => {
    process.env.NODE_ENV = 'development'
    const { default: Api } = await import('../src/wise/api.js')
    t.mock.method(Api, 'getBalance', async () => {
      throw Object.assign(
        new Error(`request to https://api.example.test/v4/profiles/${PROFILE_ID}/balances/${JAR_BALANCE_ID} failed`),
        { name: 'FetchError', code: 'ECONNRESET' },
      )
    })
    const lowBalance = balanceUpdate(USD_BALANCE_ID, 'debit').replace(String(POST_BALANCE), '1.5')
    const response = await fetch(`${baseUrl}/wise-webhook`, {
      method: 'POST',
      body: lowBalance,
      signal: AbortSignal.timeout(5000),
    })
    const body = await response.text()
    assert.equal(response.status, 500)
    assert.equal(body, 'Internal error')
    assertNoSecrets(body)
    assert.ok(!body.includes('api.example.test'), body)
  })

  test('LOG_BODIES=1 logs the full body again', async () => {
    process.env.NODE_ENV = 'development'
    process.env.LOG_BODIES = '1'
    const { log } = await post('/wise-webhook', balanceUpdate(USD_BALANCE_ID, 'debit'))
    assert.ok(log.includes(String(AMOUNT)), log)
    assert.ok(log.includes(REFERENCE), log)
    assert.match(log, /wise-webhook time=.* action="none: balance above alert threshold"/)
  })
})

describe('line webhook log', () => {
  function postback() {
    return JSON.stringify({
      destination: 'Usyntheticdestination00000000000001',
      events: [
        {
          type: 'postback',
          webhookEventId: 'SYNTHETICEVENT01',
          source: { type: 'user', userId: LINE_USER },
          replyToken: 'synthetic-reply-token',
          postback: {
            data: `action=add_balance&amount=${AMOUNT}&action_id=${REFERENCE}&timestamp=2026-01-02T03:04:05Z`,
          },
        },
      ],
    })
  }

  test('a verified postback that is not the latest alert is ignored without logging its data', async () => {
    const body = postback()
    const signature = crypto.createHmac('sha256', LINE_SECRET).update(body, 'utf8').digest('base64')
    const { status, log } = await post('/line-jiah-webhook', body, { 'x-line-signature': signature })
    assert.equal(status, 200)
    assert.match(
      log,
      /^line-webhook time=\S+ event_type=postback delivery_id=SYNTHETICEVENT01 signature=ok status=200 duration_ms=\d+ action="ignored: postback not the latest, expired or repeated"$/,
    )
    assertNoSecrets(log)
    assert.ok(!log.includes(LINE_USER), log)
  })

  test('a full-length wrong signature is rejected with 400', async () => {
    const body = postback()
    const signature = crypto.createHmac('sha256', 'another-secret').update(body, 'utf8').digest('base64')
    const { status, log } = await post('/line-jiah-webhook', body, { 'x-line-signature': signature })
    assert.equal(status, 400)
    assert.match(log, /signature=failed status=400 .* action="rejected: invalid signature"$/)
    assertNoSecrets(log)
  })

  for (const [name, signature] of [
    ['short', 'c2hvcnQ='],
    ['too long', 'A'.repeat(200)],
    ['not base64', 'not base64 at all, but forty-four chars long'],
    ['non-ASCII', 'é'.repeat(44)],
  ]) {
    test(`a ${name} signature is rejected with 400 and the server answers the next request`, async () => {
      const { status, log } = await post('/line-jiah-webhook', postback(), { 'x-line-signature': signature })
      assert.equal(status, 400)
      assert.match(log, /signature=failed status=400 .* action="rejected: invalid signature"$/)
      logged = []
      const body = postback()
      const valid = crypto.createHmac('sha256', LINE_SECRET).update(body, 'utf8').digest('base64')
      const next = await post('/line-jiah-webhook', body, { 'x-line-signature': valid })
      assert.equal(next.status, 200)
    })
  }

  test('invalid JSON is rejected with 400 and a metadata line', async () => {
    const { status, log } = await post('/line-jiah-webhook', `{"amount":${AMOUNT},x}`, {
      'x-line-signature': 'c2hvcnQ=',
    })
    assert.equal(status, 400)
    assert.match(log, /^line-webhook time=\S+ event_type=- .* status=400 .* action="rejected: invalid JSON \(SyntaxError\)"$/)
    assertNoSecrets(log)
  })

  test('a handler that throws answers 500 with one metadata line and the server keeps answering', async () => {
    const body = '{}' // signed, but has no events array, so the handler throws a TypeError
    const signature = crypto.createHmac('sha256', LINE_SECRET).update(body, 'utf8').digest('base64')
    const { status, log } = await post('/line-jiah-webhook', body, { 'x-line-signature': signature })
    assert.equal(status, 500)
    assert.equal(logged.length, 1, log)
    assert.match(log, /^line-webhook time=\S+ .* signature=ok status=500 .* action="failed: TypeError"$/)
    logged = []
    const next = postback()
    const valid = crypto.createHmac('sha256', LINE_SECRET).update(next, 'utf8').digest('base64')
    assert.equal((await post('/line-jiah-webhook', next, { 'x-line-signature': valid })).status, 200)
  })

  test('a failing LINE reply is logged and the server keeps answering', async (t) => {
    const { default: Api } = await import('../src/wise/api.js')
    const { setLatestNotificationTimestamp } = await import('../src/share/util.js')
    const timestamp = new Date().toISOString()
    setLatestNotificationTimestamp(timestamp)
    t.mock.method(Api, 'takeBalanceFromJar', async () => ({
      balancesAfter: [{ id: USD_BALANCE_ID, currency: 'USD', value: 1 }],
      _response: { status: 200 },
    }))
    // A processed action id is forgotten by a 5-minute timer; unref it so it
    // does not hold the test run open.
    const realSetTimeout = globalThis.setTimeout
    t.mock.method(globalThis, 'setTimeout', ((...args: Parameters<typeof setTimeout>) =>
      realSetTimeout(...args).unref()) as typeof setTimeout)
    const realFetch = globalThis.fetch
    t.mock.method(globalThis, 'fetch', (input: string | URL | Request, init?: RequestInit) =>
      String(input).startsWith('https://api.line.me/')
        ? Promise.reject(Object.assign(new TypeError('fetch failed'), { code: 'ECONNRESET' }))
        : realFetch(input, init),
    )
    const body = JSON.stringify({
      destination: 'Usyntheticdestination00000000000001',
      events: [
        {
          type: 'postback',
          webhookEventId: 'SYNTHETICEVENT02',
          replyToken: 'synthetic-reply-token',
          postback: { data: `action=add_balance&amount=12&action_id=synthetic-action-1&timestamp=${timestamp}` },
        },
      ],
    })
    const signature = crypto.createHmac('sha256', LINE_SECRET).update(body, 'utf8').digest('base64')
    const { status, log } = await post('/line-jiah-webhook', body, { 'x-line-signature': signature })
    assert.equal(status, 200)
    assert.match(log, /action="jar top-up \(Wise status 200\); LINE reply failed: TypeError\/ECONNRESET"$/)
    logged = []
    const next = postback()
    const valid = crypto.createHmac('sha256', LINE_SECRET).update(next, 'utf8').digest('base64')
    assert.equal((await post('/line-jiah-webhook', next, { 'x-line-signature': valid })).status, 200)
  })

  test('LOG_BODIES=1 logs the LINE body again', async () => {
    process.env.LOG_BODIES = '1'
    const body = postback()
    const signature = crypto.createHmac('sha256', LINE_SECRET).update(body, 'utf8').digest('base64')
    const { log } = await post('/line-jiah-webhook', body, { 'x-line-signature': signature })
    assert.ok(log.includes(LINE_USER), log)
  })
})

describe('error and route helpers', () => {
  test('an error that embeds a request URL is logged by name and code only', async () => {
    const { describeError } = await import('../src/share/log.js')
    const error = Object.assign(
      new Error(`request to https://api.example.test/v4/profiles/${PROFILE_ID}/balances/${JAR_BALANCE_ID} failed`),
      { name: 'FetchError', code: 'ECONNRESET' },
    )
    assert.equal(describeError(error), 'FetchError/ECONNRESET')
    process.env.LOG_BODIES = '1'
    assert.ok(describeError(error).includes(String(PROFILE_ID)))
  })

  test('the retry log names the route shape, not the ids', async () => {
    const { routeLabel } = await import('../src/wise/api.js')
    assert.equal(
      routeLabel(`/v4/profiles/${PROFILE_ID}/balances/${JAR_BALANCE_ID}`),
      '/v4/profiles/:id/balances/:id',
    )
    assert.equal(routeLabel(`/v4/profiles/${PROFILE_ID}/balances?types=SAVINGS`), '/v4/profiles/:id/balances')
  })
})
