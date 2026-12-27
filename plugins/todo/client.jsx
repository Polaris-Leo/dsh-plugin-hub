export default function create(React, { Button, Input }) {
  const { useState, useEffect, useRef } = React
  const modes = ['全部', '待完成', '已完成', '进行中', '待验收']
  const scopes = { session: '当前对话', workspace: '当前工作区', all: '全部' }
  const locations = { session: '本对话', sibling: '同工作区的其他对话', workspace: '工作区共享', all: '未归属', other: '其他范围' }
  const target = ({ id, revision }) => ({ id, revision })
  const dateLabel = (s) => s.slice(5, 10).replace('-', ' 月 ') + ' 日 ' + s.slice(11)
  function Glyph({ kind }) {
    return (
      <svg
        width="17"
        height="17"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d={
            {
              session: 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4v-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M7 9h10M7 13h6',
              workspace: 'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM3 10h18',
              all: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
              more: 'M5 12h.5m6.25 0h.5m6.25 0h.5',
              edit: 'M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
              delete: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
              check: 'm5 12 4 4L19 6',
              add: 'M5 12h14M12 5v14',
              list: 'M10 6h11M10 12h11M10 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2',
            }[kind]
          }
        />
      </svg>
    )
  }
  return function Todo({ context = {}, ...props }) {
    const [scope, choose] = useState(() => context.sessionId ? 'session' : 'all')
    const drafts = useRef(new Map())
    const { sessionId, workspaceId } = context
    const identity = JSON.stringify([scope, sessionId, workspaceId])
    return (
      <ScopedList {...props} key={identity} {...{ context, scope, choose, identity }} drafts={drafts.current} />
    )
  }
  function ScopedList({ call, visible, subscribe, context, scope, choose, drafts, identity }) {
    const available = { session: !!context.sessionId, workspace: !!context.workspaceId, all: true }
    const names = { session: context.sessionTitle || '当前对话', workspace: context.workspaceTitle || '当前工作区', all: '全部工作区与未归属任务' }
    const draft = drafts.get(identity)
    const [view, set] = useState(null)
    const tasks = view?.tasks
    const [query, search] = useState(''), [menu, expand] = useState(null)
    const [title, write] = useState(draft?.title || ''),
      [due, schedule] = useState(draft?.due || '')
    const [editing, edit] = useState(draft?.editing || null),
      [confirm, ask] = useState(null),
      [busy, lock] = useState(false)
    const [filter, select] = useState(0),
      [day, calendar] = useState(''),
      [error, fail] = useState(''),
      [readError, failRead] = useState('')
    const seq = useRef(0),
      form = useRef()
    useEffect(() => {
      if (title || due || editing) drafts.set(identity, { title, due, editing })
      else drafts.delete(identity)
    }, [title, due, editing, drafts, identity])
    async function refresh() {
      const id = ++seq.current
      try {
        const data = await call('list', { scope })
        if (id !== seq.current) return
        set(data)
        expand((prev) => prev && data.tasks.some((t) => t.id === prev.id && t.revision === prev.revision) ? prev : null)
        ask((prev) => prev && data.tasks.some((t) => t.id === prev.id && t.revision === prev.revision) ? prev : null)
        failRead('')
      } catch {
        if (id === seq.current) failRead('读取失败，请检查后台服务后重试。')
      }
    }
    useEffect(() => {
      if (!visible || !available[scope]) {
        expand(null)
        ask(null)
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
      write('')
      ask(null)
      fail('')
    }
    async function change(method, args) {
      if (busy || !available[scope] || !view) return
      seq.current++
      lock(true)
      fail('')
      try {
        await call(method, { ...args, scope })
        ask(null)
        expand(null)
        if (method === 'create' || method === 'edit') {
          reset()
          select(0)
          calendar('')
          search('')
        }
      } catch {
        fail('未能保存。请核对任务状态、归属与截止时间，刷新后再试。')
      } finally {
        lock(false)
      }
    }
    const total = tasks?.length || 0,
      done = tasks?.filter((t) => t.completedAt).length || 0
    const queue = (tasks || []).filter(t => !t.completedAt && !t.work)
    const pendingReview = tasks?.filter(t => t.work === 'review').length || 0
    const keyword = query.trim().toLowerCase()
    const filtered = !!(keyword || day || filter)
    const rows = (tasks || [])
      .filter(t => [true, !t.completedAt, !!t.completedAt, t.work === 'active', t.work === 'review'][filter] &&
        (!day || t.due.startsWith(day)) && (!keyword || [t.title, t.result].some(v => v?.toLowerCase().includes(keyword))))
      .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt))
    function dismiss() {
      ask(null)
      expand(null)
    }
    function order(t, direction) {
      const other = queue[queue.indexOf(t) + direction]
      if (other) change('order', { ...target(t), direction, neighbor: other.id, neighborRevision: other.revision })
    }
    return (
      <section className="td-app" aria-label="任务清单">
        <header>
          <div>
            <h2>待办事项</h2>
            <span>
              待完成 {total - done} · 已完成 {done}{pendingReview > 0 && ' · 待验收 ' + pendingReview}
            </span>
          </div>
          <div className="td-progress" aria-label={'已完成 ' + done + ' 项，共 ' + total + ' 项'}>
            <i style={{ width: (total ? (done / total) * 100 : 0) + '%' }} />
          </div>
        </header>
        <div className="td-scopes" role="group" aria-label="任务范围">
          {Object.entries(scopes).map(([key, label]) => (
            <button type="button" key={key} aria-pressed={scope === key}
              disabled={busy || !available[key]} aria-label={label}
              title={available[key] ? names[key] : '请先在 DSH 中打开一个对话'}
              onClick={() => choose(key)}>
              <Glyph kind={key} />
              {label}
              <span>{available[key] ? (view?.counts?.[key] ?? (key === 'all' ? total : '–')) : '–'}</span>
            </button>
          ))}
        </div>
        <div className="td-location">
          <span title={names[scope]}>{names[scope]}</span>
          <span>{scope === 'all' ? '新建任务不指定归属' : scope === 'workspace' ? '新建任务在此工作区共享' : '新建任务归属此对话'}</span>
        </div>
        {!available[scope] ? (
          <div className="td-empty" role="status">当前范围不可用。请先打开对话，或切换到「全部」。</div>
        ) : <>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim() && !conflict) change(editing ? 'edit' : 'create', { ...editing, title, due })
          }}
        >
          <div className="td-title">
            <Input
              aria-label="任务标题"
              placeholder={editing ? '修改任务标题' : '添加一项待办…'}
              maxLength={160}
              value={title}
              disabled={busy}
              onChange={(e) => write(e.target.value)}
            />
          </div>
          <label>
            截止
            <input
              aria-label="截止时间"
              type="datetime-local"
              disabled={busy}
              value={due}
              onChange={(e) => schedule(e.target.value)}
            />
          </label>
          {editing && (
            <Button type="button" disabled={busy} onClick={reset}>
              取消
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            icon={<Glyph kind={editing ? 'check' : 'add'} />}
            disabled={busy || !view || !!conflict || !title.trim()}
          >
            {editing ? '保存' : '添加'}
          </Button>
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
            <Button size="sm" disabled={busy} onClick={() => { edit(null); fail('') }}>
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
        <div className="td-filters">
          <div role="group" aria-label="按状态筛选">
            {modes.map((m, i) => (
              <button
                key={m}
                aria-pressed={filter === i}
                onClick={() => {
                  select(i)
                  dismiss()
                }}
              >
                {m}
              </button>
            ))}
          </div>
          <input type="search" aria-label="搜索当前范围" placeholder="搜索任务或交付说明" value={query}
            onChange={(e) => { search(e.target.value); dismiss() }} />
          <label>
            按日期
            <input
              type="date"
              aria-label="按截止日期筛选"
              value={day}
              onChange={(e) => {
                calendar(e.target.value)
                dismiss()
              }}
            />
          </label>
          {day && <button onClick={() => calendar('')}>清除日期</button>}
          {!subscribe && (
            <button disabled={busy} onClick={refresh}>
              刷新清单
            </button>
          )}
        </div>
        {!rows.length ? (
          <div className="td-empty">
            <i>
              <Glyph kind="list" />
            </i>
            <strong>{!tasks ? '正在载入…' : !total ? (scope === 'all' ? '还没有待办事项' : '这个范围还没有任务') : '没有符合条件的任务'}</strong>
            {total ? (
              <button
                onClick={() => {
                  calendar('')
                  search('')
                  select(0)
                }}
              >
                清除筛选
              </button>
            ) : (
              scope !== 'all' && view?.counts?.all ? (
                <button onClick={() => choose('all')}>查看全部 {view.counts.all} 条任务</button>
              ) : <span>在上方添加任务，或在对话中请助手帮你创建。</span>
            )}
          </div>
        ) : (
          <ul>
            {rows.map((t) => {
              const position = queue.indexOf(t)
              const location = view.locations?.[t.id] || 'all'
              const inProgress = t.work === 'active' || t.work === 'review'
              const overdue = t.due && !t.completedAt && new Date(t.due) <= new Date()
              return (
                <li key={t.id} className={t.completedAt ? 'td-done' : ''}>
                  <button
                    className="td-mark"
                    role="checkbox"
                    aria-checked={!!t.completedAt}
                    aria-label={t.title}
                    title={inProgress ? '请先验收或退回待办' : t.completedAt ? '恢复为待完成' : '标记为已完成'}
                    disabled={busy || inProgress || editing?.id === t.id}
                    onClick={() => {
                      ask(null)
                      if (t.completedAt) change('reopen', { id: t.id, revision: t.revision })
                      else change('complete', { id: t.id })
                    }}
                  >
                    {!!t.completedAt && <Glyph kind="check" />}
                  </button>
                  <div className="td-body">
                    <div className="td-label">
                      {t.work && <span className={'td-status td-' + t.work}>
                        {{ active: '进行中', review: '待验收', accepted: '已验收' }[t.work]}
                      </span>}
                      <strong>{t.title}</strong>
                      {scope !== 'session' && <small>{locations[location]}</small>}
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
                  {confirm?.id === t.id && confirm.revision === t.revision ? (
                    <>
                      <button onClick={() => ask(null)}>取消</button>
                      <button
                        className="td-late"
                        disabled={busy}
                        onClick={() => change('delete', confirm)}
                      >
                        确认删除
                      </button>
                    </>
                  ) : (
                    <>
                      {t.work === 'review' && (
                        <button className="td-accept" disabled={busy} onClick={() => change('accept', target(t))}>
                          <Glyph kind="check" />验收
                        </button>
                      )}
                      {!inProgress && (
                        <button aria-label={'编辑 ' + t.title} title="编辑"
                          disabled={busy || !!editing || !!title || !!due} onClick={() => begin(t)}>
                          <Glyph kind="edit" />
                        </button>
                      )}
                      <button aria-label={'更多操作 ' + t.title} aria-expanded={menu?.id === t.id}
                        title="调整归属、顺序或删除" disabled={busy || editing?.id === t.id}
                        onClick={() => { ask(null); expand(menu?.id === t.id ? null : target(t)) }}>
                        <Glyph kind="more" />
                      </button>
                      {menu?.id === t.id && menu.revision === t.revision && (
                        <div className="td-actions" role="group" aria-label={'管理 ' + t.title}>
                          {inProgress && (
                            <button disabled={busy} onClick={() => change('reset', target(t))}>
                              {t.work === 'review' ? '退回待办' : '取消领取'}
                            </button>
                          )}
                          {position >= 0 && !filtered && queue.length > 1 && <>
                            <button disabled={busy || !position} onClick={() => order(t, -1)}>上移</button>
                            <button disabled={busy || position === queue.length - 1} onClick={() => order(t, 1)}>下移</button>
                          </>}
                          {t.work !== 'active' && <>
                            {Object.keys(scopes).filter(key => key !== location && available[key]).map(key =>
                              <button key={key} disabled={busy} onClick={() => change('move', { ...target(t), target: key })}>
                                {key === 'all' ? '解除归属' : '移到' + scopes[key]}
                              </button>
                            )}
                            <button className="td-late" aria-label={'删除 ' + t.title}
                              disabled={busy} onClick={() => { expand(null); ask(target(t)) }}>
                              <Glyph kind="delete" />删除
                            </button>
                          </>}
                        </div>
                      )}
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        </>}
        <details>
          <summary>范围与对话用法</summary>
          <p>
            对话默认只读写本次对话的任务。可以明确说「列出当前工作区的待办」或「查看全部待办」。
            工作区包含其中各对话和工作区共享的任务。未归属的旧任务在「全部」中，可通过行尾菜单移动。
          </p>
          <p>
            用 /hub-todo-plan 拆分目标，确认后可按清单顺序逐项执行。助手交付后，请在这里验收或退回。
            调整顺序时请先清除筛选。切换页面范围不会改变会话工具的默认范围。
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
            说「删除整理笔记和准备提纲这两条待办」会永久删除指定任务。
          </p>
          <p>
            <strong>只改一条</strong>　可以说「把整理笔记改名为整理阅读摘录，保留原截止时间」。
          </p>
          <p>
            输入 /hub-todo-daily-plan 规划今天，或输入 /hub-todo-weekly
            整理周报。调用时，所选范围的任务内容会提供给当前模型。
          </p>
        </details>
      </section>
    )
  }
}
