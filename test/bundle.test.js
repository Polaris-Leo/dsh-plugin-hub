import '../scripts/isolated-env.mjs'
import { activate } from '../plugins/todo/host.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, cp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Hub } from '../framework/index.js'
import { archive, digest, validate } from '../framework/catalog.js'
import { Contributions } from '../framework/contributions.js'
import { switchable, libraryRows } from '../framework/view.js'
import { decode } from '../framework/runtime.js'

const operations = ['create', 'edit', 'complete', 'reopen', 'delete']
const todoTools = ['hub_todo_list', 'hub_todo_reorder', 'hub_todo_move', 'hub_todo_next', 'hub_todo_submit', ...operations.flatMap((op) => ['hub_todo_' + op, 'hub_todo_batch_' + op])]

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'hub5-'))
  const market = join(dir, 'market')
  await mkdir(market)
  // Only install the fixtures exercised here. A new module may run code on activation.
  const fixtures = new Set([
    'focus-timer',
    'json-format',
    'text-stats',
    'meeting-notes',
    'text-metrics',
    'todo',
  ])
  const source = new URL('../market/', import.meta.url)
  const index = JSON.parse(await readFile(new URL('index.json', source)))
  for (const key of ['items', 'extensions', 'bundles', 'scopedBundles']) {
    index[key] = index[key].filter(({ id }) => fixtures.has(id))
  }
  for (const item of validate(index)) {
    const file = archive(item)
    await cp(new URL(file, source), join(market, file))
  }
  await writeFile(join(market, 'index.json'), JSON.stringify(index))
  const tools = new Map()
  const env = { tools }
  const context = {
    tools: {
      register(def) {
        if (def.name === env.conflict || tools.has(def.name)) throw Error('Conflict')
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    },
    skills: {
      registerProvider(f) {
        env.provider = f({ signal: new AbortController().signal, invalidate() {} })
      },
    },
    emit() {},
  }
  env.restart = async () => {
    await env.hub?.dispose()
    env.hub = new Hub(dir, dir)
    env.hub.extensions = new Contributions(context)
    await env.hub.start()
  }
  await env.restart()
  t.after(async () => {
    await env.hub.dispose()
    await rm(dir, { recursive: true, force: true })
  })
  env.row = async (id = 'todo') => (await env.hub.list()).items.find((r) => r.id === id)
  env.change = async (action, purge = false) => env.hub.change(action, { ...(await env.row()), purge })
  env.call = async (method, args) => env.hub.call({ ...(await env.row()), method, args: { scope: 'session', ...args }, context: { sessionId: 'test' } })
  env.tool = async (id, args = {}) =>
    JSON.parse(await tools.get('hub_todo_' + id).execute(args, { signal: AbortSignal.timeout(2000), agent: { session: { id: 'test' } } }))
  env.publish = async (transform = () => {}) => {
    const index = JSON.parse(await readFile(join(market, 'index.json')))
    const item = index.scopedBundles.find((row) => row.id === 'todo')
    const data = JSON.parse(await readFile(join(market, archive(item))))
    const [major, minor] = item.version.split('.')
    item.version = data.version = [major, Number(minor) + 1, 0].join('.')
    transform(data)
    item.capabilities = data.capabilities
    const bytes = JSON.stringify(data)
    item.sha256 = digest(bytes)
    item.bytes = Buffer.byteLength(bytes)
    await writeFile(join(market, archive(item)), bytes)
    await writeFile(join(market, 'index.json'), JSON.stringify(index))
  }
  return env
}
test('原五个模块、单卡片、双向共享、重启、停用、保留数据重装和可选清除', async (t) => {
  const env = await setup(t)
  const { change, call, tool, tools } = env
  for (const r of (await env.hub.list()).items) await env.hub.change('install', r)
  const { items } = await env.hub.library()
  assert.equal(items.length, 6)
  assert.equal(switchable(items).length, 4)
  assert.equal(libraryRows(items, 'hub-todo-weekly')[0].id, 'todo')
  assert.deepEqual(new Set(tools.keys()), new Set([...todoTools, 'hub_text_metrics']))
  assert.equal((await env.provider.list()).length, 4)
  const todo = await env.row()
  assert.ok((await env.hub.open(todo)).client)
  const { id } = await call('create', { title: '测试', due: '' })
  assert.equal((await tool('list')).tasks[0].id, id)
  await tool('complete', { id })
  assert.ok((await call('list')).tasks[0].completedAt)
  await call('reopen', { id, revision: (await call('list')).tasks[0].revision })
  assert.equal((await tool('list')).tasks[0].completedAt, null)
  await tool('create', { title: '第二条', due: '2025-01-01T00:00' })
  assert.match(env.hub.running.get('todo').reminder, /1 项/)
  await assert.rejects(tool('create', { title: 'x', due: '2025-02-31T00:00' }))
  await env.restart()
  assert.equal((await tool('list')).tasks.length, 2)
  await change('disable')
  assert.equal(tools.size, 1)
  assert.equal((await env.provider.list()).length, 1)
  await assert.rejects(env.hub.open(todo))
  await env.publish()
  await change('update')
  assert.equal((await env.row()).enabled, false)
  await change('enable')
  await change('remove')
  assert.equal(tools.size, 1)
  await change('install')
  assert.equal((await tool('list')).tasks.length, 2)
  await change('remove', true)
  await change('install')
  assert.deepEqual((await tool('list')).tasks, [])
})
test('第二个工具注册失败时撤销部分注册，保留旧版本、服务、技能与调用，更新成功释放旧入口', async (t) => {
  const env = await setup(t)
  const { change, tools, tool } = env
  env.conflict = 'hub_todo_list'
  await assert.rejects(change('install'), /注册工具/)
  assert.equal(tools.size, 0)
  assert.equal((await env.row()).status, 'new')
  env.conflict = ''
  await change('install')
  await tool('create', { title: '保留', due: '' })
  const before = await env.row(),
    old = env.hub.running.get('todo')
  const oldSkill = (await env.provider.list())[0]
  await env.publish((d) => {
    d.capabilities.tools[1].id = 'search'
  })
  env.conflict = 'hub_todo_search'
  await assert.rejects(change('update'), /注册工具/)
  assert.equal((await env.row()).installed, before.installed)
  assert.equal((await env.row()).localRevision, before.localRevision)
  assert.ok((await env.hub.open(before)).client)
  assert.equal(env.hub.running.get('todo'), old)
  assert.ok(await env.provider.get(oldSkill))
  assert.deepEqual(new Set(tools.keys()), new Set(todoTools))
  assert.equal((await tool('list')).tasks[0].title, '保留')
  const prev = tools.get('hub_todo_list')
  env.conflict = ''
  await change('update')
  assert.equal(tools.has('hub_todo_list'), false)
  await assert.rejects(prev.execute({}, { signal: AbortSignal.timeout(1000) }))
  assert.equal(await env.provider.get(oldSkill), undefined)
  await assert.rejects(env.hub.open(before))
  assert.equal((await tool('search')).tasks[0].title, '保留')
  await env.publish((d) => {
    d.host = 'throw Error()'
  })
  await assert.rejects(change('update'))
  assert.equal((await tool('search')).tasks.length, 1)
})
test('无页面组合包支持独立 Worker 和多技能，拒绝空包、同名与清单不符', async (t) => {
  const env = await setup(t)
  await env.publish((d) => {
    d.client = d.css = d.host = ''
    const c = d.capabilities
    c.ui = c.service = false
    delete c.context
    c.tools = [{ id: 'show', parameters: {}, description: 'show' }]
    d.tools = ['export function activate(){return ()=>42}']
  })
  await env.change('install')
  const row = await env.row()
  await assert.rejects(env.hub.open(row))
  assert.equal(switchable([row]).length, 0)
  assert.equal(await env.tool('show'), 42)
  assert.equal((await env.provider.list()).length, 3)
  const c = row.capabilities
  const bad = (capabilities) => validate({ schema: 2, items: [], bundles: [{ ...row, capabilities }] })
  assert.throws(() => bad({ ...c, tools: [], skills: [] }))
  assert.throws(() => bad({ ...c, tools: [...c.tools, ...c.tools] }))
  const bytes = Buffer.from((await env.hub.record('todo')).payload, 'base64')
  assert.throws(() => decode({ ...row, capabilities: { ...c, skills: [] } }, bytes))
})

test('写入唤醒订阅者，读操作、校验失败和旧服务均不触发事件', async (t) => {
  const env = await setup(t)
  const { hub, change, tool, call } = env
  await change('install')
  const row = await env.row()
  const watch = (cursor) => hub.events.watch(cursor, AbortSignal.timeout(2000))
  const initial = await watch()
  const first = watch(initial.cursor)
  const second = watch(initial.cursor)
  await tool('list')
  await assert.rejects(tool('create', { title: '', due: '' }))
  assert.equal((await watch()).cursor, initial.cursor)
  const created = await tool('create', { title: 'private-content', due: '' })
  const update = await first
  assert.deepEqual(await second, update)
  assert.deepEqual(update.changes, [{ type: 'data', id: 'todo', localRevision: row.localRevision }])
  assert.ok(!JSON.stringify(update).includes('private-content'))
  assert.equal((await call('list')).tasks[0].id, created.id)
  await call('complete', { id: created.id, revision: created.revision })
  const replay = await watch(update.cursor)
  assert.deepEqual(replay.changes, update.changes)
  const worker = hub.running.get('todo')
  await change('disable')
  const disabled = await watch(replay.cursor)
  assert.ok(disabled.changes.some((event) => event.type === 'library'))
  worker.worker.emit('message', { invalidate: true })
  assert.equal((await watch()).cursor, disabled.cursor)
  await change('enable')
  assert.equal((await tool('list')).tasks.length, 1)
})

test('对话按 ID 修改、删除同名任务，通知页面且保留完成时间和其他任务', async (t) => {
  const env = await setup(t)
  const { change, tool, tools, call, restart } = env
  await change('install')
  assert.ok(tools.has('hub_todo_edit') && tools.has('hub_todo_delete'))
  const other = await tool('create', { title: '同名', due: '' })
  const created = await call('create', { title: '同名', due: '2024-01-01T10:30' })
  await tool('complete', { id: created.id })
  const [, before] = (await tool('list')).tasks
  const { id, revision } = before
  assert.ok(revision && revision !== created.revision)
  const watch = (cursor) => env.hub.events.watch(cursor, AbortSignal.timeout(2000))
  const initial = await watch()
  const edited = await tool('edit', { id, revision, title: ' 已修改 ', due: before.due })
  assert.deepEqual(edited, { ...before, title: '已修改', revision: edited.revision })
  assert.notEqual(edited.revision, revision)
  const update = await watch(initial.cursor)
  assert.ok(update.changes.some((e) => e.type === 'data' && e.id === 'todo'))
  assert.deepEqual((await call('list')).tasks, [other, edited])
  const cleared = await tool('edit', { id, revision: edited.revision, title: edited.title, due: '' })
  assert.equal(cleared.due, '')
  assert.equal(cleared.completedAt, before.completedAt)
  await restart()
  assert.deepEqual((await call('list')).tasks, [other, cleared])
  const start = await watch()
  const selection = { id, revision: cleared.revision }
  assert.deepEqual(await tool('delete', selection), { id, deleted: true })
  const removed = await watch(start.cursor)
  const { localRevision } = await env.row()
  assert.notEqual(localRevision, update.changes[0].localRevision)
  assert.deepEqual(removed.changes, [{ type: 'data', id: 'todo', localRevision }])
  await assert.rejects(tool('delete', selection))
  await restart()
  assert.deepEqual((await tool('list')).tasks, [other])
})

test('页面和对话交错时拒绝陈旧的编辑和删除，错误参数不写入也不通知', async (t) => {
  const { hub, change, tool, call } = await setup(t)
  await change('install')
  const { id, revision } = await tool('create', { title: '原文', due: '' })
  const snapshot = { id, revision }
  const args = { ...snapshot, title: '新标题', due: '2025-01-01T12:00' }
  const current = await call('edit', args)
  assert.match(hub.running.get('todo').reminder, /1 项/)
  const initial = await hub.events.watch()
  await assert.rejects(tool('edit', { ...args, title: '覆盖' }))
  await assert.rejects(tool('delete', snapshot))
  await assert.rejects(call('delete', { id }))
  await assert.rejects(call('edit', { ...args, revision: '' }))
  const valid = { ...args, revision: current.revision }
  assert.deepEqual(await tool('edit', valid), current)
  await assert.rejects(tool('edit', { ...valid, title: ' ' }))
  await assert.rejects(tool('edit', { ...valid, due: '2025-02-29T00:00' }))
  await assert.rejects(tool('delete', { ...snapshot, id: 'missing' }))
  await assert.rejects(tool('delete', { id }))
  await assert.rejects(tool('delete', valid))
  assert.deepEqual((await tool('list')).tasks, [current])
  assert.equal((await hub.events.watch()).cursor, initial.cursor)
  const latest = await tool('edit', { ...valid, due: '' })
  assert.equal(hub.running.get('todo').reminder, '')
  await assert.rejects(call('edit', valid))
  await assert.rejects(call('delete', { id, revision: current.revision }))
  await call('delete', { id, revision: latest.revision })
  assert.deepEqual((await tool('list')).tasks, [])
})

test('工具与页面并发修改同一份快照只允许一次写入', async (t) => {
  const { change, call, tool } = await setup(t)
  await change('install')
  const { id, revision } = await tool('create', { title: '同一条', due: '' })
  const edit = { id, revision, title: '新标题', due: '' }
  const results = await Promise.allSettled([
    call('edit', edit),
    tool('edit', { ...edit, title: '其他标题' }),
    tool('delete', { id, revision }),
  ])
  const successes = results.filter((x) => x.status === 'fulfilled')
  assert.equal(successes.length, 1)
  const winner = successes[0].value
  assert.deepEqual((await call('list')).tasks, winner.deleted ? [] : [winner])
  assert.deepEqual((await tool('list')).tasks, winner.deleted ? [] : [winner])
})

test('对话恢复已完成任务，页面收到通知，逾期提醒恢复，重启仍保留同名任务', async (t) => {
  const env = await setup(t)
  const { hub, tool, call, change, tools } = env
  await change('install')
  assert.ok(tools.has('hub_todo_reopen'))
  const other = await tool('create', { title: '同名', due: '' })
  const task = await call('create', { title: '同名', due: '2020-01-02T12:30' })
  await tool('complete', { id: task.id })
  const [, done] = (await tool('list')).tasks
  assert.ok(done.completedAt)
  assert.equal(hub.running.get('todo').reminder, '')
  const selection = { id: done.id, revision: done.revision }
  const before = await hub.events.watch()
  const pending = await tool('reopen', selection)
  assert.deepEqual(pending, { ...task, revision: pending.revision })
  assert.notEqual(pending.revision, done.revision)
  assert.match(hub.running.get('todo').reminder, /1 项/)
  const update = await hub.events.watch(before.cursor, AbortSignal.timeout(2000))
  assert.ok(update.changes.some((e) => e.type === 'data' && e.id === 'todo'))
  assert.deepEqual((await call('list')).tasks, [other, pending])
  await env.restart()
  assert.deepEqual((await tool('list')).tasks, [other, pending])
  await change('disable')
  assert.equal(tools.has('hub_todo_reopen'), false)
  await change('enable')
  assert.ok(tools.has('hub_todo_reopen'))
})

test('拒绝恢复待完成、缺失、被修改或已被另一端恢复的任务，失败不触发写入', async (t) => {
  const { change, hub, tool, call } = await setup(t)
  await change('install')
  const { id, revision } = await tool('create', { title: '首次', due: '' })
  await assert.rejects(tool('reopen', { id, revision }))
  const done = await tool('complete', { id })
  const changed = await call('edit', { id, revision: done.revision, title: '改名', due: '' })
  const initial = await hub.events.watch()
  await assert.rejects(tool('reopen', { id, revision: done.revision }))
  await assert.rejects(tool('reopen', { id: 'missing', revision: changed.revision }))
  await assert.rejects(tool('reopen', { id }))
  await assert.rejects(call('reopen', { id }))
  assert.equal((await hub.events.watch()).cursor, initial.cursor)
  assert.deepEqual((await call('list')).tasks, [changed])
  const current = { id, revision: changed.revision }
  const results = await Promise.allSettled([tool('reopen', current), call('reopen', current)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const after = await hub.events.watch()
  await assert.rejects(tool('reopen', current))
  assert.equal((await hub.events.watch()).cursor, after.cursor)
  assert.equal((await tool('list')).tasks[0].completedAt, null)
})

test('对话批量工具共享页面清单，每批只发一次数据通知，恢复后重启和卸载', async (t) => {
  const env = await setup(t)
  const { change, call, tools, tool } = env
  await change('install')
  for (const op of operations) {
    const name = 'hub_todo_batch_' + op
    assert.ok(tools.has(name), name)
    assert.deepEqual(tools.get(name).parameters, {
      type: 'object',
      properties: { items_json: { type: 'string' }, scope: { type: 'string' } },
      required: ['items_json'],
      additionalProperties: false,
    })
  }
  const other = await call('create', { title: '同名', due: '' })
  const target = ({ id, revision }) => ({ id, revision })
  const batch = async (op, rows, reminder) => {
    const { events, running } = env.hub
    const { localRevision } = await env.row()
    const { cursor } = await events.watch()
    const { count, results } = await tool('batch_' + op, { items_json: JSON.stringify(rows) })
    assert.equal(count, rows.length)
    assert.equal(results.length, count)
    if (op !== 'create') assert.deepEqual(results.map((r) => r.id), rows.map((r) => r.id))
    const { changes } = await events.watch(cursor, AbortSignal.timeout(2000))
    assert.deepEqual(changes.filter((e) => e.type === 'data'), [{ type: 'data', id: 'todo', localRevision }])
    assert.equal(changes.filter((e) => e.type === 'reminders').length, op === 'create' ? 0 : 1)
    assert.equal(running.get('todo').reminder, reminder)
    assert.deepEqual((await call('list')).tasks, op === 'delete' ? [other] : [other, ...results])
    return results
  }
  const created = await batch('create', [{ title: '同名', due: '' }, { title: '第二项', due: '' }], '')
  assert.deepEqual(created.map((r) => r.title), ['同名', '第二项'])
  const due = '2020-01-01T09:00'
  const edits = created.map((r) => ({ ...target(r), title: r.title + '修改', due }))
  const edited = await batch('edit', edits, '有 2 项待办已到期。')
  assert.deepEqual(edited.map((r) => r.title), ['同名修改', '第二项修改'])
  const done = await batch('complete', edited.map(target), '')
  assert.ok(done.every((r) => r.completedAt))
  const pending = await batch('reopen', done.map(target), '有 2 项待办已到期。')
  assert.ok(pending.every((r, i) => r.completedAt === null && r.due === due && r.revision !== edited[i].revision))
  await env.restart()
  assert.deepEqual((await tool('list')).tasks, [other, ...pending])
  const deleted = await batch('delete', pending.map(target).reverse(), '')
  assert.deepEqual(deleted, pending.map(({ id }) => ({ id, deleted: true })).reverse())
  const previous = tools.get('hub_todo_batch_create')
  await change('remove')
  assert.equal(tools.size, 0)
  assert.deepEqual(await env.provider.list(), [])
  await change('install')
  const args = { items_json: '[{"title":"旧入口","due":""}]' }
  await assert.rejects(previous.execute(args, { signal: AbortSignal.timeout(2000) }), /工具已停用/)
  assert.deepEqual((await tool('list')).tasks, [other])
})

test('页面刚修改批次末项时整批拒绝，首项、持久化、提醒和事件保持不变', async (t) => {
  const { change, call, tool, hub } = await setup(t)
  await change('install')
  const older = await call('create', { title: '同名', due: '2020-01-01T09:00' })
  const newer = await call('create', { title: '同名', due: '' })
  const rows = [older, newer].map(({ id, revision }) => ({ id, revision }))
  const updated = await call('edit', { ...rows[1], title: '页面更新', due: '' })
  const before = await hub.events.watch()
  const saved = await readFile(hub.storage('todo'))
  const request = { items_json: JSON.stringify(rows) }
  await assert.rejects(tool('batch_delete', request), /后台调用失败/)
  await assert.rejects(tool('batch_complete', request), /后台调用失败/)
  await assert.rejects(tool('batch_create', { items_json: [] }), /工具参数不匹配/)
  const extra = { items_json: '[{"title":"意外","due":""}]', extra: true }
  await assert.rejects(tool('batch_create', extra), /工具参数不匹配/)
  assert.deepEqual((await tool('list')).tasks, [older, updated])
  assert.deepEqual(await readFile(hub.storage('todo')), saved)
  assert.match(hub.running.get('todo').reminder, /1 项/)
  assert.equal((await hub.events.watch()).cursor, before.cursor)
})

test('同一分钟内完成、恢复再完成，重启后仍拒绝上一轮的恢复或删除', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 1, 12).getTime() })
  let saved = [{ id: 'old', title: '原任务', due: '', createdAt: '2026-05-31T12:00', completedAt: null }]
  const store = { read: () => saved, write: (next) => { saved = structuredClone(next) }, remind() {} }
  const todo = activate(store)
  const [pending] = todo('list').tasks
  const first = todo('complete', { id: pending.id })
  const old = { id: first.id, revision: first.revision }
  const reopened = todo('reopen', old)
  assert.notEqual(reopened.revision, pending.revision)
  assert.deepEqual(reopened, { ...pending, revision: reopened.revision })
  const second = todo('complete', { id: pending.id })
  assert.equal(second.completedAt, first.completedAt)
  assert.notEqual(second.revision, first.revision)
  const restored = activate(store)
  assert.deepEqual(restored('list').tasks, [second])
  assert.throws(() => restored('reopen', old))
  assert.throws(() => restored('delete', old))
  const failure = activate({ ...store, write() { throw Error('disk full') } })
  assert.throws(() => failure('reopen', { id: second.id, revision: second.revision }), /disk full/)
  assert.deepEqual(failure('list').tasks, [second])
})

test('旧清单无需迁移，写入失败保留快照，拒绝重复 ID', () => {
  const task = { id: 'old', title: '历史任务', due: '', createdAt: '2026-01-01T00:00', completedAt: null }
  const saved = [task]
  let writes = 0
  const todo = activate({
    read: () => saved,
    remind() {},
    write(next) {
      assert.ok(next.every((t) => !Object.hasOwn(t, 'revision')))
      writes++
      throw Error('disk full')
    },
  })
  const before = todo('list')
  const { id, revision } = before.tasks[0]
  assert.ok(revision)
  assert.equal(writes, 0)
  assert.throws(() => todo('edit', { id, revision, title: '变更', due: '' }), /disk full/)
  assert.throws(() => todo('delete', { id, revision }), /disk full/)
  assert.equal(writes, 2)
  assert.deepEqual(todo('list'), before)
  assert.throws(() => activate({ read: () => [task, task], remind() {} }), /Invalid task/)
})

test('按截止时刻通知，完成后取消未触发的提醒', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 5, 1, 12).getTime() })
  const reminders = []
  let invalidations = 0
  const todo = activate({
    read() {
      return []
    },
    write() {},
    remind(msg) {
      reminders.push(msg)
    },
    invalidate() {
      invalidations++
    },
  })
  todo('create', { title: 'a', due: '2026-06-01T12:01' })
  const b = todo('create', { title: 'b', due: '2026-06-01T12:02' })
  todo('complete', { id: b.id })
  t.mock.timers.tick(59999)
  assert.equal(invalidations, 0)
  t.mock.timers.tick(1)
  assert.equal(invalidations, 1)
  assert.match(reminders.at(-1), /1 项/)
  t.mock.timers.tick(90000)
  assert.equal(invalidations, 1)
})

test('组合包真实排序工具与 UI 的队列和撤销凭证互通', async t => {
  const {change,tool,call,restart} = await setup(t)
  await change('install')
  const a=await tool('create',{title:'甲',due:''})
  await tool('create',{title:'乙',due:''})
  const {queue_revision}=await tool('list')
  const args={queue_revision,items_json:JSON.stringify([{id:a.id,revision:a.revision}]),position:2}
  await tool('reorder',args)
  const ui=await call('list',{})
  assert.equal(ui.tasks[1].id,a.id)
  await assert.rejects(()=>tool('reorder',args))
  await call('undo-sort',ui.sortUndo)
  await restart()
  assert.equal((await tool('list')).tasks[0].id,a.id)
})

async function installedTodoSkill(env, id) {
  const name = 'hub-todo-' + id
  const row = (await env.provider.list({})).find((skill) => skill.name === name)
  assert.ok(row, name)
  const { content } = await env.provider.get(row)
  const examples = [...content.matchAll(/\b(tool_search|defer_execute_tool)\((\{[^\n]+?\})\)/g)]
  assert.ok(examples.length, '缺少精确加载示例 ' + name)
  const loads = examples.map(([, loader, json]) => {
    const args = JSON.parse(json)
    const search = loader === 'tool_search'
    assert.deepEqual(Object.keys(args), [search ? 'tool_names' : 'toolName'])
    const names = search ? args.tool_names : [args.toolName]
    assert.ok(Array.isArray(names) && names.length)
    for (const tool of names) assert.ok(env.tools.has(tool), tool)
    return names
  })
  assert.match(content, /下一步/)
  assert.match(content, /not_found/)
  assert.match(content, /仅.*明确|明确.*要求/)
  return { content, loads }
}

test('规划技能提供排序冷启动与单工具加载示例，加载目标与实际注册名一致', async (t) => {
  const env = await setup(t)
  await env.change('install')
  const { content, loads } = await installedTodoSkill(env, 'plan')
  assert.ok(loads.some((names) => names.join() === 'hub_todo_list,hub_todo_reorder'))
  assert.ok(loads.some((names) => names.join() === 'hub_todo_reorder'))
  for (const field of ['queue_revision', 'items_json', 'position', 'move_id', 'move_revision', 'hint']) assert.ok(content.includes(field))
  assert.match(content, /不.*重试|不.*重发/)
})
for (const id of ['daily-plan', 'weekly']) {
  test(id + ' 只按需加载清单，技能正文不引入写入工具', async (t) => {
    const env = await setup(t)
    await env.change('install')
    const { content, loads } = await installedTodoSkill(env, id)
    assert.deepEqual([...new Set(content.match(/hub_todo_[a-z_]+/g))], ['hub_todo_list'])
    assert.deepEqual([...new Set(loads.flat())], ['hub_todo_list'])
    assert.match(content, /只读/)
  })
}

async function delayedQueue(t) {
  const env = await setup(t)
  await env.change('install')
  const listeners = new Map()
  const agents = ['left', 'right'].map(id => ({ session: { id } }))
  const active = new Set()
  const target = 'hub_todo_reorder'
  const loader = {
    name: 'defer_execute_tool',
    description: 'Load one missing tool by exact name. On success invoke it next.',
    parameters: { type: 'object', properties: { toolName: { type: 'string' } }, required: ['toolName'] },
    output: { schema: { properties: { status: { enum: ['loaded', 'already_loaded', 'not_found'] } } } },
  }
  const requests = []
  const ctx = env.hub.extensions.ctx
  ctx.on = (event, fn) => {
    listeners.set(event, fn)
    return () => listeners.delete(event)
  }
  ctx.tools.get = (name, agent) => {
    if (name === loader.name && agent) return loader
    if (name === target && agent && !active.has(agent)) return
    return env.tools.get(name)
  }
  ctx.tools.execute = async ({ calls, agent, signal }) => {
    requests.push({ calls, agent, signal })
    active.add(agent)
  }
  await env.restart()
  const claim = (agent, text, kind = 'user') => listeners.get('agent/inbox/claimed')?.({
    agent, message: { source: { kind }, content: [{ type: 'text', text }] },
  })
  const call = async (agent, name, args = {}) => {
    const tool = ctx.tools.get('hub_todo_' + name, agent)
    if (!tool) throw Error('deferred and not yet loaded')
    return JSON.parse(await tool.execute(args, { signal: AbortSignal.timeout(2000), agent }))
  }
  for (const agent of agents)
    for (const title of ['A', 'B']) await call(agent, 'create', { title, due: '' })
  return { agents, active, requests, loader, call, claim, ctx, env }
}

test('注册层在清单成功后为当前 Agent 加载排序声明，首次派发直接成功', async t => {
  const { agents: [a, b], requests, call, claim } = await delayedQueue(t)
  claim(a, '/hub-todo-plan 把第二条移到队首')
  const { tasks, queue_revision } = await call(a, 'list')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].agent, a)
  const [load] = requests[0].calls
  assert.equal(load.name, 'defer_execute_tool')
  assert.deepEqual(JSON.parse(load.arguments), { toolName: 'hub_todo_reorder' })
  assert.deepEqual(tasks.map(t => t.title), ['A', 'B'])
  const { id, revision } = tasks[1]
  await call(a, 'reorder', { queue_revision, position: 1, items_json: JSON.stringify([{ id, revision }]) })
  assert.deepEqual((await call(a, 'list')).tasks.map(t => t.title), ['B', 'A'])
  assert.deepEqual((await call(b, 'list')).tasks.map(t => t.title), ['A', 'B'])
  assert.equal(requests.length, 1)
})

test('只读技能、非用户内容、明确禁止加载及已可用的工具均不触发加载', async t => {
  const { agents: [a], requests, call, claim, active } = await delayedQueue(t)
  for (const input of ['/hub-todo-weekly 排序建议', '/hub-todo-daily-plan 排序', '看清单', '/hub-todo-plan 不要加载工具']) {
    claim(a, input)
    claim(a, '/hub-todo-plan 移到队首', 'runtime-context')
    await call(a, 'list')
  }
  active.add(a)
  claim(a, '/hub-todo-plan 移到队首')
  await call(a, 'list')
  assert.equal(requests.length, 0)
})

test('加载器拒绝、协议不匹配或不可用时仍可读取，单条用户消息不反复尝试', async t => {
  const { agents: [a], loader, ctx, call, claim } = await delayedQueue(t)
  let attempts = 0
  ctx.tools.execute = async () => { attempts++; throw Error('denied') }
  claim(a, '请把待办第二条移到队首')
  for (let i = 0; i < 2; i++) assert.equal((await call(a, 'list')).tasks.length, 2)
  assert.equal(attempts, 1)
  loader.description = 'different tool'
  claim(a, '/hub-todo-plan 调整顺序')
  await call(a, 'list')
  const get = ctx.tools.get
  ctx.tools.get = (name, agent) => name === loader.name ? undefined : get(name, agent)
  claim(a, '/hub-todo-plan 调整顺序')
  await call(a, 'list')
  assert.equal(attempts, 1)
})

test('读取过程中取消时停止加载，清单与排序均不重放', async t => {
  const { agents: [a], ctx, env, call, claim } = await delayedQueue(t)
  claim(a, '/hub-todo-plan 调整顺序')
  const abort = new AbortController()
  let child
  ctx.tools.execute = ({ signal }) => {
    child = signal
    abort.abort()
    return new Promise(() => {})
  }
  await assert.rejects(env.tools.get('hub_todo_list').execute({}, { signal: abort.signal, agent: a }), { name: 'AbortError' })
  assert.equal(child.aborted, true)
  assert.deepEqual((await call(a, 'list')).tasks.map(t => t.title), ['A', 'B'])
})

test('新用户请求及框架停用清除未使用的关联，其他会话不可消费', async t => {
  const { agents: [a, b], requests, claim, call, env } = await delayedQueue(t)
  claim(a, '/hub-todo-plan 排序')
  await call(b, 'list')
  claim(a, '仅查询今天的清单')
  await call(a, 'list')
  claim(a, '/hub-todo-plan 排序')
  await env.restart()
  await call(a, 'list')
  assert.equal(requests.length, 0)
})

test('停用再启用不会继承先前注册的待加载请求', async t => {
  const { agents: [a], requests, claim, call, env } = await delayedQueue(t)
  claim(a, '/hub-todo-plan 排序')
  await env.change('disable')
  await env.change('enable')
  await call(a, 'list')
  assert.equal(requests.length, 0)
})

test('实际注册的排序工具支持单项，误选和混用的纠正信息能穿过 Worker', async (t) => {
  const { change, tools, tool, call } = await setup(t)
  await change('install')
  const def = tools.get('hub_todo_reorder')
  assert.deepEqual(def.parameters.required.sort(), ['position', 'queue_revision'])
  for (const key of ['move_id', 'move_revision', 'items_json']) {
    assert.equal(def.parameters.properties[key].type, 'string')
    assert.ok(def.description.includes(key))
  }
  assert.match(def.description, /只选乙/)
  for (const title of ['甲', '乙', '丙']) await tool('create', { title, due: '' })
  const { tasks, queue_revision } = await tool('list')
  const [a, b, c] = tasks.map(({ id, revision }) => ({ id, revision }))
  const single = { queue_revision, position: 1, move_id: c.id, move_revision: c.revision }
  for (const items of [[c, a, b], [b, a]]) {
    const items_json = JSON.stringify(items)
    const result = await tool('reorder', { queue_revision, position: 1, items_json })
    assert.equal(result.moved, false)
    assert.match(result.hint, /参考项/)
    assert.equal((await tool('reorder', { ...single, items_json })).reason, 'invalid_selection')
  }
  assert.equal((await call('list', {})).sortUndo, undefined)
  assert.equal((await tool('reorder', single)).moved, true)
  const ui = await call('list', {})
  assert.deepEqual(ui.tasks.map(t => t.title), ['丙', '甲', '乙'])
  await call('undo-sort', ui.sortUndo)
  assert.deepEqual((await tool('list')).tasks.map(t => t.title), ['甲', '乙', '丙'])
})

test('服务退出时撤下工具与技能，重载失败可再试，恢复读盘且不影响其他模块', async (t) => {
  const env = await setup(t)
  const { change, tools, tool, hub, provider } = env
  await change('install')
  await hub.change('install', await env.row('focus-timer'))
  const timer = hub.running.get('focus-timer')
  await tool('create', { title: '本地数据', due: '' })
  const data = await readFile(hub.storage('todo'))
  const record = await readFile(hub.path('todo'))
  const stale = tools.get('hub_todo_list')
  const dead = hub.running.get('todo')
  await dead.worker.terminate()
  assert.equal(tools.size, 0)
  assert.equal((await provider.list({})).length, 0)
  assert.equal((await env.row()).canReload, true)
  env.conflict = 'hub_todo_list'
  await assert.rejects(change('reload'), /注册工具/)
  assert.equal(tools.size, 0)
  assert.equal((await env.row()).canReload, true)
  assert.deepEqual(await readFile(hub.path('todo')), record)
  env.conflict = ''
  await change('reload')
  assert.equal(hub.running.get('focus-timer'), timer)
  assert.equal((await env.row()).broken, false)
  assert.equal((await provider.list({})).length, 3)
  assert.deepEqual(new Set(tools.keys()), new Set(todoTools))
  await assert.rejects(stale.execute({}, { signal: AbortSignal.timeout(1000) }))
  assert.equal((await tool('list')).tasks[0].title, '本地数据')
  assert.deepEqual(await readFile(hub.storage('todo')), data)
  assert.deepEqual(await readFile(hub.path('todo')), record)
})

test('首次启动注册失败的模块可重载，新实例通知绑定新页面，旧工具不能重放', async (t) => {
  const env = await setup(t)
  await env.change('install')
  env.conflict = 'hub_todo_list'
  await env.restart()
  const failed = await env.row()
  assert.equal(failed.issue, 'startup')
  assert.equal(failed.canReload, true)
  assert.equal(env.hub.running.has('todo'), false)
  assert.equal(env.tools.size, 0)
  const aborted = AbortSignal.abort()
  await assert.rejects(env.hub.change('reload', failed, aborted))
  assert.equal(env.tools.size, 0)
  env.conflict = ''
  await env.change('reload')
  const recovered = await env.row()
  assert.notEqual(recovered.localRevision, failed.localRevision)
  await assert.rejects(env.hub.open(failed))
  const cursor = env.hub.events.cursor
  await env.tool('create', { title: '恢复后通知', due: '' })
  const event = await env.hub.events.watch(cursor, AbortSignal.timeout(2000))
  assert.deepEqual(event.changes, [{ type: 'data', id: 'todo', localRevision: recovered.localRevision }])
  assert.equal((await env.call('list', {})).tasks.length, 1)
})

test('同版本重装不复用技能、工具和清除数据确认，新订阅使用新修订', async (t) => {
  const { hub, provider, tools, tool, row, change } = await setup(t)
  await change('install')
  const first = await row()
  const oldTool = tools.get('hub_todo_create')
  const [skill] = await provider.list()
  await change('remove')
  await change('install')
  assert.equal(await provider.get(skill), undefined)
  assert.ok(await provider.get((await provider.list())[0]))
  await assert.rejects(oldTool.execute({ title: '旧', due: '' }, { signal: AbortSignal.timeout(1000) }), /已停用/)
  const current = await row()
  const cursor = hub.events.cursor
  await tool('create', { title: '保留', due: '' })
  const event = await hub.events.watch(cursor, AbortSignal.timeout(2000))
  assert.deepEqual(event.changes, [{ type: 'data', id: 'todo', localRevision: current.localRevision }])
  const data = await readFile(hub.storage('todo'))
  await assert.rejects(hub.change('remove', { ...first, purge: true }), /已变化/)
  assert.deepEqual(await readFile(hub.storage('todo')), data)
  assert.equal((await tool('list')).tasks.length, 1)
})

test('两个临时市场安装同一待办模块时，重启和清除数据只影响各自实例', async (t) => {
  const [a, b] = await Promise.all([setup(t), setup(t)])
  await Promise.all([a.change('install'), b.change('install')])
  await a.call('create', { title: '只属于 A', due: '' })
  await b.call('create', { title: '只属于 B', due: '' })
  await Promise.all([a.restart(), b.restart()])
  const titles = async env => (await env.call('list')).tasks.map(task => task.title)
  assert.deepEqual(await titles(a), ['只属于 A'])
  assert.deepEqual(await titles(b), ['只属于 B'])
  await a.change('remove', true)
  await b.restart()
  assert.deepEqual(await titles(b), ['只属于 B'])
})

// Execute the two trusted UI archives with independent hook state, without a browser profile.
async function mount(env, id) {
  await env.hub.change('install', await env.row(id))
  const { client } = await env.hub.open(await env.row(id))
  const { default: create } = await import('data:text/javascript;base64,' + Buffer.from(client).toString('base64'))
  return () => {
    const state = []
    let cursor
    const panel = create({
      createElement: (tag, props, ...children) => ({ tag, props, children }),
      useState(value) {
        const index = cursor++
        if (index === state.length) state.push(value)
        return [state[index], next => { state[index] = next }]
      },
      useMemo: fn => fn(),
      useId: () => 'sample',
    }, { Button: 'button' })
    const find = (tag, label) => {
      cursor = 0
      const nodes = []
      function visit(node) {
        if (!node?.tag) return
        if (node.tag === tag && (!label || node.children.includes(label))) nodes.push(node)
        node.children.flat().forEach(visit)
      }
      visit(panel())
      return nodes
    }
    return {
      value: () => find('textarea')[0].props.value,
      input: value => find('textarea')[0].props.onChange({ target: { value } }),
      click: label => find('button', label)[0].props.onClick(),
      counts: () => find('dd').map(node => node.children[0]),
    }
  }
}

test('JSON 格式化只修改当前面板，保留错误原文及独立撤销记录', async t => {
  const panel = await mount(await setup(t), 'json-format')
  const a = panel(), b = panel()
  const input = '{"test":42}'
  a.input(input)
  b.input('{bad')
  a.click('格式化')
  assert.equal(a.value(), JSON.stringify(JSON.parse(input), null, 2))
  b.click('格式化')
  assert.equal(b.value(), '{bad')
  a.click('撤销')
  assert.equal(a.value(), input)
  assert.equal(panel().value(), '')
})

test('文本统计按面板隔离输入和清空历史，按码点和 UTF-8 字节计数', async t => {
  const panel = await mount(await setup(t), 'text-stats')
  const a = panel(), b = panel()
  const input = '甲 😀\nb'
  a.input(input)
  b.input('X')
  assert.deepEqual(a.counts(), ['5', '3', '2', '10'])
  a.click('清空')
  assert.equal(a.value(), '')
  assert.deepEqual(b.counts(), ['1', '1', '1', '1'])
  a.click('撤销清空')
  assert.equal(a.value(), input)
  assert.equal(panel().value(), '')
})
