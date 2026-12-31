import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import identity from '../framework/identity.json' with { type: 'json' }
import pkg from '../package.json' with { type: 'json' }

test('框架保留左侧工作台和包设置，不占用插件管理页顶栏', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../framework/client.jsx', import.meta.url))],
    bundle: true, write: false, format: 'cjs', target: 'es2022',
    external: ['react', '@deepseek-ai/dsh-client-ui-primitives'],
    define: { __BUNDLE_NAME__: JSON.stringify(pkg.name) },
  })
  const module = { exports: {} }
  runInNewContext(outputFiles[0].text, { module, require: () => ({ Component: class {} }) })
  const entries = []
  const ctx = {
    effect: fn => fn(),
    inject: (keys, fn) => { if (keys.includes('layout')) fn(ctx) },
    slots: {
      inject: (_, fn) => fn(),
      register: spec => { entries.push(spec) },
    },
  }
  module.exports.apply(ctx)
  const slots = name => entries.filter(entry => entry.name === name)
  assert.deepEqual(slots('plugins.tab'), [])
  assert.deepEqual(slots('main').map(s => s.key), [identity.id])
  assert.deepEqual(slots('sidebar.panellist').map(s => [s.id, s.label()]), [[identity.id, identity.title]])
  assert.deepEqual(slots('plugins.bundle.config').map(s => s.key), [pkg.name])
})
