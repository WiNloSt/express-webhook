import crypto from 'crypto'
import { Buffer } from 'buffer'

const channelSecret = process.env.LINE_CHANNEL_SECRET || ''

/**
 *
 * @param {string} rawBody
 * @param {string} signatureHeader
 * @returns
 */
export function isVerified(rawBody, signatureHeader) {
  if (!signatureHeader) {
    return false
  }

  const hmac = crypto.createHmac('sha256', channelSecret).update(rawBody, 'utf8').digest('base64')

  console.log({ hmac, signatureHeader })

  return crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(signatureHeader))
}
