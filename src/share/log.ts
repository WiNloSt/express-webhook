import type { Request, Response } from 'express'

// Request and response bodies carry amounts, balance ids, profile ids and
// names, so by default only one metadata line per webhook is logged.
// LOG_BODIES=1 brings the full bodies back for debugging.
export function logBodies(): boolean {
  return process.env.LOG_BODIES === '1'
}

export function logBody(label: string, value: unknown) {
  if (logBodies()) {
    console.log(label, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  }
}

// Values that come from unverified input are clamped to a short safe shape.
export function safeToken(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_#.:-]{1,80}$/.test(value) ? value : '-'
}

// An error message can embed a request URL (profile and balance ids) or a
// slice of the payload, so only its name and code are logged by default.
export function describeError(error: unknown): string {
  if (logBodies()) {
    return error instanceof Error ? error.stack || error.message : String(error)
  }
  const name = error instanceof Error ? error.name : typeof error
  const code = (error as { code?: unknown })?.code
  return code === undefined ? safeToken(name) : `${safeToken(name)}/${safeToken(code)}`
}

export interface WebhookLog {
  eventType: string
  deliveryId: string
  signature: 'ok' | 'failed' | '-'
  actions: string[]
}

// Writes one line when the response has been sent, with the status and the
// time actually taken.
export function startWebhookLog(source: string, req: Request, res: Response): WebhookLog {
  const startedAt = performance.now()
  const time = new Date().toISOString()
  const log: WebhookLog = {
    eventType: '-',
    deliveryId: safeToken(req.header('x-delivery-id')),
    signature: '-',
    actions: [],
  }
  res.on('finish', () => {
    const durationMs = Math.round(performance.now() - startedAt)
    const action = log.actions.length ? log.actions.join('; ') : 'none'
    console.log(
      `${source} time=${time} event_type=${log.eventType} delivery_id=${log.deliveryId} ` +
        `signature=${log.signature} status=${res.statusCode} duration_ms=${durationMs} ` +
        `action="${action.replace(/["\n\r]/g, ' ')}"`,
    )
  })
  res.locals.webhookLog = log
  return log
}

type Handler = (req: Request, res: Response) => unknown

// An async route handler that rejects would otherwise leave the request
// unanswered and raise an unhandled rejection, which ends the process. Turn
// it into a 500 with a generic body, logged on the request's metadata line.
export function guardRoute(source: string, handler: Handler) {
  return (req: Request, res: Response) => {
    Promise.resolve()
      .then(() => handler(req, res))
      .catch((error) => {
        const log: WebhookLog = res.locals.webhookLog ?? startWebhookLog(source, req, res)
        log.actions.push(`failed: ${describeError(error)}`)
        if (!res.headersSent) {
          res.status(500).send('Internal error')
        }
      })
  }
}
