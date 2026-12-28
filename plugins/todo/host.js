import { createHash, randomUUID } from 'node:crypto'
import { pending, queueRevision, moveBlock, permute, sortHistory } from './queue.js'
import { undoBuffer } from './undo.js'
import { destination, inspect, within } from './scope.js'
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
  const { reopenKey, owner, claimedBy, ...visible } = task
  return { ...visible, revision: revision(task) }
}

const changes = {
  create: ['title', 'due'],
  edit: ['id', 'revision', 'title', 'due'],
  complete: ['id', 'revision'],
  reopen: ['id', 'revision'],
  delete: ['id', 'revision'],
  move: ['id', 'revision'],
}
function matches(row, keys) {
  return (
    row &&
    typeof row === 'object' &&
    !Array.isArray(row) &&
    Object.keys(row).length === keys.length &&
    keys.every((key) => Object.hasOwn(row, key) && typeof row[key] === 'string')
  )
}
// The 0.7 tool schema supports primitive parameters only. Validate the decoded rows here.
function batchRows(action, args, keys = changes[action]) {
  if (!matches(args, ['items_json']) || args.items_json.length > 32768) throw Error('Invalid batch')
  const rows = JSON.parse(args.items_json)
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 20) throw Error('Batch size')
  const seen = new Set()
  for (const row of rows) {
    if (!matches(row, keys)) throw Error('Invalid item')
    const key = action === 'create' ? JSON.stringify([row.title.trim(), row.due]) : row.id
    if (seen.has(key)) throw Error('Duplicate item')
    seen.add(key)
  }
  return rows
}

// The framework only exposes flat parameters. Keep legacy single-row batches valid.
function toolSelection(selection) {
  if (matches(selection, ['move_id', 'move_revision']))
    return [{ id: selection.move_id, revision: selection.move_revision }]
  if (Object.keys(selection).some((k) => !['move_id', 'move_revision', 'items_json'].includes(k)))
    throw Error('Invalid selection')
  if (matches(selection, ['items_json'])) return batchRows('reorder', selection, ['id', 'revision'])
}

function unchanged(size, count, position) {
  if (count === 1)
    return {
      moved: false,
      reason: 'already_in_place',
      hint: `顺序未改变。该项已在第 ${position} 位。若与目标不符，请重新核对待完成队列和移动后的序号。`,
    }
  const all = count === size
  const why = all ? '选中了整个队列，组内保持原序。' : `选中的 ${count} 项已从第 ${position} 位起连续排列。`
  return {
    moved: false,
    reason: all ? 'all_selected' : 'block_in_place',
    hint: '顺序未改变。' + why +
      '请同范围重读清单。移动一项只传该项的 move_id 和 move_revision，不选参考项，不传目标排列。不要自动重试。',
  }
}

function clearWork({ work, result, claimedBy, ...task }) {
  return { ...task, completedAt: null, reopenKey: randomUUID() }
}

function change(action, task, args, now, batch, context) {
  if (!task) throw Error('Missing task')
  // An older ID-only caller is safe only before the first edit/move/reopen.
  const legacy =
    action === 'complete' &&
    !batch &&
    context.source !== 'ui' &&
    args.revision === undefined &&
    (!context.source || !task.reopenKey || task.completedAt)
  if (!legacy && revision(task) !== args.revision) throw Error('Task changed')
  switch (action) {
    case 'move': {
      if (task.work === 'active') throw Error('Task in progress')
      const owner = destination(args.target, context)
      const next = { ...task, reopenKey: randomUUID() }
      if (owner) next.owner = owner
      else delete next.owner
      return next
    }
    case 'submit': {
      if (task.work !== 'active' || !context.sessionId || task.claimedBy !== context.sessionId)
        throw Error('Not claimed by this conversation')
      if (typeof args.result !== 'string' || !args.result.trim() || args.result.length > 1000)
        throw Error('Invalid result')
      const { claimedBy, ...rest } = task
      return { ...rest, work: 'review', result: args.result.trim(), reopenKey: randomUUID() }
    }
    case 'accept':
      if (context.source !== 'ui' || task.work !== 'review') throw Error('Requires user review')
      return { ...task, completedAt: now, work: 'accepted', reopenKey: randomUUID() }
    case 'reset':
      if (context.source !== 'ui' || !['active', 'review'].includes(task.work)) throw Error('Invalid reset')
      return clearWork(task)
    case 'edit': {
      if (task.work === 'active' || task.work === 'review') throw Error('Reset before editing')
      const { title, due } = fields(args)
      if (task.title === title && task.due === due) return task
      return { ...task, title, due, reopenKey: randomUUID() }
    }
    case 'complete':
      if (task.work === 'active' || task.work === 'review') throw Error('Requires user review')
      if (task.completedAt) {
        if (batch) throw Error('Task already completed')
        return task
      }
      return { ...task, completedAt: now }
    case 'reopen':
      if (!task.completedAt) throw Error('Task already pending')
      return clearWork(task)
    case 'delete':
      if (task.work === 'active') throw Error('Reset before deleting')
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
    if (
      t.owner !== undefined &&
      (!t.owner ||
        typeof t.owner.workspaceId !== 'string' ||
        (t.owner.sessionId !== undefined && (typeof t.owner.sessionId !== 'string' || !t.owner.sessionId)) ||
        (!t.owner.sessionId && !t.owner.workspaceId))
    )
      throw Error('Invalid owner')
    if (
      t.work !== undefined &&
      (!['active', 'review', 'accepted'].includes(t.work) ||
        (t.work === 'accepted') !== !!t.completedAt ||
        (t.work === 'active'
          ? !t.claimedBy || typeof t.claimedBy !== 'string'
          : typeof t.result !== 'string'))
    )
      throw Error('Invalid work state')
    ids.add(t.id)
  }
  const history = undoBuffer()
  const sorts = sortHistory()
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
  function save(next) {
    store.write(next)
    tasks = next
    schedule()
  }
  return (method, input = {}, context = {}) => {
    const now = local(new Date())
    const { scope = context.source === 'tool' ? 'session' : 'all', ...args } = input
    const owner = destination(scope, context)
    const visible = (task) => within(task, scope, context)
    const ui = context.source === 'ui'
    const key = JSON.stringify([scope, owner])
    const queueOf = () => tasks.filter((t) => visible(t) && pending(t)).map(snapshot)
    function commitOrder(queue, order, ids, undo = false) {
      if (queue.every((t, i) => t.id === order[i])) return { moved: false }
      save(permute(tasks, queue, order))
      if (undo) sorts.clear(key)
      else sorts.record(key, queue, queueRevision(key, queueOf()), ids)
      return { moved: true, ids, position: order.indexOf(ids[0]) + 1 }
    }
    if (method === 'list') {
      const view = inspect(tasks, scope, context, snapshot, now.slice(0, 10))
      view.queue_revision = queueRevision(key, view.tasks.filter(pending))
      const recent = ui && sorts.get(key, view.queue_revision)
      if (recent) view.sortUndo = { token: recent.token, expires: recent.expires }
      const undo = ui && history.notice(key)
      if (undo) view.undo = undo
      return view
    }
    if (method === 'undo' && ui) return history.restore(key, args.token, tasks, save)
    if (method === 'undo-sort' && ui) {
      const queue = queueOf()
      const entry = sorts.get(key, queueRevision(key, queue))
      if (!entry || entry.token !== args.token) throw Error('Undo unavailable')
      return commitOrder(queue, entry.order, entry.ids, true)
    }
    if (method === 'reorder' && (ui || context.source === 'tool')) {
      const queue = queueOf()
      const { position, queue_revision, ...selection } = args
      if (queue_revision !== queueRevision(key, queue)) throw Error('Queue changed')
      const refs = ui ? batchRows('reorder', selection, ['id', 'revision']) : toolSelection(selection)
      if (!refs) return {
        moved: false,
        reason: 'invalid_selection',
        hint: '顺序未改变。单项请同时传 move_id 和 move_revision，多项用 items_json。两种方式只能选一种，不要自动重试。',
      }
      const { order, ids } = moveBlock(queue, refs, position)
      const result = commitOrder(queue, order, ids)
      return !ui && !result.moved ? unchanged(queue.length, ids.length, position) : result
    }
    if (method === 'sort' && ui) {
      const queue = queueOf()
      if (
        !Number.isInteger(args.index) ||
        !Array.isArray(args.queue) ||
        args.queue.length !== queue.length ||
        queue.some((t, i) => t.id !== args.queue[i]?.id || t.revision !== args.queue[i].revision)
      )
        throw Error('Queue changed')
      const { order, ids } = moveBlock(queue, [args], args.index + 1)
      return commitOrder(queue, order, ids)
    }
    if (method === 'next') {
      if (!context.sessionId) throw Error('No active conversation')
      const active = tasks.find((t) => visible(t) && t.work === 'active')
      const first = active || tasks.find((t) => visible(t) && !t.completedAt && !t.work)
      if (
        (args.id !== undefined || args.revision !== undefined) &&
        (!first || first.id !== args.id || revision(first) !== args.revision)
      )
        throw Error('Queue changed')
      if (active) {
        if (active.claimedBy !== context.sessionId) throw Error('Queue in use')
        return snapshot(active)
      }
      if (!first) return null
      const claimed = { ...first, work: 'active', claimedBy: context.sessionId, reopenKey: randomUUID() }
      save(tasks.map((t) => (t === first ? claimed : t)))
      return snapshot(claimed)
    }
    if (method === 'order' && ui) {
      if (![-1, 1].includes(args.direction)) throw Error('Invalid order')
      const queue = queueOf()
      const target = queue.findIndex((t) => t.id === args.id) + args.direction
      const other = queue[target]
      if (!other || other.id !== args.neighbor || other.revision !== args.neighborRevision)
        throw Error('Queue changed')
      const { order, ids } = moveBlock(queue, [args], target + 1)
      return commitOrder(queue, order, ids)
    }
    const batch = method.startsWith('batch-')
    const action = batch ? method.slice(6) : method
    if (!Object.hasOwn(changes, action) && (batch || !['move', 'submit', 'accept', 'reset'].includes(action)))
      throw Error('Unsupported method')
    if (batch && action === 'move' && !ui) throw Error('UI only')
    const rows = !batch
      ? [args]
      : action === 'move'
        ? batchRows(action, { items_json: args.items_json }).map((row) => ({ ...row, target: args.target }))
        : batchRows(action, args)

    // Stage a change set against a single snapshot. No writes or reminders until every row passes.
    let next, results
    if (action === 'create') {
      if (tasks.length + rows.length > 1000) throw Error('Limit')
      const created = rows.map((row) => ({
        id: randomUUID(),
        ...fields(row),
        createdAt: now,
        completedAt: null,
        ...(owner && { owner }),
      }))
      next = [...tasks, ...created]
      results = created.map(snapshot)
    } else {
      const current = new Map(tasks.map((task) => [task.id, task]))
      results = rows.map((row) => {
        const prior = current.get(row.id)
        if (!prior || !visible(prior)) throw Error('Missing task')
        const task = change(action, prior, row, now, batch, context)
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
      const before = tasks
      save(next)
      if (action === 'delete') history.record(key, before, new Set(rows.map((r) => r.id)))
    }
    return batch ? { count: results.length, results } : results[0]
  }
}
