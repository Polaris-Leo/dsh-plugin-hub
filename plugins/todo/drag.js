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
  let x, y, frame, lastTime, releaseTimer
  let velocity = 0
  let remaining = 0
  let fraction = 0
  event.preventDefault()
  // Capture can be refused when a very fast mouse press has already ended.
  // Window capture-phase listeners below still see releases on other elements.
  try {
    handle.setPointerCapture(pointerId)
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
  }

  const pointerEvents = {
    pointermove: onMove,
    pointerup: onUp,
    pointercancel: cancel,
    lostpointercapture: lost,
    pointerdown: cancel,
  }

  function end(commit = false) {
    if (ended) return
    ended = true
    stopScroll()
    if (releaseTimer != null) win.clearTimeout(releaseTimer)
    for (const [name, fn] of Object.entries(pointerEvents)) win.removeEventListener(name, fn, true)
    win.removeEventListener('keydown', escape, true)
    win.removeEventListener('blur', cancel)
    win.removeEventListener('scroll', layoutChanged, true)
    win.removeEventListener('resize', layoutChanged)
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    preview(null)
    finish(commit && active && index !== from ? index : null)
  }
  function cancel(e) {
    if (e?.pointerId == null || e.pointerId === pointerId) end()
  }
  // Some native drags report buttons=0 or lose capture just before pointerup.
  // Freeze the preview. Only the actual up may commit, never a timeout or hover.
  function awaitRelease() {
    if (releaseTimer != null || ended) return
    stopScroll()
    releaseTimer = win.setTimeout(() => end(), 250)
  }
  function lost(e) {
    if (e.pointerId !== pointerId) return
    if (e.pointerType === 'mouse' && e.buttons === 0) awaitRelease()
    else end()
  }
  function onMove(e) {
    if (e.pointerId !== pointerId || releaseTimer != null) return
    if (e.pointerType === 'mouse' && e.buttons === 0) awaitRelease()
    else move(e)
  }
  function onUp(e) {
    move(e, true)
  }
  function escape(e) {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    end()
  }
  function stopScroll() {
    if (frame != null) win.cancelAnimationFrame(frame)
    frame = lastTime = undefined
    velocity = fraction = 0
  }
  function tick(time) {
    frame = undefined
    if (ended || !velocity) return
    const dt = lastTime == null ? 16 : Math.min(32, Math.max(0, time - lastTime))
    lastTime = time
    // Carry fractional pixels between frames so shallow movement also works
    // on screens that round scrollTop to whole pixels.
    fraction += velocity * dt
    const delta = Math.sign(velocity) * Math.min(remaining, Math.trunc(Math.abs(fraction)))
    if (!delta) {
      frame = win.requestAnimationFrame(tick)
      return
    }
    fraction -= delta
    const scroll = (element) => {
      const before = element.scrollTop
      element.scrollTop += delta
      return element.scrollTop !== before
    }
    // A second scroll container may hide the last rows of the inner list.
    if (scroll(list) || parents.some(({ element, scrollable }) => scrollable && scroll(element))) {
      update()
    } else {
      stopScroll()
      update(false, true)
    }
  }
  function move(e, release = false) {
    if (ended || e.pointerId !== pointerId) return
    // A scroll may have landed between the last preview and pointerup.
    // Keep the shown index for a stationary release, but always check bounds.
    const keep = release && active && index != null && Math.abs(y - e.clientY) <= 3
    x = e.clientX
    y = e.clientY
    if (Math.abs(y - origin) >= 5) active = true
    update(keep, release)
    if (release) end(true)
  }
  function layoutChanged() {
    if (releaseTimer == null) update()
  }
  function update(keep = false, blocked = false) {
    if (!active || ended) return
    const bounds = box.getBoundingClientRect()
    const viewport = list.getBoundingClientRect()
    let top = Math.max(0, viewport.top)
    let bottom = Math.min(win.innerHeight, viewport.bottom)
    for (const { element: parent } of parents) {
      const clip = parent.getBoundingClientRect()
      top = Math.max(top, clip.top)
      bottom = Math.min(bottom, clip.bottom)
    }
    if (top >= bottom || bounds.bottom <= top || bounds.top >= bottom || !box.children.length) {
      end()
      return
    }
    const offset = list.scrollTop - viewport.top
    const pad = Math.min(18, (bottom - top) / 2)
    const clamp = (v, margin) => Math.max(top + margin, Math.min(bottom - margin, v))
    if (
      x < bounds.left - 10 ||
      x > bounds.right + 10 ||
      y < top - 20 ||
      y > bottom + 20 ||
      clamp(y, 0) < bounds.top - 10 ||
      clamp(y, 0) > bounds.bottom + 10
    ) {
      index = null
      stopScroll()
      preview({ from, index, badge: offset + clamp(y, pad) })
      return
    }
    if (keep) return
    index = destination(box.children, from, clamp(y, 0), index)
    const band = Math.min(64, (bottom - top) / 4)
    const depth = Math.min(1, Math.max(0, 1 - Math.min(y - top, bottom - y) / band))
    const sign = y < (top + bottom) / 2 ? -1 : 1
    remaining = sign < 0 ? top - bounds.top : bounds.bottom - bottom
    if (!depth || remaining < 0.5 || blocked) {
      stopScroll()
    } else {
      if (Math.sign(velocity) !== sign) stopScroll()
      velocity = sign * (0.055 + 0.78 * depth * depth)
      // Scroll events and pointer moves must not starve a pending frame.
      if (frame == null) frame = win.requestAnimationFrame(tick)
    }
    const row = box.children[index].getBoundingClientRect()
    const gap = index < from ? row.top : row.bottom
    preview({
      from,
      index,
      direction: Math.sign(velocity),
      line: offset + clamp(gap, 2),
      badge: offset + clamp((row.top + row.bottom) / 2, pad),
    })
  }
  for (const [name, fn] of Object.entries(pointerEvents)) win.addEventListener(name, fn, true)
  win.addEventListener('keydown', escape, true)
  win.addEventListener('blur', cancel)
  win.addEventListener('scroll', layoutChanged, true)
  win.addEventListener('resize', layoutChanged)
  return { cancel }
}
