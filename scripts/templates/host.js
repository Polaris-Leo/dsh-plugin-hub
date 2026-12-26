// One instance per enabled module. Keep activate free of writes.
export function activate(store) {
  let count = store.read() ?? 0
  if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid counter')
  return (method) => {
    if (method === 'read') return { count }
    // The default panel for a service without UI invokes run.
    if (method !== 'run') throw Error('Unknown method')
    const next = count + 1
    store.write(next)
    count = next
    return { count }
  }
}
