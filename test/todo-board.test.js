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
  assert.throws(() => call('sort', { ...ref(rows[0]), index: 2, queue: [ref(rows[0]), ref(a), ref(rows[2])] }))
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

import { deadline, boardRows } from '../plugins/todo/board.js'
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
    boardRows(tasks, { folded: ['done'], query: '', ...opts }).map((s) => [s.key, s.closed])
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
