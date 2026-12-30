import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hub } from '../framework/index.js'
import { archive, digest, validate } from '../framework/catalog.js'
import { marketRow, checkSource } from '../scripts/manifest.mjs'
import { decode } from '../framework/runtime.js'

const view = { name: 'sessions-v1', fields: ['title', 'minutes'], readers: ['stats'] }
const request = { name: view.name, from: 'log', fields: ['minutes'] }
function row(id, service, version = '1.0.0') {
  const meta = { id, title: id, description: id, version, capabilities: { service: { entry:'host.js', ...service } } }
  checkSource(meta)
  return marketRow(meta)
}

test('两端声明随归档校验，保留旧市场，拒绝自读、上下文和危险字段', () => {
  const source = row('log', { provides: [view] })
  assert.deepEqual(source.capabilities.provides, [view])
  const base = row('log', {}, '0.1.0')
  const index = { schema:2, items:[], bundles:[base], sharedBundles:[source] }
  assert.deepEqual(validate(index), [source])
  assert.throws(() => validate({ ...index, sharedBundles:[base] }))
  assert.throws(() => row('log', { consumes: [request] }))
  assert.throws(() => row('log', { provides: [view], context:true }))
  assert.throws(() => row('log', { provides: [{ ...view, fields:['constructor'] }] }))
  assert.throws(() => row('stats', { consumes:[request, request] }))
  const payload = Buffer.from(JSON.stringify({ ...source, api:2, client:'', css:'', host:'x', tools:[], skills:[] }))
  assert.throws(() => decode({ ...source, sha256:digest(payload) }, payload))
})

const writer = `export function activate(store) {
  return (method, args) => {
    if (method === 'save') store.write(args)
    if (method === 'notify') store.invalidate()
    if (method === 'bad') store.write(1n)
    return true
  }
}`
const reader = `export function activate(store) {
  return (method) => store.readShared(method, 'sessions-v1')
}`
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'hub-sharing-'))
  const market = join(root, 'market')
  await mkdir(market)
  let hub = new Hub(root, root)
  const rows = new Map()
  t.after(async () => {
    await hub.dispose()
    await rm(root, { recursive:true, force:true })
  })
  async function publish(id, service, host, version) {
    const item = row(id, service, version)
    const bytes = JSON.stringify({ api:3, id, host, type:'bundle', version:item.version,
      client:'', css:'', tools:[], skills:[], capabilities:item.capabilities })
    item.sha256 = digest(bytes)
    await writeFile(join(market, archive(item)), bytes)
    rows.set(id, item)
    await writeFile(join(market, 'index.json'), JSON.stringify({schema:2, items:[], sharedBundles:[...rows.values()]}))
  }
  await publish('log', { provides:[view] }, writer)
  await publish('stats', { consumes:[request] }, reader)
  const current = async id => (await hub.list()).items.find(r => r.id === id)
  const change = async (op, id, purge) => hub.change(op, { ...await current(id), purge })
  const call = async (id, method, args) => hub.call({ ...await current(id), method, args })
  return { get hub(){ return hub }, change, current, publish, call, read: () => call('stats','log'),
    async restart(){ await hub.dispose(); hub = new Hub(root, root); await hub.start() } }
}
const sample = [{ title:'A', minutes:12, private:'secret', id:'hidden' }]
test('先装读者，写后按读者修订通知两个窗口，停用及重启保留，移除撤权，清除后无残留', async t => {
  const f = await fixture(t)
  await f.change('install', 'stats')
  assert.deepEqual(await f.read(), { available:false })
  const readerRevision = (await f.current('stats')).localRevision
  const event = { type:'data', id:'stats', localRevision:readerRevision }
  const events = f.hub.events
  const before = events.cursor
  await f.change('install', 'log')
  assert.deepEqual((await events.watch(before)).changes.filter(e => e.type === 'data'), [event])
  assert.deepEqual(await f.read(), { available:true, rows:[] })
  await assert.rejects(f.call('stats','other'))
  const a = events.watch(events.cursor), b = events.watch(events.cursor)
  await f.call('log','save',sample)
  const expected = [{ type:'data', id:'log', localRevision:(await f.current('log')).localRevision }, event]
  for (const result of await Promise.all([a,b])) assert.deepEqual(result.changes, expected)
  const cursor = events.cursor
  const snapshot = { available:true, rows:[{ minutes:12 }] }
  assert.deepEqual(await f.read(), snapshot)
  await assert.rejects(f.call('log','bad'))
  assert.equal(events.cursor, cursor)
  await f.call('log','notify')
  assert.deepEqual((await events.watch(cursor)).changes, expected)
  await f.change('disable','log')
  assert.deepEqual(await f.read(), snapshot)
  await f.restart()
  assert.deepEqual(await f.read(), snapshot)
  await f.change('remove','log')
  assert.deepEqual(await f.read(), { available:false })
  await f.change('install','log')
  assert.deepEqual(await f.read(), snapshot)
  await f.change('remove','log',true)
  await f.change('install','log')
  assert.deepEqual(await f.read(), { available:true, rows:[] })
})
test('损坏和嵌套值拒绝读取，更新失败不改变授权，更新撤权后不再通知', async t => {
  const f = await fixture(t)
  await f.change('install','log')
  await f.change('install','stats')
  await writeFile(f.hub.storage('log'), '{')
  await assert.rejects(f.read())
  await f.call('log','save',[{minutes:{ secret:true }}])
  await assert.rejects(f.read())
  await f.call('log','save',sample)
  const policy = { provides:[{...view, readers:['other']}] }
  await f.publish('log',policy,'throw Error()', '2.0.0')
  await assert.rejects(f.change('update','log'))
  assert.equal((await f.read()).available,true)
  await f.publish('log',policy,writer, '2.0.1')
  const events = f.hub.events
  const before = events.cursor
  await f.change('update','log')
  assert((await events.watch(before)).changes.some(e => e.id==='stats'))
  assert.deepEqual(await f.read(), {available:false})
  const cursor = events.cursor
  await f.call('log','save',sample)
  assert.deepEqual((await events.watch(cursor)).changes.map(e => e.id), ['log'])
})

test('顶层集合投影、多读者、双向订阅只通知一跳，隐藏未申请字段', async t => {
  const f = await fixture(t)
  const service = writer.replace('return true', "return method === 'fetch' ? store.readShared(args, 'sessions-v1') : true")
  const provides = [{...view, key:'entries', readers:['stats','books']}]
  await f.publish('log',{ provides, consumes:[{...request,from:'stats'}] },service)
  await f.publish('stats',{ provides:[{...view,readers:['log','other']}], consumes:[request] },service)
  await f.publish('books',{ consumes:[{...request,fields:['title']}] },reader)
  await f.publish('other',{ consumes:[{...request,from:'stats'}] },reader)
  for (const id of ['log','stats','books','other']) await f.change('install',id)
  const { events } = f.hub
  const cursor = events.cursor
  await f.call('log','save',{entries:sample,secret:'hidden'})
  const changes = (await events.watch(cursor)).changes
  assert.deepEqual(changes.map(e=>e.id).sort(), ['books','log','stats'])
  assert.deepEqual((await f.call('stats','fetch','log')).rows, [{minutes:12}])
  assert.deepEqual((await f.call('books','log')).rows, [{title:'A'}])
  assert(!JSON.stringify(changes).includes('hidden'))
  await f.change('disable','stats')
  const before = events.cursor
  await f.call('log','save',{entries:[]})
  assert.deepEqual((await events.watch(before)).changes.map(e=>e.id).sort(), ['books','log'])
})
