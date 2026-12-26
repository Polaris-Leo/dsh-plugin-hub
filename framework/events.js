import { randomUUID } from 'node:crypto'
import { check, Notice } from './check.js'

// One cursor per open panel. Retain only invalidations, never data or call arguments.
export class Changes {
  cursor = randomUUID()
  history = []
  waiting = new Set()
  closed = false

  publish(change) {
    if (this.closed) return
    this.history.push({ after: this.cursor, change })
    if (this.history.length > 128) this.history.shift()
    this.cursor = randomUUID()
    for (const wake of this.waiting) wake()
  }

  async watch(cursor, signal) {
    signal?.throwIfAborted()
    check(!this.closed, '中心已关闭。')
    if (cursor === this.cursor) {
      check(this.waiting.size < 128, '实时连接过多，请稍后重试。')
      await new Promise((resolve, reject) => {
        const abort = () => {
          this.waiting.delete(wake)
          reject(new Notice('订阅已取消。'))
        }
        const wake = () => {
          this.waiting.delete(wake)
          signal?.removeEventListener('abort', abort)
          resolve()
        }
        this.waiting.add(wake)
        signal?.addEventListener('abort', abort, { once: true })
      })
    }
    check(!this.closed, '中心已关闭。')
    signal?.throwIfAborted()
    const start = this.history.findIndex((entry) => entry.after === cursor)
    // Opening, reconnecting to another process or exceeding the history always
    // requires a fresh snapshot. A write racing the next watch stays in history.
    return {
      cursor: this.cursor,
      changes: start < 0 ? null : this.history.slice(start).map((entry) => entry.change),
    }
  }

  close() {
    this.closed = true
    for (const wake of this.waiting) wake()
    this.history.length = 0
  }
}
