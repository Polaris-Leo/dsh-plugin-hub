import { createHash, randomUUID } from 'node:crypto'
const two = (n) => String(n).padStart(2, '0')
const local = (d) =>
  d.getFullYear() +
  '-' +
  two(d.getMonth() + 1) +
  '-' +
  two(d.getDate()) +
  'T' +
  two(d.getHours()) +
  ':' +
  two(d.getMinutes())
function fields({ title, due }) {
  if (typeof title !== 'string' || !title.trim() || title.length > 160 || /[\p{Cc}]/u.test(title))
    throw Error('title')
  if (
    typeof due !== 'string' ||
    (due && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(due) || local(new Date(due)) !== due))
  )
    throw Error('due')
  return { title: title.trim(), due }
}
// Keep the 1.3 storage key. A title, deadline or completion can return to its old value.
function revision({ id, title, due, createdAt, completedAt, reopenKey = '' }) {
  const fields = JSON.stringify([id, title, due, createdAt, completedAt])
  return createHash('sha256').update(fields).update(reopenKey).digest('hex').slice(0, 16)
}
function snapshot(task) {
  const { reopenKey, ...visible } = task
  return { ...visible, revision: revision(task) }
}

const changes = {
  create: ['title', 'due'],
  edit: ['id', 'revision', 'title', 'due'],
  complete: ['id', 'revision'],
  reopen: ['id', 'revision'],
  delete: ['id', 'revision'],
}
function matches(row, keys) {
  return row && typeof row === 'object' && !Array.isArray(row) &&
    Object.keys(row).length === keys.length &&
    keys.every((key) => Object.hasOwn(row, key) && typeof row[key] === 'string')
}
// The 0.7 tool schema supports primitive parameters only. Validate the decoded rows here.
function batchRows(action, args) {
  if (!matches(args, ['items_json']) || args.items_json.length > 32768) throw Error('Invalid batch')
  const rows = JSON.parse(args.items_json)
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 20) throw Error('Batch size')
  const seen = new Set()
  for (const row of rows) {
    if (!matches(row, changes[action])) throw Error('Invalid item')
    const key = action === 'create' ? JSON.stringify([row.title.trim(), row.due]) : row.id
    if (seen.has(key)) throw Error('Duplicate item')
    seen.add(key)
  }
  return rows
}

function change(action, task, args, now, batch) {
  if (!task) throw Error('Missing task')
  // The original single complete tool takes just an id and is idempotent.
  if ((batch || action !== 'complete') && revision(task) !== args.revision) throw Error('Task changed')
  switch (action) {
    case 'edit': {
      const { title, due } = fields(args)
      if (task.title === title && task.due === due) return task
      return { ...task, title, due, reopenKey: randomUUID() }
    }
    case 'complete':
      if (task.completedAt) {
        if (batch) throw Error('Task already completed')
        return task
      }
      return { ...task, completedAt: now }
    case 'reopen':
      if (!task.completedAt) throw Error('Task already pending')
      return { ...task, completedAt: null, reopenKey: randomUUID() }
    case 'delete':
      return null
    default:
      throw Error('Unsupported method')
  }
}

export function activate(store) {
  let tasks = store.read() ?? []
  if (!Array.isArray(tasks)) throw Error('Invalid data')
  const ids = new Set()
  for (const t of tasks) {
    fields(t)
    if (!t.id || typeof t.id !== 'string' || ids.has(t.id)) throw Error('Invalid task')
    if (t.reopenKey !== undefined && typeof t.reopenKey !== 'string') throw Error('Invalid task')
    ids.add(t.id)
  }
  let last, timer
  function schedule(fromClock = false) {
    clearTimeout(timer)
    const now = Date.now()
    let count = 0,
      next = Infinity
    for (const task of tasks) {
      if (task.completedAt || !task.due) continue
      const due = new Date(task.due).getTime()
      if (due <= now) count++
      else next = Math.min(next, due)
    }
    if (last !== count) {
      last = count
      store.remind(count ? '有 ' + count + ' 项待办已到期。' : '')
      // Writes already notify subscribers. A deadline can pass without a write.
      if (fromClock) store.invalidate?.()
    }
    // Node clamps longer delays to 1 ms.
    if (Number.isFinite(next)) timer = setTimeout(() => schedule(true), Math.min(next - now, 2 ** 31 - 1))
  }
  schedule()
  // No awaits between validation, durable write and replacing the in-memory list.
  return (method, args = {}) => {
    const now = local(new Date())
    if (method === 'list') return { today: now.slice(0, 10), tasks: tasks.map(snapshot) }
    const batch = method.startsWith('batch-')
    const action = batch ? method.slice(6) : method
    if (!Object.hasOwn(changes, action)) throw Error('Unsupported method')
    const rows = batch ? batchRows(action, args) : [args]

    // Stage a change set against a single snapshot. No writes or reminders until every row passes.
    let next, results
    if (action === 'create') {
      if (tasks.length + rows.length > 1000) throw Error('Limit')
      const created = rows.map((row) => ({
        id: randomUUID(), ...fields(row), createdAt: now, completedAt: null,
      }))
      next = [...created, ...tasks]
      results = created.map(snapshot)
    } else {
      const current = new Map(tasks.map((task) => [task.id, task]))
      results = rows.map((row) => {
        const task = change(action, current.get(row.id), row, now, batch)
        if (!task) {
          current.delete(row.id)
          return { id: row.id, deleted: true }
        }
        current.set(row.id, task)
        return snapshot(task)
      })
      next = [...current.values()]
    }
    if (next.length !== tasks.length || next.some((task, i) => task !== tasks[i])) {
      store.write(next)
      tasks = next
      schedule()
    }
    return batch ? { count: results.length, results } : results[0]
  }
}
