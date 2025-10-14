import type { Balance } from './api'

export const BALANCES: Record<Balance, number> = JSON.parse(process.env.WISE_BALANCES || '{}')

export const LOW_BALANCE_THRESHOLD = 50

export const AMOUNT_TO_TAKE_FROM_SAVINGS = 50
