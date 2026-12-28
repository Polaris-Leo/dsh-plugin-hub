import { randomUUID } from 'node:crypto'

// Keep only deleted rows, never roll back the whole board. No history in the profile.
export function undoBuffer() {
  const entries = []
  let timer
  function prune() {
    const now = Date.now()
    while (entries.length && entries[0].expires <= now) entries.shift()
  }
  function schedule() {
    clearTimeout(timer)
    prune()
    if (entries.length) {
      timer = setTimeout(schedule, Math.min(120000, Math.max(1, entries[0].expires - Date.now())))
      timer.unref?.()
    }
  }
  function record(key, tasks, ids) {
    prune()
    const removed = []
    tasks.forEach((task, index) => {
      if (ids.has(task.id)) removed.push({ task, index, previous: tasks[index - 1]?.id })
    })
    entries.push({ key, removed, token: randomUUID(), expires: Date.now() + 120000 })
    // Bound the short-lived history even for rapid tool calls.
    if (entries.length > 50) entries.shift()
    schedule()
  }
  function latest(key) {
    prune()
    return entries.findLast((e) => e.key === key)
  }
  function notice(key) {
    const e = latest(key)
    if (e) return { token: e.token, count: e.removed.length, expires: e.expires }
  }
  function restore(key, token, tasks, save) {
    const entry = latest(key)
    if (!entry || token !== entry.token || tasks.length + entry.removed.length > 1000)
      throw Error('Undo unavailable')
    const next = tasks.slice()
    for (const { task, index, previous } of entry.removed) {
      if (next.some((t) => t.id === task.id)) throw Error('Duplicate task')
      const anchor = next.findIndex((t) => t.id === previous)
      next.splice(anchor >= 0 ? anchor + 1 : Math.min(index, next.length), 0, {
        ...task,
        reopenKey: randomUUID(),
      })
    }
    save(next)
    entries.splice(entries.indexOf(entry), 1)
    schedule()
    return { count: entry.removed.length }
  }
  return { record, notice, restore }
}
