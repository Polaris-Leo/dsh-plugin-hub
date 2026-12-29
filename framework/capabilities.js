import { sharing } from './sharing.js'
import identity from './identity.json' with { type: 'json' }
import { check } from './check.js'
import { entryName } from './view.js'

export function validateParameters(params) {
  check(
    params &&
      typeof params === 'object' &&
      !Array.isArray(params) &&
      Object.keys(params).length <= 32 &&
      Object.entries(params).every(
        ([k, t]) =>
          /^[a-z][a-z0-9_]{0,47}$/.test(k) &&
          !['constructor', 'prototype'].includes(k) &&
          ['string', 'number', 'boolean'].includes(t),
      ),
    '工具参数声明无效。',
  )
}

const identifier = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
export function capabilities(id, c) {
  check(
    identifier.test(id) && typeof c?.ui === 'boolean' && typeof c.service === 'boolean',
    '组合模块标识或入口无效。',
  )
  function entries(items, tool) {
    check(Array.isArray(items) && items.length <= 32)
    const seen = new Set()
    return items.map((x) => {
      check(
        x &&
          typeof x.id === 'string' &&
          identifier.test(x.id) &&
          !seen.has(x.id) &&
          identity.prefix.length + id.length + x.id.length + 2 <= 64,
        '工具或技能名称无效或重复。',
      )
      seen.add(x.id)
      check(
        typeof x.description === 'string' &&
          x.description.trim() &&
          x.description.length <= 240 &&
          !/[\p{Cc}\p{Cf}]/u.test(x.description),
      )
      const spec = { id: x.id, description: x.description }
      if (tool) {
        validateParameters(x.parameters)
        spec.parameters = x.parameters
        if (x.optional !== undefined) {
          check(
            Array.isArray(x.optional) && x.optional.length > 0 &&
              new Set(x.optional).size === x.optional.length &&
              x.optional.every((key) => typeof key === 'string' && Object.hasOwn(x.parameters, key)),
            '可选参数必须是已声明且不重复的参数名。',
          )
          spec.optional = x.optional
        }
        if (x.method !== undefined) {
          check(
            c.service && typeof x.method === 'string' && /^[a-z][a-zA-Z0-9_-]{0,47}$/.test(x.method),
            '工具需要指向有效的后台方法。',
          )
          spec.method = x.method
        }
      }
      return spec
    })
  }
  const tools = entries(c.tools, true),
    skills = entries(c.skills, false)
  check(c.ui || c.service || tools.length || skills.length, '无法安装空模块。')
  check(c.context === undefined || (c.context === true && c.service), '对话上下文需要常驻服务。')
  return { ui: c.ui, service: c.service, tools, skills, ...(c.context ? { context: true } : {}), ...sharing(id, c) }
}

// Normalize existing single-purpose packages without rewriting their saved payloads.
export function contributions({ item, data }) {
  const { type, id, description, capabilities: c } = item
  const tools =
    type === 'tool'
      ? [{ name: entryName(item), description, parameters: data.parameters, host: data.host }]
      : (c?.tools ?? []).map((spec, i) => ({
          ...spec,
          name: entryName({ type: 'tool', id: id + '-' + spec.id }),
          host: data.tools[i],
        }))
  const skills =
    type === 'skill'
      ? [{ name: entryName(item), description, content: data.content }]
      : (c?.skills ?? []).map((spec, i) => ({
          ...spec,
          name: entryName({ type: 'skill', id: id + '-' + spec.id }),
          content: data.skills[i],
        }))
  return { tools, skills }
}
