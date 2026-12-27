import identity from '../framework/identity.json' with { type: 'json' }
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'

const stage = mkdtempSync(join(tmpdir(), 'dsh-hub-demo-'))
try {
  const cwd = join(stage, 'project')
  mkdirSync(cwd)
  const env = {
    ...process.env,
    DSH_HOME: join(stage, 'home'),
    DSH_TELEMETRY_DISABLED: '1',
    [identity.sourceEnv]: resolve('.'),
  }
  const filename = execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--silent', '--pack-destination', stage],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .at(-1)
  const bin = process.env.DSH_BIN || 'dsh'
  execFileSync(bin, ['plugin', '--profile', 'web', 'add', join(stage, filename), '--ignore-scripts'], {
    cwd,
    env,
    stdio: 'inherit',
  })
  console.log('临时 Web 配置已就绪。在「插件 → ' + identity.title + '」中试用，按 Ctrl+C 退出。')
  // Wait for the foreground CLI to finish before deleting the disposable profile.
  process.on('SIGINT', () => {})
  const child = spawnSync(bin, ['--profile', 'web', '--host', '127.0.0.1', '--port', '0'], {
    cwd,
    env,
    stdio: 'inherit',
  })
  if (child.error) throw child.error
  process.exitCode = child.status ?? (child.signal === 'SIGINT' ? 0 : 1)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
