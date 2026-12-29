import { randomUUID } from 'node:crypto'
import identity from './identity.json' with { type: 'json' }
import { check, Notice } from './catalog.js'
import { Service } from './runtime.js'
import { contributions } from './capabilities.js'
import { ToolLinks } from './tool-links.js'
import { toolInvocation } from './invocation.js'

const provider = identity.id
export class Contributions {
  groups = new Map()
  constructor(ctx) {
    this.ctx = ctx
    this.links = new ToolLinks(ctx, this.groups)
    ctx.skills.registerProvider((control) => {
      this.control = control
      return {
        name: provider,
        list: async (options) =>
          options?.host
            ? []
            : [...this.groups.values()].flatMap(({ id, hash, skills, registration }) =>
                skills.map(({ name, description }) => ({
                  name,
                  description,
                  source: 'custom',
                  provider,
                  rank: Number.MAX_SAFE_INTEGER,
                  invocation: { userInvocable: true, modelInvocable: true },
                  locator: { id, hash, name, registration },
                })),
              ),
        get: async (candidate, options) => {
          const { id, hash, name, registration } = candidate.locator
          const group = this.groups.get(id)
          const skill = group?.skills.find((x) => x.name === name)
          if (!options?.host && skill && group.hash === hash && group.registration === registration) return { ...candidate, content: skill.content }
        },
      }
    })
  }
  has(r) {
    return this.groups.get(r.item.id)?.hash === r.item.sha256
  }
  refresh() {
    if (this.control.signal.aborted) return
    this.control.invalidate()
    this.ctx.emit('plugin-manager/changed', { reason: 'plugin', hubSkillsChanged: true, hubId: provider })
  }
  register(group, spec) {
    const { id, hash, service } = group
    const fields = Object.entries(spec.parameters)
    const required = fields.map(([key]) => key).filter((key) => !spec.optional?.includes(key))
    const current = () => check(this.groups.get(id) === group, '工具已停用或版本已变化。')
    return this.ctx.tools.register({
      name: spec.name,
      description: spec.description,
      host: 'independent',
      parameters: {
        type: 'object',
        properties: Object.fromEntries(fields.map(([key, type]) => [key, { type }])),
        required,
        additionalProperties: false,
      },
      output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
      execute: async (args, { signal, agent }) => {
        current()
        check(
          args &&
            typeof args === 'object' &&
            !Array.isArray(args) &&
            required.every((key) => Object.hasOwn(args, key)) &&
            Object.keys(args).every(
              (key) => Object.hasOwn(spec.parameters, key) && typeof args[key] === spec.parameters[key],
            ),
          '工具参数不匹配。',
        )
        signal.throwIfAborted()
        // A cancelled tool must never terminate the UI's shared service.
        const worker = spec.method ? service : new Service(spec.host, hash)
        const cancel = () => worker.stop()
        if (!spec.method) {
          group.workers.add(worker)
          signal.addEventListener('abort', cancel, { once: true })
        }
        try {
          await worker.ready
          current()
          signal.throwIfAborted()
          const invocation = spec.method && group.context ? toolInvocation(this.ctx, agent) : undefined
          const result = await worker.request(spec.method || 'run', args, invocation)
          signal.throwIfAborted()
          current()
          await this.links.afterRead(group, spec, agent, signal, result)
          signal.throwIfAborted()
          current()
          return typeof result === 'string' ? result : JSON.stringify(result)
        } finally {
          if (!spec.method) {
            signal.removeEventListener('abort', cancel)
            group.workers.delete(worker)
            await worker.stop()
          }
        }
      },
    })
  }
  attach(group) {
    for (const spec of group.tools) group.remove.push(this.register(group, spec))
  }
  detach(group) {
    for (const remove of group.remove.splice(0)) remove()
  }
  replace(id, r, service) {
    const previous = this.groups.get(id)
    const next = r?.enabled
      ? {
          id, hash: r.item.sha256, ...contributions(r), service,
          context: r.item.capabilities?.context === true,
          registration: randomUUID(), workers: new Set(), remove: [],
        }
      : null
    if (next) {
      for (const field of ['tools', 'skills']) {
        if (!next[field].length) continue
        const names = new Set(next[field].map((entry) => entry.name))
        for (const [key, other] of this.groups) {
          if (key === id) continue
          check(!other[field].some((entry) => names.has(entry.name)), '调用名称已被其他子插件使用。')
        }
      }
      check(
        next.tools.every((x) => !x.method || service),
        '工具依赖的服务未启动。',
      )
    }
    // Registration is synchronous. Only publish the new skill snapshot after every tool succeeds.
    if (next) {
      const owned = new Set(previous?.tools.map((tool) => tool.name))
      for (const spec of next.tools) {
        if (!owned.has(spec.name))
          check(!this.ctx.tools.get?.(spec.name), '工具名称已被宿主占用。')
      }
    }
    if (previous) this.detach(previous)
    try {
      if (next) this.attach(next)
    } catch {
      this.detach(next)
      if (previous) this.attach(previous)
      throw new Notice('无法注册工具，请检查工具名冲突和宿主支持。')
    }
    if (next) this.groups.set(id, next)
    else this.groups.delete(id)
    if (previous) for (const worker of previous.workers) worker.stop()
    if (previous?.skills.length || next?.skills.length) this.refresh()
  }
  dispose() {
    this.links.dispose()
    for (const group of this.groups.values()) {
      this.detach(group)
      for (const worker of group.workers) worker.stop()
    }
    this.groups.clear()
  }
}
