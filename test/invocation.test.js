import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Hub, endpoint } from '../framework/index.js'
import { Contributions } from '../framework/contributions.js'
import { Service } from '../framework/runtime.js'

const echo = 'export function activate(){return (...args)=>args}'
const tool = (sessionId, workspaceId) => ({ source: 'tool', sessionId, workspaceId })
const ui = (sessionId, workspaceId) => ({ source: 'ui', sessionId, workspaceId })
const session = (id, origin, parentSession) => ({
  id, header: { id, origin, parentSession, cwd: '/shared' },
})

async function setup(t, context = true) {
  const workspaces = [
    { id: 'default', sessionIds: ['a', 'b'] },
    { id: 'project', sessionIds: ['c'] },
  ]
  const sessions = new Map()
  const registry = { list: () => workspaces }
  const ctx = {
    get: (name) => ({ workspaceRegistry: registry, sessions })[name],
    skills: { registerProvider() {} },
    tools: { register(def) { tools.push(def); return () => {} } },
  }
  const tools = []
  const capabilities = {
    service: true,
    ...(context ? { context } : {}),
    skills: [],
    tools: [
      { id: 'echo', method: 'echo', parameters: { key: 'string', flag: 'boolean' }, optional: ['flag'] },
      { id: 'standalone', parameters: {} },
    ],
  }
  const item = { type: 'bundle', id: 'probe', sha256: 'hash', capabilities }
  const record = { item, enabled: true, data: { tools: [null, echo] } }
  const hub = new Hub('.')
  hub.extensions = new Contributions(ctx)
  hub.active = async () => record
  const service = new Service(echo, item.sha256, 'unused')
  hub.running.set(item.id, service)
  t.after(() => hub.dispose())
  await service.ready
  hub.extensions.replace(item.id, record, service)
  const invoke = (session, args = { key: 'ok' }, index = 0) =>
    tools[index].execute(args, {
      signal: AbortSignal.timeout(2000),
      agent: session && { session, id: session.id, ctx },
    }).then(JSON.parse)
  const call = (context, args = {}) => hub.call({ id: item.id, method: 'echo', args, context })
  return { invoke, tools, call, registry, workspaces, sessions, hub }
}

test('registered tools resolve each invocation independently and ignore cwd, host secrets and caller metadata', async (t) => {
  const { invoke, registry, workspaces, sessions } = await setup(t)
  const side = session('side', 'side', 'a')
  sessions.set(side.id, side)
  const contexts = await Promise.all([
    session('a'), session('c'), undefined, side, session('child', 'subagent', 'side'),
    session('fork', undefined, 'a'), session('c', 'rewind', 'b'), session('unknown'),
  ].map(async (s) => (await invoke(s))[2]))
  assert.deepEqual(contexts, [
    tool('a', 'default'), tool('c', 'project'), tool('', ''), tool('side', 'default'),
    tool('child', 'default'), tool('fork', ''), tool('c', 'project'), tool('unknown', ''),
  ])
  workspaces[0].sessionIds.shift()
  workspaces[1].sessionIds.push('a')
  assert.deepEqual((await invoke(session('a')))[2], tool('a', 'project'))
  workspaces[0].sessionIds.push('a')
  assert.deepEqual((await invoke(session('a')))[2], tool('a', ''))
  workspaces[0].sessionIds.pop()
  registry.resolveBySession = (id) => id === 'a' ? { id: 'moved' } : undefined
  assert.deepEqual((await invoke(session('a')))[2], tool('a', 'moved'))
  const loop = session('loop', 'subagent', 'loop')
  sessions.set(loop.id, loop)
  assert.deepEqual((await invoke(loop))[2], tool('loop', ''))
})

test('optional parameters keep their declared types and additional model arguments cannot spoof context', async (t) => {
  const { invoke, tools } = await setup(t)
  assert.deepEqual(tools[0].parameters.required, ['key'])
  assert.equal(tools[0].parameters.additionalProperties, false)
  const args = { key: 'ok', flag: false }
  assert.deepEqual(await invoke(session('a'), args), ['echo', args, tool('a', 'default')])
  for (const bad of [
    {}, { flag: true }, { key: 'ok', flag: 0 }, { key: 'ok', flag: null },
    { key: 'ok', context: ui('a', 'default') }, { key: 'ok', sessionId: 'a' },
  ]) await assert.rejects(invoke(session('c'), bad), /工具参数不匹配/)
})

test('only opted-in services receive owner UI context and existing services keep the two-argument contract', async (t) => {
  const { call, invoke, hub } = await setup(t)
  assert.deepEqual(await call(), ['echo', {}, ui('', '')])
  assert.deepEqual(await call({ workspaceId: 'project' }), ['echo', {}, ui('', 'project')])
  const context = { source: 'tool', sessionId: 'a', workspaceId: 'default', secret: 'omit' }
  assert.deepEqual(await call(context), ['echo', {}, ui('a', 'default')])
  await assert.rejects(call({ sessionId: 'a', workspaceId: 'project' }))
  await assert.rejects(call({ sessionId: { id: 'a' } }))
  const rpc = endpoint(hub, () => true)
  const denied = await rpc('call', { context, method: 'echo' }, undefined, { principal: { kind: 'guest' } })
  assert.equal(denied.ok, false)
  assert.deepEqual(await invoke(session('a'), {}, 1), ['run', {}])
  const legacy = await setup(t, false)
  assert.deepEqual(await legacy.invoke(session('a')), ['echo', { key: 'ok' }])
  assert.deepEqual(await legacy.call(context), ['echo', {}])
})
