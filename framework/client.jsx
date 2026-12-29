import identity from './identity.json' with { type: 'json' }
import * as React from 'react'
import {
  Button,
  Input,
  SegmentedControl,
  Checkbox,
  Modal,
  Switch,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { registerSurfaces } from './surfaces.jsx'
import { createClientFeed } from './live.js'
import { createSessionView } from './session-view.js'
import { Batch, SharingDetails } from './batch.jsx'
import {
  hasPanel,
  sessionPanel,
  badges,
  names,
  isAgent,
  entryName,
  actions,
  marketRows,
  labels,
  issueLabels,
  issueHelp,
  primary,
  reasons,
  size,
  applyUpdates,
  candidates,
} from './view.js'
import { Artwork, Icon } from './icons.jsx'

import { Workspace, kind } from './module.jsx'
import { Library, Navigation, Search } from './library.jsx'
export const inject = ['slots', 'connection']
export function apply(ctx) {
  const hubSessionView = createSessionView()
  for (const key of ['sessions', 'workspaces']) {
    ctx.inject([key], (scope) => {
      scope.effect(() => hubSessionView.bind(key, scope.get(key)?.list))
    })
  }
  ctx.inject(['sessions', 'inputTriggers', 'remote'], (scope) => {
    let disposed = false
    scope.effect(() => () => {
      disposed = true
    })
    scope.remote.$on('plugin-manager/changed', (event) => {
      if (!event?.hubSkillsChanged || (event.hubId && event.hubId !== identity.id)) return
      queueMicrotask(() => {
        if (disposed) return
        const sessions = scope.get('sessions'),
          triggers = scope.get('inputTriggers')
        if (!sessions || !triggers) return
        for (const id of sessions.list.getSnapshot().ids) {
          const live = sessions.scope(id)
          if (live) triggers.sessionOf(live).refreshOpenMenu?.()
        }
      })
    })
  })
  const client = createClientFeed(ctx.connection,
    identity.sessionPanel && (library => sessionPanel(library, identity.sessionPanel)))
  const props = { connection: ctx.connection, hubSessionView, client }
  registerSurfaces(ctx, Panel, props)
  function register(name, options) {
    ctx.effect(() =>
      ctx.slots.inject(name, () =>
        ctx.slots.register({ name, ...options, inject: () => props }, Panel),
      ),
    )
  }
  register('plugins.tab', { id: identity.id, label: () => identity.title, order: 65 })
  register('plugins.bundle.config', { key: __BUNDLE_NAME__ })
}
const tabs = { all: '全部', new: '未安装', update: '可更新' }
function Spinner() {
  return <Icon name="refresh" spin />
}
function Message({ error, children, onClose }) {
  return (
    <div className={'ph-message ' + (error ? 'ph-error' : '')} role={error ? 'alert' : 'status'}>
      <Icon name={error ? 'warning' : 'check'} />
      <div>{children}</div>
      {onClose && (
        <Button size="sm" aria-label="关闭提示" onClick={onClose}>
          <Icon name="close" />
        </Button>
      )}
    </div>
  )
}
function Connect({ source, draft, setDraft, onCancel, submit, busy, error, locked }) {
  const field = React.useId()
  return (
    <div className="ph-setup">
      <div className="ph-emblem">
        <Icon name="branch" size={28} />
      </div>
      <h2>{source ? '更换市场仓库' : '连接子插件市场'}</h2>
      <p>从一个公开 GitHub 仓库浏览子插件，按需安装到本框架。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!locked && draft.trim()) submit()
        }}
      >
        <label htmlFor={field}>GitHub 仓库</label>
        <div className="ph-entry">
          <Input
            id={field}
            placeholder="https://github.com/owner/repo"
            value={draft}
            disabled={locked}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
            icon={<Icon name="branch" />}
          />
          {source && (
            <Button disabled={busy} onClick={onCancel}>
              取消
            </Button>
          )}
          <Button
            type="submit"
            disabled={locked || !draft.trim()}
            variant="primary"
            icon={busy ? <Spinner /> : null}
          >
            {busy ? '连接中…' : '连接仓库'}
          </Button>
        </div>
        {error && <Message error>{error}</Message>}
        <p className="ph-muted">也可以输入 owner/repo。连接时只读取目录，不会安装任何插件。</p>
      </form>
      <details>
        <summary>仓库需要包含哪些文件？</summary>
        <p>
          在 main 分支提交 <code>market/index.json</code> 和每个子插件的版本归档。使用本项目时，运行{' '}
          <code>npm run market</code> 即可生成这些文件。
        </p>
      </details>
    </div>
  )
}
function State({ row }) {
  const paused = row.managed && !row.enabled && !row.broken
  const kind = row.status === 'current' && paused ? 'paused' : row.status
  if (kind === 'new') return null
  return (
    <Tag
      className="ph-state"
      tone={{ current: 'success', update: 'info', paused: 'neutral' }[kind] || 'warning'}
    >
      <Icon
        name={
          kind === 'current'
            ? 'check'
            : kind === 'paused'
              ? 'pause'
              : kind === 'update'
                ? 'download'
                : 'warning'
        }
        size={13}
      />
      {kind === 'paused' ? '已停用' : labels[kind] + (paused ? ' · 停用' : '')}
    </Tag>
  )
}
function Version({ row }) {
  return (
    <span className="ph-version">
      v{row.installed || row.version}
      {row.status === 'update' && (
        <>
          <Icon name="arrow" size={14} />
          <b>v{row.version}</b>
        </>
      )}
    </span>
  )
}
function marketAction(row, canOpen) {
  const action = primary(row, canOpen)
  if (action === 'reload' || action === 'enable') return null
  return action === 'open' && !hasPanel(row) ? null : action
}
function Tile({ row, canOpen, act, busy, locked }) {
  const action = marketAction(row, canOpen)
  const inspect = () => act('inspect', row)
  return (
    <article className="ph-tile" data-plugin={row.id}>
      <div className="ph-row ph-top">
        <Artwork id={row.id} icon={row.icon} />
        <div className="ph-intro">
          <Button size="sm" variant="ghost" type="button" className="ph-title" onClick={inspect} disabled={!!busy}>
            {row.title}
          </Button>
          <Version row={row} />
        </div>
        <State row={row} />
      </div>
      <p className="ph-desc">{row.description}</p>
      {row.capabilities && <CapabilityBadges row={row} />}
      <div className="ph-row ph-bottom">
        <span className="ph-id">
          {kind(row.type)}
          {(row.installedType === 'service' || row.installedCapabilities?.service) &&
          row.enabled &&
          !row.broken
            ? ' · 后台运行中'
            : ''}
        </span>
        <Button size="sm" disabled={!!busy} onClick={inspect}>
          详情
        </Button>
        {action && (
          <Button
            size="sm"
            icon={
              busy?.id === row.id ? (
                <Spinner />
              ) : action === 'install' ? (
                <Icon name="download" size={14} />
              ) : null
            }
            variant={action === 'open' ? 'outline' : 'primary'}
            disabled={!!busy || (action !== 'open' && locked)}
            onClick={() => act(action, row)}
          >
            {busy?.id === row.id ? actions[busy.action] + '中…' : actions[action]}
          </Button>
        )}
      </div>
    </article>
  )
}
function CapabilityBadges({ row }) {
  return (
    <span className="ph-badges">
      {badges(row.capabilities).map((label) => (
        <Tag key={label} tone="neutral">{label}</Tag>
      ))}
    </span>
  )
}
function Sheet({ market, dialog, source, close, act, commit, locked, canOpen }) {
  const { action, row } = dialog
  const inspecting = action === 'inspect'
  const remove = action === 'remove'
  const [purge, clear] = React.useState(false)
  const main = market ? marketAction(row, canOpen) : primary(row, canOpen)
  const title = inspecting
    ? !market && row.managed
      ? '管理子插件'
      : '子插件详情'
    : actions[action] + '子插件'
  const canToggle = !market && row.managed && row.removable && (!row.broken || row.enabled)
  const footer = inspecting ? (
    <>
      <div className="ph-grow">
        {!market && row.managed && row.removable && (
          <Button className="ph-danger" disabled={locked} onClick={() => act('remove', row)}>
            卸载
          </Button>
        )}
      </div>
      {main === 'update' && hasPanel(row) && canOpen && row.enabled && !row.broken && (
        <Button variant="outline" onClick={() => act('open', row)}>
          打开
        </Button>
      )}
      {main && (market || main !== 'enable') && (
        <Button variant="primary" disabled={main !== 'open' && locked} onClick={() => act(main, row)}>
          {actions[main]}
        </Button>
      )}
    </>
  ) : (
    <>
      <Button data-modal-autofocus variant="outline" onClick={close}>
        取消
      </Button>
      <Button
        variant="primary"
        className={remove ? 'ph-delete' : ''}
        disabled={locked}
        onClick={() => commit(action, { ...row, purge: remove && purge })}
      >
        确认{actions[action]}
      </Button>
    </>
  )
  return (
    <Modal
      key={action}
      open
      title={title}
      tone={remove ? 'warning' : undefined}
      onClose={close}
      closeLabel="关闭"
      className="ph-dialog"
      contentClassName="ph-scroll"
      footer={footer}
    >
      <div className="ph-detail">
        <div className="ph-row">
          <Artwork id={row.id} icon={row.icon} />
          <div className="ph-intro">
            <strong>{row.title}</strong>
            {remove ? <span>v{row.installed}</span> : <Version row={row} />}
          </div>
          {inspecting && <State row={row} />}
        </div>
        <p>{row.description}</p>
        {remove ? (
          <>
            <p>
              确定从当前配置卸载「{row.title}」吗？所有使用此配置的会话都将失去该功能。
              {row.installedCapabilities?.provides && '以下模块将无法再读取此来源的共享数据。'}
            </p>
            {row.installedCapabilities?.provides?.map(v => (
              <p key={v.name}>{v.name} · {v.readers.join('、')}</p>
            ))}
            {row.capabilities?.service && (
              <Checkbox label="同时永久删除此子插件的本地数据（默认保留）" checked={purge} onChange={clear} />
            )}
          </>
        ) : (
          <>
            {inspecting && canToggle && (
              <div className="ph-row ph-toggle">
                <div className="ph-grow">
                  <strong>{row.enabled ? '已启用' : '已停用'}</strong>
                  <p>停用会保留安装包，可随时重新启用。</p>
                </div>
                <Switch
                  checked={row.enabled}
                  label={'启用 ' + row.title}
                  disabled={locked}
                  onChange={(on) => commit(on ? 'enable' : 'disable', row)}
                />
              </div>
            )}
            {row.broken ? (
              <p className="ph-info" role="alert">
                <strong>{issueLabels[row.issue] || '加载异常'}。</strong>
                {issueHelp(row)}
                {market && row.canReload && '请到「已安装」重新加载。'}
              </p>
            ) : reasons[row.status] && <p className="ph-info">{reasons[row.status]}</p>}
            {row.capabilities && (
              <>
                <CapabilityBadges row={row} />
                {row.capabilities.service && (
                  <p>
                    {row.managed && row.installedCapabilities?.service
                      ? row.broken
                        ? '后台异常'
                        : row.enabled
                          ? '后台运行中'
                          : '后台已停用'
                      : '提供后台服务'}{' '}
                    · 数据保存在本机，卸载时可选择清除。
                  </p>
                )}
                <SharingDetails capabilities={row.capabilities} />
                {names(row).length > 0 && (
                  <div className="ph-info ph-entries">
                    {names(row).map((x) => (
                      <div key={x.name}>
                        <strong>
                          {x.type === 'tool' ? '工具 · ' : '技能 · /'}
                          {x.name}
                        </strong>
                        <p>{x.description}</p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            {isAgent(row.type) && (
              <div className="ph-info">
                <strong>
                  {row.type === 'tool' ? '会话工具' : '会话技能'} · {entryName(row)}
                </strong>
                <p>
                  {row.type === 'tool'
                    ? '启用后，可让助手在会话中调用这个工具。'
                    : '启用后，在会话中输入 /' + entryName(row) + ' 选择此技能。'}
                </p>
              </div>
            )}
            {row.notes && (
              <div className="ph-notes">
                <strong>版本说明 · v{row.version}</strong>
                <p>{row.notes}</p>
              </div>
            )}
            <dl>
              <dt>来源</dt>
              <dd>{market ? source : '本地安装'}</dd>
              <dt>模块标识</dt>
              <dd>
                {row.id} · {kind(row.type)}
              </dd>
              {market && row.version && (
                <>
                  <dt>市场版本</dt>
                  <dd>
                    v{row.version}
                    {row.bytes ? ' · ' + size(row.bytes) : ''}
                  </dd>
                </>
              )}
              {row.installed && (
                <>
                  <dt>本地版本</dt>
                  <dd>v{row.installed}</dd>
                </>
              )}
            </dl>
            {row.sha256 && (
              <details>
                <summary>查看归档校验值</summary>
                <code>SHA-256 · {row.sha256}</code>
              </details>
            )}
            {!inspecting && (
              <p className="ph-info">
                仅在框架内部使用。
                {row.capabilities
                  ? [
                      row.capabilities.ui && '界面在 DSH 页面运行。',
                      (row.capabilities.service || row.capabilities.tools.length > 0) &&
                        '后台和工具以本机用户权限运行。',
                      row.capabilities.tools.length > 0 && '助手可调用工具，结果可能发送给会话模型。',
                      row.capabilities.skills.length > 0 && '用户和模型可加载技能指令。',
                    ]
                      .filter(Boolean)
                      .join('')
                  : row.type === 'skill'
                    ? '启用后，用户和模型可以在会话中加载技能指令。'
                    : row.type === 'tool'
                      ? '启用后，助手可调用此工具。工具代码以本机用户权限运行。'
                      : row.type === 'service'
                        ? '启用后，后台代码将以本机用户权限运行。'
                        : '打开时会在 DSH 页面运行界面代码。'}
                请确认你信任此来源。
                {action === 'update' && !row.enabled ? '更新后仍将保持停用。' : ''}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
function Reminders({ connection, feed }) {
  const [rows, set] = React.useState([])
  React.useEffect(() => {
    let latest = 0
    async function read() {
      const request = ++latest
      try {
        const r = await connection.rpc.call('/' + identity.id, 'reminders', {})
        if (request === latest && r.ok) set(r.value)
      } catch {
        // A fresh snapshot follows a reconnect.
      }
    }
    const off = feed.on('reminders', read)
    read()
    return () => {
      latest++
      off()
    }
  }, [connection, feed])
  return rows.map((x) => (
    <div key={x.id} role="status" className="ph-info">
      {x.message}
    </div>
  ))
}
function Panel({ connection, hubSessionView, client, standalone = false, initial = null }) {
  const { feed } = client
  const { connected, row } = React.useSyncExternalStore(client.subscribe, client.getSnapshot)
  const [market, navigate] = React.useState(false)
  const views = React.useRef([
    { filter: 'all', query: '' },
    { filter: 'all', query: '' },
  ])
  const [items, sync] = React.useState(() => initial && row?.id === initial ? [row] : [])
  const [active, switchTo] = React.useState(initial)
  const restoreFocus = React.useRef(null)
  return (
    <section className="ph-panel" aria-label={identity.title}>
      {!connected && <p role="status" className="ph-info">实时同步已中断，正在重新连接…</p>}
      <Reminders connection={connection} feed={feed} />
      <Workspace
        {...{ connection, feed, market, active, items, switchTo, sync, hubSessionView, standalone }}
        back={() => {
          restoreFocus.current = active
          switchTo(null)
        }}
      />
      <Page
        {...{ active, switchTo, sync, restoreFocus, feed }}
        key={String(market)}
        connection={connection}
        market={market}
        navigate={navigate}
        hubView={views.current[Number(market)]}
      />
    </section>
  )
}
function Page({ connection, feed, market, navigate, hubView, active, switchTo, sync, restoreFocus }) {
  const [state, set] = React.useState()
  const [busy, work] = React.useState({ action: 'list' })
  const [error, fail] = React.useState('')
  const [notice, notify] = React.useState('')
  const [filter, select] = React.useState(hubView.filter)
  const [query, search] = React.useState(hubView.query)
  const [draft, edit] = React.useState(null)
  const [dialog, show] = React.useState()
  const [checked, stamp] = React.useState('')
  const seq = React.useRef(0)
  const [focusAfterLoad, setFocusAfterLoad] = React.useState(null)
  const stop = React.useRef(false)
  const host = React.useRef(null)
  const uid = React.useId()
  const canOpen = !!state?.writable
  const target = !market && dialog?.row
  const latestRow = target && state?.items.find((item) => item.id === target.id)
  const expired = target && (!latestRow || latestRow.localRevision !== target.localRevision)
  React.useEffect(() => {
    if (!expired) return
    show(null)
    notify('')
    fail('「' + target.title + '」的安装状态已变化，已关闭管理弹窗。请核对后重新操作。')
  }, [expired, target])
  function changeView(filter, query) {
    Object.assign(hubView, { filter, query })
    select(filter)
    search(query)
  }
  function act(action, row) {
    if (action === 'open') {
      show(null)
      switchTo(row.id)
      return
    }
    if (['enable', 'pin', 'unpin', 'reload'].includes(action)) {
      run(action, row)
      return
    }
    show({ action, row })
  }
  async function run(action = 'list', input = {}) {
    const id = ++seq.current
    stop.current = false
    show(null)
    fail('')
    notify('')
    work({ action, id: input.id, title: input.title })
    const call = async (a, args) => {
      let result
      try {
        result = await connection.rpc.call('/' + identity.id, a, args)
      } catch {
        throw Object.assign(Error('与 DSH 的连接中断，请刷新核对实际状态。'), { disconnected: true })
      }
      if (!result.ok) throw Error(result.error.message)
      return result.value
    }
    let installedNote
    try {
      if (action === 'batch') {
        let position = 0
        const result = await applyUpdates(
          input,
          async (row) => {
            position++
            work({
              action: 'update',
              id: row.id,
              title: row.title + '（' + position + '/' + input.length + '）',
              batch: position < input.length,
            })
            return call('update', { id: row.id, revision: row.revision })
          },
          () => stop.current || seq.current !== id,
        )
        if (seq.current !== id) return
        const summary =
          '成功更新 ' +
          result.done +
          ' 项' +
          (result.skipped ? '，未执行 ' + result.skipped + ' 项' : '') +
          '。'
        const details = [...result.failures, ...result.messages]
        const report = (
          <>
            <span>{summary}</span>
            <details>
              <summary>查看逐项结果</summary>
              <ul>
                {details.map((message, i) => (
                  <li key={i}>{message}</li>
                ))}
              </ul>
            </details>
          </>
        )
        if (result.failures.length) fail(report)
        else notify(report)
      } else if (action !== 'list') {
        try {
          const { id: key, revision, localRevision } = input
          const note = await call(
            action,
            action === 'connect' ? input : { id: key, revision, localRevision, purge: input.purge === true },
          )
          if (seq.current !== id) return
          if (action === 'install' || action === 'reload') installedNote = note
          notify(note)
          edit(null)
          if (action === 'connect') changeView('all', '')
        } catch (e) {
          if (seq.current !== id) return
          fail(e.message)
          if (action === 'connect') return
        }
      }
      const value = await call(market ? 'list' : 'library', {})
      if (seq.current !== id) return
      set(value)
      sync(value.writable ? value.items.filter((r) => r.managed) : [])
      if (!market && !value.items.length) changeView('all', '')
      if (action === 'reload') setFocusAfterLoad(input.id)
      if (installedNote && value.writable) {
        const installed = value.items.find((r) => r.id === input.id && r.managed && r.enabled && !r.broken)
        if (installed && hasPanel(installed))
          notify(
            <div className="ph-row ph-success">
              <span>{installedNote}</span>
              <Button size="sm" onClick={() => act('open', installed)}>
                立即打开
              </Button>
            </div>,
          )
      }
      if (!value.warning)
        stamp(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }))
      if (action === 'list' && !restoreFocus.current && !active && state && value.source && !value.warning) {
        const n = value.items.filter((x) => x.status === 'update').length
        notify(n ? '发现 ' + n + ' 个可用更新。' : '检查完成，暂无可用更新。')
      }
    } catch (e) {
      if (seq.current === id) fail(e.message)
    } finally {
      if (seq.current === id) {
        work(null)
        if (restoreFocus.current && !active) {
          setFocusAfterLoad(restoreFocus.current)
          restoreFocus.current = null
        }
      }
    }
  }
  const viewing = !!active
  React.useEffect(() => {
    if (viewing || market) return
    let latest = 0
    const off = feed.on('library', async () => {
      const request = ++latest
      const current = seq.current
      const result = await connection.rpc.call('/' + identity.id, 'library', {})
      if (request !== latest || current !== seq.current || !result.ok) return
      set(result.value)
      sync(result.value.writable ? result.value.items : [])
    })
    return () => {
      latest++
      off()
    }
  }, [connection, feed, viewing, market, sync])
  React.useEffect(() => {
    if (viewing) return
    run()
    return () => {
      seq.current++
    }
  }, [connection, viewing])
  React.useEffect(() => {
    if (active || busy || !focusAfterLoad) return
    const card = host.current?.querySelector('[data-plugin="' + focusAfterLoad + '"]')
    const target =
      card?.querySelector('.ph-launch, .ph-title') ?? host.current?.querySelector('[aria-current="page"]')
    target?.focus()
    setFocusAfterLoad(null)
  }, [active, busy, focusAfterLoad])
  if (active) return null
  const { counts, rows } = marketRows(state?.items ?? [], filter, query)
  const updates = candidates(rows)
  const locked = !!busy || !state?.writable
  const editing = market && state && (!state.source || draft !== null)
  const options = Object.entries(tabs).map(([value, label]) => ({
    value,
    label: label + ' ' + counts[value],
  }))
  const feedback =
    busy && !['connect', 'pin', 'unpin'].includes(busy.action)
      ? busy.action === 'list'
        ? market
          ? '正在读取市场…'
          : '正在读取已安装的子插件…'
        : '正在' + actions[busy.action] + ' ' + busy.title + '…'
      : ''
  return (
    <section ref={host} className="ph-page">
      <Navigation market={market} navigate={navigate} disabled={!!busy && busy.action !== 'list'} />
      {state && !state.writable && <div className="ph-muted">当前配置只读，无法打开或修改子插件。</div>}
      {editing ? (
        <Connect
          source={state.source}
          draft={draft ?? ''}
          setDraft={(s) => {
            edit(s)
            fail('')
          }}
          busy={!!busy}
          locked={locked}
          error={error}
          onCancel={() => {
            edit(null)
            fail('')
          }}
          submit={() => run('connect', { repo: draft.trim(), source: state.source })}
        />
      ) : (
        <>
          {market && state && (
            <header className="ph-row ph-head">
              <div className="ph-row ph-source">
                <div className="ph-logo">
                  <Icon name={state.local ? 'folder' : 'branch'} size={21} />
                </div>
                <div className="ph-intro">
                  {!state.source ? (
                    <strong>本地已安装</strong>
                  ) : state.local ? (
                    <strong>{state.source}</strong>
                  ) : (
                    <a href={'https://github.com/' + state.source} target="_blank" rel="noreferrer">
                      {state.source}
                      <Icon name="out" size={14} />
                    </a>
                  )}
                  <div className="ph-muted">
                    {!state.source
                      ? '未连接市场'
                      : state.warning
                        ? '目录暂不可用'
                        : (state.local ? '本地市场' : 'GitHub · main') + ' · ' + checked + ' 已检查'}
                  </div>
                </div>
              </div>
              {updates.length > 1 && (
                <Button
                  size="sm"
                  disabled={locked}
                  variant="primary"
                  onClick={() => show({ action: 'batch', rows: updates })}
                >
                  批量更新（{updates.length}）
                </Button>
              )}
              {state.canEdit && (
                <Button
                  size="sm"
                  disabled={locked}
                  onClick={() => {
                    edit(state.source)
                    notify('')
                    fail('')
                  }}
                >
                  更换仓库
                </Button>
              )}
              <Button
                variant="outline"
                disabled={!!busy}
                size="sm"
                icon={<Icon name="refresh" spin={busy?.action === 'list'} />}
                onClick={() => run()}
              >
                {state.warning ? '重试' : '检查更新'}
              </Button>
            </header>
          )}
          {state?.warning && <Message error>{state.warning} 可返回「已安装」使用本地子插件。</Message>}
          {error && (
            <Message error onClose={state ? () => fail('') : null}>
              {error}{' '}
              <Button size="sm" disabled={!!busy} onClick={() => run()}>
                刷新状态
              </Button>
            </Message>
          )}
          {feedback ? (
            <div className="ph-progress" role="status">
              <Spinner />
              <span className="ph-grow">{feedback}</span>
              {busy.batch && (
                <Button
                  size="sm"
                  onClick={() => {
                    stop.current = true
                    work({ ...busy, batch: false })
                  }}
                >
                  停止后续更新
                </Button>
              )}
            </div>
          ) : (
            notice && <Message onClose={() => notify('')}>{notice}</Message>
          )}
          {state && !market && (
            <Library
              items={state.items}
              query={query}
              search={(q) => changeView('all', q)}
              navigate={navigate}
              act={act}
              busy={busy}
              locked={locked}
              refresh={() => run()}
            />
          )}
          {market && state && !state.warning && (
            <>
              <div className="ph-row ph-tools">
                <SegmentedControl
                  id={uid}
                  value={filter}
                  onChange={(f) => changeView(f, query)}
                  options={options}
                  label="筛选子插件"
                  className="ph-segments"
                />
                <Search value={query} change={(q) => changeView(filter, q)} market />
              </div>
              <div
                className="ph-grid"
                role="tabpanel"
                id={uid + '-' + filter + '-panel'}
                aria-labelledby={uid + '-' + filter}
              >
                {rows.map((row) => (
                  <Tile key={row.id} {...{ row, canOpen, act, busy, locked }} />
                ))}
                {!rows.length && (
                  <div className="ph-empty">
                    <Icon
                      name={query.trim() ? 'search' : filter === 'update' ? 'check' : 'layers'}
                      size={26}
                    />
                    <strong>
                      {query.trim()
                        ? '没有匹配的子插件'
                        : filter === 'new'
                          ? '市场中的子插件都已安装'
                          : filter === 'update'
                            ? '暂无可用更新'
                            : '仓库中还没有子插件'}
                    </strong>
                    {(query || filter !== 'all') && (
                      <Button size="sm" variant="outline" onClick={() => changeView('all', '')}>
                        {query ? '清除筛选' : '浏览全部'}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
          {dialog?.action === 'batch' ? (
            <Batch rows={dialog.rows} close={() => show(null)} source={state.source} run={run} />
          ) : (
            dialog && !expired && (
              <Sheet
                market={market}
                dialog={latestRow && dialog.action === 'inspect' ? { ...dialog, row: latestRow } : dialog}
                source={state.source}
                close={() => show(null)}
                act={act}
                commit={run}
                locked={locked}
                canOpen={canOpen}
              />
            )
          )}
        </>
      )}
    </section>
  )
}
