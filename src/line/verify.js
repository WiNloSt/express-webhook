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
  if (typeof signatureHeader !== 'string' || !signatureHeader) {
    return false
  }

  const expected = Buffer.from(
    crypto.createHmac('sha256', channelSecret).update(rawBody, 'utf8').digest('base64'),
  )
  const received = Buffer.from(signatureHeader)

  // timingSafeEqual throws on buffers of different lengths; a signature of
  // the wrong length (short, long or not base64) is simply not a match.
  if (received.length !== expected.length) {
    return false
  }

  return crypto.timingSafeEqual(expected, received)
}
