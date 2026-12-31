import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { activate } from '../plugins/todo/host.js'

const ui = { source: 'ui', workspaceId: 'p', sessionId: 'a' }
const tool = { ...ui, source: 'tool' }
const other = { ...ui, sessionId: 'b' }
const ref = ({ id, revision }) => ({ id, revision })
const batch = (rows) => ({ items_json: JSON.stringify(rows.map(ref)) })
function fixture() {
  const store = {
    read: () => store.saved,
    write(next) {
      if (store.full) throw Error('disk full')
      store.saved = structuredClone(next)
    },
    remind() {},
  }
  const dispatch = activate(store)
  const call = (method, args = {}, ctx = ui) => dispatch(method, { scope: 'session', ...args }, ctx)
  const add = (title, ctx) => call('create', { title, due: '' }, ctx)
  const view = () => call('list')
  return { store, call, add, view }
}
test('新建追加到队尾，过期的单条完成和领取请求不产生写入', () => {
  const { call, add, view } = fixture()
  const first = add('计划'),
    second = add('临时')
  const fresh = call('edit', { ...ref(first), title: '改名', due: '' })
  for (const ctx of [ui, tool]) {
    assert.throws(() => call('complete', ref(first), ctx))
    assert.throws(() => call('complete', { id: first.id }, ctx))
  }
  assert.throws(() => call('next', ref(first), tool))
  assert.deepEqual(view().tasks, [fresh, second])
  assert.equal(call('next', ref(fresh), tool).title, '改名')
})
test('跨行拖放按可见队列调整，一次保存，隐藏项与失效请求不受影响', () => {
  const { call, add, view, store } = fixture()
  const a = add('甲'),
    hidden = add('隐藏', other),
    b = add('乙'),
    c = add('丙')
  const args = { ...ref(c), queue: [a, b, c].map(ref), index: 0 }
  assert.throws(() => call('sort', args, tool))
  assert.throws(() => call('sort', { ...args, queue: [a, hidden, c].map(ref) }))
  call('sort', args)
  assert.deepEqual(
    store.saved.map((t) => t.title),
    ['丙', '隐藏', '甲', '乙'],
  )
  assert.throws(() => call('sort', args))
  const rows = view().tasks
  assert.throws(() =>
    call('sort', { ...ref(rows[0]), index: 2, queue: [ref(rows[0]), ref(a), ref(rows[2])] }),
  )
  assert.deepEqual(view().tasks, rows)
})
test('批量移动必须同范围、最新修订且全部成功', () => {
  const { add, call, view } = fixture()
  const a = add('甲'),
    b = add('乙'),
    h = add('隐藏', other)
  const move = (items, ctx) => call('batch-move', { ...batch(items), target: 'workspace' }, ctx)
  assert.throws(() => move([a, b], tool))
  assert.throws(() => move([a, h]))
  assert.throws(() => move([a, a]))
  assert.deepEqual(view().tasks, [a, b])
  move([a, b])
  assert.deepEqual(view().tasks, [])
  assert.deepEqual(
    call('list', { scope: 'workspace' }).tasks.map((t) => t.title),
    ['甲', '乙', '隐藏'],
  )
})
test('撤销仅限原范围页面、限时且只生效一次，保留删除之后的并发变更', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const { call, store, view, add } = fixture()
  const a = add('甲'),
    b = add('乙'),
    c = add('丙')
  call('batch-delete', batch([c, a]), tool)
  const undo = view().undo
  assert.equal(undo.count, 2)
  assert.equal(call('list', {}, tool).undo, undefined)
  assert.equal(call('list', {}, other).undo, undefined)
  assert.throws(() => call('undo', undo, other))
  assert.throws(() => call('undo', undo, tool))
  assert.throws(() => call('undo', { ...undo, scope: 'all' }))
  const changed = call('edit', { ...ref(b), title: '变更', due: '' })
  const d = add('丁')
  store.full = true
  assert.throws(() => call('undo', undo), /disk full/)
  store.full = false
  call('undo', undo)
  const rows = view().tasks
  assert.deepEqual(
    rows.map((t) => t.title),
    ['甲', '变更', '丙', '丁'],
  )
  assert.deepEqual([rows[1], rows[3]], [changed, d])
  assert.throws(() => call('delete', ref(a)))
  assert.throws(() => call('undo', undo))
  call('delete', ref(d))
  const late = view().undo
  t.mock.timers.tick(120001)
  assert.throws(() => call('undo', late))
  assert.equal(view().undo, undefined)
})

import { deadline, boardView, dateLabel } from '../plugins/todo/board.js'
test('跨年快捷日期、工作状态互斥、折叠完成项但显示搜索或日期命中', () => {
  const now = new Date(2026, 11, 31, 23, 50)
  assert.equal(deadline(15, now), '2027-01-01T00:05')
  assert.equal(deadline(60, now), '2027-01-01T00:50')
  assert.equal(deadline('tomorrow', now), '2027-01-01T09:00')
  const tasks = [
    { completedAt: 'yes', due: '2026-12-31T22:00', title: '甲', result: '找到' },
    { work: 'review', due: '' },
    { work: 'active', due: '' },
    { due: '' },
  ]
  const rows = (opts = {}) =>
    boardView(tasks, { folded: ['done'], query: '', ...opts }).sections.map((s) => [s.key, s.closed])
  assert.deepEqual(rows(), [
    ['active', false],
    ['review', false],
    ['pending', false],
    ['done', true],
  ])
  for (const opts of [{ filter: 'done' }, { query: '找到' }, { day: '2026-12-31' }])
    assert.deepEqual(rows(opts), [['done', false]])
  assert.deepEqual(rows({ filter: 'pending' }), [['pending', false]])
})

const reorder = (view, items, position) => ({
  ...batch(items),
  position,
  queue_revision: view.queue_revision,
})
test('多项按原序成组定位，保留跨会话与完成项位置，撤销只还原顺序', () => {
  const { call, store, add, view } = fixture()
  const a = add('甲'),
    h = add('隐藏', other),
    b = add('乙'),
    c = add('丙'),
    d = add('丁')
  call('complete', ref(c))
  const request = reorder(view(), [d, b], 1)
  assert.ok(request.queue_revision)
  assert.equal(call('reorder', request, tool).moved, true)
  assert.deepEqual(
    store.saved.map((t) => t.title),
    ['乙', '隐藏', '丁', '丙', '甲'],
  )
  const token = view().sortUndo
  assert.ok(token)
  assert.equal(call('list', {}, tool).sortUndo, undefined)
  assert.throws(() => call('undo-sort', token, tool))
  assert.throws(() => call('undo-sort', token, other))
  assert.throws(() => call('reorder', request, tool))
  call('edit', { ...ref(h), title: '保留修改', due: '' }, other)
  store.full = true
  assert.throws(() => call('undo-sort', token), /disk full/)
  store.full = false
  call('undo-sort', token)
  assert.deepEqual(
    store.saved.map((t) => t.title),
    ['甲', '保留修改', '乙', '丙', '丁'],
  )
  assert.throws(() => call('undo-sort', token))
  assert.throws(() => call('complete', ref(a)))
})
test('过期队列、越权、越界、重复、完成项、无效位置均原子拒绝', () => {
  const { call, add, view } = fixture()
  const a = add('甲'),
    b = add('乙'),
    h = add('不可见', other)
  const stale = reorder(view(), [b], 1)
  const c = add('丙')
  call('complete', ref(c))
  const d = add('丁')
  const before = view()
  for (const args of [
    stale,
    ...[0, 4, 1.5, '2', null].map((p) => reorder(before, [b], p)),
    ...[[h], [c], [b, b], [], [a, b]].map((rows) => reorder(before, rows, 3)),
    { ...reorder(before, [a], 2), queue_revision: undefined },
  ])
    assert.throws(() => call('reorder', args, tool))
  assert.deepEqual(view(), before)
  assert.equal(call('reorder', reorder(before, [a], 1), tool).moved, false)
  assert.deepEqual(view(), before)
  call('reorder', reorder(before, [a], 3), tool)
  const token = view().sortUndo
  const last = view().tasks.find((t) => t.id === d.id)
  call('edit', { ...ref(last), title: '新内容', due: '' })
  assert.throws(() => call('undo-sort', token))
  assert.equal(view().sortUndo, undefined)
})
test('拖拽、相邻移动共用最近一次排序撤销，120 秒过期', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const { call, add, view } = fixture()
  const a = add('甲'),
    b = add('乙')
  call('sort', { ...ref(b), index: 0, queue: [a, b].map(ref) })
  const first = view().sortUndo
  assert.ok(first)
  const [x, y] = view().tasks
  call('order', { ...ref(x), direction: 1, neighbor: y.id, neighborRevision: y.revision })
  assert.throws(() => call('undo-sort', first))
  const second = view().sortUndo
  assert.ok(second)
  t.mock.timers.tick(120001)
  assert.equal(view().sortUndo, undefined)
  assert.throws(() => call('undo-sort', second))
})
test('今天包含今日完成，逾期排除完成项，无期限可叠加状态和关键词', () => {
  const tasks = [
    { title: '甲', due: '2027-01-01T09:00' },
    { title: '乙', due: '2027-01-01T08:00', completedAt: 'yes' },
    { title: '丙', due: '2026-12-31T23:00' },
    { title: '丁', due: '' },
    { title: '戊', due: '', work: 'active' },
  ]
  const list = (quick, extra = {}) =>
    boardView(tasks, { quick, query: '', folded: ['done'], now: new Date(2027, 0, 1, 9), ...extra }).sections.flatMap(
      (g) => (g.closed ? [] : g.rows.map((t) => t.title)),
    )
  assert.deepEqual(list('today'), ['甲', '乙'])
  assert.deepEqual(list('late'), ['甲', '丙'])
  assert.deepEqual(list('none', { filter: 'pending', query: '丁' }), ['丁'])
})

test('普通对话误传完整目标序列或参考项时明确纠正，不写入也不生成撤销', () => {
  const { call, add, store, view } = fixture()
  const a = add('甲'), b = add('乙'), c = add('丙')
  const before = view()
  const saved = store.saved
  for (const [items, reason] of [[[c, a, b], 'all_selected'], [[b, a], 'block_in_place'], [[a], 'already_in_place']]) {
    const result = call('reorder', reorder(before, items, 1), tool)
    assert.equal(result.moved, false)
    assert.equal(result.reason, reason)
    assert.match(result.hint, /未改变/)
    if (items.length > 1) assert.match(result.hint, /move_id.*move_revision.*参考项/)
    assert.equal(store.saved, saved)
    assert.deepEqual(view(), before)
  }
})

test('单项移动只认目标 ID 和修订，旧队列、越权与混用均不写入，空操作保留撤销', () => {
  const { call, add, store, view } = fixture()
  const a = add('甲'), b = add('乙'), c = add('丙'), hidden = add('其他对话', other)
  const one = (t, position = 1) => ({
    move_id: t.id, move_revision: t.revision, position, queue_revision: view().queue_revision,
  })
  const args = one(c)
  const saved = store.saved
  for (const invalid of [
    one(hidden), one(c, 4), one(c, 1.5), { ...args, move_revision: b.revision },
    { ...args, scope: 'workspace' }, { ...args, unknown: true },
  ]) assert.throws(() => call('reorder', invalid, tool))
  for (const selection of [{}, {move_id: c.id}, {move_revision: c.revision}, {...args, ...batch([a])}]) {
    const rejected = call('reorder', {position: 1, queue_revision: args.queue_revision, ...selection}, tool)
    assert.equal(rejected.moved, false)
    assert.equal(rejected.reason, 'invalid_selection')
    assert.match(rejected.hint, /move_id.*move_revision.*items_json/)
  }
  assert.equal(store.saved, saved)
  assert.deepEqual(call('reorder', args, tool), { moved: true, ids: [c.id], position: 1 })
  assert.deepEqual(view().tasks.map(t => t.title), ['丙','甲','乙'])
  assert.throws(() => call('reorder', args, tool))
  const token = view().sortUndo
  assert.equal(call('reorder', one(view().tasks[0]), tool).reason, 'already_in_place')
  assert.deepEqual(view().sortUndo, token)
  call('undo-sort', token)
  assert.deepEqual(view().tasks.map(t => t.title), ['甲','乙','丙'])
})

test('检索和日期限定各状态计数，切换状态不抹掉其他命中，筛选临时展开', () => {
  const tasks = [
    { title: '排期', due: '2027-01-01T12:00' },
    { title: '设计', due: '2027-01-01T11:00', result: '已更新排期', work: 'review' },
    { title: '排期归档', due: '', completedAt: 'yes' },
    { title: '汇总', due: '' },
  ]
  const opts = { query: ' 排期 ', quick: 'today', filter: 'pending', folded: ['pending'], now: new Date(2027, 0, 1, 14) }
  const view = boardView(tasks, opts)
  assert.deepEqual(view.counts.map(([, , n]) => n), [2, 0, 1, 1, 0])
  assert.equal(view.matched, 1)
  assert.equal(view.sections[0].closed, false)
  assert.equal(view.overdue, 2)
  const empty = boardView(tasks, { ...opts, filter: 'done' })
  assert.equal(empty.matched, 0)
  assert.deepEqual(empty.counts, view.counts)
  assert.deepEqual(empty.sections, [])
  const reset = boardView(tasks, { query: '', folded: opts.folded, now: opts.now })
  assert.equal(reset.sections.find((s) => s.key === 'pending').closed, true)
  assert.equal(reset.matched, 4)
})

test('截止标签使用本地日历，跨年保留明天，较远的日期保留年份', () => {
  const now = new Date(2026, 11, 31, 23, 59)
  assert.equal(dateLabel('2026-12-31T21:00', now), '今天 21:00')
  assert.equal(dateLabel('2027-01-01T09:00', now), '明天 09:00')
  assert.equal(dateLabel('2027-03-05T09:00', now), '2027-03-05 09:00')
})
