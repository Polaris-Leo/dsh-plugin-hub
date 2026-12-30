import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { marketRows, libraryRows, primary, size } from '../framework/view.js'
const rows = [
  {
    id: 'one',
    title: '插件 A',
    description: 'JSON',
    status: 'update',
    managed: true,
    enabled: true,
    removable: true,
  },
  { id: 'two', title: '扩展 B', description: '文本', status: 'current', managed: true, enabled: false },
  { id: 'three', title: '工具 C', description: 'JSON', status: 'new' },
  { id: 'four', title: '扩展 D', description: '', status: 'conflict' },
]
test('分类统计只包含搜索命中的本市场子插件，空白搜索回到完整目录', () => {
  assert.deepEqual(libraryRows(rows, ' json '), [rows[0]])
  assert.deepEqual(marketRows(rows, 'all', '  ').counts, { all: 4, new: 1, update: 1 })
  assert.deepEqual(marketRows(rows, 'update', '插件').rows, [rows[0]])
  assert.deepEqual(libraryRows(rows, 'two'), [rows[1]])
  assert.deepEqual(marketRows(rows, 'update', 'two').rows, [])
})
test('按实际状态提供操作，打开入口缺失时保留管理，外部包不接管', () => {
  assert.deepEqual(
    rows.map((r) => primary(r, true)),
    ['update', 'enable', 'install', null],
  )
  assert.equal(primary({ ...rows[1], enabled: true }, false), null)
  assert.equal(primary({ ...rows[1], enabled: true }, true), 'open')
  assert.equal(size(2048), '2 KB')
  assert.equal(size(undefined), '')
})
test('批量更新只覆盖当前可见、可管理并已选择的更新项', async () => {
  const { candidates, applyUpdates } = await import('../framework/view.js')
  const options = [...rows, { ...rows[0], id: 'last' }, { ...rows[0], id: 'protected', removable: false }]
  assert.deepEqual(
    candidates(options).map((r) => r.id),
    ['one', 'last'],
  )
  assert.deepEqual(
    candidates(marketRows(options, 'all', 'last').rows).map((r) => r.id),
    ['last'],
  )
  const calls = []
  const summary = await applyUpdates(
    candidates(options),
    async (r) => {
      calls.push(r.id)
      if (r.id === 'one') throw Error('安装失败')
      return '完成'
    },
    () => false,
  )
  assert.deepEqual(calls, ['one', 'last'])
  assert.equal(summary.done, 1)
  assert.deepEqual(summary.failures, ['插件 A（one）安装失败'])
  const stopped = await applyUpdates(
    candidates(options),
    async () => {
      throw Error('不会执行')
    },
    () => true,
  )
  assert.equal(stopped.skipped, 2)
})

test('首页优先展示置顶项，市场只按目录展示并支持单独查看待安装项', async () => {
  const input = [
    ...rows.slice(0, 3),
    { id: 'local', managed: true, enabled: true, status: 'orphan', pinned: true },
  ]
  assert.deepEqual(
    libraryRows(input, '').map((r) => r.id),
    ['local', 'one', 'two'],
  )
  assert.deepEqual(
    libraryRows(input, 'Json').map((r) => r.id),
    ['one'],
  )
  assert.deepEqual(
    marketRows(input, 'all', '').rows.map((r) => r.id),
    ['one', 'two', 'three'],
  )
  assert.deepEqual(
    marketRows(input, 'new', '').rows.map((r) => r.id),
    ['three'],
  )
  assert.deepEqual(
    marketRows(input, 'update', '').rows.map((r) => r.id),
    ['one'],
  )
})
test('切换器只列出已启用的界面，隐藏工具、技能和异常模块，更新时释放旧状态', async () => {
  const { switchable, retained } = await import('../framework/view.js')
  const ui = { ...rows[0], type: 'ui', installedType: 'ui', localRevision: 'a' }
  const service = { ...ui, id: 'timer', installedType: 'service' }
  const items = [
    ui,
    service,
    { ...ui, id: 't', installedType: 'tool' },
    { ...ui, id: 's', installedType: 'skill' },
    { ...ui, id: 'x', enabled: false },
    { ...ui, id: 'y', broken: true },
  ]
  assert.deepEqual(
    switchable(items).map((x) => x.id),
    ['one', 'timer'],
  )
  assert.deepEqual(retained([ui, service], [{ ...ui, localRevision: 'b' }, service]), [service])
})

test('只为可恢复的本地异常提供重新加载，市场更新优先', () => {
  const failed = { ...rows[0], status: 'broken', broken: true, canReload: true }
  assert.equal(primary(failed, true), 'reload')
  assert.equal(primary({ ...failed, canReload: false }, true), null)
  assert.equal(primary({ ...failed, status: 'update' }, true), 'update')
  assert.equal(primary({ ...failed, managed: false }, true), null)
})

test('会话入口只允许框架声明、版本匹配且可用的上下文页面', async () => {
  const { sessionPanel } = await import('../framework/view.js')
  const spec = { id: 'tasks', minimum: '1.8.0' }
  const row = { id: 'tasks', installed: '1.10.0', enabled: true, managed: true,
    installedCapabilities: { ui: true, service: true, context: true } }
  const pick = patch => sessionPanel({ writable: true, items: [{ ...row, ...patch }] }, spec)
  assert.deepEqual(pick({}), row)
  for (const patch of [{ id: 'other' }, { broken: true }, { enabled: false }, { installed: '1.7.9' },
    { installedCapabilities: { ui: true } }, { managed: false }]) assert.equal(pick(patch), undefined)
  assert.equal(sessionPanel({ writable: false, items: [row] }, spec), undefined)
  assert.equal(sessionPanel({ writable: true, items: [row] }), undefined)
})
