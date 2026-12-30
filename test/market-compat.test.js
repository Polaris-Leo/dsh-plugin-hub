import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { archive, validate } from '../framework/catalog.js'
import { decode } from '../framework/runtime.js'

const source = new URL('../market/', import.meta.url)
const index = JSON.parse(await readFile(new URL('index.json', source)))
const todo = (rows) => rows.find((row) => row.id === 'todo')

test('旧框架使用原待办包，新框架仅显示一份可用的新版待办', async () => {
  const { scopedBundles, ...legacy } = index
  const old = todo(validate(legacy))
  const current = todo(validate(index))
  assert.equal(old.version, '1.4.0')
  assert.equal(old.sha256, '9f9b6c192219d2c6a26c0989a7645496bc1f0a4f6cf675e142fb0f8038b64e48')
  assert.equal(old.capabilities.context, undefined)
  assert.ok(old.capabilities.tools.every((t) => !t.optional))
  assert.equal(current.version, todo(scopedBundles).version)
  assert.equal(current.capabilities.context, true)
  assert.equal(validate(index).filter((r) => r.id === 'todo').length, 1)
  for (const row of [old, current]) decode(row, await readFile(new URL(archive(row), source)))
  assert.equal(todo(validate({ ...index, bundles: [] })).version, current.version)
})

test('拒绝新数组内重复、跨类型覆盖、相同或倒退的替代版本及无效数组', () => {
  const old = todo(index.bundles)
  const row = todo(index.scopedBundles)
  const check = (scopedBundles) => validate({ ...index, scopedBundles })
  assert.throws(() => check([row, row]))
  assert.throws(() => check([{ ...row, type: 'ui' }]))
  assert.throws(() => check([{ ...row, id: index.items[0].id }]))
  for (const version of [old.version, '1.0.0']) assert.throws(() => check([{ ...row, version }]))
  assert.throws(() => check({}))
})
