import nodeFetch from 'node-fetch'
import crypto from 'crypto'

const API_KEY = process.env.WISE_API_KEY
const HEADERS = { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }
const API_URL = 'https://api.transferwise.com'
const PROFILE_ID = process.env.WISE_PROFILE_ID
const BALANCES: Record<Balance, string> = JSON.parse(process.env.WISE_BALANCES || '{}')

type Balance =
  | 'usd'
  | 'saving'
  | 'insurance'
  | 'car_insurance'
  | 'tax'
  | 'child'
  | 'travel'
  | 'living_expense'
  | 'house'

type Currency = 'USD'

interface GetBalance {
  id: number
  currency: Currency
  amount: { value: number; currency: Currency }
  type: 'STANDARD' | 'SAVINGS'
}

const BALANCES_BUDGET: Record<Balance, number> = {
  usd: 0,
  saving: 0,
  insurance: 180,
  car_insurance: 50,
  tax: 100,
  child: 300,
  travel: 200,
  living_expense: 400,
  house: 150,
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
      throw new Error('Jar is required')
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
  automateBudgets() {
    const budgetedBalances: Balance[] = [
      'insurance',
      'car_insurance',
      'tax',
      'child',
      'travel',
      'living_expense',
      'house',
    ]
    return Promise.all(budgetedBalances.map((jar) => Api.addBalanceToJar(jar)))
  },
}

export default Api

function fetch<T>(
  url: Parameters<typeof nodeFetch>[0],
  options: Parameters<typeof nodeFetch>[1]
): Promise<T> {
  return nodeFetch(`${API_URL}${url}`, options).then((response) => response.json() as Promise<T>)
}
