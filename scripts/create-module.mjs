import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { check } from '../framework/catalog.js'
import { entryName } from '../framework/view.js'
import { checkSource, marketRow } from './manifest.mjs'

const usage = 'npm run module:new -- <id> [--title 名称] [--with ui,service,tools,skills] [--share-with 读者ID | --read-from 来源ID]'
const template = (file) => readFile(new URL('./templates/' + file, import.meta.url), 'utf8')

async function create() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      with: { type: 'string', default: 'ui' },
      'share-with': { type: 'string' },
      'read-from': { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) return console.log(usage)
  check(positionals.length === 1, usage)
  const [id] = positionals
  const parts = values.with.split(',')
  const selected = new Set(parts)
  check(
    parts.length === selected.size && parts.every((k) => ['ui', 'service', 'tools', 'skills'].includes(k)),
    usage,
  )
  const files = new Map()
  const capabilities = {}
  const service = selected.has('service')
  const reader = values['share-with']
  const from = values['read-from']
  if (reader !== undefined || from !== undefined) {
    check(service && !!reader !== !!from && (reader === undefined || from === undefined), usage)
  }
  if (selected.has('ui')) {
    capabilities.ui = { entry: 'client.jsx' }
    files.set('client.jsx', from
      ? (await template('shared-panel.jsx')).replaceAll('SOURCE_ID', from)
      : await template(service ? 'panel.jsx' : 'local.jsx'))
  }
  if (service) {
    capabilities.service = { entry: 'host.js' }
    const view = { name: 'counter-v1', fields: ['count'] }
    if (reader) capabilities.service.provides = [{ ...view, readers: [reader] }]
    if (from) capabilities.service.consumes = [{ ...view, from }]
    const host = await template(from ? 'shared-reader.js' : reader ? 'shared-source.js' : 'host.js')
    files.set('host.js', from ? host.replaceAll('SOURCE_ID', from) : host)
  }
  if (selected.has('tools')) {
    capabilities.tools = [
      service
        ? { id: 'read', description: '读取当前计数。', parameters: {}, method: 'read' }
        : {
            id: 'count',
            description: '统计 text 中的 Unicode 码点数。',
            parameters: { text: 'string' },
            entry: 'count.js',
          },
    ]
    if (from) capabilities.tools[0].description = '读取 ' + from + ' 的共享计数。available 为 false 时来源不可用，不能按零处理。'
    if (!service) files.set('count.js', await template('count.js'))
  }
  if (selected.has('skills')) {
    const entry = 'skills/summary/SKILL.md'
    const tool = capabilities.tools?.[0]
    const name = tool && entryName({ type: 'tool', id: id + '-' + tool.id })
    const prompt = !tool
      ? '用一句话概括用户提供的文本。缺少文本时请用户补充。'
      : service
        ? '调用 ' + name + ' 获取当前计数，简短报告结果。无法读取时如实说明。'
        : '调用 ' + name + ' 统计用户提供的文本，报告码点数。缺少文本时请用户补充。'
    capabilities.skills = [
      {
        id: 'summary',
        entry,
        description: !tool ? '概括给定文本。' : service ? '报告当前计数。' : '报告文本的码点数。',
      },
    ]
    const unavailable = from && tool ? 'available 为 false 时说明共享来源不可用，不要报告为零。' : ''
    files.set(entry, prompt + unavailable + '\n')
  }
  const meta = {
    $schema: '../../schemas/module.schema.json',
    id,
    title: values.title ?? id,
    version: '1.0.0',
    description: '示例模块，请按实际用途修改描述和实现。',
    capabilities,
  }
  checkSource(meta)
  marketRow(meta)
  files.set('module.json', JSON.stringify(meta, null, 2) + '\n')
  const dir = join('plugins', id)
  // Never merge into an existing directory (even an empty one).
  await mkdir(dir)
  if (capabilities.skills) await mkdir(join(dir, 'skills', 'summary'), { recursive: true })
  for (const [file, body] of files) await writeFile(join(dir, file), body, { flag: 'wx' })
  console.log('已创建 ' + dir + '。替换示例内容后运行 npm run module:check。')
}

create().catch((e) => {
  console.error(e.code === 'EEXIST' ? '目标已存在，未覆盖已有文件。' : e.message)
  process.exitCode = 1
})
