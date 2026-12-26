export default function create(React, { Button }) {
  return function Counter({ call, visible, subscribe }) {
    const [count, setCount] = React.useState(null)
    const [busy, setBusy] = React.useState(false)
    const [error, setError] = React.useState('')
    const [readError, setReadError] = React.useState('')
    const latest = React.useRef(0)
    async function refresh() {
      const id = ++latest.current
      try {
        const data = await call('read')
        if (id !== latest.current) return
        setCount(data.count)
        setReadError('')
      } catch {
        if (id === latest.current) setReadError('读取失败，请检查后台服务。')
      }
    }
    React.useEffect(() => {
      if (!visible || busy) return
      // Read after subscribing, including on return to the page or after a write.
      let current = true
      const unsubscribe = subscribe?.(() => {
        if (current) refresh()
      })
      refresh()
      return () => {
        current = false
        latest.current++
        unsubscribe?.()
      }
    }, [visible, busy, call, subscribe])
    async function increment() {
      if (busy) return
      latest.current++
      setBusy(true)
      setError('')
      try {
        await call('run')
      } catch {
        setError('保存失败，请检查后台服务。')
      } finally {
        setBusy(false)
      }
    }
    return (
      <section>
        <p role="status">当前计数 {count ?? '—'}</p>
        <Button disabled={busy || count === null} onClick={increment}>
          加一
        </Button>
        {(!subscribe || readError) && (
          <Button disabled={busy} onClick={refresh}>
            刷新计数
          </Button>
        )}
        {(error || readError) && <p role="alert">{error || readError}</p>}
      </section>
    )
  }
}
