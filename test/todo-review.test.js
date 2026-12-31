import '../scripts/isolated-env.mjs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'

// Exercise both rendering branches with an actual delivery. Empty and pending
// lists never render the acceptance button or its host icon.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../plugins/todo/client.jsx', import.meta.url))],
  format: 'esm',
  bundle: true,
  write: false,
})
const { default: create } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

for (const surface of ['session', 'full']) {
  test(surface + ' 显示交付说明和验收按钮，只在确认时提交当前修订', async () => {
    const task = { id: 'a', title: '核对首页', revision: 'r1', work: 'review', result: '已更新布局', due: '' }
    const state = [],
      effects = [],
      calls = []
    let cursor = 0
    const React = {
      Fragment: 'fragment',
      createElement(type, props, ...children) {
        assert.ok(type, '任务行引用了不存在的组件或图标')
        if (typeof type === 'function') return type({ ...props, children })
        return { type, props, children }
      },
      useState(initial) {
        const key = cursor++
        if (state.length === key) state.push(typeof initial === 'function' ? initial() : initial)
        return [
          state[key],
          (next) => {
            state[key] = typeof next === 'function' ? next(state[key]) : next
          },
        ]
      },
      useRef: (current) => ({ current }),
      useEffect: (effect) => effects.push(effect),
      useLayoutEffect() {},
      useImperativeHandle() {},
      useCallback: (fn) => fn,
    }
    const primitives = new Proxy({}, { get: (_, key) => key })
    const Todo = create(React, primitives)
    const call = async (name, args) => {
      calls.push([name, args])
      if (name === 'list') return { tasks: [task] }
    }
    function render() {
      cursor = 0
      return Todo({ visible: true, surface, call, context: { sessionId: 'A' } })
    }
    render()
    const cleanups = effects.map((effect) => effect())
    await Promise.resolve()
    for (const dispose of cleanups) dispose?.()
    const nodes = []
    function visit(node) {
      if (!node?.type) return
      nodes.push(node)
      node.children.flat().forEach(visit)
    }
    visit(render())
    assert.ok(nodes.some((n) => n.children.includes(task.result)))
    const accept = nodes.find((n) => n.type === 'Button' && n.children.includes('验收'))
    assert.ok(accept?.children.some((n) => n.type === 'IconCheckOutlineRegular'))
    assert.deepEqual(calls, [['list', { scope: 'session' }]])
    await accept.props.onClick()
    assert.deepEqual(calls[1], ['accept', { id: 'a', revision: 'r1', scope: 'session' }])
  })
}
