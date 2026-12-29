// Read on demand. The host grants only the fields declared by both modules.
export function activate(store) {
  return async (method) => {
    if (method !== 'read' && method !== 'run') throw Error('Unknown method')
    const snapshot = await store.readShared('SOURCE_ID', 'counter-v1')
    if (!snapshot.available) return { available: false }
    const count = snapshot.rows.length ? snapshot.rows[0].count : 0
    if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid counter')
    return { available: true, count }
  }
}
