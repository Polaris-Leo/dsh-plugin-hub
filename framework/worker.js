// Trusted local code only. A Worker controls lifetime, not permissions.
import { parentPort, workerData } from 'node:worker_threads'
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const { code, storage: path } = workerData
const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
let started = false
// A notification never carries user input. The host supplies identity and revision.
let queued = false
function invalidate() {
  if (!path || queued) return
  queued = true
  queueMicrotask(() => {
    queued = false
    parentPort.postMessage({ invalidate: true })
  })
}
const context = {
  invalidate,
  read() {
    try {
      return JSON.parse(readFileSync(path, 'utf8'))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      return null
    }
  },
  write(value) {
    if (!started) throw Error('Write only during active requests')
    const temp = path + '.' + randomUUID()
    try {
      writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
      renameSync(temp, path)
      invalidate()
    } finally {
      try {
        unlinkSync(temp)
      } catch {}
    }
  },
  remind(message) {
    if (typeof message === 'string') parentPort.postMessage({ reminder: message.slice(0, 140) })
  },
}
const dispatch = path ? await mod.activate(context) : await mod.activate()
if (typeof dispatch !== 'function') throw Error('Invalid service entry')
parentPort.on('message', async ({ id, method, args, invocation }) => {
  started = true
  try {
    const result = invocation === undefined ? dispatch(method, args) : dispatch(method, args, invocation)
    const value = JSON.parse(JSON.stringify((await result) ?? null))
    parentPort.postMessage({ id, ok: true, value })
  } catch {
    parentPort.postMessage({ id, ok: false })
  }
})
parentPort.postMessage({ id: 0, ok: true })
