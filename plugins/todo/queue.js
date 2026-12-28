import { createHash, randomUUID } from 'node:crypto'

export const pending = (t) => !t.completedAt && !t.work

// Bind a destination to the ordered contents AND scope seen by the caller.
// Do not expose owner IDs or require a model to repeat the entire list.
export function queueRevision(key, rows) {
  return createHash('sha256')
    .update(JSON.stringify([key, rows.map((t) => [t.id, t.revision])]))
    .digest('hex')
    .slice(0, 24)
}

export function moveBlock(queue, refs, position) {
  const selected = new Map(refs.map((r) => [r.id, r.revision]))
  const ordered = [],
    rest = []
  for (const row of queue) {
    if (!selected.has(row.id)) rest.push(row.id)
    else {
      if (selected.get(row.id) !== row.revision) throw Error('Task changed')
      ordered.push(row.id)
    }
  }
  if (!ordered.length || ordered.length !== refs.length) throw Error('Invalid selection')
  if (!Number.isInteger(position) || position < 1 || position > rest.length + 1)
    throw Error('Invalid position')
  rest.splice(position - 1, 0, ...ordered)
  return { ids: ordered, order: rest }
}

// Replace just the pending slots in the requested scope. Never restore old task bodies.
export function permute(tasks, before, order) {
  const slots = new Set(before.map((t) => t.id))
  const byId = new Map(tasks.filter((t) => slots.has(t.id)).map((t) => [t.id, t]))
  if (order.length !== slots.size || new Set(order).size !== slots.size || order.some((id) => !byId.has(id)))
    throw Error('Invalid queue')
  let i = 0
  return tasks.map((t) => {
    if (!slots.has(t.id)) return t
    const replacement = byId.get(order[i++])
    return replacement === t ? t : { ...replacement, reopenKey: randomUUID() }
  })
}

export function sortHistory() {
  const entries = new Map()
  function prune() {
    for (const [k, e] of entries) if (e.expires <= Date.now()) entries.delete(k)
  }
  return {
    record(key, before, after, ids) {
      prune()
      entries.delete(key)
      entries.set(key, {
        order: before.map((t) => t.id),
        ids,
        after,
        token: randomUUID(),
        expires: Date.now() + 120000,
      })
      if (entries.size > 32) entries.delete(entries.keys().next().value)
    },
    get(key, current) {
      prune()
      const entry = entries.get(key)
      return entry?.after === current ? entry : undefined
    },
    clear(key) {
      entries.delete(key)
    },
  }
}
