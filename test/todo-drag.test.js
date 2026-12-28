import test from 'node:test'
import assert from 'node:assert/strict'
import { destination, trackSort } from '../plugins/todo/drag.js'

function fixture(heights = Array(6).fill(50), height = 300, outerHeight = height) {
  const list = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: -parent.scrollTop, bottom: height - parent.scrollTop }),
  }
  const parent = { scrollTop: 0, getBoundingClientRect: () => ({ top: 0, bottom: outerHeight }) }
  list.parentElement = parent
  let pos = 0
  const rows = heights.map((height) => {
    const offset = pos
    pos += height
    return {
      getBoundingClientRect() {
        const top = offset - list.scrollTop - parent.scrollTop
        return { top, bottom: top + height, height }
      },
    }
  })
  const box = {
    children: rows,
    getBoundingClientRect: () => ({
      left: 10,
      right: 300,
      top: rows[0].getBoundingClientRect().top,
      bottom: rows.at(-1).getBoundingClientRect().bottom,
    }),
  }
  const listeners = new Map()
  let frame,
    captured = false
  const win = {
    innerHeight: 500,
    getComputedStyle: () => ({ overflowY: 'auto' }),
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => {
      assert.equal(listeners.get(name), fn)
      listeners.delete(name)
    },
    requestAnimationFrame(fn) {
      frame = fn
      return 1
    },
    cancelAnimationFrame() {
      frame = null
    },
  }
  const handle = {
    closest: () => box,
    ownerDocument: { defaultView: win },
    setPointerCapture() {
      captured = true
    },
    hasPointerCapture: () => captured,
    releasePointerCapture() {
      captured = false
    },
  }
  const finishes = [],
    previews = []
  function start(from) {
    const r = rows[from].getBoundingClientRect()
    const event = {
      preventDefault() {},
      currentTarget: handle,
      clientY: r.top + r.height / 2,
      clientX: 20,
      pointerId: 5,
    }
    const gesture = trackSort(
      event,
      list,
      from,
      (p) => previews.push(p),
      (i) => finishes.push(i),
    )
    return {
      cancel: gesture.cancel,
      move: (clientY, release = false, extras = {}) => gesture.move({ ...event, clientY, ...extras }, release),
    }
  }
  const cleaned = () => {
    assert(!captured && !frame && !listeners.size)
    assert.equal(previews.at(-1), null)
  }
  return { rows, list, parent, start, previews, finishes, listeners, cleaned, tick: (t) => frame(t) }
}

test('跨行直达目标，行高中点上下几像素不改变落点，空隙两侧含义一致', () => {
  const { rows } = fixture([42, 96, 54, 43, 120, 60])
  for (let from = 0; from < rows.length; from++) {
    for (const [i, row] of rows.entries()) {
      const { top, bottom } = row.getBoundingClientRect()
      for (const delta of [-4, 0, 4]) assert.equal(destination(rows, from, (top + bottom) / 2 + delta, from), i)
      if (i > 0) assert.equal(destination(rows, from, top, from), i - Number(i > from))
    }
  }
})
test('预览和释放在分界处抗抖动，快速松手也按最后有效坐标提交一次', () => {
  const { start, previews, finishes, cleaned } = fixture()
  const a = start(5)
  a.move(28)
  assert.deepEqual(previews.at(-1), { from: 5, index: 0 })
  a.move(41, true)
  a.cancel()
  const b = start(0)
  b.move(275, true)
  assert.deepEqual(finishes, [0, 5])
  cleaned()
})
test('轻触、移回原位、越界松手、Esc、失焦和丢失捕获不写入，忽略其他指针', () => {
  const { start, previews, finishes, listeners, cleaned } = fixture()
  for (const mode of ['tap', 'back', 'outside', 'escape', 'blur', 'cancel']) {
    const { move, cancel } = start(0)
    move(27)
    move(295, true, { pointerId: 7 })
    cancel({ pointerId: 7 })
    assert.equal(previews.at(-1) ?? null, null)
    if (mode !== 'tap') move(265)
    if (mode === 'escape')
      listeners.get('keydown')({ key: 'Escape', stopPropagation() {}, preventDefault() {} })
    if (mode === 'blur') listeners.get('blur')()
    if (mode === 'cancel') cancel({ pointerId: 5 })
    move(mode === 'outside' ? 250 : 26, true, { clientX: mode === 'outside' ? 350 : 20 })
    cleaned()
  }
  assert.deepEqual(finishes, Array(6).fill(null))
})
test('指针静止在边缘也连续上下滚动并重算序号，松手后停止', () => {
  const { list, start, tick, previews, finishes, cleaned } = fixture(Array(24).fill(50), 200)
  const { move } = start(0)
  move(198)
  for (let i = 0; i < 14; i++) tick(i * 16)
  assert(list.scrollTop > 100)
  const down = previews.at(-1).index
  move(4)
  for (let i = 14; i < 20; i++) tick(i * 16)
  const up = previews.at(-1).index
  assert(down > up && up > 0)
  move(4, true)
  assert.deepEqual(finishes, [up])
  cleaned()
})
test('内层已至底部时，外层裁切区域仍可滚动，越界停止滚动', () => {
  const { list, parent, start, tick, finishes, cleaned } = fixture(Array(6).fill(50), 300, 190)
  Object.defineProperty(list, 'scrollTop', { get: () => 0, set() {} })
  const { move } = start(0)
  move(188)
  tick(16)
  assert(parent.scrollTop > 0)
  move(260, true)
  assert.deepEqual(finishes, [null])
  cleaned()
})
