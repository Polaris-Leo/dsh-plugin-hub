// Membership comes from the window or executing agent. Never accept IDs from tool arguments.
export function destination(scope, context) {
  const { sessionId, workspaceId } = context
  if (scope === 'session' && sessionId) return { sessionId, workspaceId: workspaceId || '' }
  if (scope === 'workspace' && workspaceId) return { workspaceId }
  if (scope === 'all') return null
  throw Error('Scope unavailable')
}

export function within(task, scope, context) {
  if (scope === 'session') return !!context.sessionId && task.owner?.sessionId === context.sessionId
  if (scope === 'workspace') return !!context.workspaceId && task.owner?.workspaceId === context.workspaceId
  return scope === 'all'
}

export function location(task, context) {
  if (!task.owner) return 'all'
  if (within(task, 'session', context)) return 'session'
  if (!within(task, 'workspace', context)) return 'other'
  return task.owner.sessionId ? 'sibling' : 'workspace'
}

export function inspect(tasks, scope, context, snapshot, today) {
  const rows = tasks.filter((t) => within(t, scope, context))
  const result = { today, tasks: rows.map(snapshot) }
  if (context.source === 'ui') {
    result.counts = {
      session: tasks.filter((t) => within(t, 'session', context)).length,
      workspace: tasks.filter((t) => within(t, 'workspace', context)).length,
      all: tasks.length,
    }
    result.locations = Object.fromEntries(rows.map((t) => [t.id, location(t, context)]))
  }
  return result
}
