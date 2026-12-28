// Return the final queue index, not the gap number in the unmodified list.
// The middle of a row means "take this place" in either direction. Leave a
// narrow band near the source-facing edge for dropping in the adjacent gap.
export function destination(rows, from, y, previous) {
  let low = 0
  let high = rows.length - 1
  while (low < high) {
    const i = Math.floor((low + high) / 2)
    const up = i < from
    const rect = rows[up ? i : i + 1].getBoundingClientRect()
    const inset = Math.min(10, rect.height / 4)
    const boundary = up ? rect.bottom - inset : rect.top + inset
    // Avoid flickering back and forth near the boundary on a shaky release.
    const slack = previous === i ? 3 : previous === i + 1 ? -3 : 0
    if (y < boundary + slack) high = i
    else low = i + 1
  }
  return low
}

// The Desktop settings page may clip the inner scrolling list.
function clippingParents(list, win) {
  const parents = []
  for (let p = list.parentElement; p; p = p.parentElement) {
    const overflow = win.getComputedStyle(p).overflowY
    if (overflow !== 'visible')
      parents.push({ element: p, scrollable: /^(auto|scroll|overlay)$/.test(overflow) })
  }
  return parents
}

export function trackSort(event, list, from, preview, finish) {
  const handle = event.currentTarget
  const box = handle.closest('ul')
  const win = handle.ownerDocument.defaultView
  const parents = clippingParents(list, win)
  const { pointerId, clientY: origin } = event
  let index = from,
    active = false,
    ended = false
  let x, y, frame, lastTime
  event.preventDefault()
  handle.setPointerCapture(pointerId)

  function end(commit = false) {
    if (ended) return
    ended = true
    win.cancelAnimationFrame(frame)
    win.removeEventListener('keydown', escape, true)
    win.removeEventListener('blur', cancel)
    win.removeEventListener('scroll', update, true)
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    preview(null)
    finish(commit && active && index !== from ? index : null)
  }
  function cancel(e) {
    if (e?.pointerId == null || e.pointerId === pointerId) end()
  }
  function escape(e) {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    end()
  }
  function move(e, release = false) {
    if (ended || e.pointerId !== pointerId) return
    x = e.clientX
    y = e.clientY
    if (Math.abs(y - origin) >= 5) active = true
    update()
    if (release) end(true)
  }
  function update() {
    if (!active || ended) return
    win.cancelAnimationFrame(frame)
    const bounds = box.getBoundingClientRect()
    const viewport = list.getBoundingClientRect()
    let top = Math.max(0, viewport.top)
    let bottom = Math.min(win.innerHeight, viewport.bottom)
    for (const { element: parent } of parents) {
      const clip = parent.getBoundingClientRect()
      top = Math.max(top, clip.top)
      bottom = Math.min(bottom, clip.bottom)
    }
    if (
      top >= bottom ||
      x < bounds.left - 10 ||
      x > bounds.right + 10 ||
      y < Math.max(top, bounds.top) - 10 ||
      y > Math.min(bottom, bounds.bottom) + 10
    ) {
      index = null
      lastTime = undefined
      preview({ from, index })
      return
    }
    index = destination(box.children, from, y, index)
    preview({ from, index })
    const band = Math.min(40, (bottom - top) / 4)
    const dy = y < top + band ? y - top - band : Math.max(0, y - bottom + band)
    if (!dy || (dy < 0 ? bounds.top >= top : bounds.bottom <= bottom)) {
      lastTime = undefined
      return
    }
    // Keep scrolling under a stationary pointer. Measure again after scrolling,
    // before painting the marker, even when pointermove events are coalesced.
    frame = win.requestAnimationFrame((time) => {
      if (ended) return
      const dt = lastTime == null ? 16 : Math.min(32, time - lastTime)
      lastTime = time
      const delta = Math.sign(dy) * Math.max(1, Math.min(1, Math.abs(dy) / band) * dt * 0.65)
      // If the inner list is already at its limit, the last rows may
      // still be hidden by the surrounding settings page.
      const scroll = (element) => {
        const before = element.scrollTop
        element.scrollTop += delta
        return element.scrollTop !== before
      }
      if (scroll(list) || parents.some(({ element, scrollable }) => scrollable && scroll(element))) update()
    })
  }
  win.addEventListener('keydown', escape, true)
  win.addEventListener('blur', cancel)
  win.addEventListener('scroll', update, true)
  return { move, cancel }
}
