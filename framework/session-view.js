const empty = Object.freeze({ sessionId: '', workspaceId: '', sessionTitle: '', workspaceTitle: '' })
const text = (value) => typeof value === 'string' ? value : ''

// The Plugins panel covers the conversation, but mainView still belongs to this window.
// Multiple workspaces may have the same directory. Only use explicit membership.
export function projectSession(sessions, workspaces) {
  if (sessions?.phase !== 'ready' || !sessions.byId) return empty
  const selected = Object.values(sessions.byId).filter((row) => row?.retainedBy?.mainView > 0)
  if (selected.length !== 1 || !text(selected[0].id)) return empty
  const [session] = selected
  const current = { ...empty, sessionId: session.id, sessionTitle: text(session.title) || text(session.displayTitle) }
  if (workspaces?.phase !== 'ready' || workspaces.state === 'error' || !Array.isArray(workspaces.items)) {
    return current
  }
  // Side sessions and subagents keep their identity, even if only their parent is listed.
  const seen = new Set()
  let row = session
  while (row && !seen.has(row.id)) {
    seen.add(row.id)
    const owners = workspaces.items.filter((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(row.id))
    if (owners.length > 1) break
    if (owners.length && text(owners[0].workspaceId)) {
      return { ...current, workspaceId: owners[0].workspaceId, workspaceTitle: text(owners[0].title) }
    }
    if (row.origin !== 'side' && row.origin !== 'subagent') break
    row = sessions.byId[row.parentId]
  }
  return current
}

// One projection per client, with no controller subscriptions while no module uses it.
export function createSessionView() {
  const sources = new Map()
  const listeners = new Set()
  let current = empty
  function getSnapshot() {
    const next = projectSession(sources.get('sessions')?.getSnapshot(), sources.get('workspaces')?.getSnapshot())
    if (Object.keys(empty).some((key) => current[key] !== next[key])) current = Object.freeze(next)
    return current
  }
  function notify() {
    for (const listener of listeners) listener()
  }
  let stops = []
  function connect() {
    for (const stop of stops) stop()
    stops = listeners.size ? [...sources.values()].map((source) => source.subscribe(notify)) : []
  }
  return {
    getSnapshot,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) connect()
      return () => {
        listeners.delete(listener)
        if (!listeners.size) connect()
      }
    },
    bind(key, source) {
      if (typeof source?.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return
      sources.set(key, source)
      connect()
      notify()
      return () => {
        if (sources.get(key) !== source) return
        sources.delete(key)
        connect()
        notify()
      }
    },
  }
}

export function bindSessionCall(request, view, sessionId, workspaceId) {
  return async (method, args) => {
    const current = view.getSnapshot()
    if (current.sessionId !== sessionId || current.workspaceId !== workspaceId) {
      throw Error('当前对话或工作区已切换，请重新核对。')
    }
    return request('call', method, args, { sessionId, workspaceId })
  }
}

// Keep unsent input only for this tab occurrence, session and installed module revision.
// DSH unmounts a hidden body. Closing the tab aborts its signal and drops the draft.
export function createTabDrafts() {
  const tabs = new WeakMap()
  return (signal, sessionId, revision) => {
    if (signal.aborted) return new Map()
    let entry = tabs.get(signal)
    if (!entry) {
      entry = {}
      tabs.set(signal, entry)
      signal.addEventListener('abort', () => {
        entry.drafts.clear()
        tabs.delete(signal)
      }, { once: true })
    }
    if (entry.sessionId !== sessionId || entry.revision !== revision) {
      entry.drafts?.clear()
      Object.assign(entry, { sessionId, revision, drafts: new Map() })
    }
    return entry.drafts
  }
}
