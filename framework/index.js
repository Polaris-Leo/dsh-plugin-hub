import { grant, project } from './sharing.js'
import identity from './identity.json' with { type: 'json' }
import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import pkg from '../package.json' with { type: 'json' }
import {
  archive,
  check,
  compare,
  digest,
  download,
  github,
  indexLimit,
  Notice,
  packageLimit,
  validId,
  validate,
} from './catalog.js'
import { Changes } from './events.js'
import { Contributions } from './contributions.js'
import { contributions } from './capabilities.js'
import { isAgent, hasPanel } from './view.js'
import { decode, Service } from './runtime.js'
import { uiInvocation } from './invocation.js'

const idle = new AbortController().signal
const changed = '市场或安装状态已变化，请刷新并重新确认。'
const message = (e) => (e instanceof Notice ? e.message : '操作失败，请检查网络、目录权限和本地模块。')
async function atomic(path, bytes) {
  const temp = path + '.' + randomUUID()
  try {
    await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' })
    await rename(temp, path)
  } finally {
    await unlink(temp).catch(() => {})
  }
}
function pause(service) {
  if (!service) return
  check(!service.pending.size, '后台服务正在处理请求，请稍后重试。')
  service.paused = true
}
export class Hub {
  events = new Changes()
  running = new Map()
  // Rotate only at commit. Keep the last removal too, so an old market
  // confirmation cannot reinstall a module another window just removed.
  #initial = randomUUID()
  #instances = new Map()
  #instance(id) {
    return this.#instances.get(id) ?? this.#initial
  }
  #revision({ item, enabled }) {
    return digest(JSON.stringify([item.id, item.sha256, enabled, this.#instance(item.id)]))
  }
  closed = false
  constructor(dir, local, defaultRepo) {
    this.defaultRepo = defaultRepo
    this.dir = resolve(dir, identity.dataDir)
    this.modules = join(this.dir, 'modules')
    this.local = local ? resolve(local) : undefined
    this.config = join(this.dir, 'repository')
  }
  async source() {
    if (this.local) return { local: this.local }
    try {
      return { repo: github(await readFile(this.config, 'utf8')) }
    } catch (e) {
      if (e.code === 'ENOENT') return this.defaultRepo ? { repo: github(this.defaultRepo) } : {}
      throw e
    }
  }
  async catalog(source, signal) {
    const bytes = await download(source, 'index.json', indexLimit, signal)
    try {
      return validate(JSON.parse(bytes.toString('utf8')))
    } catch {
      throw new Notice('市场目录格式有误，请检查 market/index.json。')
    }
  }
  path(id) {
    check(validId(id))
    return join(this.modules, id + '.json')
  }
  async record(id) {
    const text = await readFile(this.path(id), 'utf8')
    try {
      const { item, enabled, payload, pinned } = JSON.parse(text)
      const [meta] = validate({ schema: 2, items: [item] })
      check(meta.id === id && typeof enabled === 'boolean' && typeof payload === 'string')
      return {
        item: meta,
        enabled,
        pinned: pinned === true,
        payload,
        data: decode(meta, Buffer.from(payload, 'base64')),
      }
    } catch {
      return {
        item: { id, title: id, description: '本地模块已损坏，请卸载后重装。', sha256: digest(text) },
        enabled: false,
        broken: true,
      }
    }
  }
  async inventory() {
    const files = await readdir(this.modules).catch((e) => {
      if (e.code === 'ENOENT') return []
      throw e
    })
    const entries = new Map()
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      const id = file.slice(0, -5)
      if (!validId(id)) continue
      try {
        entries.set(id, await this.record(id))
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
    }
    return entries
  }
  storage(id) {
    check(validId(id))
    return join(this.dir, 'data', id + '.json')
  }
  // Contracts are per profile and change only with committed installations.
  // Disabled providers retain their last persisted snapshot until removal.
  #views = new Map()
  async #readShared(service, id, from, name) {
    const request = service.consumes.find(r => r.from === from && r.name === name)
    check(request && this.running.get(id) === service && !service.paused)
    const views = this.#views.get(from)
    const view = grant(views, id, request)
    if (!view) return { available: false }
    let rows
    try {
      const value = JSON.parse(await readFile(this.storage(from), 'utf8'))
      rows = project(value, view, request.fields)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      rows = []
    }
    // Recheck both ends after I/O, including remove + reinstall of the same version.
    check(!this.closed && this.running.get(id) === service && !service.paused)
    if (views !== this.#views.get(from)) return { available: false }
    return { available: true, rows }
  }
  #refreshReaders(from, previous) {
    const views = this.#views.get(from)
    if (!views && !previous) return
    for (const [id, service] of this.running) {
      if (service.stopping) continue
      const affected = service.consumes?.some(r => r.from === from &&
        (grant(views, id, r) || grant(previous, id, r)))
      // One hop only: refreshing a reader is not a write by that reader.
      if (affected) service.refresh()
    }
  }
  async prepare(record) {
    if (!record?.enabled) return
    const { tools, skills } = contributions(record)
    if (tools.length || skills.length) check(this.extensions, '当前宿主不支持工具和技能。')
    for (const spec of tools) {
      if (spec.method) continue
      const probe = new Service(spec.host, record.item.sha256)
      try {
        await probe.ready
      } finally {
        await probe.stop()
      }
    }
    if (!record.data.host || record.item.type === 'tool') return
    const storage = record.item.capabilities?.service ? this.storage(record.item.id) : undefined
    if (storage) await mkdir(join(this.dir, 'data'), { recursive: true, mode: 0o700 })
    const consumes = record.item.capabilities?.consumes
    const service = new Service(record.data.host, record.item.sha256, storage, !!consumes)
    await service.ready
    const { item, enabled } = record
    const id = item.id
    service.consumes = consumes
    if (consumes) service.readShared = (from, name) => this.#readShared(service, id, from, name)
    service.refresh = () => this.events.publish({ type: 'data', id, localRevision: this.#revision({ item, enabled }) })
    service.notify = (type) => {
      if (this.running.get(id) !== service || this.closed) return
      // swap() removes the old instance before stopping it. Only a live failure gets here.
      if (type === 'library') {
        try {
          this.extensions?.replace(id)
        } catch {
          // An exception in host cleanup must not escape the worker's exit handler.
        }
      }
      if (type === 'data') service.refresh()
      else this.events.publish({ type })
      if (type === 'data' || type === 'library') this.#refreshReaders(id)
    }
    return service
  }
  async swap(id, service, views) {
    const previous = this.running.get(id)
    if (!this.closed) this.#instances.set(id, randomUUID())
    this.running.delete(id)
    if (service) {
      if (this.closed) await service.stop()
      else this.running.set(id, service)
    }
    const old = this.#views.get(id)
    if (views && !this.closed) this.#views.set(id, views)
    else this.#views.delete(id)
    if (!this.closed) this.#refreshReaders(id, old)
    await previous?.stop()
  }
  async loadInstalled(record, signal = idle) {
    const id = record.item.id
    let worker
    try {
      worker = await this.prepare(record)
      signal.throwIfAborted()
      check(!this.closed && !worker?.stopping, changed)
      this.extensions?.replace(id, record, worker)
      await this.swap(id, worker, record.item.capabilities?.provides)
    } catch (error) {
      await worker?.stop()
      throw error
    }
  }
  async start() {
    const installed = await this.inventory()
    for (const { item } of installed.values()) {
      if (item.capabilities?.provides) this.#views.set(item.id, item.capabilities.provides)
    }
    for (const r of installed.values()) {
      if (this.closed) return
      // A failed module remains visible for manual recovery and cannot block its siblings.
      if (r.enabled) await this.loadInstalled(r).catch(() => {})
    }
  }
  async dispose() {
    this.closed = true
    this.events.close()
    this.extensions?.dispose()
    await Promise.all([...this.running.keys()].map((id) => this.swap(id)))
  }
  localState(r) {
    const service = this.running.get(r.item.id)
    const caps = r.item.capabilities
    const hasExtensions = isAgent(r.item.type) || caps?.tools.length || caps?.skills.length
    const background = r.item.type === 'service' || caps?.service
    const failed =
      r.enabled &&
      ((hasExtensions && !this.extensions?.has(r)) ||
        (background && (!service || service.stopping || service.hash !== r.item.sha256)))
    const broken = !!(r.broken || failed)
    const issue = r.broken ? 'damaged' : failed ? service?.issue || 'startup' : undefined
    return {
      pinned: !!r.pinned,
      managed: true,
      removable: true,
      enabled: r.enabled,
      installed: r.item.version,
      localRevision: this.#revision(r),
      issue,
      canReload: !!(failed && !r.broken && (!service || service.stopping)),
      broken,
      installedType: r.item.type,
      installedCapabilities: caps,
    }
  }
  async library() {
    const installed = await this.inventory()
    const items = Array.from(installed.values(), (r) => {
      const local = this.localState(r)
      return { ...r.item, ...local, status: local.broken ? 'broken' : 'current' }
    })
    return { items }
  }
  async list(signal = idle, offline = false) {
    const src = await this.source()
    let warning = '',
      items = []
    if (offline) warning = '当前处于离线模式，请重试以恢复市场目录。'
    else if (src.local || src.repo) {
      try {
        items = await this.catalog(src, signal)
      } catch (e) {
        signal.throwIfAborted()
        warning = e instanceof Notice ? e.message : '暂时无法读取市场，请检查来源和网络后刷新。'
      }
    }
    const installed = await this.inventory()
    const marketIds = new Set(items.map((i) => i.id))
    for (const [id, r] of installed)
      if (!marketIds.has(id))
        items.push({ ...r.item, version: undefined, sha256: undefined, notes: undefined })
    const source = src.local ? '本地开发目录' : src.repo || ''
    const rows = items.map((item) => {
      const r = installed.get(item.id)
      let status = 'new',
        local = {}
      if (r) {
        local = this.localState(r)
        if (r.broken) status = 'broken'
        else if (item.version && compare(item.version, r.item.version) > 0) status = 'update'
        else if (local.broken) status = 'broken'
        else if (!item.version) status = 'orphan'
        else if (item.version !== r.item.version) status = 'ahead'
        else status = item.sha256 === r.item.sha256 ? 'current' : 'repacked'
      }
      const revision = digest(JSON.stringify([source, item, local, this.#instance(item.id)]))
      return { ...item, ...local, status, revision }
    })
    return { source, local: !!src.local, items: rows, warning, canEdit: !src.local && !installed.size }
  }
  async active(input) {
    const r = await this.record(input?.id)
    check(!this.closed && r.enabled && this.#revision(r) === input.localRevision, changed)
    return r
  }
  async open(input) {
    const {
      data: { client, css },
      item,
    } = await this.active(input)
    check(hasPanel(item), '工具和技能通过 DSH 会话使用。')
    return { client, css, item }
  }
  async call(input) {
    const r = await this.active(input)
    const service = this.running.get(r.item.id)
    check(
      service && service.hash === r.item.sha256 && typeof input.method === 'string',
      '该服务未运行，请到「已安装」检查状态。',
    )
    const invocation = r.item.capabilities?.context === true
      ? uiInvocation(this.extensions?.ctx, input.context)
      : undefined
    return service.request(input.method, input.args, invocation)
  }
  async change(action, input, signal = idle) {
    const result = await this.mutate(action, input, signal)
    this.events.publish({ type: 'library' })
    return result
  }
  async mutate(action, input, signal) {
    await mkdir(this.modules, { recursive: true, mode: 0o700 })
    const path = join(this.dir, 'change.lock')
    const lock = await open(path, 'wx', 0o600).catch((e) => {
      if (e.code === 'EEXIST')
        throw new Notice('有进行中的操作，请稍后刷新。若宿主曾异常退出，请检查 change.lock。')
      throw e
    })
    try {
      await lock.writeFile(String(process.pid))
      signal.throwIfAborted()
      check(!this.closed, changed)
      if (action === 'connect') {
        const repo = github(input?.repo)
        const src = await this.source()
        check(!src.local && (src.repo || '') === input.source, changed)
        check(!(await this.inventory()).size, '请先卸载原仓库的子插件。')
        await this.catalog({ repo }, signal)
        signal.throwIfAborted()
        await atomic(this.config, repo)
        return '仓库已连接。'
      }
      check(
        ['install', 'update', 'remove', 'disable', 'enable', 'pin', 'unpin', 'reload'].includes(action) &&
          validId(input?.id),
        '不支持该操作。',
      )
      const { id } = input
      let next, note
      if (action === 'install' || action === 'update') {
        const row = (await this.list(signal)).items.find((i) => i.id === id)
        check(
          row && row.revision === input.revision && row.status === (action === 'install' ? 'new' : 'update'),
          changed,
        )
        const [item] = validate({ schema: 2, items: [row] })
        const bytes = await download(await this.source(), archive(item), packageLimit, signal)
        next = {
          item,
          enabled: row.enabled ?? true,
          pinned: !!row.pinned,
          payload: bytes.toString('base64'),
          data: decode(item, bytes),
        }
        note = (action === 'install' ? '已安装 ' : '已更新 ') + item.title + ' v' + item.version + '。'
      } else {
        const r = await this.record(id)
        check(this.#revision(r) === input.localRevision, changed)
        if (action === 'reload') {
          check(this.localState(r).canReload, '仅可重新加载已启用且运行异常的子插件，请刷新状态。')
          // Wait for any in-flight disk write to finish before the new worker takes its snapshot.
          await this.running.get(id)?.stopping
          signal.throwIfAborted()
          check(!this.closed, changed)
          await this.loadInstalled(r, signal)
          return '已重新加载 ' + r.item.title + '。请核对上次操作结果。'
        }
        if (action === 'remove') {
          const service = this.running.get(id)
          pause(service)
          try {
            await unlink(this.path(id))
          } catch (error) {
            if (service) service.paused = false
            throw error
          }
          this.extensions?.replace(id)
          await this.swap(id)
          if (input.purge === true && r.item.capabilities?.service) {
            try {
              await unlink(this.storage(id))
            } catch (e) {
              if (e.code !== 'ENOENT') return '已卸载，未能清除本地数据。'
            }
          }
          return '已卸载 ' + r.item.title + '。'
        }
        if (action === 'pin' || action === 'unpin') {
          const pinned = action === 'pin'
          check(!r.broken && pinned !== r.pinned, changed)
          const { item, enabled, payload } = r
          await atomic(this.path(id), JSON.stringify({ item, enabled, payload, pinned }))
          return ''
        }
        const enabled = action === 'enable'
        check(!r.broken && enabled !== r.enabled, changed)
        next = { ...r, enabled }
        note = (enabled ? '已启用 ' : '已停用 ') + r.item.title + '。'
      }
      const previous = action === 'install' ? null : await this.record(id)
      // Avoid loading a stale snapshot while an older service is still mutating it.
      const oldService = this.running.get(id)
      pause(oldService)
      let service
      try {
        service = await this.prepare(next)
        signal.throwIfAborted()
        check(!this.closed, changed)
        const { item, enabled, payload, pinned } = next
        await atomic(this.path(id), JSON.stringify({ item, enabled, payload, pinned }))
        try {
          check(!this.closed, changed)
          signal.throwIfAborted()
          check(!service?.stopping, '后台启动后退出，未切换版本。')
          this.extensions?.replace(id, next, service)
        } catch (e) {
          if (previous) {
            const { item, enabled, payload, pinned } = previous
            await atomic(this.path(id), JSON.stringify({ item, enabled, payload, pinned }))
          } else await unlink(this.path(id))
          throw e
        }
      } catch (e) {
        if (oldService) oldService.paused = false
        await service?.stop()
        throw e
      }
      await this.swap(id, service, next.item.capabilities?.provides)
      return note
    } finally {
      await lock.close()
      await unlink(path)
    }
  }
}
export const inject = ['profileContext', 'tools', 'skills']
export function apply(ctx) {
  const hub = new Hub(
    ctx.profileContext.dir,
    process.env[identity.sourceEnv] || (pkg.private && pkg.hub?.localDir),
    pkg.hub?.repository,
  )
  hub.extensions = new Contributions(ctx)
  const ready = hub.start().catch(() => false)
  ctx.on('dispose', () => hub.dispose())
  ctx.inject(['connection', 'webServer', 'settings'], (child) => {
    const web = child.extend({ webServer: child.get('webServer') })
    const handle = endpoint(hub, () => web.settings.writable === true)
    web.get('connection').rpc.handle('/' + identity.id, async (...args) => {
      await ready
      return handle(...args)
    })
  })
}
export function endpoint(hub, writable) {
  return async (action, input, signal, peer) => {
    try {
      check(peer?.principal?.kind === 'owner', '仅 DSH 所有者可以管理子插件。')
      if (action === 'watch') {
        const lifetime = peer.signal && signal ? AbortSignal.any([signal, peer.signal]) : signal ?? peer.signal
        return { ok: true, value: await hub.events.watch(input?.cursor, lifetime) }
      }
      if (action === 'reminders')
        return {
          ok: true,
          value: [...hub.running].flatMap(([id, service]) =>
            !service.stopping && service.reminder ? [{ id, message: service.reminder }] : [],
          ),
        }
      if (action === 'library') return { ok: true, value: { ...(await hub.library()), writable: writable() } }
      if (action === 'list')
        return {
          ok: true,
          value: { ...(await hub.list(signal, input?.offline === true)), writable: writable() },
        }
      check(writable(), '当前配置只读。')
      if (action === 'active') {
        await hub.active(input)
        return { ok: true, value: true }
      }
      if (action === 'open' || action === 'call') return { ok: true, value: await hub[action](input) }
      return { ok: true, value: await hub.change(action, input, signal) }
    } catch (e) {
      return { ok: false, error: { code: identity.dataDir + '/rejected', message: message(e), details: {} } }
    }
  }
}
