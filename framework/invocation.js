import { check } from './check.js'

function identifier(value) {
  if (value === undefined) return ''
  check(typeof value === 'string' && value.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(value), '会话或工作区标识无效。')
  return value
}

// Several workspaces can share a directory. Only the registry knows the owning workspace.
function workspaceOf(ctx, sessionId, agent) {
  if (!sessionId) return ''
  const get = (name) => agent?.ctx?.get?.(name) ?? ctx?.get?.(name)
  const registry = get('workspaceRegistry')
  if (!registry) return ''
  // 0.3 exposes list(), 0.4 also exposes resolveBySession().
  const workspaces = registry.resolveBySession ? undefined : registry.list()
  const seen = new Set()
  for (let id = sessionId; id && !seen.has(id); ) {
    seen.add(id)
    const matches = workspaces?.filter((workspace) => workspace.sessionIds.includes(id))
    if (matches?.length > 1) return ''
    const owner = matches ? matches[0] : registry.resolveBySession(id)
    if (owner) return identifier(owner.id ?? owner.workspaceId)

    // Child sessions can lack a registry entry. Ordinary forks must not inherit ownership.
    const current = id === sessionId && agent ? agent.session.header : get('sessions')?.get(id)?.header
    if (current?.origin !== 'subagent' && current?.origin !== 'side') break
    id = identifier(current.parentSession)
  }
  return ''
}

export function toolInvocation(ctx, agent) {
  const session = agent?.session
  const sessionId = identifier(session?.id ?? session?.header?.id)
  return { source: 'tool', sessionId, workspaceId: workspaceOf(ctx, sessionId, agent) }
}

export function uiInvocation(ctx, value = {}) {
  check(value && typeof value === 'object' && !Array.isArray(value), '会话上下文无效。')
  const sessionId = identifier(value.sessionId)
  const workspaceId = identifier(value.workspaceId)
  const owner = workspaceOf(ctx, sessionId)
  check(!owner || !workspaceId || workspaceId === owner, '会话所属工作区已变化，请重新选择。')
  return { source: 'ui', sessionId, workspaceId: owner || workspaceId }
}
