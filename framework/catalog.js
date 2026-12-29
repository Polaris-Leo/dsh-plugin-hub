import { shared } from './sharing.js'
import { capabilities } from './capabilities.js'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
import { check, Notice } from './check.js'
export { check, Notice }
export function github(source) {
  if (typeof source === 'string') {
    source = source
      .trim()
      .replace(/^https:\/\/github\.com\//i, '')
      .replace(/\/$/, '')
      .replace(/\.git$/i, '')
  }
  check(
    typeof source === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/.test(source),
    '请粘贴公开仓库主页链接，或填写 owner/repo。',
  )
  return source
}
export const validId = (id) => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id)
export const validVersion = (v) =>
  typeof v === 'string' && /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(v)
export function validate(data) {
  check(data?.schema === 2 && Array.isArray(data.items) && data.items.length <= 500)
  const extra = data.extensions ?? [],
    bundles = data.bundles ?? [],
    scoped = data.scopedBundles ?? [],
    views = data.sharedBundles ?? []
  check(
    Array.isArray(extra) &&
      Array.isArray(bundles) &&
      Array.isArray(scoped) && Array.isArray(views) &&
      data.items.length + extra.length + bundles.length + scoped.length + views.length <= 500,
  )
  const base = validateRows([...data.items, ...extra, ...bundles])
  if (!scoped.length && !views.length) return base
  // Older hubs skip newer groups. Only strictly newer bundles can replace a row.
  const selected = new Map(base.map((r) => [r.id, r]))
  for (const group of [scoped, views]) {
    for (const row of validateRows(group)) {
      const previous = selected.get(row.id)
      check(row.type === 'bundle' && shared(row.capabilities) === (group === views))
      check(!previous || (previous.type === 'bundle' && compare(row.version, previous.version) > 0))
      selected.set(row.id, row)
    }
  }
  return [...selected.values()]
}

function validateRows(rows) {
  const seen = new Set()
  return rows.map((r) => {
    check(r && validId(r.id) && !seen.has(r.id) && validVersion(r.version))
    seen.add(r.id)
    const { id, title, description, version, sha256 } = r
    check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256))
    for (const [text, max] of [
      [title, 64],
      [description, 240],
    ])
      check(typeof text === 'string' && text.trim() && text.length <= max && !/[\p{Cc}\p{Cf}]/u.test(text))
    check(['ui', 'service', 'tool', 'skill', 'bundle'].includes(r.type))
    if (r.type === 'tool' || r.type === 'skill')
      check(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id), '工具和技能标识请使用小写字母、数字和单个连字符。')
    const result = { id, title, description, version, sha256, type: r.type }
    if (r.type === 'bundle') result.capabilities = capabilities(id, r.capabilities)
    if (
      ['todo', 'braces', 'type', 'layers', 'branch', 'box', 'folder', 'timer', 'tool', 'skill'].includes(
        r.icon,
      )
    )
      result.icon = r.icon
    if (r.bytes !== undefined) {
      check(Number.isSafeInteger(r.bytes) && r.bytes > 0 && r.bytes <= packageLimit)
      result.bytes = r.bytes
    }
    if (r.notes !== undefined) {
      check(typeof r.notes === 'string' && r.notes.length <= 800 && !/[\p{Cf}]/u.test(r.notes))
      result.notes = r.notes
    }
    return result
  })
}
export function compare(a, b) {
  const parts = b.split('.')
  for (const [i, n] of a.split('.').entries()) if (+n !== +parts[i]) return +n - Number(parts[i])
  return 0
}
export const archive = ({ id, version }) => id + '-' + version + '.hub.json'
export const indexLimit = 1024 * 1024
export const packageLimit = 2 * 1024 * 1024
export async function download({ local, repo }, file, limit, signal) {
  const sizeError = '市场文件超出大小限制。'
  if (local) {
    const path = join(local, 'market', file)
    check((await stat(path)).size <= limit, sizeError)
    return readFile(path, { signal })
  }
  const response = await fetch('https://raw.githubusercontent.com/' + github(repo) + '/main/market/' + file, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    cache: 'no-store',
  })
  check(
    response.ok,
    '无法读取 GitHub 市场文件（HTTP ' + response.status + '），请核对公开仓库、main 分支和 market 目录。',
  )
  let size = 0
  const chunks = []
  for await (const chunk of response.body) {
    size += chunk.length
    check(size <= limit, sizeError)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
