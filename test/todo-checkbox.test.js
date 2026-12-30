import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'

const source = await readFile(new URL('../plugins/todo/controls.jsx', import.meta.url), 'utf8')
const { code } = await transform(source, { loader: 'jsx', format: 'esm' })
const { controls } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))

for (const prefix of ['', '选择 ']) {
  test('任务改名时同步原生输入框名称，保留' + (prefix ? '多选前缀' : '完成状态'), () => {
    const React = {
      createElement: (type, props, child) => ({ type, props, child }),
      useCallback: callback => callback,
    }
    const { TaskCheckbox } = controls(React, { Checkbox: 'native' })
    const input = {
      type: 'checkbox',
      setAttribute(key, value) { this[key] = value },
    }
    const onChange = () => assert.fail('改名不应触发勾选')
    for (const title of ['初稿', '终稿 & 校对']) {
      const label = prefix + title
      const node = TaskCheckbox({ label, checked: true, onChange })
      assert.equal(node.type, 'native')
      assert.equal(node.props.checked, true)
      assert.equal(node.props.onChange, onChange)
      assert.equal(node.props.label.child, label)
      node.props.label.props.ref({ closest: selector => selector === 'label' ? { control: input } : null })
      assert.equal(input['aria-label'], label)
      node.props.label.props.ref(null)
    }
  })
}
