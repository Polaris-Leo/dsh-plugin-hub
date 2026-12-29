export default function create(React, { Button, SegmentedControl }) {
  return function Panel() {
    const [value, set] = React.useState('')
    const [previous, save] = React.useState('')
    const [error, fail] = React.useState('')
    const [width, change] = React.useState('2')
    const [compare, setCompare] = React.useState(false)
    const uid = React.useId()
    function replace(text) {
      set(text)
      fail('')
      save('')
      setCompare(false)
    }
    function format(indent) {
      try {
        const next = JSON.stringify(JSON.parse(value), null, indent)
        if (next !== value) {
          save(value)
          set(next)
        }
        fail('')
      } catch (e) {
        const pos = e.message.match(/line (\d+) column (\d+)/)
        fail(
          (pos ? '第 ' + pos[1] + ' 行，第 ' + pos[2] + ' 列。' : '') +
            'JSON 格式有误，请检查引号、逗号和括号。',
        )
      }
    }
    return (
      <section className="hub-json">
        <header>
          <strong>缩进方式</strong>
          <SegmentedControl
            id={uid}
            label="缩进"
            options={[
              { value: '2', label: '2 空格' },
              { value: '4', label: '4 空格' },
            ]}
            value={width}
            onChange={change}
          />
        </header>
        <div className="hub-json-actions" role="group" aria-label="JSON 操作">
          <Button size="sm" variant="primary" disabled={!value.trim()} onClick={() => format(Number(width))}>
            格式化
          </Button>
          <Button size="sm" variant="outline" disabled={!value.trim()} onClick={() => format(0)}>
            压缩
          </Button>
          {previous && (
            <Button size="sm" onClick={() => replace(previous)}>
              撤销
            </Button>
          )}
          {previous && (
            <Button
              size="sm"
              variant={compare ? 'primary' : 'ghost'}
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              对照原文
            </Button>
          )}
        </div>
        <div
          className="hub-json-editors"
          role="tabpanel"
          id={uid + '-' + width + '-panel'}
          aria-labelledby={uid + '-' + width}
        >
          {previous && compare && (
            <label>
              上一步原文
              <textarea readOnly rows={12} spellCheck={false} value={previous} />
            </label>
          )}
          <label>
            {previous && compare && '当前结果'}
            <textarea
              rows={12}
              spellCheck={false}
              aria-label="JSON 文本"
              aria-invalid={!!error}
              aria-describedby={error ? uid + '-error' : undefined}
              value={value}
              onChange={(e) => replace(e.target.value)}
              placeholder="在此粘贴 JSON…"
            />
          </label>
        </div>
        {error && (
          <p role="alert" id={uid + '-error'}>
            {error}
          </p>
        )}
        <p>使用 JavaScript 数值精度，重复键只保留最后一个值。</p>
      </section>
    )
  }
}
