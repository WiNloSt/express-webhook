import type { Request, Response } from 'express'
import { isVerified } from './verify'

export function linePost(req: Request, res: Response) {
  const originalBody = req.body
  const jsonBody = JSON.parse(originalBody)
  console.log({ jsonBody })
  if (isVerified(originalBody, req.header('x-line-signature') as string)) {
    console.log('Verified')
  }
  res.send('success')
}
