import type { Request, Response } from 'express'
import { isVerified } from './verify'
import { sendNotification } from './api'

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

export function linePost(req: Request, res: Response) {
  const originalBody = req.body
  const jsonBody = JSON.parse(originalBody) as LineEvent
  console.log({ body: JSON.stringify(jsonBody, null, 2) })
  if (isVerified(originalBody, req.header('x-line-signature') as string)) {
    handleLineWebhook(jsonBody)
  }

  res.send('success')
}

export function debugLineGet(req: Request, res: Response) {
  if (process.env.NODE_ENV === 'development') {
    sendNotification('Debug message')
  }
}

function handleLineWebhook(webhookEvent: LineEvent) {
  const event = webhookEvent.events[0]
  if (!event) {
    console.log('No event found')
    return
  }

  if (event.type === 'postback') {
    const data = Object.fromEntries(new URLSearchParams(event.postback.data).entries())
    console.log({ data })
  }
}
