export default function create(React, { Button, SegmentedControl }) {
  return function Timer({ call }) {
    const [state, set] = React.useState()
    const [error, fail] = React.useState('')
    const [busy, work] = React.useState(false)
    const id = React.useId()
    const latest = React.useRef(0)
    async function send(method, args) {
      const n = ++latest.current
      if (method !== 'status') work(true)
      try {
        const data = await call(method, args)
        if (latest.current === n) {
          set(data)
          fail('')
        }
      } catch (e) {
        if (latest.current === n) fail(e.message)
      } finally {
        if (latest.current === n) work(false)
      }
    }
    React.useEffect(() => {
      if (busy || error) return
      let timer
      const poll = async () => {
        await send('status')
        if (!closed) timer = setTimeout(poll, 800)
      }
      let closed = false
      poll()
      return () => {
        closed = true
        clearTimeout(timer)
      }
    }, [busy, error])
    if (error)
      return (
        <div role="alert">
          {error} <Button onClick={() => fail('')}>重试</Button>
        </div>
      )
    if (!state) return <p>读取计时状态…</p>
    const { seconds, running, length } = state
    const initial = length * 60 === seconds && !running
    const label = running ? '专注中' : initial ? '准备开始' : seconds ? '已暂停' : '本轮已完成'
    const pad = (value) => String(value).padStart(2, '0')
    return (
      <section className="hub-clock">
        {initial && (
          <SegmentedControl
            label="专注时长"
            id={id}
            value={String(length)}
            options={[5, 15, 25].map((n) => ({ value: String(n), label: n + ' 分钟' }))}
            onChange={(v) => send('select', Number(v))}
          />
        )}
        <div role="timer" className="hub-dial" style={{ '--progress': (100 * seconds) / length / 60 + '%' }}>
          <strong>
            {pad(Math.floor(seconds / 60))}:{pad(seconds % 60)}
          </strong>
          <span>{label}</span>
        </div>
        <div className="ph-row">
          <Button variant="primary" disabled={busy} onClick={() => send(running ? 'pause' : 'start')}>
            {running ? '暂停' : initial ? '开始专注' : seconds ? '继续专注' : '再来一轮'}
          </Button>
          <Button disabled={busy || initial} variant="outline" onClick={() => send('reset')}>
            重置
          </Button>
        </div>
        <p>返回市场后继续计时。重启 DSH 或停用此模块会重置计时。</p>
      </section>
    )
  }
}
