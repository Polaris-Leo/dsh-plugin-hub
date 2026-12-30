export function controls(
  React,
  { Button, Checkbox, Input, Menu, IconSearchOutlineRegular, IconChevronDownOutlineRegular },
) {
  function TaskCheckbox({ label, ...props }) {
    // DSH 0.4 renders label inside a native <label>. macOS can cache its
    // implicit name across edits. Update the input without replacing focus.
    const syncName = React.useCallback((span) => {
      const input = span?.closest('label')?.control
      if (input?.type === 'checkbox') input.setAttribute('aria-label', label)
    }, [label])
    return <Checkbox {...props} label={<span ref={syncName}>{label}</span>} />
  }

  const dates = [
    ['all', '全部日期'],
    ['today', '今日到期'],
    ['late', '已逾期'],
    ['none', '无截止时间'],
    ['date', '指定日期'],
  ].map(([id, label]) => ({ id, label }))
  function Placement({ rows, queue, disabled, move }) {
    const [value, set] = React.useState('')
    const max = queue.length - rows.length + 1
    const ids = new Set(rows.map((t) => t.id))
    const first = queue.findIndex((t) => ids.has(t.id))
    const already = (i) => queue.slice(i - 1, i - 1 + rows.length).every((t) => ids.has(t.id))
    const valid = Number.isInteger(+value) && +value >= 1 && +value <= max && !already(+value)
    return (
      <div className="td-placement" role="group" aria-label="调整待完成顺序">
        <Button size="sm" variant="ghost" disabled={disabled || already(1)} onClick={() => move(1)}>
          移至队首
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled || already(max)} onClick={() => move(max)}>
          移至队尾
        </Button>
        <label>
          第
          <Input
            className="td-number-field"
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
        <Button
          size="sm"
          variant="primary"
          className="td-go"
          disabled={!valid || disabled}
          onClick={() => move(+value)}
        >
          移动
        </Button>
        <small>
          {rows.length > 1 ? '按原顺序排列 · 起始位置 ' : '可选位置 '}1–{max}
        </small>
      </div>
    )
  }
  function Filters({ counts, filter, quick, query, day, busy, update }) {
    const [open, toggle] = React.useState(false)
    const [showDates, setShowDates] = React.useState(false)
    const selected = dates.find((item) => item.id === quick) || dates[0]
    return (
      <>
        <div role="group" className="td-chips" aria-label="按状态筛选">
          {counts.map(([key, label, n]) => (
            <Button
              size="sm"
              variant={filter === key ? 'primary' : 'ghost'}
              key={key}
              aria-pressed={filter === key}
              disabled={busy}
              onClick={() => update({ filter: key })}
            >
              {label}
              <span>{n}</span>
            </Button>
          ))}
        </div>
        <Menu
          open={showDates}
          portal
          autoFocus
          selectedId={selected.id}
          items={dates}
          onClose={() => setShowDates(false)}
          onSelect={(id) => {
            setShowDates(false)
            update({ quick: id === 'all' ? '' : id, day: '' })
          }}
          anchor={
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label="截止日期快筛"
              aria-haspopup="menu"
              aria-expanded={showDates}
              onClick={() => setShowDates(!showDates)}
            >
              {selected.label} <IconChevronDownOutlineRegular size={14} />
            </Button>
          }
        />
        {quick === 'date' && (
          <Input
            className="td-date-field"
            aria-label="按截止日期筛选"
            type="date"
            value={day}
            disabled={busy}
            onChange={(e) => update({ day: e.target.value })}
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          aria-label="搜索任务"
          title="搜索任务"
          aria-expanded={open || !!query}
          disabled={busy}
          onClick={() => {
            toggle(!open && !query)
            if (query) update({ query: '' })
          }}
        >
          <IconSearchOutlineRegular size={16} />
        </Button>
        {(open || !!query) && (
          <Input
            className="td-search-field"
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
  return { Placement, Filters, TaskCheckbox }
}
