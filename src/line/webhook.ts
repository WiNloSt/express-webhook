import type { Request, Response } from 'express'
import { isVerified } from './verify'
import { sendNotification } from './api'

export function linePost(req: Request, res: Response) {
  const originalBody = req.body
  const jsonBody = JSON.parse(originalBody)
  console.log({ body: JSON.stringify(jsonBody, null, 2) })
  if (isVerified(originalBody, req.header('x-line-signature') as string)) {
    console.log('Verified')
  }
  res.send('success')
}

export function debugLineGet(req: Request, res: Response) {
  sendNotification('Debug message')
}
