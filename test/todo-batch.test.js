import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { activate } from '../plugins/todo/host.js'

const overdue = '2021-06-01T12:00'
const task = (title, due = '') => ({ title, due })
const target = ({ id, revision }) => ({ id, revision })
const original = { id: 'original', ...task('保留'), createdAt: '2020-01-01T08:00', completedAt: null }

function setup(initial = [original]) {
  let saved = structuredClone(initial)
  const env = { writes: 0, reminders: [] }
  env.restart = () => {
    env.call = activate({
      read: () => structuredClone(saved),
      write(next) {
        if (env.full) throw Error('disk full')
        saved = structuredClone(next)
        env.writes++
      },
      remind: (text) => env.reminders.push(text),
    })
  }
  env.restart()
  env.batch = (action, items) => env.call('batch-' + action, { items_json: JSON.stringify(items) })
  env.list = () => env.call('list').tasks
  env.state = () => structuredClone({ saved, tasks: env.list(), writes: env.writes, reminders: env.reminders })
  env.reject = (action, items, pattern) => {
    const before = env.state()
    assert.throws(() => env.batch(action, items), pattern)
    assert.deepEqual(env.state(), before)
  }
  return env
}

test('单条改名或批量改期后改回原值，跨重启仍拒绝旧的删除请求', () => {
  const env = setup()
  const [old] = env.list()
  const edited = env.call('edit', { ...target(old), ...task('临时') })
  const restored = env.call('edit', { ...target(edited), ...task(old.title) })
  assert.notEqual(restored.revision, old.revision)
  assert.throws(() => env.call('delete', target(old)))
  const changed = env.batch('edit', [{ ...target(restored), ...task(old.title, overdue) }]).results[0]
  const back = env.batch('edit', [{ ...target(changed), ...task(old.title) }]).results[0]
  env.restart()
  assert.deepEqual(env.list(), [back])
  assert.deepEqual(back, { ...old, revision: back.revision })
  assert.notEqual(back.revision, restored.revision)
  env.reject('delete', [target(restored)])
})

test('批量请求严格限制参数、结构、字段、重复目标、数量与总容量', () => {
  const env = setup()
  const before = env.state()
  const items_json = JSON.stringify([task('有效')])
  for (const args of [
    null, {}, { items_json, extra: 1 }, { items_json: [task('意外')] },
    { items_json: '{' }, { items_json: ' '.repeat(32768) + items_json },
  ]) assert.throws(() => env.call('batch-create', args))
  for (const invalid of [
    null, {}, [], [null], [[]], [true], ['无标题'], [{ title: '没有期限字段' }],
    [task('同名'), task(' 同名 ')], [task('A'), task('B', '2023-02-29T23:30')],
    [task('A'), task('  ')], [task('A'), task(123)], [task('A'), task('x'.repeat(161))],
    [task('A'), task('B', null)], [task('A'), { ...task('B'), id: 'original' }],
    Array.from({ length: 21 }, (_, i) => task(String(i))),
  ]) env.reject('create', invalid)
  assert.throws(() => env.call('batch-list', { items_json }))
  assert.deepEqual(env.state(), before)
  const almost = setup(Array.from({ length: 981 }, (_, i) => ({ ...original, id: String(i) })))
  const items = Array.from({ length: 20 }, (_, i) => task('样例' + i))
  almost.reject('create', items)
  assert.equal(almost.batch('create', items.slice(1)).count, 19)
  almost.reject('create', items.slice(0, 1))
  assert.equal(setup().batch('create', items).count, 20)
})

test('各批量动作按最新修订和状态整批校验，尾项失败时无部分写入或提醒', () => {
  const env = setup()
  const created = env.batch('create', [task('重名', overdue), task('重名')]).results
  const [a, b] = created.map(target)
  for (const action of ['edit', 'complete', 'delete', 'reopen']) {
    const selection = action === 'reopen' ? env.batch('complete', [a, b]).results.map(target) : [a, b]
    const row = (ref) => action === 'edit' ? { ...ref, ...task('改动') } : ref
    const [first, second] = selection
    for (const invalid of [
      first, { ...second, id: 'absent' }, { ...second, revision: 'stale' }, { id: second.id },
      { ...second, extra: true }, { ...second, revision: 0 },
    ]) env.reject(action, [row(first), row(invalid)])
    if (action === 'edit') env.reject(action, [row(first), { ...row(second), due: '2025-02-31T00:00' }])
  }
  const [, doneA, doneB] = env.list().map(target)
  const [pending] = env.batch('reopen', [doneB]).results
  env.reject('reopen', [doneA, target(pending)])
  env.reject('complete', [target(pending), doneA])
  env.reject('delete', [doneA, b])
  const after = env.batch('edit', [
    { ...doneA, ...task('已改名', overdue) }, { ...target(pending), ...task('待处理') },
  ])
  assert.ok(after.results[0].completedAt)
  assert.equal(after.results[1].completedAt, null)
  assert.deepEqual(env.list().slice(1), after.results)
  assert.equal(env.reminders.at(-1), '')
})

test('任意批次写盘失败时内存、原始清单和提醒都保持原样，可安全重读', () => {
  const env = setup()
  const create = [task('甲', overdue), task('乙', overdue)]
  const refs = env.batch('create', create).results.map(target)
  const before = env.state()
  const same = refs.map((ref, i) => ({ ...ref, ...create[i] }))
  env.batch('edit', same)
  assert.deepEqual(env.state(), before)
  env.full = true
  env.reject('create', create, /disk full/)
  env.reject('edit', refs.map((ref) => ({ ...ref, ...task('改名') })), /disk full/)
  env.reject('complete', refs, /disk full/)
  env.reject('delete', refs, /disk full/)
  env.full = false
  const done = env.batch('complete', refs).results
  env.full = true
  env.reject('reopen', done.map(target), /disk full/)
  env.restart()
  assert.deepEqual(env.list().slice(1), done)
  assert.deepEqual(env.state().saved[0], original)
})
