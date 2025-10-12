import './setupDevEnv.js'
import express from 'express'
import compression from 'compression'
import bodyParser from 'body-parser'
import morgan from 'morgan'
import { wisePost } from './wise/webhook.js'
import { debugLineGet, linePost } from './line/webhook'

const app = express()
app.use(compression())
app.use(morgan('combined'))

const wiseWebhookRouter = express.Router()
wiseWebhookRouter.use(bodyParser.text({ type: '*/*' }))
wiseWebhookRouter.post('/', wisePost)
app.use('/wise-webhook', wiseWebhookRouter)

const lineWebhookRouter = express.Router()
lineWebhookRouter.use(bodyParser.text({ type: 'application/json' }))
lineWebhookRouter.post('/', linePost)
lineWebhookRouter.get('/', debugLineGet)
app.use('/line-jiah-webhook', lineWebhookRouter)

console.log('Server started at http://localhost:3001')
app.listen(3001)
