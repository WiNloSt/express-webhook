import type { Request, Response } from 'express'
import Api from './api.js'
import { isVerified } from './verify.js'

const isDev = process.env.NODE_ENV === 'development'

export function wisePost(req: Request, res: Response) {
  const originalBody = req.body
  const signatureHeader: string = req.header('x-signature-sha256') || ''
  try {
    const jsonBody = JSON.parse(originalBody)
    if (isVerified(originalBody, signatureHeader) || isDev) {
      console.log('body', JSON.stringify(jsonBody, null, 2))
      if (jsonBody.type === 'balances#update') {
        handleBalanceUpdate(jsonBody)
      }
    } else {
      console.error('Invalid signature')
      return res.status(400).send('Invalid signature')
    }
    res.send('success')
  } catch (error) {
    console.error(error)
    // @ts-ignore
    res.status(400).send(error.message)
  }
}

interface BalanceUpdateEvent {
  eventType: 'balances#update'
  data: {
    amount: number
    post_transaction_balance_amount: number
    transaction_type: 'credit' | 'debit'
    currency: 'USD'
  }
}
function handleBalanceUpdate(event: BalanceUpdateEvent) {
  if (event.data.transaction_type === 'credit') {
    // received money
    const isSalary = event.data.amount > (Number(process.env.WISE_SALARY_THRESHOLD) || 99999999999)
    if (isSalary) {
      console.log('is Salary')
      Api.automateBudgets()
        .then((responses) => {
          console.log('automate budgets', responses)
        })
        .catch((error) => console.error(error))
    }
  }

  if (event.data.transaction_type === 'debit') {
    // spent money
  }
}
