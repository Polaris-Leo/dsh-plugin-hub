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
// Compare the displayed task with the current one without changing the on-disk format.
function revision({ id, title, due, createdAt, completedAt }) {
  const fields = JSON.stringify([id, title, due, createdAt, completedAt])
  return createHash('sha256').update(fields).digest('hex').slice(0, 16)
}
const snapshot = (task) => ({ ...task, revision: revision(task) })

export function activate(store) {
  let tasks = store.read() ?? []
  if (!Array.isArray(tasks)) throw Error('Invalid data')
  const ids = new Set()
  for (const t of tasks) {
    fields(t)
    if (!t.id || typeof t.id !== 'string' || ids.has(t.id)) throw Error('Invalid task')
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
    const index = tasks.findIndex((t) => t.id === args.id)
    if (method !== 'create' && index < 0) throw Error('Missing task')
    if ((method === 'edit' || method === 'delete') && revision(tasks[index]) !== args.revision)
      throw Error('Task changed')
    const next = tasks.slice()
    let task = { ...tasks[index] }
    switch (method) {
      case 'create':
        if (tasks.length >= 1000) throw Error('Limit')
        task = { id: randomUUID(), ...fields(args), createdAt: now, completedAt: null }
        next.unshift(task)
        break
      case 'edit':
        task = { ...task, ...fields(args) }
        if (task.title === tasks[index].title && task.due === tasks[index].due) return snapshot(task)
        next[index] = task
        break
      case 'complete':
        next[index] = task = { ...task, completedAt: task.completedAt || now }
        break
      case 'reopen':
        next[index] = task = { ...task, completedAt: null }
        break
      case 'delete':
        next.splice(index, 1)
        break
      default:
        throw Error('Unsupported method')
    }
    store.write(next)
    tasks = next
    schedule()
    return method === 'delete' ? { id: task.id, deleted: true } : snapshot(task)
  }
}
