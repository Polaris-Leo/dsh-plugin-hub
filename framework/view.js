import identity from './identity.json' with { type: 'json' }
export const labels = {
  new: '未安装',
  current: '已安装',
  update: '可更新',
  ahead: '本地版本较新',
  orphan: '仅本地',
  broken: '加载异常',
  repacked: '内容已变化',
}
export const actions = {
  install: '安装',
  update: '更新',
  enable: '启用',
  disable: '停用',
  reload: '重新加载',
  remove: '卸载',
  open: '打开',
  pin: '置顶',
  unpin: '取消置顶',
}
export const reasons = {
  broken: '请在「已安装」中检查子插件的运行状态。',
  repacked: '仓库替换了相同版本的内容。已保留本地版本，等待作者提高版本号。',
  ahead: '本地版本高于仓库版本，市场不会自动降级。',
  orphan: '当前目录中没有此版本，仍可管理本地安装。',
}
export const issueLabels = {
  timeout: '后台请求超时',
  exited: '后台已退出',
  startup: '启动或注册失败',
  damaged: '本地安装包损坏',
}
export function issueHelp(row) {
  if (row.issue === 'damaged') return '安装记录未通过校验。请保留数据，卸载后从可信市场重新安装。'
  if (!row.canReload) return reasons.broken
  return '重新加载只使用本地安装包，保留已保存的数据。未完成的请求不会自动重试，请先核对结果。'
}
function matches(items, query) {
  const q = query.trim().toLowerCase()
  return items.filter((r) =>
    [
      r.id,
      r.title,
      r.description,
      isAgent(r.type) ? entryName(r) : '',
      r.type,
      ...names(r).map((x) => x.name),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q),
  )
}
export function libraryRows(items, query) {
  const rank = (r) => (r.pinned ? 0 : 2) + (r.enabled && !r.broken ? 0 : 1)
  return matches(items, query)
    .filter((r) => r.managed)
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'zh-CN'))
}
export function marketRows(items, filter, query) {
  const all = matches(items, query).filter((r) => r.status !== 'orphan')
  const groups = { all, new: all.filter((r) => r.status === 'new'), update: candidates(all) }
  return {
    rows: groups[filter],
    counts: { all: all.length, new: groups.new.length, update: groups.update.length },
  }
}
export function primary(r, canOpen) {
  if (r.status === 'new') return 'install'
  if (!r.managed) return null
  if (r.status === 'update' && r.removable) return 'update'
  if (r.broken || r.status === 'broken') return r.canReload && r.enabled ? 'reload' : null
  if (!r.enabled) return r.removable === false ? null : 'enable'
  return canOpen && hasPanel(r) ? 'open' : null
}
export function size(n) {
  if (!n) return ''
  const mb = n >= 1048576
  return Number((n / (mb ? 1048576 : 1024)).toFixed(1)) + (mb ? ' MB' : ' KB')
}
export const candidates = (rows) =>
  rows.filter((row) => row.status === 'update' && row.managed && row.removable)
export async function applyUpdates(rows, update, stopped) {
  let done = 0
  const failures = [],
    messages = []
  for (const row of rows) {
    if (stopped()) break
    try {
      const note = await update(row)
      messages.push(note)
      done++
    } catch (e) {
      failures.push(row.title + '（' + row.id + '）' + e.message)
      if (e.disconnected) break
    }
  }
  return { done, failures, messages, skipped: rows.length - done - failures.length }
}
export const isAgent = (type) => type === 'tool' || type === 'skill'
export function entryName({ type, id }) {
  return identity.prefix + (type === 'tool' ? '_' + id.replaceAll('-', '_') : '-' + id)
}
export function switchable(items) {
  return libraryRows(items, '').filter((r) => r.enabled && !r.broken && hasPanel(r))
}
export function retained(opened, items) {
  const revisions = new Map(switchable(items).map((r) => [r.id, r.localRevision]))
  return opened.filter((r) => revisions.has(r.id) && revisions.get(r.id) === r.localRevision)
}

export function hasPanel(r) {
  const type = r.installedType || r.type
  if (type !== 'bundle') return !isAgent(type)
  const c = r.installedCapabilities || r.capabilities
  return !!(c?.ui || c?.service)
}
export function names({ id, capabilities: c }) {
  if (!c) return []
  return ['tool', 'skill'].flatMap((type) =>
    c[type + 's'].map((x) => ({
      type,
      name: entryName({ type, id: id + '-' + x.id }),
      description: x.description,
    })),
  )
}
export function badges(c) {
  return [
    c.ui && '界面',
    c.service && '后台',
    c.context && '对话与工作区',
    c.provides && '共享数据',
    c.consumes && '只读共享',
    c.tools.length && c.tools.length + ' 工具',
    c.skills.length && c.skills.length + ' 技能',
  ].filter(Boolean)
}

// Only the installed capabilities count. A newer market listing does not upgrade local code.
export function sessionPanel(library, spec) {
  if (!spec || !library?.writable) return
  const row = library.items.find((item) => item.id === spec.id)
  const c = row?.installedCapabilities
  if (!row?.managed || !row.enabled || row.broken || !c?.ui || !c.service || !c.context) return
  const minimum = spec.minimum.split('.').map(Number)
  const version = row.installed.split('.').map(Number)
  const first = minimum.findIndex((part, i) => version[i] !== part)
  if (first < 0 || version[first] > minimum[first]) return row
}
