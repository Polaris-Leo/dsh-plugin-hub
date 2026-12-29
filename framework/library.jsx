import * as React from 'react'
import { Button, Input, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import { Artwork, Icon } from './icons.jsx'
import { hasPanel, badges, entryName, actions, issueLabels, libraryRows, primary } from './view.js'
import { kind } from './module.jsx'

export function Navigation({ market, navigate, disabled }) {
  return (
    <nav className="ph-nav" aria-label="子插件导航">
      {[
        [false, 'grid', '已安装'],
        [true, 'store', '子插件市场'],
      ].map(([value, icon, label]) => (
        <Button size="sm" variant={market === value ? 'primary' : 'ghost'}
          key={label}
          type="button"
          aria-current={market === value ? 'page' : undefined}
          disabled={disabled}
          onClick={() => {
            if (market !== value) navigate(value)
          }}
        >
          <Icon name={icon} size={17} />
          {label}
        </Button>
      ))}
    </nav>
  )
}
export function Search({ value, change, market }) {
  const label = market ? '搜索市场' : '搜索已安装的子插件'
  return (
    <div className="ph-search">
      <Input
        type="search"
        icon={<Icon name="search" />}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  )
}
function Launcher({ row, locked, busy, act }) {
  const action = primary(row, true)
  const usable = action === 'open' || (!hasPanel(row) && row.enabled && !row.broken)
  const service = row.installedType === 'service' || row.capabilities?.service
  const pin = row.pinned ? 'unpin' : 'pin'
  return (
    <article
      aria-label={row.title}
      className={'ph-launcher' + (!usable ? ' ph-inactive' : '')}
      data-plugin={row.id}
    >
      <Button size="sm" variant="ghost"
        type="button"
        className="ph-launch"
        aria-label={actions[action] || (!hasPanel(row) ? '查看用法' : '查看详情')}
        disabled={action ? locked : !!busy}
        onClick={() => act(action || 'inspect', row)}
      >
        <span className="ph-row">
          <Artwork id={row.id} icon={row.icon} />
          <span className="ph-intro ph-grow">
            <strong>{row.title}</strong>
            <span
              className={'ph-status ' + (row.broken ? 'ph-broken' : usable && service ? 'ph-running' : '')}
            >
              {usable && !hasPanel(row) && !row.capabilities
                ? (row.installedType === 'skill' ? '/' : '') + entryName(row)
                : row.broken
                  ? issueLabels[row.issue] || '加载异常'
                  : !row.enabled
                    ? '已停用'
                    : service
                      ? '后台运行中'
                      : kind(row.installedType)}
            </span>
          </span>
        </span>
        {row.capabilities && (
          <span className="ph-badges">
            {badges(row.capabilities).map((label) => (
              <Tag key={label} tone="neutral">{label}</Tag>
            ))}
          </span>
        )}
        <span className="ph-launch-label">
          {actions[action] || (!hasPanel(row) ? '查看用法' : '查看详情')}
          <Icon name="arrow" size={15} />
        </span>
      </Button>
      {!row.broken && (
        <Button size="sm" variant={row.pinned ? 'primary' : 'ghost'}
          type="button"
          className="ph-pin"
          title={actions[pin]}
          aria-label={actions[pin] + ' ' + row.title}
          aria-pressed={row.pinned}
          disabled={locked}
          onClick={() => act(pin, row)}
        >
          <Icon name="pin" size={16} />
        </Button>
      )}
      <Button size="sm" variant="ghost" type="button" className="ph-manage" onClick={() => act('inspect', row)} disabled={!!busy}>
        管理
      </Button>
    </article>
  )
}
export function Library({ items, query, search, navigate, act, busy, locked, refresh }) {
  const rows = libraryRows(items, query)
  const problems = items.filter((r) => r.broken).length
  const panels = rows.filter((r) => hasPanel(r)),
    agents = rows.filter((r) => !hasPanel(r))
  function group(label, groupRows) {
    if (!groupRows.length) return null
    return (
      <section className="ph-group" aria-label={label}>
        {agents.length > 0 && (
          <h3>
            {label}
            <span>{groupRows.length}</span>
          </h3>
        )}
        <div className="ph-library">
          {groupRows.map((row) => (
            <Launcher key={row.id} {...{ row, act, busy, locked }} />
          ))}
        </div>
      </section>
    )
  }
  if (!items.length)
    return (
      <div className="ph-welcome">
        <div className="ph-stack" aria-hidden="true">
          <Artwork id="left" icon="braces" />
          <Artwork id="center" icon="layers" />
          <Artwork id="right" icon="timer" />
        </div>
        <h2>还没有安装子插件</h2>
        <p>从市场添加常用工具，之后就能在这里直接打开。</p>
        <Button variant="primary" onClick={() => navigate(true)}>
          浏览子插件市场 <Icon name="arrow" />
        </Button>
      </div>
    )
  return (
    <>
      <div className="ph-row ph-tools">
        <div className="ph-summary">
          共 {items.length} 个子插件<span>·</span>
          {items.filter((r) => r.enabled && !r.broken).length} 个已启用
          {problems > 0 && <span className="ph-broken">· {problems} 个异常</span>}
        </div>
        <div className="ph-row ph-find">
          <Search value={query} change={search} />
          <Button
            size="sm"
            aria-label="刷新已安装列表"
            title="刷新已安装列表"
            disabled={!!busy}
            onClick={refresh}
          >
            <Icon name="refresh" spin={busy?.action === 'list'} />
          </Button>
        </div>
      </div>
      {group('可打开的子插件', panels)}
      {group('会话工具与技能', agents)}
      {!rows.length && (
        <div className="ph-empty">
          <Icon name="search" size={26} />
          <strong>没有匹配的子插件</strong>
          <Button size="sm" onClick={() => search('')}>
            清除搜索
          </Button>
        </div>
      )}
    </>
  )
}
