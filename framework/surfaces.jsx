import * as React from 'react'
import { Button, IconLayersOutlineRegular, Toast, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import identity from './identity.json' with { type: 'json' }
import { Icon } from './icons.jsx'
import { createTabDrafts } from './session-view.js'
import { ModulePage } from './module.jsx'

export function registerSurfaces(ctx, Panel, props) {
  const { id, title, sessionPanel: spec } = identity
  const { client, hubSessionView, connection } = props
  const slot = (scope, name, options, Component) =>
    scope.effect(() => scope.slots.inject(name, () => scope.slots.register({ name, ...options }, Component)))

  ctx.inject(['layout'], shell => {
    const layout = shell.layout
    let target = null
    function Main() {
      const [initial] = React.useState(target)
      React.useLayoutEffect(() => { target = null }, [])
      return <section className="ph-main" aria-label={title + '工作台'}>
        <header className="ph-top">
          <Button size="sm" variant="ghost" onClick={() => layout.selectPanel(null)}>
            <Icon name="back" />返回会话
          </Button>
          <h1>{title}</h1>
        </header>
        <Panel {...props} standalone initial={initial} />
      </section>
    }
    slot(shell, 'main', { key: id }, Main)
    slot(shell, 'sidebar.panellist', { id, label: () => title, order: 60 }, IconLayersOutlineRegular)
    if (!spec) return
    shell.inject(['sidebarRightTabs', 'sidebarRight'], scope => {
      const drafts = createTabDrafts()
      const right = scope.sidebarRight
      const kind = id + '-' + spec.id
      const key = __BUNDLE_NAME__ + '/' + spec.id
      const useClient = () => React.useSyncExternalStore(client.subscribe, client.getSnapshot)
      scope.effect(() => scope.sidebarRightTabs.register({ id: key, kind, title: () => spec.title }))
      slot(scope, 'sidebar.right.pane.tab.title', { key }, () => <span>{spec.title}</span>)
      slot(scope, 'sidebar.right.pane.tab', { key }, function SessionTab({ sessionId, useTabInfo }) {
        const { tab } = useTabInfo()
        const { row, connected } = useClient()
        const current = React.useSyncExternalStore(hubSessionView.subscribe, hubSessionView.getSnapshot)
        if (!tab.visible) return null
        const ready = sessionId && current.sessionId === sessionId
        function open() {
          if (hubSessionView.getSnapshot().sessionId !== sessionId) return
          target = row?.id ?? null
          layout.selectPanel(id)
        }
        return <section className="ph-panel ph-side" aria-label={'会话' + spec.title}>
          <header className="ph-row">
            <span className="ph-grow">{ready ? current.sessionTitle || '当前对话' : '当前对话'}</span>
            <Button size="sm" variant="ghost" onClick={open} disabled={!ready}>
              {row ? '完整清单' : title}<Icon name="out" />
            </Button>
          </header>
          {!connected ? <p role="status">正在重新连接…</p>
            : !row ? <p role="status">请在{title}中检查此模块的版本和启用状态。</p>
            : !ready ? <p role="status">正在核对当前对话…</p>
            : <ModulePage key={row.localRevision + ':' + sessionId} {...{ row, connection, hubSessionView }}
                feed={client.feed} visible sessionId={sessionId}
                tabDrafts={drafts(tab.signal, sessionId, row.localRevision)} />}
        </section>
      })
      slot(scope, 'sidebar.footer.action', { id: kind, order: 50 }, function Launcher({ wide }) {
        const { row, connected } = useClient()
        const [notice, show] = React.useState(0)
        if (!row || !connected) return null
        function launch() {
          const dest = right.commandTarget()
          if (!dest || dest.sessionId !== hubSessionView.getSnapshot().sessionId) {
            show(n => n + 1)
            return
          }
          show(0)
          right.openTabFromTarget(kind, dest)
        }
        const label = '打开会话' + spec.title
        return <>
          <Tooltip label={label} side="right" delayMs={500} onlyWhenClipped={wide} portal>
            <Button className="ph-session-launch" data-wide={wide} variant="ghost" aria-label={label} onClick={launch}>
              <Icon name={row.icon} size={wide ? 16 : 18} />
              {wide && <>
                <span className="ph-session-label">{spec.title}</span>
                <Icon name="arrow" size={14} />
              </>}
            </Button>
          </Tooltip>
          {!!notice && <Toast key={notice} text="请先打开一个对话" onDone={() => show(0)} />}
        </>
      })
    })
  })
}
