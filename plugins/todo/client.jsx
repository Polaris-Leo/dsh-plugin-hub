export default function create(React, { Button, Input }) {
  const { useState, useEffect, useRef } = React
  const modes = ['全部', '待完成', '已完成']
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
  return function Todo({ call, visible, subscribe }) {
    const [tasks, set] = useState(null),
      [title, write] = useState(''),
      [due, schedule] = useState('')
    const [editing, edit] = useState(null),
      [confirm, ask] = useState(null),
      [busy, lock] = useState(false)
    const [filter, select] = useState(0),
      [day, calendar] = useState(''),
      [error, fail] = useState(''),
      [readError, failRead] = useState('')
    const seq = useRef(0),
      form = useRef()
    async function refresh() {
      const id = ++seq.current
      try {
        const data = await call('list')
        if (id !== seq.current) return
        set(data.tasks)
        ask((prev) => prev && data.tasks.some((t) => t.id === prev.id && t.revision === prev.revision) ? prev : null)
        failRead('')
      } catch {
        if (id === seq.current) failRead('读取失败，请检查后台服务后重试。')
      }
    }
    useEffect(() => {
      if (!visible) {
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
    }, [visible, busy, call, subscribe])
    const current = editing && tasks?.find((t) => t.id === editing.id)
    const conflict = editing && current?.revision !== editing.revision
    function begin(task) {
      ask(null)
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
      if (busy) return
      seq.current++
      lock(true)
      fail('')
      try {
        await call(method, args)
        if (method === 'create' || method === 'edit') {
          reset()
          select(0)
          calendar('')
        }
        if (method === 'delete') {
          ask(null)
        }
      } catch {
        fail('未能保存。请检查标题、时间和本地存储，或刷新清单后重试。')
      } finally {
        lock(false)
      }
    }
    const total = tasks?.length || 0,
      done = tasks?.filter((t) => t.completedAt).length || 0
    const rows = (tasks || [])
      .filter((t) => (!filter || !!t.completedAt === (filter === 2)) && (!day || t.due.startsWith(day)))
      .sort(
        (a, b) =>
          Number(!!a.completedAt) - Number(!!b.completedAt) || (a.due || 'z').localeCompare(b.due || 'z'),
      )
    return (
      <section className="td-app" aria-label="任务清单">
        <header>
          <div>
            <h2>待办事项</h2>
            <span>
              待完成 {total - done} · 已完成 {done}
            </span>
          </div>
          <div className="td-progress" aria-label={'已完成 ' + done + ' 项，共 ' + total + ' 项'}>
            <i style={{ width: (total ? (done / total) * 100 : 0) + '%' }} />
          </div>
        </header>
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
            disabled={busy || !!conflict || !title.trim()}
          >
            {editing ? '保存' : '添加'}
          </Button>
        </form>
        {conflict && (
          <div className="td-conflict" role="status">
            <span>
              {current ? '这条待办已在别处修改。' : '这条待办已在别处删除。'}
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
                  ask(null)
                }}
              >
                {m}
              </button>
            ))}
          </div>
          <label>
            按日期
            <input
              type="date"
              aria-label="按截止日期筛选"
              value={day}
              onChange={(e) => {
                calendar(e.target.value)
                ask(null)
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
            <strong>{!tasks ? '正在载入…' : !total ? '还没有待办事项' : '没有符合条件的任务'}</strong>
            {total ? (
              <button
                onClick={() => {
                  calendar('')
                  select(0)
                }}
              >
                显示全部
              </button>
            ) : (
              <span>在上方添加任务，或在对话中请助手帮你创建。</span>
            )}
          </div>
        ) : (
          <ul>
            {rows.map((t) => {
              const overdue = t.due && !t.completedAt && new Date(t.due) <= new Date()
              return (
                <li key={t.id} className={t.completedAt ? 'td-done' : ''}>
                  <button
                    className="td-mark"
                    role="checkbox"
                    aria-checked={!!t.completedAt}
                    aria-label={t.title}
                    title={t.completedAt ? '恢复为待完成' : '标记为已完成'}
                    disabled={busy || editing?.id === t.id}
                    onClick={() => {
                      ask(null)
                      if (t.completedAt) change('reopen', { id: t.id, revision: t.revision })
                      else change('complete', { id: t.id })
                    }}
                  >
                    {!!t.completedAt && <Glyph kind="check" />}
                  </button>
                  <div className="td-body">
                    <strong>{t.title}</strong>
                    {t.due && (
                      <time dateTime={t.due} className={overdue ? 'td-late' : ''}>
                        {overdue ? '已到期 · ' : ''}
                        {t.due.slice(0, 4) === String(new Date().getFullYear())
                          ? dateLabel(t.due)
                          : t.due.replace('T', ' ')}
                      </time>
                    )}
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
                      <button
                        aria-label={'编辑 ' + t.title}
                        title="编辑"
                        disabled={busy || !!editing || !!title || !!due}
                        onClick={() => begin(t)}
                      >
                        <Glyph kind="edit" />
                      </button>
                      <button
                        aria-label={'删除 ' + t.title}
                        title="删除"
                        disabled={busy || editing?.id === t.id}
                        onClick={() => ask({ id: t.id, revision: t.revision })}
                      >
                        <Glyph kind="delete" />
                      </button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <details>
          <summary>在 DSH 对话中使用</summary>
          <p>
            可以直接说「添加一条待办，整理读书笔记」「把整理读书笔记改到明天上午十点」
            或「把整理读书笔记标为完成」。
          </p>
          <p>
            误勾完成时，可以说「把整理读书笔记恢复为待完成」。助手会用 hub_todo_reopen
            取消勾选，保留原截止时间。已到期的任务会重新提醒。
          </p>
          <p>
            改名和调整期限用 hub_todo_edit。明确说「删除待办『整理读书笔记』」会调用
            hub_todo_delete 永久删除该项。重名时请说明截止时间等区别。
          </p>
          <p>
            创建、查询和完成任务分别使用 hub_todo_create、hub_todo_list 和 hub_todo_complete。
          </p>
          <p>
            输入 /hub-todo-daily-plan 规划今天，或输入 /hub-todo-weekly
            整理周报。会话调用时，任务内容会提供给当前模型。
          </p>
        </details>
      </section>
    )
  }
}
