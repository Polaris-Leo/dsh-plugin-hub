// Keep the installed skill read-only. Delegate creation to the matching upstream generator.
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

const skill = fileURLToPath(new URL('..', import.meta.url))
const usage = 'node new-framework.mjs <短名> --out <新目录> [--title 名称] [--repo owner/repo] [--source 源码根目录]'

async function create() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' }, title: { type: 'string' }, repo: { type: 'string' },
      source: { type: 'string' }, help: { type: 'boolean' },
    },
  })
  if (values.help) return console.log(usage)
  if (positionals.length !== 1 || !values.out) throw Error(usage)
  const output = resolve(values.out)
  const parent = await realpath(dirname(output))
  if ((parent + sep).startsWith(skill)) throw Error('请把新项目放在 Skill 目录以外。')

  if (values.source) return generate(resolve(values.source), output, positionals, values)
  const files = JSON.parse(gunzipSync(await readFile(join(skill, 'assets/framework.json.gz')),
    { maxOutputLength: 8 * 1024 * 1024 }))
  const temp = await mkdtemp(join(tmpdir(), 'dsh-hub-template-'))
  try {
    for (const [path, text] of Object.entries(files)) {
      if (typeof text !== 'string' || !path.split('/').every(s => /^(?:\.gitignore|[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)$/.test(s)))
        throw Error('模板文件路径或内容无效')
      const dest = join(temp, path)
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, text, { flag: 'wx' })
    }
    await generate(temp, output, positionals, values)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

async function generate(source, output, positionals, values) {
  const metadata = await readFile(join(source, 'package.json'), 'utf8').catch(e => {
    if (e.code !== 'ENOENT') throw e
    throw Error('未找到生成器，请用 --source 指定可信的原版开发源码，或使用完整技能目录。')
  })
  const pkg = JSON.parse(metadata)
  if (pkg.name !== '@nakiripolaris/dsh-plugin-hub' || !pkg.scripts?.['framework:new'])
    throw Error('需要原版框架开发源码。已有派生框架请在其根目录运行 module:new。')
  const args = [join(source, 'scripts/create-framework.mjs'), ...positionals, '--out', output]
  for (const key of ['title', 'repo']) {
    if (values[key] !== undefined) args.push('--' + key + '=' + values[key])
  }
  execFileSync(process.execPath, args, { stdio: 'inherit' })

  // 0.8.6 was distributed without a matching Git tag. Pin example links in the new docs.
  if (pkg.version === '0.8.6') {
    const ref = 'e32332161eef5be9dbd94417ae875f38aacf3d4c'
    for (const name of ['DEVELOPMENT.md', 'docs/framework.md', 'docs/modules.md']) {
      const file = join(output, name)
      const before = await readFile(file, 'utf8')
      const after = before.replace(/(https:\/\/github\.com\/Polaris-Leo\/dsh-plugin-hub\/(?:tree|blob)\/)v0\.8\.6\/plugins\//g,
        (_, base) => base + ref + '/plugins/')
      if (after !== before) await writeFile(file, after)
    }
  }
}

create().catch(error => {
  if (error.status === undefined) console.error(error.message)
  process.exitCode = 1
})
