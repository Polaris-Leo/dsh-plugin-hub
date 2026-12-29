export default function create(React, { Button }) {
  return function Summary({ call, visible, subscribe }) {
    const [text, setText] = React.useState('正在读取…')
    const latest = React.useRef(0)
    async function refresh() {
      const seq = ++latest.current
      try {
        const data = await call('read')
        if (seq === latest.current) setText(data.available
          ? '共享计数 ' + data.count
          : '共享来源不可用，请检查 SOURCE_ID 是否已安装且版本匹配。')
      } catch {
        if (seq === latest.current) setText('读取失败，请检查来源数据后重试。')
      }
    }
    React.useEffect(() => {
      if (!visible) return
      const off = subscribe(refresh)
      refresh()
      return () => {
        latest.current++
        off()
      }
    }, [visible, call, subscribe])
    return <section>
      <p role="status">{text}</p>
      <Button onClick={refresh}>刷新计数</Button>
    </section>
  }
}
