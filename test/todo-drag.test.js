import '../scripts/isolated-env.mjs'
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
  let scheduled = 0,
    frame,
    timer,
    captured = false
  const win = {
    setTimeout(fn) {
      assert(!timer)
      timer = fn
      return 1
    },
    clearTimeout() {
      timer = null
    },
    innerHeight: 500,
    getComputedStyle: () => ({ overflowY: 'auto' }),
    addEventListener(name, fn, capture) {
      if (name.startsWith('pointer') || name === 'lostpointercapture') assert.equal(capture, true)
      listeners.set(name, fn)
    },
    removeEventListener(name, fn, capture) {
      if (name.startsWith('pointer') || name === 'lostpointercapture') assert.equal(capture, true)
      assert.equal(listeners.get(name), fn)
      listeners.delete(name)
    },
    requestAnimationFrame(fn) {
      frame = fn
      return ++scheduled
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
    const move = listeners.get('pointermove')
    const up = listeners.get('pointerup')
    return {
      cancel: gesture.cancel,
      move: (clientY, release = false, extras = {}) => (release ? up : move)({ ...event, clientY, ...extras }),
    }
  }
  const cleaned = () => {
    assert(!captured && !frame && !timer && !listeners.size)
    assert.equal(previews.at(-1), null)
  }
  return {
    handle,
    rows,
    list,
    parent,
    start,
    previews,
    finishes,
    listeners,
    cleaned,
    scheduled: () => scheduled,
    pending: () => !!frame,
    expire: () => timer(),
    tick: (t) => {
      const fn = frame
      frame = null
      fn(t)
    },
  }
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
  assert.equal(previews.at(-1).index, 0)
  assert.equal(previews.at(-1).from, 5)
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

test('长列表的密集指针和滚动事件复用同一待执行帧，退出边缘立即停止', () => {
  const f = fixture(Array(60).fill(50), 240)
  const { move } = f.start(0)
  move(237)
  for (let i = 0; i < 20; i++) {
    move(237 + (i % 2))
    f.listeners.get('scroll')()
  }
  assert.equal(f.scheduled(), 1)
  f.tick(16)
  assert(f.list.scrollTop > 0)
  move(120)
  assert(!f.pending())
  move(120, true)
  f.cleaned()
})
test('边缘停留速度随深度变化，浅区精调，深区跨行，轻微越界仍能松手', () => {
  const travel = (y) => {
    const f = fixture(Array(60).fill(50), 240)
    const { move } = f.start(0)
    move(y)
    for (let i = 0; i < 25 && f.pending(); i++) f.tick(i * 16)
    const target = f.previews.at(-1).index
    move(y, true)
    f.cleaned()
    assert.equal(f.finishes[0], target)
    return f.list.scrollTop
  }
  const shallow = travel(195)
  const deep = travel(238)
  assert(shallow > 0 && shallow < deep / 3)
  assert(deep > 230)
  assert(travel(255) >= deep)
})
test('待完成组之后还有其他分组，自动滚动精确停在本组末尾且不钻入下一组', () => {
  const f = fixture([50, 50, 50, 50, 50, 53], 300)
  const { move } = f.start(0)
  move(299)
  f.tick(16)
  assert.equal(f.list.scrollTop, 3)
  assert(!f.pending())
  move(299, true)
  assert.deepEqual(f.finishes, [5])
  f.cleaned()
})
test('上下边缘遇到半行时插入线和序号保持可见，越界取消不提交', () => {
  const f = fixture(Array(30).fill(50), 225)
  const { move } = f.start(1)
  move(222)
  const down = f.previews.at(-1)
  assert.equal(down.index, 4)
  assert(down.line <= 224 && down.badge <= 207)
  assert.equal(down.direction, 1)
  f.list.scrollTop = 75
  move(3)
  const up = f.previews.at(-1)
  assert.equal(up.index, 1)
  assert(up.badge >= 93)
  assert.equal(up.direction, -1)
  move(-60)
  assert(!f.pending())
  move(-60, true)
  assert.deepEqual(f.finishes, [null])
  f.cleaned()
})
test('指针停止后延迟的滚动事件不能让松手落点跳到未展示的下一行', () => {
  const f = fixture(Array(60).fill(50), 240)
  const { move } = f.start(0)
  move(238)
  const shown = f.previews.at(-1).index
  f.list.scrollTop += 32
  move(239, true)
  assert.equal(f.finishes[0], shown)
  f.cleaned()
})
test('持续按住略越过边缘，滚到末项不会变成取消，反向回到首项后不再滚动', () => {
  const f = fixture(Array(80).fill(52), 260)
  const { move } = f.start(2)
  const hold = (y) => {
    move(y)
    let i = 0
    while (f.pending() && i < 700) {
      f.tick(i++ * 16)
      f.listeners.get('scroll')()
    }
    assert(i > 200 && i < 700)
    return f.previews.at(-1)
  }
  const last = hold(275)
  assert.equal(last.index, 79)
  assert.equal(last.direction, 0)
  assert.equal(f.list.scrollTop, 3900)
  const first = hold(-15)
  assert.equal(first.index, 0)
  assert.equal(first.direction, 0)
  assert.equal(f.list.scrollTop, 0)
  move(-15, true)
  assert.deepEqual(f.finishes, [0])
  f.cleaned()
})
test('屏幕刷新频率变化时相同停留时长的滚动量接近，失焦取消待执行帧', () => {
  const distance = (hz) => {
    const f = fixture(Array(100).fill(47), 240)
    const { move } = f.start(0)
    move(223)
    for (let i = 0; i <= hz; i++) f.tick((1000 * i) / hz)
    f.listeners.get('blur')()
    f.cleaned()
    return f.list.scrollTop
  }
  assert(Math.abs(distance(60) - distance(120)) <= 1)
})

test('快速拖动的松手落在窗口其他元素时仍提交一次，不要求收到中间移动', () => {
  for (const moved of [false, true]) {
    const f = fixture(Array(60).fill(50), 225)
    const g = f.start(0)
    if (moved) g.move(220)
    const up = f.listeners.get('pointerup')
    assert.ok(up)
    up({ pointerId: 9, clientX: 30, clientY: 236 })
    assert.equal(f.finishes.length, 0)
    up({ pointerId: 5, clientX: 30, clientY: 236 })
    up({ pointerId: 5, clientX: 30, clientY: 60 })
    assert.deepEqual(f.finishes, [4])
    f.cleaned()
  }
})

test('桌面鼠标先失捕或移动时已无按键，只短暂等待真实松手，不能把悬停当作提交', () => {
  for (const type of ['lostpointercapture', 'pointermove']) {
    const f = fixture(Array(60).fill(50), 225)
    const g = f.start(0)
    g.move(224)
    f.tick(16)
    const before = f.previews.at(-1)
    f.listeners.get(type)({ pointerId: 5, pointerType: 'mouse', buttons: 0, clientX: 30, clientY: 60 })
    assert.equal(f.pending(), false)
    f.listeners.get('scroll')()
    assert.equal(f.previews.at(-1), before)
    assert.deepEqual(f.finishes, [])
    f.listeners.get('pointerup')({ pointerId: 5, clientX: 30, clientY: 224 })
    assert.deepEqual(f.finishes, [before.index])
    f.cleaned()
  }
})

test('手柄无法捕获的快速拖放仍由窗口处理，释放信号抢在首次有效移动之前', () => {
  const f = fixture(Array(30).fill(50), 370)
  f.handle.setPointerCapture = () => { throw new DOMException('inactive', 'NotFoundError') }
  const { move } = f.start(6)
  move(353, false, { pointerType: 'mouse', buttons: 0 })
  assert(!f.pending() && !f.previews.length)
  move(381, true, { pointerType: 'mouse', buttons: 0 })
  assert.deepEqual(f.finishes, [7])
  f.cleaned()
})

test('失捕后无松手、仍按住、取消、另一次按下、失焦及越界均不写入', () => {
  for (const reason of ['timeout', 'held', 'pointercancel', 'pointerdown', 'blur', 'outside', 'touch']) {
    const f = fixture(Array(60).fill(50), 225)
    f.start(0).move(220)
    const evt = { pointerId: 5, pointerType: 'mouse', buttons: 0, clientX: 30, clientY: 220 }
    const late = f.listeners.get('pointerup')
    f.listeners.get('lostpointercapture')({
      ...evt, buttons: reason === 'held' ? 1 : 0, pointerType: reason === 'touch' ? 'touch' : 'mouse',
    })
    if (reason === 'timeout') f.expire()
    if (reason === 'outside') late({ ...evt, clientY: 265 })
    if (['pointercancel', 'pointerdown', 'blur'].includes(reason)) f.listeners.get(reason)(evt)
    late(evt)
    assert.deepEqual(f.finishes, [null], reason)
    f.cleaned()
  }
})
