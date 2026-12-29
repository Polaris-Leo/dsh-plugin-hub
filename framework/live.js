import identity from './identity.json' with { type: 'json' }
// Browser side. A view can only subscribe to the revision that opened it.
export function dataKey(id, localRevision) {
  return 'data/' + id + '/' + localRevision
}

export function deliver(callbacks) {
  for (const listener of [...callbacks]) {
    try {
      Promise.resolve(listener()).catch(() => {})
    } catch {
      // A misbehaving module must not tear down other subscriptions.
    }
  }
}

export class Feed {
  listeners = new Map()

  on(key, listener) {
    let group = this.listeners.get(key)
    if (!group) this.listeners.set(key, (group = new Set()))
    group.add(listener)
    return () => {
      group.delete(listener)
      if (!group.size && this.listeners.get(key) === group) this.listeners.delete(key)
    }
  }

  dispatch(changes) {
    const keys = new Set()
    if (changes === null) {
      for (const key of this.listeners.keys()) keys.add(key)
    } else {
      for (const event of changes) {
        if (event.type === 'data') keys.add(dataKey(event.id, event.localRevision))
        if (event.type === 'library') keys.add('library')
        if (event.type === 'library' || event.type === 'reminders') keys.add('reminders')
      }
    }
    for (const key of keys) deliver(this.listeners.get(key) || [])
  }

  start(connection, setConnected) {
    let controller, retry
    let delay = 300
    const run = async (signal) => {
      let cursor
      try {
        while (!signal.aborted) {
          // Wait for a commit. No timer or data reads while the hub is idle.
          const response = await connection.rpc.call('/' + identity.id, 'watch', { cursor }, signal)
          if (signal.aborted) return
          if (!response.ok || !response.value?.cursor || cursor === response.value.cursor) {
            throw Error('Cannot subscribe')
          }
          cursor = response.value.cursor
          this.dispatch(response.value.changes)
          delay = 300
          setConnected(true)
        }
      } catch {
        if (signal.aborted) return
        setConnected(false)
        retry = setTimeout(reconnect, delay)
        delay = Math.min(delay * 2, 10000)
      }
    }
    function stop() {
      clearTimeout(retry)
      controller?.abort()
    }
    function reconnect() {
      stop()
      if (connection.generation && !connection.generation.getSnapshot()) {
        setConnected(false)
        return
      }
      controller = new AbortController()
      run(controller.signal)
    }
    const off = connection.generation?.subscribe(reconnect)
    reconnect()
    return () => {
      off?.()
      stop()
    }
  }
}

// One watch per client even with the launcher, workspace and several docked tabs.
export function createClientFeed(connection, select) {
  const feed = new Feed()
  const listeners = new Set()
  let stop, seq = 0
  let snapshot = { connected: true, row: undefined }
  function update(patch) {
    snapshot = { ...snapshot, ...patch }
    deliver(listeners)
  }
  if (select) feed.on('library', async () => {
    const id = ++seq
    try {
      const result = await connection.rpc.call('/' + identity.id, 'library', {})
      if (id === seq) update({ row: result.ok ? select(result.value) : undefined })
    } catch {
      if (id === seq) update({ row: undefined })
    }
  })
  return {
    feed,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) stop = feed.start(connection, connected => {
        if (connected !== snapshot.connected) update({ connected })
      })
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          seq++
          stop()
          snapshot = { connected: true, row: undefined }
        }
      }
    },
  }
}
