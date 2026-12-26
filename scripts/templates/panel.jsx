export default function create(React, { Button }) {
  return function Counter({ call, visible }) {
    const [count, setCount] = React.useState(null)
    const [busy, setBusy] = React.useState(false)
    const [error, setError] = React.useState('')
    React.useEffect(() => {
      if (!visible) return
      let current = true
      setCount(null)
      setError('')
      call('read').then(
        (data) => {
          if (current) setCount(data.count)
        },
        () => {
          if (current) setError('读取失败，请检查后台服务。')
        },
      )
      return () => {
        current = false
      }
    }, [visible, call])
    async function increment() {
      setBusy(true)
      setError('')
      try {
        setCount((await call('run')).count)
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
        {error && <p role="alert">{error}</p>}
      </section>
    )
  }
}
