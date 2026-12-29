// Keep the Git skill usable when a manager copies only skills/dsh-hub-dev.
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { validate } from '../framework/catalog.js'
import { files } from './framework-inputs.mjs'
import pkg from '../package.json' with { type: 'json' }

const root = fileURLToPath(new URL('../', import.meta.url))
const assets = join(root, 'skills/dsh-hub-dev/assets')
const check = process.argv[2] === '--check'
if (process.argv.length !== (check ? 3 : 2)) throw Error('用法：node scripts/sync-hub-skill.mjs [--check]')
const read = async name => {
  const path = join(root, name)
  if (await realpath(path) !== path) throw Error('模板不能包含链接：' + name)
  return (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
}
const paths = [
  ...files, 'scripts/create-framework.mjs', 'scripts/framework-inputs.mjs',
  'package-lock.json', 'framework/identity.json', 'schemas/module.schema.json',
  'AGENTS.md', 'DEVELOPMENT.md', 'docs/modules.md', 'docs/framework.md',
]
const template = {}
for (const path of paths) template[path] = await read(path)
// Exclude hub.localDir, online market settings and business tool links from the template.
const fields = ['name', 'version', 'type', 'engines', 'main', 'exports', 'files', 'dsh', 'scripts', 'devDependencies']
template['package.json'] = JSON.stringify(Object.fromEntries(fields.map(key => [key, pkg[key]])))
const modules = validate(JSON.parse(await read('market/index.json')))
  .map(({ id, version, sha256 }) => ({ id, version, sha256 }))
  .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const versions = { framework: pkg.version, dsh: pkg.engines.dsh, modules }

if (!check) await mkdir(assets, { recursive: true })
for (const [name, value] of [['framework.json.gz', template], ['versions.json', versions]]) {
  const path = join(assets, name)
  const packed = name.endsWith('.gz')
  const expected = JSON.stringify(value, null, packed ? 0 : 2) + '\n'
  const current = await readFile(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  // Different Node releases may produce different gzip streams for the same input.
  if (current && (packed ? gunzipSync(current).toString() : current.toString().replaceAll('\r\n', '\n')) === expected) continue
  if (check) throw Error(name + ' 与当前源码或市场不一致，请执行 npm run skill:sync 并提交技能变更。')
  await writeFile(path, packed ? gzipSync(expected, { level: 9 }) : expected)
}
// npm pack --json reserves stdout for its manifest.
console.error('dsh-hub-dev 已核对框架 ' + versions.framework + ' 和 ' + modules.length + ' 个子插件版本。')
