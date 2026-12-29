import { shared } from './sharing.js'
import { capabilities, validateParameters } from './capabilities.js'
import { Worker } from 'node:worker_threads'
import { Notice, check, digest, packageLimit } from './catalog.js'

export function decode(item, bytes) {
  check(bytes.length <= packageLimit && digest(bytes) === item.sha256, '子插件校验失败，未加载。')
  const data = JSON.parse(bytes)
  check(
    data.api === (shared(item.capabilities) ? 3 : item.type === 'bundle' ? 2 : 1) &&
      data.id === item.id &&
      data.version === item.version &&
      data.type === item.type &&
      typeof data.client === 'string' &&
      typeof data.css === 'string' &&
      typeof data.host === 'string' &&
      (item.type === 'ui'
        ? data.client && !data.host
        : item.type === 'service'
          ? data.host
          : item.type === 'bundle'
            ? !!data.client === item.capabilities.ui &&
              !!data.host === item.capabilities.service &&
              (data.client || !data.css)
            : !data.client && !data.css),
    '模块入口无效或与目录不符。',
  )
  if (item.type === 'skill')
    check(
      !data.host && typeof data.content === 'string' && data.content.trim() && data.content.length <= 65536,
      '技能需要有效的 Markdown 正文。',
    )
  if (item.type === 'tool') {
    validateParameters(data.parameters)
    check(data.host, '工具缺少入口。')
  }
  if (item.type === 'bundle') {
    const c = capabilities(item.id, data.capabilities)
    check(JSON.stringify(c) === JSON.stringify(item.capabilities), '能力清单与安装包不符。')
    check(
      Array.isArray(data.tools) &&
        data.tools.length === c.tools.length &&
        c.tools.every((spec, i) =>
          spec.method ? data.tools[i] === null : typeof data.tools[i] === 'string' && data.tools[i].trim(),
        ),
      '工具入口无效。',
    )
    check(
      Array.isArray(data.skills) &&
        data.skills.length === c.skills.length &&
        data.skills.every((body) => typeof body === 'string' && body.trim() && body.length <= 65536),
      '技能正文无效。',
    )
  }
  return data
}

export class Service {
  pending = new Map()
  seq = 0
  constructor(code, hash, storage, consumer = false) {
    this.hash = hash
    this.worker = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: { code, storage, consumer },
      execArgv: [],
    })
    this.worker.on('message', async ({ id, ok, value, reminder, invalidate, request, from, name }) => {
      if (this.stopping) return
      if (request !== undefined) {
        let snapshot
        try {
          snapshot = await this.readShared?.(from, name)
        } catch {
          // Do not expose raw file errors, paths or records to the reader.
        }
        if (!this.stopping) this.worker.postMessage({ reply: request, snapshot })
        return
      }
      if (invalidate === true) this.notify?.('data')
      else if (reminder !== undefined) {
        if (this.reminder !== reminder) {
          this.reminder = reminder
          this.notify?.('reminders')
        }
      } else this.pending.get(id)?.(ok, value)
    })
    this.worker.on('error', () => this.stop('exited'))
    this.worker.on('exit', () => this.stop('exited'))
    this.ready = this.request()
  }
  request(method, args, invocation) {
    check(!this.paused, '正在切换模块版本，请稍后重试。')
    check(!this.stopping, '后台服务已停止，请到「已安装」重新加载。')
    const id = this.seq++
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => this.stop('timeout'), 10000)
      this.pending.set(id, (ok, value) => {
        clearTimeout(timeout)
        this.pending.delete(id)
        if (ok) resolve(value)
        else reject(new Notice(id ? '后台调用失败或超时。' : '后台服务启动失败，未切换到新版本。'))
      })
      if (id) this.worker.postMessage({ id, method, args, invocation })
    })
  }
  stop(issue = 'exited') {
    if (!this.stopping) {
      this.issue = issue
      this.stopping = this.worker.terminate()
      for (const finish of this.pending.values()) finish(false)
      const notify = this.notify
      this.notify = undefined
      notify?.('library')
    }
    return this.stopping
  }
}
