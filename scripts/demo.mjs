import identity from '../framework/identity.json' with { type: 'json' }
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../', import.meta.url))
const command = process.env.DSH_BIN || 'dsh'
const bin = /[\\/]/.test(command) ? realpathSync(command) : command
const npm = process.env.npm_execpath
if (!npm) throw Error('请使用 npm run demo')
await import('./isolated-env.mjs')

// Build only in this run's private directory. Preserve pinned compatibility archives.
const stage = resolve('demo')
mkdirSync(stage)
for (const name of ['package.json', 'cordis.patch.yml', 'framework', 'plugins', 'market']) {
  cpSync(join(source, name), join(stage, name), {
    recursive: true,
    filter(path) {
      if (lstatSync(path).isSymbolicLink()) throw Error('演示输入不能包含符号链接')
      return true
    },
  })
}
for (const script of ['market.mjs', 'framework.mjs']) {
  execFileSync(process.execPath, [join(source, 'scripts', script)], { cwd: stage, stdio: 'inherit' })
}
const filename = execFileSync(process.execPath, [npm, 'pack', '--silent', '--ignore-scripts'], {
  cwd: stage, encoding: 'utf8',
}).trim().split('\n').at(-1)
const env = { ...process.env, [identity.sourceEnv]: stage }
execFileSync(bin, ['plugin', '--profile', 'web', 'add', join(stage, filename), '--ignore-scripts'], {
  env, stdio: 'inherit',
})
const profile = join(env.DSH_HOME, 'profiles', 'web')
if (realpathSync(profile) !== profile) throw Error('Web 配置路径异常')
console.log('临时 Web 配置已就绪。用独立浏览器窗口打开本机链接，在「插件 → ' + identity.title + '」中试用，按 Ctrl+C 退出。')
// Let the foreground CLI stop before removing this run's profile.
const child = spawn(bin, ['--profile', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
  env, stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { if (!child.killed) child.kill(signal) })
}
const [status, signal] = await once(child, 'exit')
process.exitCode = status ?? (signal === 'SIGINT' ? 0 : 1)
