import type { Request, Response } from 'express'
import { isVerified } from './verify'
import Api from '../wise/api'
import { reply } from './api'
import { BALANCES } from '../wise/env'
import { getLatestNotificationTimestamp } from '../share/util'
import { MESSAGE_VALIDITY_DURATION_MIN } from './env'
import { describeError, logBody, safeToken, startWebhookLog } from '../share/log'

interface LineEvent {
  destination: string
  events: (MessageEvent | PostbackEvent)[]
}

interface MessageEvent {
  type: 'message'
  message: any
  replyToken: string
  webhookEventId?: string
}

interface PostbackEvent {
  type: 'postback'
  postback: {
    data: string
  }
  replyToken: string
  webhookEventId?: string
}

export async function linePost(req: Request, res: Response) {
  const log = startWebhookLog('line-webhook', req, res)
  const originalBody = req.body
  logBody('body', originalBody)
  let jsonBody: LineEvent
  try {
    jsonBody = JSON.parse(originalBody)
  } catch (error) {
    log.actions.push(`rejected: invalid JSON (${describeError(error)})`)
    return res.status(400).send('Invalid JSON body')
  }
  const firstEvent = jsonBody?.events?.[0]
  log.eventType = safeToken(firstEvent?.type)
  log.deliveryId = safeToken(firstEvent?.webhookEventId)
  if (!isVerified(originalBody, req.header('x-line-signature') as string)) {
    log.signature = 'failed'
    log.actions.push('rejected: invalid signature')
    return res.status(400).send('Invalid signature')
  }

  log.signature = 'ok'
  await handleLineWebhook(jsonBody, log.actions)
  res.send('success')
}

const balanceMovementSuccessActionIds = new Set<string>()

function addBalanceMovementSuccessActionId(actionId: string) {
  balanceMovementSuccessActionIds.add(actionId)
  setTimeout(() => {
    balanceMovementSuccessActionIds.delete(actionId)
  }, 5 * MINUTE)
}

interface PostBackData {
  action: 'add_balance' | 'unknown'
  amount: string
  /** asdf */
  action_id: string
  /** ISO string */
  timestamp: string
}

const MINUTE = 60 * 1000
async function handleLineWebhook(webhookEvent: LineEvent, actions: string[]) {
  const event = webhookEvent.events[0]
  if (!event) {
    actions.push('ignored: no event')
    return
  }

  if (event.type === 'postback') {
    const postbackData = Object.fromEntries(
      new URLSearchParams(event.postback.data).entries()
    ) as unknown as PostBackData

    if (
      postbackData.action === 'add_balance' &&
      // Only allow the latest notification to be processed
      postbackData.timestamp === getLatestNotificationTimestamp() &&
      // message validity
      Date.now() - new Date(postbackData.timestamp).getTime() <=
        MESSAGE_VALIDITY_DURATION_MIN * MINUTE &&
      // hasn't been processed before
      !balanceMovementSuccessActionIds.has(postbackData.action_id)
    ) {
      const response = await Api.takeBalanceFromJar(
        'living_expense',
        Number(postbackData.amount),
        postbackData.action_id
      )

      addBalanceMovementSuccessActionId(postbackData.action_id)

      const newUsdBalance = response.balancesAfter.find(
        (balance) => balance.id === BALANCES.usd
      )!.value
      actions.push(`jar top-up (Wise status ${response._response.status})`)
      // The top-up has happened, so a failed reply is logged, not thrown: a
      // floating rejection here would end the process.
      await reply(
        `Added ${formatCurrency(
          Number(postbackData.amount)
        )} to USD balance. New balance: ${formatCurrency(newUsdBalance)}`,
        event.replyToken
      ).then(
        () => actions.push('LINE reply sent'),
        (error) => actions.push(`LINE reply failed: ${describeError(error)}`)
      )
    } else {
      actions.push('ignored: postback not the latest, expired or repeated')
    }
  } else {
    actions.push('ignored: not a postback')
  }
}

function formatCurrency(amount: number) {
  return Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}
