import { shared, checkLinks } from '../framework/sharing.js'
import { mkdir, readFile, readdir, writeFile, rename, rm, mkdtemp } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
import { checkSource, marketRow } from './manifest.mjs'
import { contributions } from '../framework/capabilities.js'
import { archive, validate, validVersion, digest, check, indexLimit } from '../framework/catalog.js'
import { decode } from '../framework/runtime.js'

const market = resolve('market')
const args = process.argv.slice(2)
const checking = args.includes('--check')
const machine = args.includes('--json')
const modules = []
const owners = new Map()
let temp, current
const catalog = { schema: 2, items: [], extensions: [], bundles: [] }
const needsScopeSupport = (row) =>
  row.capabilities?.context || row.capabilities?.tools.some((tool) => tool.optional)

// Keep a pinned, previously shipped archive available to clients that cannot
// preserve the newest capabilities. Never rebuild it from the new source.
async function compatibleRow(dir, row) {
  const { version, sha256, description, notes } = JSON.parse(await readFile(join(dir, 'compat.json'), 'utf8'))
  check(validVersion(version), '兼容版本无效。')
  const bytes = await readFile(join(market, archive({ id: row.id, version })))
  check(digest(bytes) === sha256, '兼容归档与固定摘要不匹配。')
  const { capabilities } = JSON.parse(bytes)
  const input = { ...row, version, sha256, description, notes, capabilities, bytes: bytes.length }
  const [prior] = validate({ schema: 2, items: [], bundles: [input] })
  check(!shared(prior.capabilities) && (shared(row.capabilities) || !needsScopeSupport(prior)), '旧框架无法加载该兼容归档。')
  decode(prior, bytes)
  return prior
}
async function bundle(entry, platform) {
  const result = await build({
    entryPoints: [entry],
    write: false,
    logLevel: machine ? 'silent' : 'warning',
    bundle: true,
    platform,
    format: 'esm',
    target: 'es2022',
    charset: 'utf8',
    minify: true,
    metafile: true,
  })
  const exports = Object.values(result.metafile.outputs)[0].exports
  check(exports.includes(platform === 'node' ? 'activate' : 'default'), '模块缺少导出 ' + entry)
  return result.outputFiles[0].text
}
try {
  check(
    args.every((a) => a === '--check' || a === '--json') && (!machine || checking),
    '用法：node scripts/market.mjs [--check [--json]]',
  )
  if (!checking) {
    await mkdir(market, { recursive: true })
    temp = await mkdtemp(join(market, '.build-'))
  }
  const plugins = (await readdir('plugins', { withFileTypes: true }))
    .filter((x) => x.isDirectory() && !x.name.startsWith('.'))
    .map((x) => x.name)
    .sort()
  for (const id of plugins) {
    current = id
    const dir = resolve('plugins', id)
    const files = await readdir(dir)
    const meta = JSON.parse(await readFile(join(dir, 'module.json'), 'utf8'))
    checkSource(meta)
    check(id === meta.id, '目录与标识不匹配')
    const c = meta.capabilities
    const row = marketRow(meta)
    const { type, version } = row
    function file(path) {
      check(
        typeof path === 'string' &&
          path.split('/').every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part)),
        '无效入口路径',
      )
      return join(dir, path)
    }
    const hostEntry = c ? c.service?.entry : ['service', 'tool'].includes(type) && 'host.js'
    const clientEntry = c ? c.ui?.entry : files.includes('client.jsx') && 'client.jsx'
    const style = c ? c.ui?.css : files.includes('client.css') && 'client.css'
    const host = hostEntry ? await bundle(file(hostEntry), 'node') : ''
    const client = clientEntry ? await bundle(file(clientEntry), 'browser') : ''
    const css = style ? await readFile(file(style), 'utf8') : ''
    let extra = {}
    if (c) {
      const tools = await Promise.all(
        (c.tools ?? []).map((x) => {
          check(!!x.method !== !!x.entry, '工具需指定 method 或 entry 之一')
          return x.method ? null : bundle(file(x.entry), 'node')
        }),
      )
      const skills = await Promise.all((c.skills ?? []).map((x) => readFile(file(x.entry), 'utf8')))
      extra = { capabilities: row.capabilities, tools, skills }
    } else if (type === 'skill') extra = { content: await readFile(join(dir, 'SKILL.md'), 'utf8') }
    else if (type === 'tool') extra = { parameters: meta.parameters }
    const bytes = Buffer.from(
      JSON.stringify({ api: shared(row.capabilities) ? 3 : c ? 2 : 1, id, type, version, host, client, css, ...extra }) + '\n',
    )
    row.sha256 = digest(bytes)
    row.bytes = bytes.length
    const data = decode(row, bytes)
    const { tools, skills } = contributions({ item: row, data })
    const describe = ({ name }) => {
      check(!owners.has(name), name + ' 与 plugins/' + owners.get(name) + ' 的调用名冲突。')
      owners.set(name, id)
      return name
    }
    modules.push({
      id,
      version,
      api: data.api,
      ...(shared(row.capabilities) ? { provides: row.capabilities.provides ?? [], consumes: row.capabilities.consumes ?? [] } : {}),
      archive: archive(row),
      bytes: bytes.length,
      sha256: row.sha256,
      tools: tools.map(describe),
      skills: skills.map(describe),
    })
    if (!checking) await writeFile(join(temp, archive(row)), bytes)
    if (shared(row.capabilities) || needsScopeSupport(row)) {
      if (files.includes('compat.json')) {
        const prior = await compatibleRow(dir, row)
        const fallback = needsScopeSupport(prior) ? 'scopedBundles' : 'bundles'
        catalog[fallback] ??= []
        catalog[fallback].push(prior)
      }
      const group = shared(row.capabilities) ? 'sharedBundles' : 'scopedBundles'
      catalog[group] ??= []
      catalog[group].push(row)
    } else if (type === 'bundle') catalog.bundles.push(row)
    else if (type === 'skill' || type === 'tool') catalog.extensions.push(row)
    else catalog.items.push(row)
  }
  current = undefined
  const entries = validate(catalog)
  checkLinks(entries)
  const json = JSON.stringify(catalog, null, 2) + '\n'
  check(Buffer.byteLength(json) <= indexLimit, '目录超过 1 MiB')
  if (checking) {
    if (machine) console.log(JSON.stringify({ ok: true, modules }))
    else {
      for (const row of modules)
        console.log([row.archive, ...row.tools, ...row.skills.map((name) => '/' + name)].join('  '))
      console.log('已检查 ' + modules.length + ' 个子插件，未写入市场。')
    }
  } else {
    await writeFile(join(temp, 'index.json'), json)
    for (const r of entries) await rename(join(temp, archive(r)), join(market, archive(r)))
    await rename(join(temp, 'index.json'), join(market, 'index.json'))
    console.log('已生成市场目录，共 ' + entries.length + ' 个子插件。')
  }
} catch (error) {
  if (machine) console.log(JSON.stringify({ ok: false, id: current ?? null, error: error.message }))
  else console.error((current ? 'plugins/' + current + ' · ' : '') + error.message)
  process.exitCode = 1
} finally {
  if (temp) await rm(temp, { force: true, recursive: true })
}
