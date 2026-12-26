export default function create(React, { Button }) {
  return function Counter() {
    const [count, setCount] = React.useState(0)
    return (
      <section>
        <p role="status">当前计数 {count}</p>
        <Button onClick={() => setCount((value) => value + 1)}>加一</Button>
      </section>
    )
  }
}
