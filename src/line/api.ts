import crypto from 'crypto'
import { AMOUNT_TO_TAKE_FROM_SAVINGS } from '../wise/env'
import { MESSAGE_VALIDITY_DURATION_MIN } from './env'
import { logBody } from '../share/log'
const { LINE_USER_ID, LINE_CHANNEL_ACCESS_TOKEN } = process.env

interface Notification {
  timestamp: string
  amount: {
    balance: number
    spent: number
    savingBalance: number
  }
}

export async function reply(message: string, replyToken: string) {
  return fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    body: JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text: message }],
    }),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
    },
  })
    .then((res) => Promise.all([res.status, res.json()]))
    .then(([status, response]) => {
      console.log(`LINE reply status=${status}`)
      logBody('LINE reply response', response)
      if (status >= 400) {
        throw new Error('Failed to send notification')
      }
    })
}

export async function sendLowBalanceNotification(notification: Notification) {
  return fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    body: JSON.stringify({
      to: LINE_USER_ID,
      messages: [createFlexMessage(notification)],
    }),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
    },
  })
    .then((res) => Promise.all([res.status, res.json()]))
    .then(([status, response]) => {
      console.log(`LINE push status=${status}`)
      logBody('LINE push response', response)
      if (status >= 400) {
        throw new Error('Failed to send notification')
      }
    })
}

function createFlexMessage(notification: Notification) {
  return {
    type: 'flex',
    altText: `Balance low: ${formatCurrency(notification.amount.balance)}`,
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'text',
            text: 'Balance is running low',
            align: 'start',
            size: 'md',
            gravity: 'center',
          },
          {
            type: 'text',
            text: formatDate(notification.timestamp),
            align: 'start',
            size: 'xs',
            gravity: 'center',
            margin: 'xs',
          },
          {
            type: 'separator',
            margin: 'lg',
          },
        ],
        paddingAll: '12px',
        paddingTop: '19px',
        paddingBottom: 'none',
      },
      body: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              {
                type: 'text',
                text: 'Amount',
                color: '#8C8C8C',
                wrap: true,
              },
              {
                type: 'text',
                text: formatCurrency(notification.amount.spent),
                align: 'end',
                color: '#e74c3c',
              },
            ],
          },
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              {
                type: 'text',
                text: 'Balance',
                color: '#8C8C8C',
              },
              {
                type: 'text',
                text: formatCurrency(notification.amount.balance),
                align: 'end',
              },
            ],
          },
          {
            type: 'separator',
            margin: 'lg',
          },
          {
            type: 'box',
            layout: 'horizontal',
            contents: [
              {
                type: 'text',
                text: 'Saving balance',
                color: '#8C8C8C',
              },
              {
                type: 'text',
                text: formatCurrency(notification.amount.savingBalance),
                align: 'end',
              },
            ],
            margin: 'lg',
          },
        ],
        paddingAll: '12px',
        spacing: 'md',
        margin: 'none',
      },
      ...(AMOUNT_TO_TAKE_FROM_SAVINGS <= notification.amount.savingBalance
        ? {
            footer: {
              type: 'box',
              layout: 'vertical',
              contents: [
                {
                  type: 'text',
                  color: '#8C8C8C',
                  size: 'xs',
                  text: `valid for ${MESSAGE_VALIDITY_DURATION_MIN} min`,
                  align: 'end',
                },
                {
                  type: 'button',
                  style: 'primary',
                  action: {
                    type: 'postback',
                    label: `Add $${AMOUNT_TO_TAKE_FROM_SAVINGS} from saving`,
                    data: `action=add_balance&amount=${AMOUNT_TO_TAKE_FROM_SAVINGS}&action_id=${crypto.randomUUID()}&timestamp=${
                      notification.timestamp
                    }`,
                  },
                  margin: 'xs',
                },
              ],
            },
          }
        : {}),
      styles: {
        body: {
          separator: false,
        },
        footer: {
          separator: false,
        },
      },
    },
  }
}

// Helper function to format ISO datetime string as "Tue 31 Oct 25 16:24" using native Intl API
function formatDate(isoDatetime: string): string {
  return Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoDatetime))
}

function formatCurrency(amount: number) {
  return Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}
