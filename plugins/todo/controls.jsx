export function controls(React) {
  function Placement({ rows, queue, disabled, move }) {
    const [value, set] = React.useState('')
    const max = queue.length - rows.length + 1
    const ids = new Set(rows.map((t) => t.id))
    const first = queue.findIndex((t) => ids.has(t.id))
    const already = (i) => queue.slice(i - 1, i - 1 + rows.length).every((t) => ids.has(t.id))
    const valid = Number.isInteger(+value) && +value >= 1 && +value <= max && !already(+value)
    return (
      <div className="td-placement" role="group" aria-label="调整待完成顺序">
        <button disabled={disabled || already(1)} onClick={() => move(1)}>
          移至队首
        </button>
        <button disabled={disabled || already(max)} onClick={() => move(max)}>
          移至队尾
        </button>
        <label>
          第
          <input
            type="number"
            min={1}
            max={max}
            placeholder={String(first + 1)}
            value={value}
            disabled={disabled}
            aria-label="目标起始位置"
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && valid && !disabled) move(+value)
            }}
          />
          位
        </label>
        <button className="td-go" disabled={!valid || disabled} onClick={() => move(+value)}>
          移动
        </button>
        <small>
          {rows.length > 1 ? '按原顺序排列 · 起始位置 ' : '可选位置 '}1–{max}
        </small>
      </div>
    )
  }
  function Filters({ counts, filter, quick, query, day, busy, update }) {
    const [open, toggle] = React.useState(false)
    return (
      <>
        <div role="group" className="td-chips" aria-label="按状态筛选">
          {counts.map(([key, label, n]) => (
            <button
              key={key}
              aria-pressed={filter === key}
              disabled={busy}
              onClick={() => update({ filter: key })}
            >
              {label}
              <span>{n}</span>
            </button>
          ))}
        </div>
        <select
          aria-label="截止日期快筛"
          disabled={busy}
          value={quick}
          onChange={(e) => update({ quick: e.target.value, day: '' })}
        >
          <option value="">全部日期</option>
          <option value="today">今日到期</option>
          <option value="late">已逾期</option>
          <option value="none">无截止时间</option>
          <option value="date">指定日期</option>
        </select>
        {quick === 'date' && (
          <input
            aria-label="按截止日期筛选"
            type="date"
            value={day}
            disabled={busy}
            onChange={(e) => update({ day: e.target.value })}
          />
        )}
        <button
          aria-label="搜索任务"
          title="搜索任务"
          aria-expanded={open || !!query}
          disabled={busy}
          onClick={() => {
            toggle(!open && !query)
            if (query) update({ query: '' })
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
        </button>
        {(open || !!query) && (
          <input
            type="search"
            autoFocus
            aria-label="搜索当前范围"
            placeholder="搜索任务或交付说明"
            value={query}
            disabled={busy}
            onChange={(e) => update({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                toggle(false)
                update({ query: '' })
              }
            }}
          />
        )}
      </>
    )
  }
  return { Placement, Filters }
}
