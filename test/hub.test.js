import '../scripts/isolated-env.mjs'
import identity from '../framework/identity.json' with { type: 'json' }
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Hub, endpoint } from '../framework/index.js'
import { archive, digest, validate, github } from '../framework/catalog.js'

const counter = 'export function activate(){let n=0;return method=>method==="increment"?++n:n}'
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'hub3-')),
    market = join(dir, 'market')
  await mkdir(market)
  const hub = new Hub(dir, dir)
  t.after(async () => {
    await hub.dispose()
    await rm(dir, { recursive: true, force: true })
  })
  async function publish(version = '1.0.0', host = counter) {
    const type = host ? 'service' : 'ui',
      id = 'example'
    const bytes = JSON.stringify({
      api: 1,
      id,
      version,
      type,
      host,
      client: 'export default ()=>()=>null',
      css: '',
    })
    const item = { id, title: '示例', description: 'test', version, type, sha256: digest(bytes) }
    await writeFile(join(market, archive(item)), bytes)
    await writeFile(join(market, 'index.json'), JSON.stringify({ schema: 2, items: [item] }))
    return item
  }
  const row = async () => (await hub.list()).items[0]
  return { dir, market, hub, row, publish }
}
test('empty framework, internal UI only, disable, offline restart and removal', async (t) => {
  const { dir, market, hub, row, publish } = await fixture(t)
  await publish('1.0.0', '')
  assert.equal((await row()).status, 'new')
  await hub.change('install', await row())
  const r = await row()
  assert.match((await hub.open(r)).client, /export default/)
  assert.deepEqual((await readdir(dir)).sort(), ['market', identity.dataDir].sort())
  await hub.change('disable', r)
  await assert.rejects(hub.open(r))
  await assert.rejects(hub.change('remove', r))
  await rm(market, { recursive: true })
  await hub.dispose()
  const next = new Hub(dir, dir)
  await next.start()
  const saved = (await next.list()).items[0]
  assert.equal(saved.status, 'orphan')
  assert.equal(saved.enabled, false)
  await next.change('enable', saved)
  await next.change('remove', (await next.list()).items[0])
  assert.equal((await next.list()).items.length, 0)
  await next.dispose()
})
test('worker survives calls, rolls back broken upgrade, stops and preserves disabled update', async (t) => {
  const { hub, row, publish, dir } = await fixture(t)
  await publish()
  await hub.change('install', await row())
  const r = await row()
  assert.equal(await hub.call({ ...r, method: 'increment' }), 1)
  await publish('1.1.0', 'throw Error("fail")')
  await assert.rejects(hub.change('update', await row()))
  assert.equal(await hub.call({ ...r, method: 'read' }), 1)
  await publish('1.2.0')
  await hub.change('disable', await row())
  assert.equal(hub.running.size, 0)
  await assert.rejects(hub.call({ ...r, method: 'read' }))
  await hub.change('update', await row())
  assert.equal((await row()).enabled, false)
  await hub.change('enable', await row())
  await assert.rejects(hub.call({ ...r, method: 'read' }))
  await hub.dispose()
  const next = new Hub(dir, dir)
  t.after(() => next.dispose())
  await next.start()
  assert.equal(next.running.size, 1)
  await next.change('remove', (await next.list()).items[0])
  assert.equal(next.running.size, 0)
})
test('checksum, concurrent changes, owner and read-only checks', async (t) => {
  const { market, hub, row, publish } = await fixture(t)
  const item = await publish()
  const r = await row()
  await writeFile(join(market, archive(item)), 'tamper')
  await assert.rejects(hub.change('install', r), /校验/)
  const rpc = endpoint(hub, () => false)
  const owner = { principal: { kind: 'owner' } }
  for (const [action, peer] of [
    ['list', {}],
    ['install', owner],
    ['open', {}],
    ['call', owner],
  ]) {
    const result = await rpc(action, r, undefined, peer)
    assert.equal(result.ok, false)
    assert.deepEqual(result.error.details, {})
  }
  await publish()
  const results = await Promise.allSettled([hub.change('install', r), hub.change('install', r)])
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1)
})
test('rejects legacy bundles and invalid identities', () => {
  assert.throws(() => validate({ schema: 1, items: [] }))
  assert.throws(() => github('../invalid'))
  assert.equal(github('https://github.com/foo/bar.git'), 'foo/bar')
})

test('rejects damaged modules individually and removes them without running code', async (t) => {
  const { hub, publish, row } = await fixture(t)
  await publish()
  await hub.change('install', await row())
  const r = await row()
  await hub.dispose()
  await writeFile(hub.path(r.id), 'bad data')
  const broken = await row()
  assert.equal(broken.status, 'broken')
  assert.equal(broken.enabled, false)
  const recovered = new Hub(hub.dir + '/..', hub.local)
  await recovered.start()
  assert.equal(recovered.running.size, 0)
  await assert.rejects(recovered.change('remove', broken), /已变化/)
  const [current] = (await recovered.library()).items
  assert.equal(current.issue, 'damaged')
  await recovered.change('remove', current)
  assert.equal((await recovered.list()).items[0].status, 'new')
  await recovered.dispose()
})
test('headless module with no client and no native registration', async (t) => {
  const { hub, market, row, publish } = await fixture(t)
  const item = await publish()
  const file = join(market, archive(item))
  const data = JSON.parse(await readFile(file))
  data.client = ''
  data.host = 'export function activate(){return method=>method==="run"?"done":null}'
  const bytes = JSON.stringify(data)
  item.sha256 = digest(bytes)
  await writeFile(file, bytes)
  await writeFile(join(market, 'index.json'), JSON.stringify({ schema: 2, items: [item] }))
  await hub.change('install', await row())
  assert.equal((await hub.open(await row())).client, '')
  assert.equal(await hub.call({ ...(await row()), method: 'run' }), 'done')
})

test('已安装页只读本地，市场失效或版本变化时仍展示安装版本并允许打开', async (t) => {
  const { hub, row, publish } = await fixture(t)
  const request = endpoint(hub, () => true)
  const home = async () => (await request('library', {}, undefined, { principal: { kind: 'owner' } })).value
  assert.deepEqual((await home()).items, [])
  await publish()
  await hub.change('install', await row())
  await publish('2.0.0')
  assert.equal((await row()).status, 'update')
  hub.source = async () => assert.fail('首页不应连接市场')
  const [item] = (await home()).items
  assert.equal(item.version, '1.0.0')
  assert.equal(item.status, 'current')
  assert.equal(item.installedType, 'service')
  assert.ok((await hub.open(item)).client)
  assert.equal((await request('library', {}, undefined, {})).ok, false)
  assert.equal('payload' in item, false)
})
test('置顶不重启服务，更新和停用保留置顶，卸载清除置顶', async (t) => {
  const { hub, row, publish } = await fixture(t)
  await publish()
  await hub.change('install', await row())
  const current = await row()
  assert.equal(await hub.call({ ...current, method: 'increment' }), 1)
  await hub.change('pin', current)
  assert.equal(await hub.call({ ...current, method: 'read' }), 1)
  assert.equal((await hub.library()).items[0].pinned, true)
  await publish('1.2.0')
  await hub.change('update', await row())
  await hub.change('disable', await row())
  assert.equal((await row()).pinned, true)
  await hub.change('unpin', await row())
  assert.equal((await row()).pinned, false)
  await hub.change('pin', await row())
  await hub.change('remove', await row())
  await hub.change('install', await row())
  assert.equal((await row()).pinned, false)
})
test('纯 Tool 和 Skill 按需注册，更新替换旧调用，停用卸载及时撤下', async (t) => {
  const { hub, market } = await fixture(t)
  const { Contributions } = await import('../framework/contributions.js')
  const tools = new Map()
  let provider,
    invalidations = 0
  hub.extensions = new Contributions({
    tools: {
      register(def) {
        if (tools.has(def.name)) throw Error()
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    },
    skills: {
      registerProvider(make) {
        provider = make({
          invalidate() {
            invalidations++
          },
          signal: new AbortController().signal,
        })
      },
    },
    emit() {},
  })
  async function write(version) {
    const extensions = []
    for (const type of ['skill', 'tool']) {
      const id = 'example-' + type
      const extra =
        type === 'skill'
          ? { content: 'Example ' + version, host: '' }
          : {
              parameters: { text: 'string' },
              host: 'export function activate(){return (method,args)=>args.text+" ' + version + '"}',
            }
      const bytes = JSON.stringify({ api: 1, id, version, type, client: '', css: '', ...extra })
      const item = { id, type, version, sha256: digest(bytes), description: 'Example', title: id }
      await writeFile(join(market, archive(item)), bytes)
      extensions.push(item)
    }
    await writeFile(join(market, 'index.json'), JSON.stringify({ schema: 2, items: [], extensions }))
  }
  const row = async (type) => (await hub.list()).items.find((r) => r.type === type)
  await write('1.0.0')
  for (const type of ['skill', 'tool']) await hub.change('install', await row(type))
  const tool = tools.get(identity.prefix + '_example_tool')
  const exec = { signal: new AbortController().signal }
  assert.equal(await tool.execute({ text: 'hello' }, exec), 'hello 1.0.0')
  await assert.rejects(tool.execute({ text: true }, exec))
  const [skill] = await provider.list({})
  assert.equal((await provider.get(skill, {})).content, 'Example 1.0.0')
  assert.deepEqual(await provider.list({ host: 'remote' }), [])
  await write('2.0.0')
  for (const type of ['skill', 'tool']) await hub.change('update', await row(type))
  await assert.rejects(tool.execute({ text: 'old' }, exec))
  assert.equal(await provider.get(skill, {}), undefined)
  assert.equal(await tools.get(identity.prefix + '_example_tool').execute({ text: 'hello' }, exec), 'hello 2.0.0')
  for (const type of ['skill', 'tool']) await hub.change('disable', await row(type))
  assert.equal(tools.size, 0)
  assert.deepEqual(await provider.list({}), [])
  for (const type of ['skill', 'tool']) {
    await hub.change('enable', await row(type))
    await hub.change('remove', await row(type))
  }
  assert.ok(invalidations >= 5)
  assert.equal(tools.size, 0)
  assert.deepEqual(await provider.list({}), [])
})

test('后台退出后可离线重新加载，不可重载健康、停用或损坏的模块', async (t) => {
  const { hub, market, publish, row } = await fixture(t)
  await publish('1.0.0', 'export function activate(){return m=>m==="quit"?process.exit(0):"ready"}')
  await hub.change('install', await row())
  await hub.change('pin', await row())
  const local = async () => (await hub.library()).items[0]
  const healthy = await local()
  const installed = await readFile(hub.path(healthy.id))
  await assert.rejects(hub.change('reload', healthy))
  const cursor = hub.events.cursor
  await assert.rejects(hub.call({ ...healthy, method: 'quit' }))
  assert.ok((await hub.events.watch(cursor, AbortSignal.timeout(2000))).changes.some(e => e.type === 'library'))
  const failed = await local()
  assert.equal(failed.issue, 'exited')
  assert.equal(failed.canReload, true)
  assert.equal(failed.broken, true)
  await assert.rejects(hub.change('reload', { ...failed, localRevision: 'old' }))
  const owner = { principal: { kind: 'owner' } }
  assert.equal((await endpoint(hub, () => false)('reload', failed, undefined, owner)).ok, false)
  assert.equal((await endpoint(hub, () => true)('reload', failed, undefined, {})).ok, false)
  await rm(market, { recursive: true })
  const results = await Promise.allSettled([hub.change('reload', failed), hub.change('reload', failed)])
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
  assert.deepEqual(await readFile(hub.path(healthy.id)), installed)
  const recovered = await local()
  assert.notEqual(recovered.localRevision, healthy.localRevision)
  assert.deepEqual({ ...recovered, localRevision: healthy.localRevision }, healthy)
  await assert.rejects(hub.call({ ...healthy, method: 'read' }))
  assert.equal(await hub.call({ ...recovered, method: 'read' }), 'ready')
  await assert.rejects(hub.change('reload', failed))
  await hub.change('disable', await local())
  await assert.rejects(hub.change('reload', await local()))
  await writeFile(hub.path(healthy.id), 'corrupt')
  assert.equal((await local()).canReload, false)
  await assert.rejects(hub.change('reload', await local()))
})

test('后台调用报错不标为退出，超时终止单独提示且不重发请求', async (t) => {
  const { hub, publish, row } = await fixture(t)
  await publish('1.0.0', 'export function activate(){return ()=>{throw Error("sensitive")}}')
  await hub.change('install', await row())
  await assert.rejects(hub.call({ ...await row(), method: 'fail' }))
  assert.equal((await row()).broken, false)
  const worker = hub.running.get('example')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = worker.request('fail')
  t.mock.timers.tick(10000)
  await assert.rejects(pending)
  t.mock.timers.reset()
  assert.equal((await row()).issue, 'timeout')
  assert.equal((await row()).canReload, true)
  assert.equal(worker.pending.size, 0)
})

test('同版本停启、重装和宿主重启后拒绝旧页面，置顶不影响当前页面', async (t) => {
  const { hub, dir, publish, row } = await fixture(t)
  await publish()
  const offer = await row()
  await hub.change('install', offer)
  const first = await row()
  await hub.change('pin', first)
  await hub.change('unpin', first)
  assert.equal((await row()).localRevision, first.localRevision)
  await hub.change('disable', first)
  const disabled = await row()
  await hub.change('enable', disabled)
  await assert.rejects(hub.call({ ...first, method: 'increment' }), /已变化/)
  const second = await row()
  assert.equal(await hub.call({ ...second, method: 'read' }), 0)
  await hub.change('disable', second)
  await assert.rejects(hub.change('enable', disabled), /已变化/)
  await hub.change('enable', await row())
  const removed = await row()
  await hub.change('remove', removed)
  await assert.rejects(hub.change('install', offer), /已变化/)
  await hub.change('install', await row())
  await assert.rejects(hub.change('remove', removed), /已变化/)
  const latest = await row()
  await hub.dispose()
  const next = new Hub(dir, dir)
  t.after(() => next.dispose())
  await next.start()
  await assert.rejects(next.open(latest), /已变化/)
  assert.equal(await next.call({ ...(await next.library()).items[0], method: 'increment' }), 1)
})

test('纯界面模块同版本重装后不接受旧确认，过期更新也不能作用于新安装', async (t) => {
  const { hub, publish, row } = await fixture(t)
  await publish('1.0.0', '')
  await hub.change('install', await row())
  const first = await row()
  await publish('1.1.0', '')
  const update = await row()
  await hub.change('remove', first)
  await publish('1.0.0', '')
  await hub.change('install', await row())
  await assert.rejects(hub.active(first), /已变化/)
  await publish('1.1.0', '')
  await assert.rejects(hub.change('update', update), /已变化/)
  await hub.change('update', await row())
  assert.equal((await hub.open(await row())).item.version, '1.1.0')
})

test('卸载和停用不会打断未完成的后台请求，结束后可正常卸载', async (t) => {
  const { hub, publish, row } = await fixture(t)
  await publish('1.0.0', 'export function activate(){let done;return m=>m==="hold"?new Promise(r=>done=r):done(42)}')
  await hub.change('install', await row())
  const r = await row()
  const service = hub.running.get(r.id)
  const request = service.request('hold')
  request.catch(() => {})
  await publish('1.1.0')
  const update = await row()
  for (const action of ['remove', 'disable', 'update']) {
    await assert.rejects(hub.change(action, update), /正在处理请求/)
    assert.equal((await row()).localRevision, r.localRevision)
  }
  await hub.call({ ...r, method: 'release' })
  assert.equal(await request, 42)
  await hub.change('remove', r)
  assert.equal((await hub.library()).items.length, 0)
})

test('删除安装记录失败后恢复原服务，旧面板仍能继续操作', async (t) => {
  const { hub, publish, row } = await fixture(t)
  await publish()
  await hub.change('install', await row())
  const installed = await row()
  const request = { ...installed, method: 'increment' }
  assert.equal(await hub.call(request), 1)
  // Keep reads intact and direct only the unlink to a missing temporary file.
  const path = hub.path.bind(hub)
  const mock = t.mock.method(hub, 'path', (id) =>
    hub.running.get(id)?.paused ? path(id) + '.missing' : path(id))
  await assert.rejects(hub.change('remove', installed), { code: 'ENOENT' })
  mock.mock.restore()
  assert.equal((await row()).localRevision, installed.localRevision)
  assert.equal(await hub.call(request), 2)
})
