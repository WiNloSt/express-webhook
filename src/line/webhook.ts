import type { Request, Response } from 'express'
import { isVerified } from './verify'
import Api from '../wise/api'
import { reply } from './api'
import { BALANCES } from '../wise/env'
import { getLatestNotificationTimestamp } from '../share/util'
import { MESSAGE_VALIDITY_DURATION_MIN } from './env'

interface LineEvent {
  destination: string
  events: (MessageEvent | PostbackEvent)[]
}

interface MessageEvent {
  type: 'message'
  message: any
  replyToken: string
}

interface PostbackEvent {
  type: 'postback'
  postback: {
    data: string
  }
  replyToken: string
}

export async function linePost(req: Request, res: Response) {
  const originalBody = req.body
  const jsonBody = JSON.parse(originalBody) as LineEvent
  console.log({ body: JSON.stringify(jsonBody, null, 2) })
  if (isVerified(originalBody, req.header('x-line-signature') as string)) {
    await handleLineWebhook(jsonBody)
  }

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
async function handleLineWebhook(webhookEvent: LineEvent) {
  const event = webhookEvent.events[0]
  if (!event) {
    console.log('No event found')
    return
  }

  if (event.type === 'postback') {
    const postbackData = Object.fromEntries(
      new URLSearchParams(event.postback.data).entries()
    ) as unknown as PostBackData
    console.log('postback data', postbackData)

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
      console.log('Adding money to the USD balance')

      const response = await Api.takeBalanceFromJar(
        'living_expense',
        Number(postbackData.amount),
        postbackData.action_id
      )

      addBalanceMovementSuccessActionId(postbackData.action_id)

      const newUsdBalance = response.balancesAfter.find(
        (balance) => balance.id === BALANCES.usd
      )!.value
      reply(
        `Added ${formatCurrency(
          Number(postbackData.amount)
        )} to USD balance. New balance: ${formatCurrency(newUsdBalance)}`,
        event.replyToken
      )
    }
  }
}

function formatCurrency(amount: number) {
  return Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}
