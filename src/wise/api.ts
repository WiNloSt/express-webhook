import nodeFetch from 'node-fetch'
import crypto from 'crypto'
import { BALANCES } from './env'

const API_KEY = process.env.WISE_API_KEY
const HEADERS = { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }
const API_URL = 'https://api.transferwise.com'
const PROFILE_ID = process.env.WISE_PROFILE_ID

export type Balance =
  | 'usd'
  | 'saving'
  | 'insurance'
  | 'tax'
  | 'child'
  | 'travel'
  | 'living_expense'
  | 'house'
  | 'health'
  | 'fun'

type Currency = 'USD'

interface GetBalance {
  id: number
  currency: Currency
  amount: { value: number; currency: Currency }
  type: 'STANDARD' | 'SAVINGS'
}

interface BalanceMovement {
  balancesAfter: [
    { id: number; currency: Currency; value: number },
    { id: number; currency: Currency; value: number },
  ]
}

const BALANCES_BUDGET: Record<Balance, number> = {
  usd: 0,
  saving: 0,
  insurance: 230,
  tax: 100,
  child: 200,
  travel: 200,
  living_expense: 450,
  house: 150,
  health: 50,
  fun: 50,
}

// Derive a stable UUID (v4-shaped) from a seed so the same logical operation
// produces the same `X-idempotence-uuid` across retries / webhook re-deliveries.
function deterministicUuid(seed: string): string {
  const hex = crypto.createHash('sha256').update(seed).digest('hex')
  const version = '4'
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    version + hex.slice(13, 16),
    variant + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-')
}

const Api = {
  listProfiles() {
    return fetch('/v2/profiles', { headers: HEADERS })
  },
  listBalances() {
    return fetch(`/v4/profiles/${PROFILE_ID}/balances?types=STANDARD`, {
      headers: HEADERS,
    })
  },
  listJars() {
    return fetch(`/v4/profiles/${PROFILE_ID}/balances?types=SAVINGS`, {
      headers: HEADERS,
    })
  },
  getBalance(balance: Balance) {
    return fetch<GetBalance>(`/v4/profiles/${PROFILE_ID}/balances/${BALANCES[balance]}`, {
      headers: HEADERS,
    })
  },
  addBalanceToJar(jar: Balance, idempotenceKey?: string) {
    if (!jar) {
      throw new Error('`jar` is required')
    }
    const body = JSON.stringify({
      amount: {
        value: BALANCES_BUDGET[jar],
        currency: 'USD',
      },
      sourceBalanceId: BALANCES.usd,
      targetBalanceId: BALANCES[jar],
    })
    // Stable key so a retried/re-delivered request is deduped by Wise instead of
    // allocating the budget twice. Falls back to random only when no seed given.
    const idempotenceUuid = idempotenceKey
      ? deterministicUuid(`add:${jar}:${idempotenceKey}`)
      : crypto.randomUUID()
    return fetch(`/v2/profiles/${PROFILE_ID}/balance-movements`, {
      method: 'POST',
      headers: { ...HEADERS, 'X-idempotence-uuid': idempotenceUuid },
      body: body,
    })
  },
  takeBalanceFromJar(jar: Balance, amount: number, requestId: string) {
    if (!jar || !requestId) {
      throw new Error('`jar`, and `requestId` are required')
    }
    const body = JSON.stringify({
      amount: {
        value: amount,
        currency: 'USD',
      },
      sourceBalanceId: BALANCES[jar],
      targetBalanceId: BALANCES.usd,
    })
    return fetch<BalanceMovement>(`/v2/profiles/${PROFILE_ID}/balance-movements`, {
      method: 'POST',
      headers: { ...HEADERS, 'X-idempotence-uuid': requestId },
      body: body,
    })
  },
  automateBudgets(idempotenceKey?: string) {
    const budgetedBalances: Balance[] = [
      'insurance',
      'tax',
      'child',
      'travel',
      'living_expense',
      'house',
      'health',
      'fun',
    ]
    return Promise.all(budgetedBalances.map((jar) => Api.addBalanceToJar(jar, idempotenceKey)))
  },
}

export default Api

const MAX_ATTEMPTS = 5
const BASE_BACKOFF_MS = 500
const TRANSIENT_ERROR_CODES = ['EAI_AGAIN', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED']

function isTransientError(error: unknown): boolean {
  const code = (error as { code?: string })?.code
  return code !== undefined && TRANSIENT_ERROR_CODES.includes(code)
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500
}

export function routeLabel(url: string): string {
  return url.replace(/\?.*$/, '').replace(/\/\d+(?=\/|$)/g, '/:id')
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function fetch<T>(
  url: Parameters<typeof nodeFetch>[0],
  options: Parameters<typeof nodeFetch>[1],
): Promise<WithResponse<T>> {
  let lastError: unknown

  // The path holds the profile id and balance ids; log only its shape.
  const route = routeLabel(String(url))

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await nodeFetch(`${API_URL}${url}`, options)

      if (isTransientStatus(response.status) && attempt < MAX_ATTEMPTS) {
        const backoff = BASE_BACKOFF_MS * 2 ** (attempt - 1)
        console.warn(`Wise API ${response.status} for ${route}, retry ${attempt}/${MAX_ATTEMPTS} in ${backoff}ms`)
        await delay(backoff)
        continue
      }

      const body = (await response.json()) as Record<string, unknown>
      body._response = response
      return body as WithResponse<T>
    } catch (error) {
      lastError = error
      if (!isTransientError(error) || attempt === MAX_ATTEMPTS) {
        throw error
      }
      const backoff = BASE_BACKOFF_MS * 2 ** (attempt - 1)
      console.warn(
        `Wise API transient error for ${route} (${(error as { code?: string }).code}), retry ${attempt}/${MAX_ATTEMPTS} in ${backoff}ms`,
      )
      await delay(backoff)
    }
  }

  throw lastError
}

type WithResponse<T> = T & {
  _response: Response
}
