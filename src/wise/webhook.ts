import type { Request, Response } from 'express'
import Api from './api.js'
import { isVerified } from './verify.js'
import { sendLowBalanceNotification } from '../line/api.js'
import { BALANCES, LOW_BALANCE_THRESHOLD } from './env.js'
import { setLatestNotificationTimestamp } from '../share/util.js'

const isDev = process.env.NODE_ENV === 'development'

export async function wisePost(req: Request, res: Response) {
  const originalBody = req.body
  const signatureHeader: string = req.header('x-signature-sha256') || ''

  // Bad payload / bad signature -> 400 (client error, do not retry).
  let jsonBody: { event_type?: string }
  try {
    jsonBody = JSON.parse(originalBody)
  } catch (error) {
    console.error('Invalid JSON body', error)
    return res.status(400).send('Invalid JSON body')
  }
  if (!isVerified(originalBody, signatureHeader) && !isDev) {
    console.error('Invalid signature')
    return res.status(400).send('Invalid signature')
  }

  // Processing / network error -> 500 so Wise re-delivers; idempotence keys
  // (see api.ts) make the retry safe.
  try {
    console.log('body', JSON.stringify(jsonBody, null, 2))
    if (jsonBody.event_type === 'balances#update') {
      await handleBalanceUpdate(jsonBody as BalanceUpdateEvent)
    }
    res.send('success')
  } catch (error) {
    console.error(error)
    // @ts-ignore
    res.status(500).send(error.message)
  }
}

interface BalanceUpdateEvent {
  eventType: 'balances#update'
  data: {
    balance_id: number
    amount: number
    post_transaction_balance_amount: number
    transaction_type: 'credit' | 'debit'
    currency: 'USD'
    channel_name: 'TRANSFER' | 'BALANCE' | 'CARD'
    occurred_at: string
  }
}

async function handleBalanceUpdate(event: BalanceUpdateEvent) {
  const eventData = event.data
  // Only handle USD
  if (eventData.balance_id !== BALANCES.usd) {
    console.log('Not USD balance, ignore')
    return
  }

  if (eventData.transaction_type === 'credit') {
    // received money
    const isSalary =
      eventData.amount > (Number(process.env.WISE_SALARY_THRESHOLD) || 99999999999) &&
      eventData.channel_name === 'TRANSFER'
    if (isSalary) {
      console.log('is Salary')
      // Seed idempotence with the event timestamp so a retried delivery dedupes
      // server-side instead of double-allocating budgets.
      const responses = await Api.automateBudgets(eventData.occurred_at)
      console.log('automate budgets', responses)
    }
  }

  if (eventData.transaction_type === 'debit') {
    if (eventData.post_transaction_balance_amount < LOW_BALANCE_THRESHOLD) {
      console.log('Balance low, notify')

      const savingBalance = await Api.getBalance('living_expense')
      await sendLowBalanceNotification({
        amount: {
          spent: eventData.amount,
          balance: eventData.post_transaction_balance_amount,
          savingBalance: savingBalance.amount.value,
        },
        timestamp: eventData.occurred_at,
      })
      setLatestNotificationTimestamp(eventData.occurred_at)
    }
  }
}
