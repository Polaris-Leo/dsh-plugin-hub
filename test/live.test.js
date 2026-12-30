import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { Hub, endpoint } from '../framework/index.js'
import { Service } from '../framework/runtime.js'
import { Changes } from '../framework/events.js'
import { Feed, dataKey } from '../framework/live.js'

test('订阅只允许所有者，连接、调用和框架关闭均释放等待者', async () => {
  const hub = new Hub('.')
  const handle = endpoint(hub, () => false)
  const disconnected = new AbortController()
  const owner = { principal: { kind: 'owner' }, signal: disconnected.signal }
  const watch = (cursor, signal, peer = owner) => handle('watch', { cursor }, signal, peer)
  assert.equal((await watch(null, undefined, { principal: { kind: 'guest' } })).ok, false)
  const initial = await watch()
  assert.equal(initial.ok, true)
  assert.equal(initial.value.changes, null)
  for (const what of ['call', 'peer', 'shutdown']) {
    const ctrl = new AbortController()
    const promise = watch(initial.value.cursor, ctrl.signal, {
      ...owner,
      signal: what === 'peer' ? owner.signal : undefined,
    })
    assert.equal(hub.events.waiting.size, 1)
    if (what === 'peer') disconnected.abort()
    else if (what === 'call') ctrl.abort()
    else await hub.dispose()
    assert.equal((await promise).ok, false)
    assert.equal(hub.events.waiting.size, 0)
  }
})

test('进程切换和过期游标需要完整快照，慢客户端能够补读，事件历史有界', async () => {
  const changes = new Changes()
  const { cursor } = await changes.watch()
  const missed = changes.watch(cursor)
  changes.publish({ type: 'library' })
  changes.publish({ type: 'reminders' })
  assert.deepEqual((await missed).changes, [{ type: 'library' }, { type: 'reminders' }])
  assert.equal((await new Changes().watch(cursor)).changes, null)
  for (let i = 0; i < 130; i++) changes.publish({ type: 'library' })
  assert.equal((await changes.watch(cursor)).changes, null)
  assert.equal(changes.history.length, 128)
})

test('按模块与修订隔离通知，同批事件合并，单个回调失败不影响其他订阅', () => {
  const feed = new Feed()
  const seen = []
  const key = dataKey('sample', 'r1')
  feed.on(key, () => {
    throw Error()
  })
  const off = feed.on(key, () => seen.push('sample'))
  feed.on(dataKey('other', 'r1'), () => seen.push('other'))
  feed.on(dataKey('sample', 'r2'), () => seen.push('updated'))
  const change = { type: 'data', id: 'sample', localRevision: 'r1' }
  feed.dispatch([change, change])
  off()
  feed.dispatch([change])
  feed.dispatch(null)
  assert.deepEqual(seen, ['sample', 'other', 'updated'])
})

test('多个订阅共用一次待命，断线时取消旧请求，重连补读，卸载后无残留请求', async () => {
  const feed = new Feed()
  const changes = new Changes()
  let read = 0,
    calls = 0,
    connected = true,
    reset
  const connection = {
    generation: {
      getSnapshot: () => connected,
      subscribe(fn) {
        reset = fn
        return () => {
          reset = null
        }
      },
    },
    rpc: {
      async call(channel, action, { cursor }, signal) {
        assert.equal(action, 'watch')
        calls++
        return { ok: true, value: await changes.watch(cursor, signal) }
      },
    },
  }
  feed.on(dataKey('sample', 'r1'), () => read++)
  feed.on(dataKey('other', 'r2'), () => {})
  const states = []
  const stop = feed.start(connection, (ok) => states.push(ok))
  await nextTurn()
  assert.equal(read, 1)
  assert.equal(calls, 2)
  const item = { type: 'data', id: 'sample', localRevision: 'r1' }
  changes.publish(item)
  await nextTurn()
  assert.equal(read, 2)
  assert.equal(changes.waiting.size, 1)
  connected = false
  reset()
  assert.equal(changes.waiting.size, 0)
  changes.publish(item)
  connected = true
  reset()
  await nextTurn()
  assert.equal(read, 3)
  assert.equal(states.at(-1), true)
  stop()
  await nextTurn()
  assert.equal(changes.waiting.size, 0)
  assert.equal(reset, null)
  assert.equal(read, 3)
})

test('通用服务能够主动通知内存状态，失败的存储不产生事件，同步通知合并', async (t) => {
  const service = new Service(
    `export function activate(store) {
    return (method) => {
      if (method === 'invalid') store.write(1n)
      if (method === 'notify') {store.invalidate();store.invalidate()}
      return 1
    }
  }`,
    'demo',
    'unused',
  )
  t.after(() => service.stop())
  await service.ready
  const seen = []
  service.notify = (type) => seen.push(type)
  await assert.rejects(service.request('invalid'))
  assert.deepEqual(seen, [])
  await service.request('notify')
  await service.request('read')
  assert.deepEqual(seen, ['data'])
})

test('服务初始化后的异步状态在首次请求前也能通知', { timeout: 2000 }, async (t) => {
  const service = new Service(
    `export function activate(store) {
    setTimeout(() => store.invalidate(), 20)
    return () => 1
  }`,
    'timer',
    'unused',
  )
  t.after(() => service.stop())
  const event = new Promise((resolve) => {
    service.notify = resolve
  })
  await service.ready
  assert.equal(await event, 'data')
})

test('工作台和会话入口共享连接，后来的版本检查优先且关闭后丢弃延迟结果', async () => {
  const { createClientFeed } = await import('../framework/live.js')
  const reads = []
  let signal, watches = 0
  const client = createClientFeed({ rpc: {
    call(path, action, args, abort) {
      if (action === 'library') return new Promise(resolve => reads.push(value => resolve({ ok: true, value })))
      watches++
      signal = abort
      return new Promise(resolve => abort.addEventListener('abort', resolve))
    },
  } }, x => x)
  const off = client.subscribe(() => {})
  const close = client.subscribe(() => {})
  assert.equal(watches, 1)
  const changed = () => client.feed.dispatch([{ type: 'library' }])
  changed()
  changed()
  reads[1]('new')
  reads[0]('stale')
  await nextTurn()
  assert.equal(client.getSnapshot().row, 'new')
  off()
  assert.equal(signal.aborted, false)
  changed()
  close()
  assert.equal(signal.aborted, true)
  reads[2]('old')
  await nextTurn()
  assert.equal(client.getSnapshot().row, undefined)
})
