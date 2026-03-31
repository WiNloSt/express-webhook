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

const Api = {
  listProfiles() {
    console.log({ HEADERS })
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
  addBalanceToJar(jar: Balance) {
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
    return fetch(`/v2/profiles/${PROFILE_ID}/balance-movements`, {
      method: 'POST',
      headers: { ...HEADERS, 'X-idempotence-uuid': crypto.randomUUID() },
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
  automateBudgets() {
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
    return Promise.all(budgetedBalances.map((jar) => Api.addBalanceToJar(jar)))
  },
}

export default Api

function fetch<T>(
  url: Parameters<typeof nodeFetch>[0],
  options: Parameters<typeof nodeFetch>[1],
): Promise<WithResponse<T>> {
  return nodeFetch(`${API_URL}${url}`, options)
    .then((response) => {
      return response.json().then((body) => ({ response, body: body as Record<string, unknown> }))
    })
    .then(({ response, body }) => {
      body._response = response
      return body as WithResponse<T>
    })
}

type WithResponse<T> = T & {
  _response: Response
}
