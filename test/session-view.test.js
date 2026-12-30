import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { projectSession, createSessionView, bindSessionCall } from '../framework/session-view.js'

const none = { sessionId: '', workspaceId: '', sessionTitle: '', workspaceTitle: '' }
function sessions(id) {
  const row = (key) => ({
    id: key, displayTitle: '对话' + key, cwd: '/same',
    retainedBy: key === id ? { mainView: 1 } : { recentView: 1 },
  })
  return { phase: 'ready', byId: { a: row('a'), b: row('b') } }
}
const spaces = {
  phase: 'ready',
  items: [
    { workspaceId: 'x', title: '甲', sessionIds: ['a'], path: '/same' },
    { workspaceId: 'y', title: '乙', sessionIds: ['b'], path: '/same' },
  ],
}
function store(value) {
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    set(next) {
      value = next
      for (const fn of listeners) fn()
    },
    listeners,
  }
}

test('按本窗口主视图和成员关系投影，不用最近访问、路径、标题或全局缓存猜测', () => {
  const source = sessions('b')
  const expected = { sessionId: 'b', sessionTitle: '对话b', workspaceId: 'y', workspaceTitle: '乙' }
  assert.deepEqual(projectSession(source, spaces), expected)
  assert.deepEqual(projectSession(source), { ...expected, workspaceId: '', workspaceTitle: '' })
  assert.deepEqual(projectSession({ ...source, phase: 'pending' }, spaces), none)
  assert.deepEqual(projectSession(sessions(), spaces), none)
  source.byId.a.retainedBy.mainView = 1
  assert.deepEqual(projectSession(source, spaces), none)
})

test('子对话保留自身标识，从父对话获取工作区，异常归属不猜测', () => {
  const source = sessions()
  source.byId.child = {
    id: 'child', origin: 'subagent', parentId: 'a', retainedBy: { mainView: 1 }, displayTitle: '计划',
  }
  assert.deepEqual(projectSession(source, spaces), {
    sessionId: 'child', sessionTitle: '计划', workspaceId: 'x', workspaceTitle: '甲',
  })
  assert.equal(projectSession(source, { ...spaces, phase: 'pending' }).workspaceId, '')
  assert.equal(projectSession(source, { ...spaces, state: 'error' }).workspaceId, '')
  source.byId.a = { ...source.byId.a, origin: 'side', parentId: 'child' }
  assert.equal(projectSession(source, { ...spaces, items: [] }).workspaceId, '')
  assert.equal(projectSession(sessions('a'), { ...spaces, items: [...spaces.items, spaces.items[0]] }).workspaceId, '')
})

test('按需订阅并释放可选控制器，两个窗口独立，重命名响应且无关事件不改变快照', () => {
  const left = createSessionView(), right = createSessionView()
  const first = store(sessions('a')), other = store(sessions('b')), workspaces = store(spaces)
  const observed = []
  const off = left.subscribe(() => observed.push(left.getSnapshot()))
  assert.deepEqual(left.getSnapshot(), none)
  const unbind = left.bind('sessions', first)
  left.bind('workspaces', workspaces)
  right.bind('sessions', other)
  right.bind('workspaces', workspaces)
  assert.equal(other.listeners.size, 0)
  const before = left.getSnapshot()
  assert.equal(before.workspaceId, 'x')
  assert.equal(right.getSnapshot().workspaceId, 'y')
  first.set(sessions('a'))
  assert.equal(left.getSnapshot(), before)
  const renamed = sessions('a')
  renamed.byId.a.displayTitle = '新标题'
  first.set(renamed)
  assert.equal(observed.at(-1).sessionTitle, '新标题')
  workspaces.set({ ...spaces, items: [] })
  assert.equal(left.getSnapshot().workspaceId, '')
  unbind()
  assert.equal(first.listeners.size, 0)
  assert.deepEqual(left.getSnapshot(), none)
  left.bind('sessions', other)
  assert.equal(left.getSnapshot().sessionId, 'b')
  off()
  assert.equal(other.listeners.size + workspaces.listeners.size, 0)
})

test('调用仅发送两个 ID，参数保持独立，旧页面回调不得转写新对话', async () => {
  const view = createSessionView(), list = store(sessions('a'))
  view.bind('sessions', list)
  view.bind('workspaces', store(spaces))
  const requests = []
  const call = bindSessionCall((...args) => requests.push(args), view, 'a', 'x')
  const payload = { title: '任务' }
  await call('create', payload)
  assert.deepEqual(requests, [['call', 'create', payload, { sessionId: 'a', workspaceId: 'x' }]])
  list.set(sessions('b'))
  await assert.rejects(call('create', payload), /切换/)
  assert.equal(requests.length, 1)
})

test('右栏草稿仅属于同一标签、对话与安装修订，关闭后清空', async () => {
  const { createTabDrafts } = await import('../framework/session-view.js')
  const drafts = createTabDrafts()
  const a = new AbortController(), b = new AbortController()
  const first = drafts(a.signal, 'A', 'v1')
  first.set('draft', 'input')
  assert.equal(drafts(b.signal, 'A', 'v1').size, 0)
  assert.equal(drafts(a.signal, 'A', 'v1').get('draft'), 'input')
  assert.equal(drafts(a.signal, 'B', 'v1').size, 0)
  assert.equal(first.size, 0)
  drafts(a.signal, 'B', 'v1').set('x', 1)
  const latest = drafts(a.signal, 'B', 'v2')
  assert.equal(latest.size, 0)
  latest.set('x', 2)
  a.abort()
  assert.equal(latest.size, 0)
})
