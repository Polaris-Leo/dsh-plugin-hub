import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { check, github } from '../framework/catalog.js'
import source from '../package.json' with { type: 'json' }

// Local builds have no public release tag. Use the live examples until release.
const examplesRef = source.version.includes('-local.') ? 'main' : 'v' + source.version
const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const read = (path) => readFile(join(root, path), 'utf8')
const json = (data) => JSON.stringify(data, null, 2) + '\n'
const usage = 'npm run framework:new -- <短名> [--title 名称] [--out 新目录] [--repo owner/repo]'

// Copy only the framework, its authoring tools and independent tests. Never inherit
// an existing market, plugin code, installed data, local source settings or credentials.
const files = [
  '.gitignore',
  ...[
    'batch.jsx',
    'capabilities.js',
    'catalog.js',
    'check.js',
    'client.css',
    'client.jsx',
    'contributions.js',
    'tool-links.js',
    'events.js',
    'icons.jsx',
    'index.js',
    'invocation.js',
    'library.jsx',
    'live.js',
    'module.jsx',
    'runtime.js',
    'session-view.js',
    'view.js',
    'worker.js',
  ].map((x) => 'framework/' + x),
  ...[
    'build.mjs',
    'create-module.mjs',
    'demo.mjs',
    'framework.mjs',
    'manifest.mjs',
    'market.mjs',
    'templates/count.js',
    'templates/host.js',
    'templates/local.jsx',
    'templates/panel.jsx',
  ].map((x) => 'scripts/' + x),
  ...['authoring', 'hub', 'invocation', 'live', 'session-view', 'view'].map((x) => 'test/' + x + '.test.js'),
]

async function create() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      out: { type: 'string' },
      repo: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) return console.log(usage)
  const [prefix] = positionals
  check(positionals.length === 1, usage)
  check(
    /^[a-z][a-z0-9]{2,11}$/.test(prefix) && prefix !== 'hub',
    '短名需为 3 至 12 位小写字母或数字，以字母开头。hub 为原框架保留。',
  )
  const id = 'dsh-' + prefix + '-hub'
  const title = (values.title ?? prefix).trim()
  check(title && title.length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(title), '请提供 1 至 64 个字符的名称。')
  const target = resolve(values.out ?? '../' + id)
  const dir = join(await realpath(dirname(target)), basename(target))
  check(dir !== root && !dir.startsWith(root + sep), '请在原仓库之外创建独立项目。')
  const sourceEnv = 'DSH_' + prefix.toUpperCase() + '_HUB_DIR'
  const hub = values.repo === undefined ? {} : { repository: github(values.repo) }
  const { type, engines, main, exports, files: packed, dsh, devDependencies } = source
  const scripts = Object.fromEntries(
    ['build', 'module:new', 'module:check', 'market', 'test', 'prepack', 'demo'].map((name) => [
      name,
      source.scripts[name],
    ]),
  )
  const pkg = {
    name: id,
    version: '0.1.0',
    private: true,
    description: title,
    type,
    engines,
    hub,
    main,
    exports,
    files: packed,
    dsh,
    scripts,
    devDependencies,
  }
  const lock = JSON.parse(await read('package-lock.json'))
  lock.name = id
  lock.version = pkg.version
  lock.packages[''] = { name: id, version: pkg.version, devDependencies, engines }
  const output = new Map([
    ['package.json', json(pkg)],
    ['package-lock.json', json(lock)],
    ['cordis.patch.yml', '- insert:\n    - id: ' + id + "\n      name: '" + id + "'\n"],
    ['framework/identity.json', json({ id, title, prefix, dataDir: id, sourceEnv })],
    ['plugins/.gitkeep', ''],
    ['market/index.json', json({ schema: 2, items: [], extensions: [], bundles: [] })],
    [
      'README.md',
      [
        '# ' + id,
        '',
        'DSH 独立框架 · 初始市场为空 · 开发默认禁止 npm 发布。',
        '',
        '在仓库根目录按顺序执行以下命令。最后一步需要可用的 DSH CLI 和 pnpm。',
        '',
        '```sh',
        'npm ci',
        'npm test',
        'npm run module:new -- reading-count --title 阅读计数 --with ui,service,tools,skills',
        'npm run module:check',
        'npm run market',
        'npm test',
        'npm run demo',
        '```',
        '',
        '在插件页打开本框架，从市场安装阅读计数。加一后调用 `' +
          prefix +
          '_reading_count_read` 应得到 1。',
        '技能名为 `/' + prefix + '-reading-count-summary`。正式开发时可将上述示例换成自己的模块。',
        '',
        '本地市场变量为 `' + sourceEnv + '`，指向包含 market 的项目根目录。',
        hub.repository ? '默认在线仓库为 `' + hub.repository + '`。' : '默认未设置在线仓库。',
        '',
        '参阅 [开发指南](DEVELOPMENT.md)、[Agent 步骤](AGENTS.md) 和 [框架维护](docs/framework.md)。',
        '',
      ].join('\n'),
    ],
  ])
  for (const path of files) {
    const text = await read(path)
    // DSH can load both stylesheets in a single document.
    output.set(path, /\.(jsx|css)$/.test(path) ? text.replaceAll(/\bph-/g, id + '-') : text)
  }
  const limit = 64 - prefix.length - 2
  const schema = 'schemas/module.schema.json'
  output.set(schema, (await read(schema)).replace('最多 59', '最多 ' + limit))
  for (const path of ['AGENTS.md', 'DEVELOPMENT.md', 'docs/modules.md', 'docs/framework.md']) {
    const text = (await read(path))
      .replace(/<!-- original-only -->[\s\S]*?<!-- end-original -->\n?/g, '')
      .replaceAll('@nakiripolaris/dsh-plugin-hub', id)
      .replaceAll('polaris-plugin-hub', id)
      .replaceAll('plugin-hub/rejected', id + '/rejected')
      .replaceAll('<profileContext.dir>/plugin-hub/', '<profileContext.dir>/' + id + '/')
      .replaceAll('DSH_HUB_DIR', sourceEnv)
      .replaceAll('hub_', prefix + '_')
      .replaceAll(/\bhub-(?=reading|meeting|`)/g, prefix + '-')
      .replaceAll('≤ 59', '≤ ' + limit)
      .replaceAll('插件 → 子插件中心', '插件 → 本框架的显示名称')
      .replaceAll('子插件中心', id + ' ')
      .replaceAll('v' + source.version, 'v' + pkg.version)
      .replaceAll('../test/bundle.test.js', '../test/authoring.test.js')
      .replaceAll('组合包和失败恢复', '能力组合')
      .replaceAll('](test/bundle.test.js)', '](test/hub.test.js)')
      .replaceAll(/\]\((?:\.\.\/)?plugins\/([^)]*)\)/g, (_, file) => {
        const kind = file.endsWith('/') ? 'tree' : 'blob'
        return `](https://github.com/Polaris-Leo/dsh-plugin-hub/${kind}/${examplesRef}/plugins/${file})`
      })
    output.set(path, text)
  }
  // Reserve a fresh directory only after every input has been read and validated.
  await mkdir(dir)
  for (const [path, text] of output) {
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, path), text, { flag: 'wx' })
  }
  console.log('已创建 ' + dir + '。进入新目录后执行 npm ci 和 npm test。')
}

create().catch((error) => {
  console.error(error.code === 'EEXIST' ? '目标已存在，未覆盖已有文件。' : error.message)
  process.exitCode = 1
})
