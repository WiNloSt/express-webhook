import express from 'express'
import compression from 'compression'
import bodyParser from 'body-parser'
import morgan from 'morgan'
import { wisePost } from './wise/webhook.js'
import { linePost } from './line/webhook'
import { guardRoute } from './share/log'

export function createApp({ accessLog = true } = {}) {
  const app = express()
  app.use(compression())
  if (accessLog) {
    app.use(morgan('combined'))
  }

  const wiseWebhookRouter = express.Router()
  wiseWebhookRouter.use(bodyParser.text({ type: '*/*' }))
  wiseWebhookRouter.post('/', guardRoute('wise-webhook', wisePost))
  app.use('/wise-webhook', wiseWebhookRouter)

  const lineWebhookRouter = express.Router()
  lineWebhookRouter.use(bodyParser.text({ type: 'application/json' }))
  lineWebhookRouter.post('/', guardRoute('line-webhook', linePost))
  app.use('/line-jiah-webhook', lineWebhookRouter)

  return app
}
