import '../scripts/isolated-env.mjs'
import { checkLinks } from '../framework/sharing.js'
import identity from '../framework/identity.json' with { type: 'json' }
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { checkSource, marketRow } from '../scripts/manifest.mjs'
import { Hub } from '../framework/index.js'
import { Contributions } from '../framework/contributions.js'
import { switchable } from '../framework/view.js'
import { digest } from '../framework/catalog.js'

async function project(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'hub-author-'))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  await mkdir(join(cwd, 'plugins'))
  function cli(script, args, success = true) {
    const file = fileURLToPath(new URL('../scripts/' + script + '.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8' })
    assert.equal(result.status, success ? 0 : 1, result.stderr + result.stdout)
    return result
  }
  const create = (id, features, ok) => cli('create-module', [id, '--with', features], ok)
  const check = (ok) => JSON.parse(cli('market', ['--check', '--json'], ok).stdout)
  const output = join(cwd, 'market')
  return { cwd, create, check, output, build: () => cli('market', []) }
}

test('脚手架覆盖 15 种组合，预检无落盘，实际打包与预检一致', async (t) => {
  const { cwd, create, check, output, build } = await project(t)
  const fields = ['ui', 'service', 'tools', 'skills']
  for (let i = 1; i < 16; i++) {
    const requested = fields.filter((_, n) => i & (1 << n))
    const id = 'sample-' + i
    create(id, requested.join(','))
    const meta = JSON.parse(await readFile(join(cwd, 'plugins', id, 'module.json')))
    assert.equal(meta.$schema, '../../schemas/module.schema.json')
    assert.deepEqual(Object.keys(meta.capabilities), requested)
  }
  const result = check()
  assert.equal(result.ok, true)
  assert.equal(result.modules.length, 15)
  await assert.rejects(readFile(join(output, 'index.json')), { code: 'ENOENT' })
  build()
  for (const item of result.modules) {
    const bytes = await readFile(join(output, item.archive))
    assert.equal(digest(bytes), item.sha256)
    assert.equal(bytes.length, item.bytes)
  }
  const hub = new Hub(cwd, cwd)
  const tools = new Map()
  let skills
  hub.extensions = new Contributions({
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    skills: {
      registerProvider(fn) {
        skills = fn({ signal: new AbortController().signal, invalidate() {} })
      },
    },
    emit() {},
  })
  try {
    for (const row of (await hub.list()).items) await hub.change('install', row)
    const { items } = await hub.library()
    assert.equal(switchable(items).length, 12)
    assert.equal(tools.size, 8)
    assert.equal((await skills.list()).length, 8)
    const active = items.find((x) => x.id === 'sample-15')
    assert.equal((await hub.call({ ...active, method: 'run' })).count, 1)
    const exec = { signal: AbortSignal.timeout(5000) }
    assert.equal(await tools.get(identity.prefix + '_sample_15_read').execute({}, exec), '{"count":1}')
    assert.equal(
      await tools.get(identity.prefix + '_sample_4_count').execute({ text: 'A🌙' }, exec),
      '{"count":2}',
    )
    const skill = (await skills.list()).find((x) => x.name === identity.prefix + '-sample-15-summary')
    assert.ok((await skills.get(skill)).content.includes(identity.prefix + '_sample_15_read'))
  } finally {
    await hub.dispose()
  }
})

test('拒绝重复目录、路径穿越、未知能力、无效声明和跨包调用名冲突', async (t) => {
  const { cwd, create, check } = await project(t)
  create('../escape', 'ui', false)
  create('wrong', 'ui,toolsX', false)
  create('notes', 'service,tools')
  const path = join(cwd, 'plugins', 'notes', 'module.json')
  const meta = JSON.parse(await readFile(path))
  create('notes', 'ui', false)
  assert.deepEqual(JSON.parse(await readFile(path)), meta)
  const tool = meta.capabilities.tools[0]
  for (const bad of [
    { ...meta, type: 'bundle' },
    { ...meta, version: '1.0' },
    { ...meta, description: ' ' },
    { ...meta, descripton: 'typo' },
    { ...meta, capabilities: {} },
    { ...meta, capabilities: { ui: { entry: '../client.jsx' } } },
    { ...meta, capabilities: { tools: [tool] } },
    { ...meta, capabilities: { tools: [{ ...tool, entry: 'tool.js' }] } },
    {
      ...meta,
      capabilities: {
        tools: [{ ...tool, method: undefined, entry: 'tool.js', parameters: { x: 'integer' } }],
      },
    },
  ])
    assert.throws(() => checkSource(JSON.parse(JSON.stringify(bad))))
  const c = meta.capabilities
  assert.throws(() =>
    marketRow({ ...meta, capabilities: { ...c, tools: [tool, { ...tool, description: 'same id' }] } }),
  )
  assert.throws(() =>
    marketRow({ ...meta, capabilities: { ...c, tools: [{ ...tool, id: 'a'.repeat(55) }] } }),
  )
  await writeFile(path, JSON.stringify({ ...meta, capabilities: { ui: { entry: 'missing.jsx' } } }))
  const failure = check(false)
  assert.equal(failure.id, 'notes')
  assert.match(failure.error, /missing.jsx/)
  await writeFile(path, JSON.stringify(meta))
  const dir = join(cwd, 'plugins', 'notes-read')
  await mkdir(dir)
  await writeFile(
    join(dir, 'module.json'),
    JSON.stringify({
      id: 'notes-read',
      version: '1.0.0',
      title: '旧工具',
      description: '名称占用',
      type: 'tool',
      parameters: {},
    }),
  )
  await writeFile(join(dir, 'host.js'), 'export function activate(){return ()=>42}')
  assert.ok(check(false).error.includes(identity.prefix + '_notes_read'))
})

test('文档中的源码清单及独立工具片段与当前约束一致', async () => {
  const text = await readFile(new URL('../docs/modules.md', import.meta.url), 'utf8')
  const examples = [...text.matchAll(/\x60{3}json\n([\s\S]+?)\n\x60{3}/g)].map((m) => JSON.parse(m[1]))
  const manifest = examples.find(e => e.capabilities)
  const standalone = examples.find(e => e.parameters && e.entry)
  const paired = examples.filter(e => e.provides || e.consumes).map(service => {
    const meta = { ...manifest, id: service.provides ? 'log' : 'stats', capabilities: { service } }
    checkSource(meta)
    return marketRow(meta)
  })
  assert.equal(paired.length, 2)
  checkLinks(paired)
  checkSource(manifest)
  assert.equal(marketRow(manifest).type, 'bundle')
  const other = { ...manifest, capabilities: { tools: [standalone] } }
  checkSource(other)
  assert.equal(marketRow(other).capabilities.tools[0].id, standalone.id)
})

test('需上下文或可选参数的模块只对新框架可见，兼容归档需固定摘要并通过校验', async (t) => {
  const { cwd, create, check, build, output } = await project(t)
  create('sample', 'service,tools')
  const dir = join(cwd, 'plugins', 'sample')
  const file = join(dir, 'module.json')
  const market = async () => JSON.parse(await readFile(join(output, 'index.json')))
  const meta = JSON.parse(await readFile(file))
  build()
  const [prior] = (await market()).bundles
  const old = await readFile(join(output, check().modules[0].archive))
  meta.version = '9.0.0'
  meta.capabilities.service.context = true
  await writeFile(file, JSON.stringify(meta))
  build()
  assert.deepEqual((await market()).bundles, [])
  assert.equal((await market()).scopedBundles[0].capabilities.context, true)
  delete meta.capabilities.service.context
  const tool = meta.capabilities.tools[0]
  tool.parameters.scope = 'string'
  tool.optional = ['scope']
  await writeFile(file, JSON.stringify(meta))
  const compat = join(dir, 'compat.json')
  const { version, description, sha256 } = prior
  await writeFile(compat, JSON.stringify({ version, description, sha256: '0'.repeat(64) }))
  assert.equal(check(false).ok, false)
  await writeFile(compat, JSON.stringify({ version, description, sha256 }))
  build()
  const index = await market()
  assert.equal(index.bundles[0].sha256, digest(old))
  assert.deepEqual(index.scopedBundles[0].capabilities.tools[0].optional, ['scope'])
  assert.equal((await new Hub(cwd, cwd).list()).items[0].version, meta.version)
})
