import identity from './identity.json' with { type: 'json' }
import * as React from 'react'
import * as primitives from '@deepseek-ai/dsh-client-ui-primitives'
import { switchable, retained, issueLabels } from './view.js'
import { dataKey, deliver } from './live.js'
import { bindSessionCall } from './session-view.js'
import { Artwork, Icon } from './icons.jsx'
const { Button } = primitives
export const kind = (type) =>
  type === 'bundle'
    ? '组合型'
    : type === 'service'
      ? '功能型'
      : type === 'ui'
        ? '界面型'
        : type === 'tool'
          ? '工具 · Tool'
          : type === 'skill'
            ? '技能 · Skill'
            : '未知类型'
class Boundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <p role="alert">子插件渲染失败，请返回市场检查版本。</p> : this.props.children
  }
}
function Headless({ call }) {
  const [result, set] = React.useState('')
  const [busy, work] = React.useState(false)
  return (
    <div className="ph-detail">
      <p>后台服务运行中，离开市场后仍然有效。</p>
      <Button
        disabled={busy}
        onClick={async () => {
          work(true)
          try {
            set(JSON.stringify(await call('run'), null, 2))
          } catch (e) {
            set(e.message)
          } finally {
            work(false)
          }
        }}
      >
        执行
      </Button>
      <pre role="status">{result}</pre>
    </div>
  )
}
async function load(client) {
  if (!client) return Headless
  const url = URL.createObjectURL(new Blob([client], { type: 'text/javascript' }))
  try {
    const mod = await import(url)
    return mod.default(React, primitives)
  } finally {
    URL.revokeObjectURL(url)
  }
}
function ScopedPanel({ Panel, view, request, visible, subscribe, owner, tabDrafts }) {
  const context = React.useSyncExternalStore(view.subscribe, view.getSnapshot)
  const { sessionId, workspaceId } = context
  const call = React.useMemo(
    () => bindSessionCall(request, view, sessionId, workspaceId),
    [request, view, sessionId, workspaceId],
  )
  if (owner && sessionId !== owner) return null
  return <Panel {...{ call, visible, subscribe, context, tabDrafts }} surface={owner ? "session" : "workspace"} />
}
export function ModulePage({ connection, row, visible, feed, hubSessionView, sessionId, tabDrafts }) {
  const { id, localRevision } = row
  const listeners = React.useMemo(() => new Set(), [])
  const subscribe = React.useCallback((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, [listeners])
  React.useLayoutEffect(() => {
    if (visible) return feed.on(dataKey(id, localRevision), () => deliver(listeners))
  }, [feed, id, localRevision, visible, listeners])
  const [loaded, set] = React.useState()
  const [error, fail] = React.useState('')
  const request = React.useCallback(
    async (action, method, args, context) => {
      const result = await connection.rpc.call('/' + identity.id, action, {
        id,
        localRevision,
        method,
        args,
        ...(context && { context }),
      })
      if (!result.ok) throw Object.assign(Error(result.error.message), { stale: true })
      return result.value
    },
    [connection, id, localRevision],
  )
  const call = React.useCallback((method, args) => request('call', method, args), [request])
  React.useEffect(() => {
    let active = true
    request('open')
      .then(async ({ item, client, css }) => {
        if (!active) return
        const Panel = await load(client)
        if (active) {
          set({ Panel, css, item })
        }
      })
      .catch(() => {
        if (active) fail('无法打开此模块，请返回市场刷新安装状态。')
      })
    return () => {
      active = false
    }
  }, [request])

  return (
    <div className="ph-pane" hidden={!visible} aria-label={row.title} role="region">
      {error ? (
        <p role="alert">{error}</p>
      ) : loaded ? (
        <Boundary>
          {visible && <style>{loaded.css}</style>}
          {loaded.item.capabilities?.context === true ? (
            <ScopedPanel Panel={loaded.Panel} owner={sessionId} tabDrafts={tabDrafts} view={hubSessionView} {...{ request, visible, subscribe }} />
          ) : (
            <loaded.Panel call={call} visible={visible} subscribe={subscribe} />
          )}
        </Boundary>
      ) : (
        <p role="status">正在打开…</p>
      )}
    </div>
  )
}

export function Workspace({ connection, feed, market, active, items, switchTo, back, sync, hubSessionView, standalone }) {
  const [collapsed, collapse] = React.useState(false)
  const [opened, keep] = React.useState([])
  const [problem, warn] = React.useState('')
  const [ready, loaded] = React.useState(items.length > 0)
  const nav = React.useRef()
  const choices = switchable(items)
  const pages = retained(opened, items)
  const current = choices.find((r) => r.id === active)
  const failed = items.find((r) => r.id === active && r.broken)
  if (current && !pages.some((r) => r.id === active)) pages.push(current)
  React.useEffect(() => {
    keep((prev) => {
      const next = retained(prev, items)
      if (current && !next.some((r) => r.id === active)) next.push(current)
      return next
    })
  }, [active, items])
  React.useEffect(() => {
    if (!active && !opened.length) return
    const selected = nav.current?.querySelector('[aria-pressed=true]')
    selected?.focus({ preventScroll: true })
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  const mounted = !!active || (market && opened.length > 0)
  React.useEffect(() => {
    if (!mounted) return
    let latest = 0
    async function refresh() {
      const request = ++latest
      try {
        const result = await connection.rpc.call('/' + identity.id, 'library', {})
        if (request !== latest) return
        if (!result.ok || !result.value.writable) {
          loaded(true)
          sync([])
          return
        }
        loaded(true)
        sync(result.value.items)
        warn('')
      } catch {
        if (request === latest) warn('连接暂时中断，输入仍保留在本页。')
      }
    }
    const off = feed.on('library', refresh)
    refresh()
    return () => {
      latest++
      off()
    }
  }, [mounted, connection, sync, feed])
  function move(event) {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(event.key)) return
    const buttons = Array.from(nav.current.querySelectorAll('button'))
    const index = buttons.indexOf(event.target)
    if (index < 0) return
    event.preventDefault()
    const i =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[i].focus()
    buttons[i].click()
  }
  return (
    <div hidden={!active} className={'ph-workspace' + (standalone ? ' ph-desk' : '')}>
      {active && (
        <header className="ph-row ph-switch">
          {standalone && <Button size="sm" variant="ghost" aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}>
            <Icon name="layers" />{collapsed ? '展开导航' : '收起导航'}
          </Button>}
          <Button size="sm" onClick={back}>
            <Icon name="back" size={15} />
            {market ? '返回市场' : '返回已安装'}
          </Button>
          <nav hidden={standalone && collapsed} ref={nav} aria-label="切换子插件" onKeyDown={move}>
            {choices.map((r) => (
              <Button size="sm" variant={r.id === active ? 'primary' : 'ghost'}
                type="button"
                key={r.id}
                aria-pressed={r.id === active}
                title={r.title + ' · v' + r.installed}
                onClick={() => switchTo(r.id)}
              >
                <Artwork icon={r.icon} id={r.id} />
                {r.pinned && <Icon name="pin" size={13} />}
                <span>{r.title}</span>
              </Button>
            ))}
          </nav>
        </header>
      )}
      {active && problem && <p role="status">{problem}</p>}
      {active && !current && ready && (
        <p role="alert">
          {failed
            ? '「' + failed.title + '」' + (issueLabels[failed.issue] || '加载异常') +
              (failed.canReload ? '，请到「已安装」重新加载。' : '，请到「已安装」检查详情。')
            : '此子插件已停用或卸载，请切换其他子插件或返回列表。'}
        </p>
      )}
      {pages.map((row) => (
        <ModulePage
          key={row.id + row.localRevision}
          row={row}
          visible={row.id === active}
          connection={connection}
          feed={feed}
          hubSessionView={hubSessionView}
        />
      ))}
    </div>
  )
}
