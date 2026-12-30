import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Contributions } from '../framework/contributions.js'

test('cross-module collisions leave existing tools and skills registered', async () => {
  const tools = new Map()
  let provider
  const registry = new Contributions({
    tools: {
      register(spec) {
        tools.set(spec.name, spec)
        return () => tools.delete(spec.name)
      },
      get: name => tools.get(name),
    },
    skills: { registerProvider(fn) {
      provider = fn({ signal: new AbortController().signal, invalidate() {} })
    } },
    emit() {},
  })
  const group = {
    enabled: true,
    item: { id: 'sample', sha256: 'a', capabilities: {
      tools: [{ id: 'run', parameters: {} }], skills: [{ id: 'info' }],
    } },
    data: { tools: [''], skills: ['original'] },
  }
  registry.replace('sample', group)
  const original = tools.get('hub_sample_run')
  const [candidate] = await provider.list()
  for (const [type, id] of [['tool', 'sample-run'], ['skill', 'sample-info']]) {
    const record = { enabled: true, item: { type, id, sha256: 'b' }, data: { parameters: {} } }
    assert.throws(() => registry.replace(id, record), /调用名称/)
    assert.equal(tools.get('hub_sample_run'), original)
    assert.equal((await provider.get(candidate)).content, 'original')
  }
  registry.replace('sample', group)
  assert.equal(tools.size, 1)
  assert.equal(await provider.get(candidate), undefined)
  registry.dispose()
  assert.equal(tools.size, 0)
})
