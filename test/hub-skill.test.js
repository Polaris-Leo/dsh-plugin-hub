import { original } from '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8', stdio: 'pipe' })
const skill = resolve(original, 'skills/dsh-hub-dev/scripts')
const check = (cwd, ...args) => JSON.parse(run(cwd, join(skill, 'check.mjs'), ...args))

test('Git 技能与原版模板和市场匹配，排除业务源码和本机设置', async () => {
  run(original, 'scripts/sync-hub-skill.mjs', '--check')
  const input = await readFile(join(skill, '../assets/framework.json.gz'))
  const files = JSON.parse(gunzipSync(input))
  assert(!Object.keys(files).some(path => /^(plugins|skills|market|node_modules)\//.test(path)))
  assert.equal(JSON.parse(files['package.json']).hub, undefined)
  const versions = JSON.parse(await readFile(join(skill, '../assets/versions.json')))
  assert.deepEqual(versions.modules, check(original, '--market').modules
    .map(({ id, version, sha256 }) => ({ id, version, sha256 })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
})

test('开发技能按目标前缀验证市场，识别旧工具名、过期条目与损坏的归档', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'hub skill '))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const project = join(cwd, '阅读 项目')
  const create = () => run(cwd, join(skill, 'new-framework.mjs'), 'reader', '--title', '阅读中心', '--out', project)
  create()
  assert.throws(create)
  const { scripts } = JSON.parse(await readFile(join(project, 'package.json')))
  assert.equal(scripts.prepack, 'npm run build')
  assert.equal(scripts.postmarket, undefined)
  await symlink(resolve(original, 'node_modules'), join(project, 'node_modules'), 'junction')
  assert.deepEqual(check(project, '--empty', '--market').modules, [])
  run(project, 'scripts/create-module.mjs', 'log', '--with', 'ui,service,tools,skills')
  const item = check(project, '--module', 'log').modules[0]
  assert.deepEqual(item.tools, ['reader_log_read'])
  assert.deepEqual(item.skills, ['reader-log-summary'])
  assert.equal(item.manifest.capabilities.ui.entry, 'client.jsx')
  assert.throws(() => check(project, '--empty'))
  assert.throws(() => check(project, '--module', 'absent'))
  assert.throws(() => check(project, '--market'))
  assert.deepEqual(await readdir(join(project, 'market')), ['index.json'])
  run(project, 'scripts/market.mjs')
  assert.equal(check(project, '--market').marketChecked, true)
  const smoke = id => JSON.parse(run(project, join(skill, 'smoke.mjs'), id))
  assert.throws(() => smoke('absent'))
  assert.deepEqual(smoke('log').tools, item.tools)
  const meta = item.manifest
  const save = () => writeFile(join(project, 'plugins/log/module.json'), JSON.stringify(meta))
  meta.description = '记录阅读总数'
  await save()
  assert.throws(() => check(project, '--market'))
  meta.capabilities.tools[0].id = 'total'
  await save()
  assert(check(project).warnings.some(x => x.tool === 'reader_log_read'))
  await writeFile(join(project, 'plugins/log/skills/summary/SKILL.md'), '调用 reader_log_total 获取阅读总数。')
  run(project, 'scripts/market.mjs')
  assert.deepEqual(check(project, '--market').warnings, [])
  const path = join(project, 'market', item.archive)
  const bytes = await readFile(path)
  bytes[0] ^= 1
  await writeFile(path, bytes)
  assert.throws(() => check(project, '--market'))
  assert.deepEqual(await readFile(path), bytes)
})

test('离线 Skill 成对生成共享模块，预检拒绝缺少授权，真实 Worker 共用数据', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'hub-shared-'))
  t.after(() => rm(cwd, { recursive:true, force:true }))
  run(cwd, join(skill, 'new-framework.mjs'), 'shelf', '--out', 'kit')
  const project = join(cwd, 'kit')
  await symlink(resolve(original, 'node_modules'), join(project, 'node_modules'), 'junction')
  const create = (...args) => run(project, 'scripts/create-module.mjs', ...args)
  assert.throws(() => create('stats','--read-from','log'))
  create('stats','--with','ui,service,tools,skills','--read-from','log')
  assert.throws(() => check(project))
  create('log','--with','ui,service,tools,skills','--share-with','stats')
  const path = join(project, 'plugins/stats/module.json')
  const text = await readFile(path, 'utf8')
  await writeFile(path, text.replace('"count"', '"private"'))
  assert.throws(() => check(project))
  await writeFile(path, text)
  run(project,'scripts/market.mjs')
  const { modules: rows, sharing } = check(project,'--market')
  assert.deepEqual(sharing, [{from:'log', name:'counter-v1', to:'stats', fields:['count']}])
  assert.deepEqual(rows.map(r => r.api), [3,3])
  assert.equal(rows[1].consumes[0].from,'log')
  const index = JSON.parse(await readFile(join(project,'market/index.json')))
  assert.equal(index.bundles.length,0)
  assert.equal(index.sharedBundles.length,2)
  const { pathToFileURL } = await import('node:url')
  const load = file => import(pathToFileURL(join(project,'framework',file)))
  const { Hub } = await load('index.js')
  const { Contributions } = await load('contributions.js')
  const hub = new Hub(cwd,project)
  const tools = new Map()
  const signal = new AbortController().signal
  let skills
  hub.extensions = new Contributions({
    tools: { register(tool){ tools.set(tool.name,tool); return () => tools.delete(tool.name) } },
    skills: { registerProvider(fn){ skills = fn({ signal, invalidate(){} }) } }, emit(){}
  })
  try {
    for (const row of (await hub.list()).items) await hub.change('install',row)
    const source = (await hub.library()).items.find(r => r.id === 'log')
    await hub.call({ ...source, method:'run' })
    const result = await tools.get('shelf_stats_read').execute({}, { signal })
    assert.deepEqual(JSON.parse(result),{ available:true,count:1 })
    const skill = (await skills.list()).find(s => s.name === 'shelf-stats-summary')
    assert.match((await skills.get(skill)).content,/shelf_stats_read/)
  } finally { await hub.dispose() }
})
