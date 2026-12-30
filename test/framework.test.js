import { original } from '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import source from '../package.json' with { type: 'json' }
import { Hub } from '../framework/index.js'
import { entryName } from '../framework/view.js'

async function project(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-framework-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const run = (...args) =>
    execFileSync(process.execPath, [resolve(original, 'scripts/create-framework.mjs'), ...args], {
      cwd,
      stdio: 'pipe',
      encoding: 'utf8',
    })
  return { cwd, run }
}

test('空框架可独立构建，原版名称、数据和六个业务模块不随模板迁移', async (t) => {
  const { cwd, run } = await project(t)
  run('reading', '--title', '阅读中心', '--out', 'kit')
  const dir = join(cwd, 'kit')
  const json = async (path) => JSON.parse(await readFile(join(dir, path), 'utf8'))
  const pkg = await json('package.json')
  assert.equal(pkg.name, 'dsh-reading-hub')
  assert.equal(pkg.private, true)
  assert.deepEqual(pkg.hub, {})
  assert.equal(pkg.engines.dsh, '>=0.4.0-rc.1 <0.5.0-0')
  assert.deepEqual((await json('package-lock.json')).packages[''].engines, pkg.engines)
  assert.equal((await json('package-lock.json')).packages[''].name, pkg.name)
  assert.deepEqual(await readdir(join(dir, 'plugins')), ['.gitkeep'])
  assert.deepEqual(await readdir(join(dir, 'market')), ['index.json'])
  assert.equal((await json('market/index.json')).bundles.length, 0)
  for (const file of [
    'AGENTS.md',
    'README.md',
    'DEVELOPMENT.md',
    'docs/modules.md',
    'docs/framework.md',
  ]) {
    const body = await readFile(join(dir, file), 'utf8')
    assert.doesNotMatch(body, /framework:new|polaris-plugin-hub|DSH_HUB_DIR|hub_reading_count/)
    if (file !== 'README.md') assert.ok(body.includes('v' + pkg.version), file)
    for (const [, link] of body.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (link.startsWith('https://github.com/Polaris-Leo/dsh-plugin-hub/')) {
        const ref = source.version.includes('-local.') ? 'main' : 'v' + source.version
        assert.ok(link.includes('/' + ref + '/plugins/'), link)
      }
      if (!link.startsWith('https://')) await access(join(dir, dirname(file), link))
    }
  }
  assert.match(await readFile(join(dir, 'cordis.patch.yml'), 'utf8'), /id: dsh-reading-hub/)
  assert.equal(entryName({ type: 'tool', id: 'sample-read' }), 'hub_sample_read')
  const { Hub: Reading } = await import(pathToFileURL(join(dir, 'framework/index.js')))
  assert.equal(new Hub(cwd).dir, join(cwd, 'plugin-hub'))
  assert.equal(new Reading(cwd).dir, join(cwd, 'dsh-reading-hub'))
  assert.deepEqual(await new Reading(cwd).source(), {})
  await symlink(resolve(original, 'node_modules'), join(dir, 'node_modules'), 'junction')
  const cli = (...args) =>
    execFileSync(process.execPath, args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  cli('scripts/framework.mjs')
  const client = await readFile(join(dir, 'lib/client.js'), 'utf8')
  assert.match(client, /阅读中心/)
  assert.match(client, /dsh-reading-hub/)
  assert.doesNotMatch(client, /polaris-plugin-hub|@nakiripolaris|\.ph-panel/)
  cli('scripts/create-module.mjs', 'sample', '--with', 'ui,service,tools,skills')
  const [row] = JSON.parse(cli('scripts/market.mjs', '--check', '--json')).modules
  assert.deepEqual(row.tools, ['reading_sample_read'])
  assert.deepEqual(row.skills, ['reading-sample-summary'])
  assert.match(
    await readFile(join(dir, 'plugins/sample/skills/summary/SKILL.md'), 'utf8'),
    /reading_sample_read/,
  )
  assert.equal((await json('market/index.json')).bundles.length, 0)
  cli('scripts/market.mjs')
  const instance = new Reading(cwd, dir)
  assert.equal((await instance.list()).items[0].id, 'sample')
  const { Contributions } = await import(pathToFileURL(join(dir, 'framework/contributions.js')))
  const tools = new Map()
  let provider
  instance.extensions = new Contributions({
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    skills: {
      registerProvider(fn) {
        provider = fn({ signal: new AbortController().signal, invalidate() {} })
      },
    },
    emit() {},
  })
  t.after(() => instance.dispose())
  const current = async () => (await instance.list()).items.find((r) => r.id === 'sample')
  await instance.change('install', await current())
  assert.equal((await new Hub(cwd).library()).items.length, 0)
  assert.equal((await instance.call({ ...(await current()), method: 'run' })).count, 1)
  const result = await tools
    .get('reading_sample_read')
    .execute({}, { signal: AbortSignal.timeout(5000) })
  assert.equal(JSON.parse(result).count, 1)
  assert.equal((await provider.list())[0].provider, 'dsh-reading-hub')
  await instance.change('disable', await current())
  assert.equal(tools.size, 0)
  assert.deepEqual(await provider.list(), [])
  const { capabilities } = await import(pathToFileURL(join(dir, 'framework/capabilities.js')))
  const caps = (length) =>
    capabilities('sample', {
      ui: false,
      service: false,
      tools: [],
      skills: [{ id: 'a'.repeat(length), description: '边界' }],
    })
  assert.doesNotThrow(() => caps(49))
  assert.throws(() => caps(50))
})

test('框架拒绝非法标识、保留前缀、错误市场来源和覆盖已有项目', async (t) => {
  const { cwd, run } = await project(t)
  for (const id of ['../tmp', 'hub', 'two-words', 'x'.repeat(13), 'UPPER']) {
    assert.throws(() => run(id, '--out', 'bad'))
  }
  assert.throws(() => run('reading', '--repo', 'https://invalid.example/', '--out', 'bad'))
  assert.deepEqual(await readdir(cwd), [])
  run('studio', '--repo', 'example/studio', '--out', 'demo')
  const manifest = join(cwd, 'demo/package.json')
  const before = await readFile(manifest, 'utf8')
  assert.equal(JSON.parse(before).hub.repository, 'example/studio')
  assert.throws(() => run('other', '--out', 'demo'))
  assert.equal(await readFile(manifest, 'utf8'), before)
})
