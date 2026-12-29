export default function create(React, { Button }) {
  return function Panel() {
    const [value, set] = React.useState('')
    const [backup, save] = React.useState('')
    const stats = React.useMemo(() => {
      let chars = 0,
        solid = 0,
        lines = value ? 1 : 0
      for (const c of value) {
        chars++
        if (!/\s/u.test(c)) solid++
        if (c === '\n') lines++
      }
      return [
        ['字符', chars],
        ['非空字符', solid],
        ['行数', lines],
        ['UTF-8 字节', new TextEncoder().encode(value).length],
      ]
    }, [value])
    return (
      <section className="hub-stats">
        <header>
          <strong>输入文本</strong>
          {backup ? (
            <Button
              size="sm"
              onClick={() => {
                set(backup)
                save('')
              }}
            >
              撤销清空
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!value}
              onClick={() => {
                save(value)
                set('')
              }}
            >
              清空
            </Button>
          )}
        </header>
        <div className="hub-stats-content">
          <textarea
            rows={12}
            aria-label="统计文本"
            value={value}
            onChange={(e) => {
              set(e.target.value)
              save('')
            }}
            placeholder="在此粘贴或输入文本…"
          />
          <dl aria-label="实时统计" aria-live="polite">
            {stats.map(([label, n]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{n.toLocaleString('zh-CN')}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    )
  }
}
