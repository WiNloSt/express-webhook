const { LINE_USER_ID, LINE_CHANNEL_ACCESS_TOKEN } = process.env

console.log({ LINE_USER_ID, LINE_CHANNEL_ACCESS_TOKEN })

export function sendNotification(message: string) {
  return fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    body: JSON.stringify({
      to: LINE_USER_ID,
      messages: [createFlexMessage()],
    }),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
    },
  })
    .then((res) => Promise.all([res.status, res.json()]))
    .then(([status, response]) => {
      console.log(status, response)
      if (status >= 400) {
        throw new Error('Failed to send notification')
      }
    })
}

function createFlexMessage() {
  return {
    type: 'flex',
    altText: 'balance low',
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
            text: 'Fri 10 Oct 25 16:24',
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
        paddingTop: '19px',
        paddingAll: '12px',
        paddingBottom: '16px',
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
                text: '-$50.00',
                align: 'end',
                color: '#e74c3c',
              },
            ],
            flex: 1,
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
                text: '$1234.00',
                align: 'end',
              },
            ],
          },
        ],
        spacing: 'md',
        paddingAll: '12px',
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'button',
            style: 'primary',
            action: {
              type: 'postback',
              label: 'Add $50 to balance',
              data: 'hello',
            },
          },
        ],
      },
      styles: {
        footer: {
          separator: false,
        },
      },
    },
  }
}
