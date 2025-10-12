import Api from './api.js'
import { isVerified } from './verify.js'

const isDev = process.env.NODE_ENV === 'development'

/**
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns
 */
export function wisePost(req, res) {
  const originalBody = req.body
  const signatureHeader = /** @type {string}*/ (req.headers['x-signature-sha256'])
  try {
    const jsonBody = JSON.parse(originalBody)
    if (isVerified(originalBody, signatureHeader) || isDev) {
      console.log('body', JSON.stringify(jsonBody, null, 2))
      const isSalary = jsonBody?.data?.amount > (process.env.WISE_SALARY_THRESHOLD || 0)
      if (isSalary) {
        console.log('is Salary')
        Api.automateBudgets()
          .then((responses) => {
            console.log('automate budgets', responses)
          })
          .catch((error) => console.error(error))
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
