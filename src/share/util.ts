let latestNotificationTimestamp: string

function getLatestNotificationTimestamp() {
  return latestNotificationTimestamp
}

function setLatestNotificationTimestamp(timestamp: string) {
  latestNotificationTimestamp = timestamp
}

export { getLatestNotificationTimestamp, setLatestNotificationTimestamp }
