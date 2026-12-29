import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8', stdio: 'pipe' })
const skill = resolve('skills/dsh-hub-dev/scripts')
const check = (cwd, ...args) => JSON.parse(run(cwd, join(skill, 'check.mjs'), ...args))

test('Git 技能与原版模板和市场匹配，排除业务源码和本机设置', async () => {
  run(process.cwd(), 'scripts/sync-hub-skill.mjs', '--check')
  const input = await readFile(join(skill, '../assets/framework.json.gz'))
  const files = JSON.parse(gunzipSync(input))
  assert(!Object.keys(files).some(path => /^(plugins|skills|market|node_modules)\//.test(path)))
  assert.equal(JSON.parse(files['package.json']).hub, undefined)
  const versions = JSON.parse(await readFile(join(skill, '../assets/versions.json')))
  assert.deepEqual(versions.modules, check(process.cwd(), '--market').modules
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
  await symlink(resolve('node_modules'), join(project, 'node_modules'), 'junction')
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
