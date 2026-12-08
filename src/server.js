import './setupDevEnv.js'
import { createApp } from './app.js'

const app = createApp()

console.log('Server started at http://localhost:3001')
app.listen(3001)
