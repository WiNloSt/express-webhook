import type { Balance } from './api'

export const BALANCES: Record<Balance, number> = JSON.parse(process.env.WISE_BALANCES || '{}')
