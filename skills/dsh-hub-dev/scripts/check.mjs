// Run from the root of a trusted hub. Never install dependencies or write the market.
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'

const json = async file => JSON.parse(await readFile(file, 'utf8'))
const load = file => import(pathToFileURL(resolve(file)))
const requireThat = (ok, reason) => { if (!ok) throw new Error(reason) }

// A renamed tool can leave perfectly valid Markdown pointing at the old name.
// Flag possible stale local references for review, not legitimate external dependencies.
async function inspectSources(modules, prefix) {
  const tools = new Set(modules.flatMap(m => m.tools))
  const warnings = []
  for (const row of modules) {
    const dir = 'plugins/' + row.id + '/'
    const meta = await json(dir + 'module.json')
    row.manifest = meta
    if (meta.description === '示例模块，请按实际用途修改描述和实现。')
      warnings.push({ id: row.id, review: '尚未替换脚手架描述' })
    const entries = meta.type === 'skill' ? [{ entry: 'SKILL.md' }] : meta.capabilities?.skills ?? []
    for (const { entry } of entries) {
      const body = await readFile(dir + entry, 'utf8')
      const tokens = new Set(body.match(/[a-zA-Z0-9_]+/g))
      const local = prefix + '_' + row.id.replaceAll('-', '_') + '_'
      const upstream = 'hub_' + row.id.replaceAll('-', '_') + '_'
      for (const token of tokens) {
        if ((token.startsWith(local) || token.startsWith(upstream)) && !tools.has(token))
          warnings.push({ id: row.id, entry, tool: token, review: '正文可能引用了旧工具名，请核对' })
      }
    }
  }
  return warnings
}

async function checkMarket(modules) {
  const { validate, archive, digest } = await load('framework/catalog.js')
  const { marketRow } = await load('scripts/manifest.mjs')
  const index = await json('market/index.json')
  const rows = validate(index)
  requireThat(rows.length === modules.length, '市场模块数与源码不一致')
  for (const built of modules) {
    const expected = { ...marketRow(built.manifest), sha256: built.sha256, bytes: built.bytes }
    const row = rows.find(x => x.id === built.id)
    const group = expected.capabilities?.provides || expected.capabilities?.consumes
      ? 'sharedBundles' : expected.capabilities?.context || expected.capabilities?.tools.some(t => t.optional)
      ? 'scopedBundles' : expected.type === 'bundle' ? 'bundles'
      : ['tool', 'skill'].includes(expected.type) ? 'extensions' : 'items'
    requireThat(isDeepStrictEqual(row, expected) && index[group]?.some(x => x.id === built.id && x.version === built.version),
      built.id + ' 的市场条目与源码不一致，请检查版本并重新构建市场')
  }
  // Include the pinned older downloads that validate() folds into the current rows.
  for (const group of ['items', 'extensions', 'bundles', 'scopedBundles', 'sharedBundles']) {
    for (const row of index[group] ?? []) {
      const file = 'market/' + archive(row)
      const bytes = await readFile(file)
      requireThat(bytes.length === row.bytes && digest(bytes) === row.sha256, file + ' 长度或摘要不匹配')
    }
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    module: { type: 'string' }, empty: { type: 'boolean' }, market: { type: 'boolean' },
  } })
  requireThat(!(values.empty && values.module !== undefined), '--empty 和 --module 只能选一个')
  const pkg = await json('package.json')
  const identity = await json('framework/identity.json')
  requireThat(pkg.scripts?.['module:new'] && identity.prefix, '请进入目标框架源码根目录')
  let result
  try {
    result = JSON.parse(execFileSync(process.execPath, ['scripts/market.mjs', '--check', '--json'],
      { encoding: 'utf8', stdio: 'pipe', maxBuffer: 8 * 1024 * 1024 }))
  } catch (err) {
    if (!err.stdout) throw new Error(err.stderr?.trim() || err.message)
    const failure = JSON.parse(err.stdout)
    throw new Error([failure.id, failure.error || err.message].filter(Boolean).join(' · '))
  }
  requireThat(result.ok === true && Array.isArray(result.modules), '目标预检没有返回有效模块清单')
  const modules = result.modules
  if (values.empty) requireThat(!modules.length, '新框架应从空市场开始')
  if (values.module !== undefined) requireThat(modules.some(x => x.id === values.module), '未找到目标模块 ' + values.module)
  const warnings = await inspectSources(modules, identity.prefix)
  const sharing = []
  for (const row of modules) {
    const service = row.manifest.capabilities?.service
    if (!service?.provides && !service?.consumes) continue
    requireThat(row.api === 3 && isDeepStrictEqual(service.provides ?? [], row.provides) &&
      isDeepStrictEqual(service.consumes ?? [], row.consumes),
      row.id + ' 的共享声明未被目标框架完整保留，请检查框架支持情况')
    for (const { from, name, fields } of row.consumes)
      sharing.push({ from, name, to: row.id, fields })
  }
  if (values.market) await checkMarket(modules)
  console.log(JSON.stringify({ ok: true, framework: pkg.name, version: pkg.version, identity,
    marketChecked: !!values.market, warnings, sharing, modules }))
}

main().catch(error => {
  console.log(JSON.stringify({ ok: false, error: error.message }))
  process.exitCode = 1
})
