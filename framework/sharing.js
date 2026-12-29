import { check } from './check.js'

const name = (s) => typeof s === 'string' && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(s) && s.length <= 48
const field = (s) => typeof s === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(s) &&
  !['constructor', 'prototype'].includes(s)
function list(values, valid, limit = 32) {
  return Array.isArray(values) && values.length > 0 && values.length <= limit &&
    values.every(valid) && new Set(values).size === values.length
}

export function sharing(id, c) {
  const result = {}
  for (const kind of ['provides', 'consumes']) {
    const entries = c[kind]
    if (entries === undefined) continue
    check(c.service && !c.context, '共享视图仅适用于不分会话的常驻服务。')
    const source = kind === 'provides'
    const keys = source ? ['name', 'fields', 'readers', 'key'] : ['name', 'fields', 'from']
    const seen = new Set()
    check(Array.isArray(entries) && entries.length && entries.length <= 16, '共享视图数量无效。')
    result[kind] = entries.map((e) => {
      check(name(e?.name) && list(e.fields, field) && Object.keys(e).every(k => keys.includes(k)),
        '共享视图名称或字段无效。')
      if (!source) check(name(e.from) && e.from !== id, '共享来源必须是其他模块。')
      const route = source ? e.name : e.from + '/' + e.name
      check(!seen.has(route), '共享视图重复。')
      seen.add(route)
      const spec = { name: e.name, fields: e.fields }
      if (source) {
        check(list(e.readers, name) && !e.readers.includes(id), '共享视图需指定其他读取模块。')
        if (e.key !== undefined) {
          check(field(e.key), '共享视图只能指定顶层字段。')
          spec.key = e.key
        }
        spec.readers = e.readers
      } else {
        spec.from = e.from
      }
      return spec
    })
  }
  return result
}

export function shared(c) {
  return !!(c?.provides || c?.consumes)
}

export function grant(views, id, request) {
  return views?.find(v => v.name === request.name && v.readers.includes(id) &&
    request.fields.every(f => v.fields.includes(f)))
}

// Both manifests are checked at build time. At runtime only installed versions count.
export function checkLinks(rows) {
  const all = new Map(rows.map(r => [r.id, r.capabilities]))
  for (const [id, c] of all) {
    for (const r of c?.consumes ?? []) {
      check(grant(all.get(r.from)?.provides, id, r),
        id + ' 无法读取 ' + r.from + '/' + r.name + '，请核对来源、读者和允许字段。')
    }
    for (const v of c?.provides ?? []) {
      for (const reader of v.readers) {
        check(all.get(reader)?.consumes?.some(r => r.from === id && r.name === v.name),
          id + '/' + v.name + ' 指向未声明该视图的读者 ' + reader + '。')
      }
    }
  }
}

// Never cross the worker boundary with a raw record or nested objects.
export function project(value, view, fields) {
  if (view.key) {
    check(value && !Array.isArray(value) && Object.hasOwn(value, view.key))
    value = value[view.key]
  }
  const rows = Array.isArray(value) ? value : [value]
  return rows.map(row => {
    check(row && typeof row === 'object' && !Array.isArray(row))
    return Object.fromEntries(fields.map(key => {
      const v = row[key]
      check(Object.hasOwn(row, key) &&
        (v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)))
      return [key, v]
    }))
  })
}
