export function activate(store) {
  const saved = store.read()
  let count = saved === null ? 0 : saved.count
  if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid counter')
  return (method) => {
    if (method === 'read') return { count }
    if (method !== 'run' || !Number.isSafeInteger(count + 1)) throw Error('Invalid operation')
    store.write({ count: count + 1 })
    return { count: ++count }
  }
}
