export function activate() {
  let length = 25,
    remaining = length * 60000,
    until = 0
  function tick() {
    if (!until) return
    remaining = Math.max(0, until - Date.now())
    if (!remaining) until = 0
  }
  setInterval(tick, 500)
  return (method, minutes) => {
    tick()
    switch (method) {
      case 'status':
        break
      case 'reset':
        until = 0
        remaining = length * 60000
        break
      case 'select':
        if (until || ![5, 15, 25].includes(minutes)) throw Error()
        length = minutes
        remaining = length * 60000
        break
      case 'start':
        if (!remaining) remaining = length * 60000
        if (!until) until = Date.now() + remaining
        break
      case 'pause':
        until = 0
        break
      default:
        throw Error()
    }
    return { length, seconds: Math.ceil(remaining / 1000), running: !!until }
  }
}
