// A new Worker handles each standalone tool invocation.
export function activate() {
  return (method, { text }) => {
    if (method !== 'run' || typeof text !== 'string') throw Error('Expected text')
    return { count: Array.from(text).length }
  }
}
