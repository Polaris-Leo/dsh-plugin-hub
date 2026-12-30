import { controls } from './controls.jsx'
import { trackSort } from './drag.js'
import { boardRows, deadline, groups, ref, status } from './board.js'
export default function create(React, primitives) {
  const { useState, useEffect, useRef } = React
  const { Button, Input, Tag, IconChevronDownOutlineRegular } = primitives
  const { Placement, Filters, TaskCheckbox } = controls(React, primitives)
  const densityKey = 'dsh-plugin-hub.todo.density'
  const scopes = { session: '当前对话', workspace: '当前工作区', all: '全部' }
  const locations = {
    session: '本对话',
    sibling: '同工作区的其他对话',
    workspace: '工作区共享',
    all: '未归属',
    other: '其他范围',
  }
  const dateLabel = (s) => s.slice(5, 10).replace('-', ' 月 ') + ' 日 ' + s.slice(11)
  const icons = {
    session: primitives.IconNewChatOutlineRegular,
    workspace: primitives.IconFolderOpenOutlineRegular,
    all: primitives.IconLayersOutlineRegular,
    calendar: primitives.IconClockOutlineRegular,
    grip: primitives.IconDragDotsFillRegular,
    more: primitives.IconEllipsisOutlineRegular,
    edit: primitives.IconEditOutlineRegular,
    delete: primitives.IconTrashOutlineRegular,
    add: primitives.IconPlusOutlineRegular,
    list: primitives.IconChecklistOutlineRegular,
  }
  function Glyph({ kind }) {
    const Icon = icons[kind]
    return <Icon size={16} />
  }
  return function Todo({ context = {}, surface, tabDrafts, ...props }) {
    const side = surface === 'session'
    const [selectedScope, choose] = useState(() => (context.sessionId ? 'session' : 'all'))
    const [compact, setCompact] = useState(() => {
      try {
        return localStorage.getItem(densityKey) !== 'standard'
      } catch {
        return true
      }
    })
    function density(next) {
      setCompact(next)
      try {
        localStorage.setItem(densityKey, next ? 'compact' : 'standard')
      } catch {
        /* session only */
      }
    }
    const drafts = useRef(new Map())
    const { sessionId, workspaceId } = context
    const scope = side ? 'session' : selectedScope
    const identity = JSON.stringify([scope, sessionId, workspaceId])
    return (
      <ScopedList
        {...props}
        key={identity}
        {...{ context, scope, choose, identity, compact: side || compact, density, side }}
        drafts={tabDrafts ?? drafts.current}
      />
    )
  }
  // Scrolling can update this marker every frame. Keep the task rows mounted
  // and avoid re-rendering the whole list for each pixel of movement.
  function DragOverlay({ output }) {
    const [drop, show] = useState(null)
    React.useImperativeHandle(output, () => show, [])
    if (!drop) return null
    const { index, from, direction, line, badge } = drop
    const moving = index != null && index !== from
    const arrow = direction === 1 ? '↓ ' : direction === -1 ? '↑ ' : ''
    return (
      <>
        {moving && <span className="td-insertion" style={{ top: line }} aria-hidden="true" />}
        <span className="td-destination" style={{ top: badge }} role="status">
          {index == null ? '松开取消' : arrow + (moving ? '移至第 ' + (index + 1) + ' 位' : '原位置')}
        </span>
      </>
    )
  }
  function ScopedList({
    call,
    visible,
    subscribe,
    context,
    scope,
    choose,
    drafts,
    identity,
    compact,
    density,
    side,
  }) {
    const available = { session: !!context.sessionId, workspace: !!context.workspaceId, all: true }
    const names = {
      session: context.sessionTitle || '当前对话',
      workspace: context.workspaceTitle || '当前工作区',
      all: '全部工作区与未归属任务',
    }
    const draft = drafts.get(identity)
    const [view, set] = useState(null)
    const tasks = view?.tasks
    const [query, search] = useState(draft?.query || ''),
      [menu, expand] = useState(null)
    const [title, write] = useState(draft?.title || ''),
      [due, schedule] = useState(draft?.due || '')
    const [editing, edit] = useState(draft?.editing || null),
      [confirm, ask] = useState(null)
    const [busy, lock] = useState(false)
    const [filter, select] = useState(draft?.filter || ''),
      [day, calendar] = useState(draft?.day || '')
    const [quick, preset] = useState(draft?.quick || '')
    const [clock, tick] = useState(0)
    useEffect(() => {
      if (!visible || quick !== 'today') return
      const tomorrow = new Date()
      tomorrow.setHours(24, 0, 0, 0)
      const timer = setTimeout(() => tick((x) => x + 1), Math.max(1, tomorrow - Date.now()))
      return () => clearTimeout(timer)
    }, [visible, quick, clock])
    const [folded, fold] = useState(draft?.folded || ['done'])
    const [error, fail] = useState(''),
      [readError, failRead] = useState('')
    const [dates, showDates] = useState(false),
      [multi, selecting] = useState(false)
    const [selected, pick] = useState([]),
      [operation, propose] = useState(null)
    const [dragFrom, highlight] = useState(null),
      [notice, notify] = useState('')
    const drag = useRef(),
      overlay = useRef(),
      form = useRef(),
      list = useRef(),
      seq = useRef(0),
      writing = useRef(false)
    const restored = useRef(false)
    const refocus = useRef(false)
    useEffect(() => {
      if (!busy && refocus.current) {
        refocus.current = false
        if (visible) form.current?.querySelector('input')?.focus()
      }
    }, [busy, visible])
    const [expired, expire] = useState('')
    const [expiredSort, expireSort] = useState('')
    const [landed, mark] = useState(null)
    const sortUndo = view?.sortUndo
    useEffect(() => {
      if (!sortUndo) return
      const timer = setTimeout(() => expireSort(sortUndo.token), Math.max(0, sortUndo.expires - Date.now()))
      return () => clearTimeout(timer)
    }, [sortUndo?.token])
    React.useLayoutEffect(() => {
      if (!landed || tasks === landed.before || !visible) return
      const first = list.current?.querySelector?.('.td-landed')
      if (first && landed.jump) first.scrollIntoView({ block: 'nearest' })
      const timer = setTimeout(() => mark(null), 1800)
      return () => clearTimeout(timer)
    }, [landed, tasks, visible])
    const undo = view?.undo
    useEffect(() => {
      if (!undo) return
      const timer = setTimeout(() => expire(undo.token), Math.max(0, undo.expires - Date.now()))
      return () => clearTimeout(timer)
    }, [undo?.token, undo?.expires])
    useEffect(() => {
      if (!notice) return
      const timer = setTimeout(() => notify(''), 3500)
      return () => clearTimeout(timer)
    }, [notice])
    useEffect(() => {
      drafts.set(identity, {
        title,
        due,
        editing,
        filter,
        query,
        day,
        quick,
        folded,
        scroll: drafts.get(identity)?.scroll || 0,
      })
    }, [title, due, editing, filter, query, day, quick, folded, drafts, identity])
    React.useLayoutEffect(() => {
      if (visible && tasks && list.current && !restored.current) {
        list.current.scrollTop = draft?.scroll || 0
        restored.current = true
      }
    }, [tasks, visible])
    async function refresh() {
      const id = ++seq.current
      try {
        const data = await call('list', { scope })
        if (id !== seq.current) return
        set(data)
        expand((prev) =>
          prev && data.tasks.some((t) => t.id === prev.id && t.revision === prev.revision) ? prev : null,
        )
        ask((prev) =>
          prev && data.tasks.some((t) => t.id === prev.id && t.revision === prev.revision) ? prev : null,
        )
        failRead('')
      } catch {
        if (id === seq.current) failRead('读取失败，请检查后台服务后重试。')
      }
    }
    useEffect(() => {
      if (!visible || !available[scope]) {
        expand(null)
        ask(null)
        propose(null)
        pick([])
        selecting(false)
        drag.current?.cancel()
        return
      }
      if (busy) return
      // Subscribe before the snapshot so a concurrent tool write cannot be missed.
      let active = true
      const unsubscribe = subscribe?.(() => {
        if (active) refresh()
      })
      refresh()
      return () => {
        active = false
        seq.current++
        unsubscribe?.()
      }
    }, [visible, busy, call, subscribe, scope])
    const current = editing && tasks?.find((t) => t.id === editing.id)
    const conflict = editing && (!view || current?.revision !== editing.revision)
    function begin(task) {
      ask(null)
      expand(null)
      fail('')
      edit({ id: task.id, revision: task.revision })
      write(task.title)
      schedule(task.due)
      form.current.querySelector('input').focus()
    }
    function reset() {
      edit(null)
      schedule('')
      showDates(false)
      write('')
      ask(null)
      fail('')
    }
    async function change(method, args) {
      if (writing.current || busy || !available[scope] || !view) return
      seq.current++
      writing.current = true
      lock(true)
      fail('')
      notify('')
      try {
        const result = await call(method, { ...args, scope })
        clearSelection()
        if (method.startsWith('batch-')) {
          selecting(false)
          if (method !== 'batch-delete') notify('已处理 ' + result.count + ' 项')
        }
        if (result?.moved && result.ids) {
          selecting(false)
          expand(null)
          fold((f) => f.filter((k) => k !== 'pending'))
          mark({ ids: new Set(result.ids), before: tasks, jump: method !== 'sort' })
          notify(method === 'undo-sort' ? '已撤销排序' : '已移至第 ' + result.position + ' 位')
        }
        if (method === 'undo') notify('已恢复 ' + result.count + ' 项任务')
        if (method === 'create' || method === 'edit') {
          const pending = drafts.get(identity)
          if (side && pending?.title === title && pending.due === due && pending.editing === editing) {
            drafts.delete(identity)
          }
          reset()
          if (method === 'create') {
            refocus.current = true
            fold((f) => f.filter((k) => k !== 'pending'))
            notify(filtered ? '已添加，当前筛选可能隐藏新任务' : '已添加到队尾')
          }
        }
      } catch {
        if (['reorder', 'order', 'sort', 'undo-sort'].includes(method))
          fail('未能调整顺序。请检查队列是否已更改，或撤销是否已过期。')
        else fail('操作未生效，请核对任务是否变更或撤销是否已过期。')
      } finally {
        writing.current = false
        lock(false)
      }
    }
    const total = tasks?.length || 0
    const done = tasks?.filter((t) => t.completedAt).length || 0
    const queue = (tasks || []).filter((t) => status(t) === 'pending')
    const counts = [
      ['', '全部', total],
      ...groups.map(([key, label]) => [key, label, tasks?.filter((t) => status(t) === key).length || 0]),
    ]
    const filtered = !!(query.trim() || day || quick || filter)
    const sections = boardRows(tasks || [], { query, day, quick, filter, folded })
    const selectable = sections.flatMap((group) => (group.closed || group.key === 'active' ? [] : group.rows))
    const chosen = selectable.filter((t) => selected.some((s) => s.id === t.id && s.revision === t.revision))
    const stale = chosen.length !== selected.length
    const checked = (t) => chosen.includes(t)
    const canSort = !readError && !filtered && !multi && !editing && !busy && queue.length > 1
    function updateFilters({ query: q = query, day: d = day, filter: f = filter, quick: k = quick }) {
      clearSelection()
      dismiss()
      search(q)
      calendar(d)
      select(f)
      preset(k)
    }
    const resetFilters = () => updateFilters({ query: '', day: '', filter: '', quick: '' })
    function placement(rows) {
      return (
        <Placement
          key={view.queue_revision + rows.map((t) => t.id).join(',')}
          rows={rows}
          queue={queue}
          disabled={busy || !!readError}
          move={(position) =>
            change('reorder', {
              items_json: JSON.stringify(rows.map(ref)),
              position,
              queue_revision: view.queue_revision,
            })
          }
        />
      )
    }
    function dismiss() {
      ask(null)
      expand(null)
      propose(null)
    }
    function clearSelection() {
      dismiss()
      pick([])
    }
    function toggle(t) {
      propose(null)
      pick(checked(t) ? selected.filter((s) => s.id !== t.id) : [...selected, ref(t)])
    }
    function applyBatch(action, target) {
      if (!chosen.length || stale) return
      const args = { items_json: JSON.stringify(selected) }
      if (target) args.target = target
      change('batch-' + action, args)
    }
    function order(t, direction) {
      const other = queue[queue.indexOf(t) + direction]
      if (other)
        change('order', { ...ref(t), direction, neighbor: other.id, neighborRevision: other.revision })
    }
    React.useLayoutEffect(() => () => drag.current?.cancel(), [])
    React.useLayoutEffect(() => {
      const gesture = drag.current
      if (!gesture) return
      if (!canSort || !visible || folded.includes('pending') || readError) {
        gesture.cancel()
      } else if (
        queue.length !== gesture.queue.length ||
        queue.some((t, i) => t.id !== gesture.queue[i].id || t.revision !== gesture.queue[i].revision)
      ) {
        gesture.cancel()
        notify('清单已变更，请重新拖动')
      }
    }, [tasks, canSort, visible, folded, readError])
    function startDrag(e, task, from) {
      if (e.button !== 0 || !e.isPrimary || drag.current || writing.current) return
      const snapshot = queue.map(ref)
      const preview = (next) => {
        highlight(next?.from ?? null)
        overlay.current?.(next)
      }
      const gesture = trackSort(e, list.current, from, preview, (index) => {
        drag.current = null
        if (index != null) change('sort', { ...ref(task), index, queue: snapshot })
      })
      drag.current = { ...gesture, queue: snapshot }
    }
    return (
      <section className={compact ? 'td-app td-compact' : 'td-app'} aria-label="任务清单">
        <header>
          <h2>{side ? '当前对话' : '待办事项'}</h2>
          <span className="td-summary">
            {done} / {total}
          </span>
          <div className="td-progress" aria-label={'已完成 ' + done + ' 项，共 ' + total + ' 项'}>
            <i style={{ width: (total ? (done / total) * 100 : 0) + '%' }} />
          </div>
          {notice && (
            <span className="td-note" role="status">
              {notice}
            </span>
          )}
          {sortUndo && sortUndo.token !== expiredSort && sortUndo.expires > Date.now() && (
            <Button
              size="sm"
              variant="ghost"
              className="td-revert"
              title="120 秒内撤销当前范围最近一次排序"
              disabled={busy || multi || !!editing || !!readError}
              onClick={() => change('undo-sort', { token: sortUndo.token })}
            >
              撤销排序
            </Button>
          )}
          {!side && (
            <div className="td-density" role="group" aria-label="列表密度">
              {['标准', '紧凑'].map((label, i) => (
                <Button
                  size="sm"
                  variant={compact === !!i ? 'primary' : 'ghost'}
                  key={label}
                  aria-pressed={compact === !!i}
                  onClick={() => density(!!i)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
        </header>
        {!side && (<>
          <div className="td-scopes" role="group" aria-label="任务范围">
            {Object.entries(scopes).map(([key, label]) => (
              <Button
                size="sm"
                variant={scope === key ? 'primary' : 'ghost'}
                type="button"
                key={key}
                aria-pressed={scope === key}
                disabled={busy || !available[key]}
                aria-label={label}
                title={available[key] ? names[key] : '请先在 DSH 中打开一个对话'}
                onClick={() => choose(key)}
              >
                <Glyph kind={key} />
                {label}
                <span>{available[key] ? (view?.counts?.[key] ?? (key === 'all' ? total : '–')) : '–'}</span>
              </Button>
            ))}
          </div>
          <div className="td-location">
            <span title={names[scope]}>{names[scope]}</span>
            <span>
              {scope === 'all'
                ? '新建任务不指定归属'
                : scope === 'workspace'
                  ? '新建任务在此工作区共享'
                  : '新建任务归属此对话'}
            </span>
          </div>
        </>)}
        {!available[scope] ? (
          <div className="td-empty" role="status">
            当前范围不可用。请先打开对话，或切换到「全部」。
          </div>
        ) : (
          <>
            <form
              ref={form}
              onSubmit={(e) => {
                e.preventDefault()
                if (!multi && title.trim() && !conflict)
                  change(editing ? 'edit' : 'create', { ...editing, title, due })
              }}
            >
              <div className="td-title">
                <Input
                  className="td-title-field"
                  aria-label="任务标题"
                  placeholder={editing ? '修改任务标题' : '添加一项待办…'}
                  maxLength={160}
                  value={title}
                  disabled={busy || multi}
                  onChange={(e) => write(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                className="td-date-toggle"
                aria-expanded={dates}
                aria-label="设置截止时间"
                onClick={() => showDates(!dates)}
                disabled={busy || multi}
              >
                <Glyph kind="calendar" />
                {due ? dateLabel(due) : '截止'}
              </Button>
              {editing && (
                <Button type="button" onClick={reset} disabled={busy}>
                  取消
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                disabled={busy || multi || !view || !!conflict || !title.trim()}
              >
                {editing ? '保存' : '添加'}
              </Button>
              {dates && (
                <div className="td-dates">
                  {[
                    [15, '15 分钟后'],
                    [60, '1 小时后'],
                    ['tomorrow', '明早 9 点'],
                  ].map(([value, label]) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      key={value}
                      disabled={busy}
                      onClick={() => {
                        schedule(deadline(value))
                        showDates(false)
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                  <Input
                    aria-label="截止时间"
                    type="datetime-local"
                    disabled={busy}
                    value={due}
                    onChange={(e) => schedule(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    type="button"
                    disabled={busy || !due}
                    onClick={() => {
                      schedule('')
                      showDates(false)
                    }}
                  >
                    清除截止
                  </Button>
                </div>
              )}
            </form>
            {conflict && view && (
              <div className="td-conflict" role="status">
                <span>
                  {current ? '这条待办已在别处修改。' : '这条待办已在别处删除或移出当前范围。'}
                  已保留你的草稿，暂时无法保存到原任务。
                </span>
                {current && (
                  <Button size="sm" disabled={busy} onClick={() => begin(current)}>
                    放弃草稿并载入最新内容
                  </Button>
                )}
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    edit(null)
                    fail('')
                  }}
                >
                  转为新建草稿
                </Button>
              </div>
            )}
            {((error && !conflict) || readError) && (
              <div role="alert">
                {readError || error}
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    fail('')
                    refresh()
                  }}
                >
                  刷新
                </Button>
              </div>
            )}
            {!side && (
              <div className="td-filters">
                <Filters {...{ counts, filter, quick, query, day, busy }} update={updateFilters} />
                {filtered && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={resetFilters}>
                    重置
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={multi ? 'primary' : 'ghost'}
                  aria-pressed={multi}
                  disabled={busy || !!editing || (!multi && !total)}
                  onClick={() => {
                    clearSelection()
                    selecting(!multi)
                  }}
                >
                  {multi ? '退出多选' : '多选'}
                </Button>
              </div>
            )}
            {filtered && queue.length > 1 && !!sections.length && (
              <div className="td-filter-info">
                筛选中，排序已暂停{' '}
                <Button size="sm" variant="ghost" disabled={busy} onClick={resetFilters}>
                  清除筛选
                </Button>
              </div>
            )}
            {multi && (
              <div className="td-batch">
                <strong>已选 {chosen.length} / 20</strong>
                {stale ? (
                  <span role="alert">所选任务已变化，请重新选择。</span>
                ) : !selected.length ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!selectable.length}
                    onClick={() => pick(selectable.slice(0, 20).map(ref))}
                  >
                    {selectable.length > 20 ? '选择前 20 条' : '全选可见项'}
                  </Button>
                ) : (
                  <>
                    {!operation && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy || !chosen.every((t) => status(t) === 'pending')}
                          onClick={() => applyBatch('complete')}
                        >
                          批量完成
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy || !chosen.every((t) => t.completedAt)}
                          onClick={() => applyBatch('reopen')}
                        >
                          批量恢复
                        </Button>
                        {!filtered &&
                          queue.length > chosen.length &&
                          chosen.every((t) => status(t) === 'pending') && (
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => propose('sort')}>
                              批量排序
                            </Button>
                          )}
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => propose('move')}>
                          批量移动
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="td-late"
                          disabled={busy}
                          onClick={() => propose('delete')}
                        >
                          批量删除
                        </Button>
                      </>
                    )}
                    {operation === 'sort' && !filtered && placement(chosen)}
                    {operation === 'move' &&
                      Object.entries(scopes).map(([key, label]) => (
                        <Button
                          size="sm"
                          variant="ghost"
                          key={key}
                          disabled={
                            busy || !available[key] || chosen.every((t) => view.locations[t.id] === key)
                          }
                          onClick={() => applyBatch('move', key)}
                        >
                          {key === 'all' ? '解除归属' : '移到' + label}
                        </Button>
                      ))}
                    {operation === 'delete' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        className="td-late"
                        onClick={() => applyBatch('delete')}
                      >
                        确认删除 {chosen.length} 项
                      </Button>
                    )}
                    {operation && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => propose(null)}>
                        取消
                      </Button>
                    )}
                  </>
                )}
                {!!selected.length && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={clearSelection}>
                    清空选择
                  </Button>
                )}
              </div>
            )}
            {undo && undo.token !== expired && undo.expires > Date.now() && (
              <div className="td-undo" role="status">
                已删除 {undo.count} 项 · 120 秒内可撤销
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => change('undo', { token: undo.token })}
                >
                  撤销删除
                </Button>
              </div>
            )}
            {!sections.length ? (
              <div className="td-empty">
                <i>
                  <Glyph kind="list" />
                </i>
                <strong>
                  {!tasks
                    ? '正在载入…'
                    : !total
                      ? scope === 'all'
                        ? '还没有待办事项'
                        : '这个范围还没有任务'
                      : '没有符合条件的任务'}
                </strong>
                {total ? (
                  <Button size="sm" variant="ghost" onClick={resetFilters}>
                    清除筛选
                  </Button>
                ) : !side && scope !== 'all' && view?.counts?.all ? (
                  <Button size="sm" variant="ghost" onClick={() => choose('all')}>
                    查看全部 {view.counts.all} 条任务
                  </Button>
                ) : (
                  <span>在上方添加任务，或在对话中请助手帮你创建。</span>
                )}
              </div>
            ) : (
              <div
                ref={list}
                className={dragFrom != null ? 'td-groups td-sorting' : 'td-groups'}
                onScroll={(e) => {
                  const memo = drafts.get(identity)
                  if (memo) memo.scroll = e.currentTarget.scrollTop
                }}
              >
                <DragOverlay output={overlay} />
                {sections.map(({ key, label, rows, closed }) => (
                  <section className={'td-section td-group-' + key} key={key}>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="td-heading"
                      aria-expanded={!closed}
                      disabled={filtered || busy}
                      onClick={() => {
                        clearSelection()
                        fold(closed ? folded.filter((k) => k !== key) : [...folded, key])
                      }}
                    >
                      <span className="td-dot" />
                      {label} <span className="td-count">{rows.length}</span>
                      {!filtered && <IconChevronDownOutlineRegular size={14} />}
                    </Button>
                    {!closed && (
                      <ul>
                        {rows.map((t, i) => {
                          const position = key === 'pending' && canSort ? i : -1
                          const location = view.locations?.[t.id] || 'all'
                          const inProgress = t.work === 'active' || t.work === 'review'
                          const overdue = t.due && !t.completedAt && new Date(t.due) <= new Date()
                          return (
                            <li
                              key={t.id}
                              className={[
                                t.completedAt ? 'td-done' : '',
                                checked(t) ? 'td-picked' : '',
                                position === dragFrom ? 'td-source' : '',
                                landed?.ids.has(t.id) && landed.before !== tasks ? 'td-landed' : '',
                              ].join(' ')}
                            >
                              {multi ? (
                                <TaskCheckbox
                                  className="td-mark"
                                  label={'选择 ' + t.title}
                                  disabled={
                                    busy ||
                                    stale ||
                                    t.work === 'active' ||
                                    (!checked(t) && selected.length >= 20)
                                  }
                                  checked={checked(t)}
                                  onChange={() => toggle(t)}
                                />
                              ) : (
                                <>
                                  {!side && position >= 0 && (
                                    <span
                                      className="td-grip"
                                      title="拖到目标行，按 Esc 取消。也可在更多操作中上移、下移"
                                      onPointerDown={(e) => startDrag(e, t, position)}
                                    >
                                      <Glyph kind="grip" />
                                    </span>
                                  )}
                                  <TaskCheckbox
                                    className="td-mark"
                                    checked={!!t.completedAt}
                                    label={t.title}
                                    title={
                                      inProgress
                                        ? '请先验收或退回待办'
                                        : t.completedAt
                                          ? '恢复为待完成'
                                          : '标记为已完成'
                                    }
                                    disabled={busy || inProgress || editing?.id === t.id}
                                    onChange={() => {
                                      ask(null)
                                      if (t.completedAt) change('reopen', { id: t.id, revision: t.revision })
                                      else change('complete', ref(t))
                                    }}
                                  />
                                </>
                              )}
                              <div className="td-body">
                                <div className="td-label">
                                  {t.work && (
                                    <Tag tone={t.work === 'active' ? 'info' : t.work === 'review' ? 'warning' : 'success'}>
                                      {{ active: '进行中', review: '待验收', accepted: '已验收' }[t.work]}
                                    </Tag>
                                  )}
                                  <strong>{t.title}</strong>
                                  {scope !== 'session' && <Tag tone="neutral">{locations[location]}</Tag>}
                                </div>
                                {t.due && (
                                  <time dateTime={t.due} className={overdue ? 'td-late' : ''}>
                                    {overdue ? '已到期 · ' : ''}
                                    {t.due.slice(0, 4) === String(new Date().getFullYear())
                                      ? dateLabel(t.due)
                                      : t.due.replace('T', ' ')}
                                  </time>
                                )}
                                {t.result && <p className="td-result">{t.result}</p>}
                              </div>
                              {!multi &&
                                (confirm?.id === t.id && confirm.revision === t.revision ? (
                                  <>
                                    <Button size="sm" variant="ghost" onClick={() => ask(null)}>
                                      取消
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="td-late"
                                      disabled={busy}
                                      onClick={() => change('delete', confirm)}
                                    >
                                      确认删除
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    {t.work === 'review' && (
                                      <Button
                                        size="sm"
                                        variant="primary"
                                        className="td-accept"
                                        disabled={busy}
                                        onClick={() => change('accept', ref(t))}
                                      >
                                        <Glyph kind="check" />
                                        验收
                                      </Button>
                                    )}
                                    {!inProgress && (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        aria-label={'编辑 ' + t.title}
                                        title="编辑"
                                        disabled={busy || !!editing || !!title || !!due}
                                        onClick={() => begin(t)}
                                      >
                                        <Glyph kind="edit" />
                                      </Button>
                                    )}
                                    {!side && (<>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        aria-label={'更多操作 ' + t.title}
                                        aria-expanded={menu?.id === t.id}
                                        title="调整归属、顺序或删除"
                                        disabled={busy || editing?.id === t.id}
                                        onClick={() => {
                                          ask(null)
                                          expand(menu?.id === t.id ? null : ref(t))
                                        }}
                                      >
                                        <Glyph kind="more" />
                                      </Button>
                                      {menu?.id === t.id && menu.revision === t.revision && (
                                        <div className="td-actions" role="group" aria-label={'管理 ' + t.title}>
                                          {inProgress && (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled={busy}
                                              onClick={() => change('reset', ref(t))}
                                            >
                                              {t.work === 'review' ? '退回待办' : '取消领取'}
                                            </Button>
                                          )}
                                          {position >= 0 && (
                                            <>
                                              {placement([t])}
                                              <Button
                                                size="sm"
                                                variant="ghost"
                                                disabled={busy || !position}
                                                onClick={() => order(t, -1)}
                                              >
                                                上移
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="ghost"
                                                disabled={busy || position === queue.length - 1}
                                                onClick={() => order(t, 1)}
                                              >
                                                下移
                                              </Button>
                                            </>
                                          )}
                                          {t.work !== 'active' && (
                                            <>
                                              {Object.keys(scopes)
                                                .filter((key) => key !== location && available[key])
                                                .map((key) => (
                                                  <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    key={key}
                                                    disabled={busy}
                                                    onClick={() => change('move', { ...ref(t), target: key })}
                                                  >
                                                    {key === 'all' ? '解除归属' : '移到' + scopes[key]}
                                                  </Button>
                                                ))}
                                              <Button
                                                size="sm"
                                                variant="ghost"
                                                className="td-late"
                                                aria-label={'删除 ' + t.title}
                                                disabled={busy}
                                                onClick={() => {
                                                  expand(null)
                                                  ask(ref(t))
                                                }}
                                              >
                                                <Glyph kind="delete" />
                                                删除
                                              </Button>
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </>)}
                                  </>
                                ))}
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            )}
          </>
        )}
        {!side && <details>
          <summary>范围与对话用法</summary>
          <p>
            对话默认只读写本次对话的任务。可以明确说「列出当前工作区的待办」或「查看全部待办」。
            工作区包含其中各对话和工作区共享的任务。未归属的旧任务在「全部」中，可通过行尾菜单移动。
          </p>
          <p>
            用 /hub-todo-plan 拆分目标，确认后可按清单顺序逐项执行。助手交付后，请在这里验收或退回。
            新任务追加到队尾。清除筛选后可拖动待完成项，按插入线和序号松手，靠近上下边缘会沿箭头方向滚动，越靠边越快，移回中间停下，按
            Esc 取消。也可用行尾菜单上移、下移。切换页面范围不会改变会话工具的默认范围。
          </p>
          <p>
            在待完成项的更多操作中移动到队首、队尾或指定位置。多选后点「批量排序」，按原顺序从指定位置连续排入。
            也可以说「把写周报排在整理资料前面」。在原范围可撤销最近一次排序，限 120
            秒，待完成队列变化或重启后失效。
          </p>
          <p>
            <strong>一次处理多条</strong>　可以说「帮我建两条待办，整理笔记、准备提纲」，
            再说「把这两条的截止时间都改到明天上午十点」。
          </p>
          <p>
            说「把这两条都标为完成」或「把这两条都恢复为待完成」。
            恢复会保留原截止时间，已到期的任务会重新提醒。
          </p>
          <p>
            每批最多 20 条，同一批全部核对通过才保存。重名时请说明截止时间等区别。
            说「删除整理笔记和准备提纲这两条待办」会删除指定任务。可在原范围内依次撤销最近的删除，限 120
            秒，重启或停用会清除撤销记录。
          </p>
          <p>
            <strong>只改一条</strong>　可以说「把整理笔记改名为整理阅读摘录，保留原截止时间」。
          </p>
          <p>
            输入 /hub-todo-daily-plan 规划今天，或输入 /hub-todo-weekly
            整理周报。调用时，所选范围的任务内容会提供给当前模型。
          </p>
        </details>}
      </section>
    )
  }
}
