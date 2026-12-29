// Exercise one trusted local module. The host registry is simulated. Workers are real.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const load = file => import(pathToFileURL(resolve('framework', file)))
const { Hub } = await load('index.js')
const { Contributions } = await load('contributions.js')
const { contributions } = await load('capabilities.js')
const { validId } = await load('catalog.js')
const id = process.argv[2]
assert(process.argv.length === 3 && id && validId(id), '请指定一个可信的测试模块 ID')
const root = await mkdtemp(join(tmpdir(), 'dsh-hub-skill-'))
const tools = new Map()
let provider
const hub = new Hub(root, process.cwd())
try {
  hub.extensions = new Contributions({
    tools: {
      register(tool) {
        assert(!tools.has(tool.name), '重复工具 ' + tool.name)
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    skills: {
      registerProvider(factory) {
        provider = factory({ signal: new AbortController().signal, invalidate() {} })
      },
    },
    emit() {},
  })
  await hub.start()
  assert.equal((await hub.library()).items.length, 0)
  const market = await hub.list()
  assert(!market.warning, market.warning)
  const target = market.items.find(item => item.id === id)
  assert(target, '目标未进入本地市场，先检查市场构建结果')
  const current = async () => (await hub.library()).items.find(item => item.id === id)
  async function registered(expected) {
    assert.deepEqual([...tools.keys()].sort(), expected.tools.map(t => t.name).sort())
    const candidates = await provider.list()
    assert.deepEqual(candidates.map(c => c.name).sort(), expected.skills.map(s => s.name).sort())
    for (const candidate of candidates) {
      const actual = await provider.get(candidate)
      assert.equal(actual.content, expected.skills.find(s => s.name === candidate.name).content)
    }
  }
  const none = { tools: [], skills: [] }
  await hub.change('install', target)
  const original = await current()
  assert(original.enabled && !original.broken)
  const expected = contributions(await hub.record(id))
  await registered(expected)
  await hub.change('disable', original)
  assert.equal((await current()).enabled, false)
  await registered(none)
  await hub.change('enable', await current())
  const active = await current()
  assert(active.enabled && !active.broken)
  await registered(expected)
  if (active.localRevision !== original.localRevision) await assert.rejects(hub.active(original))
  await hub.change('remove', active)
  assert.equal(await current(), undefined)
  await registered(none)
  console.log(JSON.stringify({ ok: true, id, version: original.installed, host: 'simulated',
    tools: expected.tools.map(t => t.name), skills: expected.skills.map(s => s.name) }))
} finally {
  try { await hub.dispose() } finally { await rm(root, { recursive: true, force: true }) }
}
