import type { Request, Response } from 'express'
import Api from './api.js'
import { isVerified } from './verify.js'
import { sendLowBalanceNotification } from '../line/api.js'
import { BALANCES, LOW_BALANCE_THRESHOLD } from './env.js'
import { setLatestNotificationTimestamp } from '../share/util.js'
import { describeError, logBody, safeToken, startWebhookLog } from '../share/log.js'

export async function wisePost(req: Request, res: Response) {
  const isDev = process.env.NODE_ENV === 'development'
  const log = startWebhookLog('wise-webhook', req, res)
  const originalBody = req.body
  const signatureHeader: string = req.header('x-signature-sha256') || ''
  logBody('body', originalBody)

  // Bad payload / bad signature -> 400 (client error, do not retry).
  let jsonBody: { event_type?: string }
  try {
    jsonBody = JSON.parse(originalBody)
  } catch (error) {
    log.actions.push(`rejected: invalid JSON (${describeError(error)})`)
    return res.status(400).send('Invalid JSON body')
  }
  log.eventType = safeToken(jsonBody?.event_type)
  log.signature = isVerified(originalBody, signatureHeader) ? 'ok' : 'failed'
  if (log.signature === 'failed' && !isDev) {
    log.actions.push('rejected: invalid signature')
    return res.status(400).send('Invalid signature')
  }

  // Processing / network error -> 500 so Wise re-delivers; idempotence keys
  // (see api.ts) make the retry safe.
  try {
    if (jsonBody.event_type === 'balances#update') {
      await handleBalanceUpdate(jsonBody as BalanceUpdateEvent, log.actions)
    } else {
      log.actions.push('ignored: not a balance update')
    }
    res.send('success')
  } catch (error) {
    // The error message can embed the Wise API URL with profile and balance
    // ids, so the caller gets a generic body; the log keeps name/code only.
    log.actions.push(`failed: ${describeError(error)}`)
    res.status(500).send('Internal error')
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

async function handleBalanceUpdate(event: BalanceUpdateEvent, actions: string[]) {
  const eventData = event.data
  // Only handle USD
  if (eventData.balance_id !== BALANCES.usd) {
    actions.push('ignored: not USD balance')
    return
  }

  if (eventData.transaction_type === 'credit') {
    // received money
    const isSalary =
      eventData.amount > (Number(process.env.WISE_SALARY_THRESHOLD) || 99999999999) &&
      eventData.channel_name === 'TRANSFER'
    if (isSalary) {
      // Seed idempotence with the event timestamp so a retried delivery dedupes
      // server-side instead of double-allocating budgets.
      const responses = await Api.automateBudgets(eventData.occurred_at)
      logBody('automate budgets', responses)
      const statuses = responses.map((response) => response._response.status).join(',')
      actions.push(`salary split: ${responses.length} jar movements, statuses ${statuses}`)
    } else {
      actions.push('none: credit below salary rule')
    }
  }

  if (eventData.transaction_type === 'debit') {
    if (eventData.post_transaction_balance_amount < LOW_BALANCE_THRESHOLD) {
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
      actions.push('low-balance LINE push sent')
    } else {
      actions.push('none: balance above alert threshold')
    }
  }
}
