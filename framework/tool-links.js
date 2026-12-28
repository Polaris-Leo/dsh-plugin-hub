import { randomUUID } from 'node:crypto'
import pkg from '../package.json' with { type: 'json' }

// Links belong to the framework build, never to downloaded manifests or model arguments.
const links = pkg.hub?.toolLinks ?? []
const loaderName = 'defer_execute_tool'

function supportsLoader(tools, agent) {
  const loader = tools.get(loaderName, agent)
  const args = loader?.parameters
  const states = loader?.output?.schema?.properties?.status?.enum
  return loader?.name === loaderName &&
    loader.description === 'Load one missing tool by exact name. On success invoke it next.' &&
    args?.properties?.toolName?.type === 'string' && args.required?.join() === 'toolName' &&
    states?.join() === 'loaded,already_loaded,not_found' && !tools.get(loaderName)
}

// A skill's instructions and tool results are not user requests. Keep only the
// matching link, never the message, and consume it once on a successful read.
export class ToolLinks {
  pending = new WeakMap()

  constructor(ctx, groups) {
    this.tools = ctx.tools
    if (!links.length || !ctx.on) return
    this.stop = ctx.on('agent/inbox/claimed', ({ agent, message }) => {
      if (!agent || message?.source?.kind !== 'user') return
      this.pending.delete(agent)
      if (!Array.isArray(message.content)) return
      const text = message.content.filter(b => b?.type === 'text' && typeof b.text === 'string')
        .map(b => b.text).join(' ').trim().toLowerCase()
      if (/(?:不要|禁止|不得|别|无需|不允许|不能|不准).{0,10}(?:加载|调用|排序)|只读|\b(?:do not|don't|never|no) (?:use|load|call)\b/i.test(text)) return
      const command = text.startsWith('/') && text.split(/\s/, 1)[0]
      const match = links.find(link => (!command || command === '/' + link.skill) &&
        link.intents.some(word => text.includes(word)))
      if (!match) return
      for (const group of groups.values()) {
        if (group.tools.some(tool => tool.name === match.after) &&
            group.tools.some(tool => tool.name === match.target)) {
          this.pending.set(agent, { link: match, registration: group.registration })
          break
        }
      }
    })
  }

  async afterRead(group, spec, agent, signal, result) {
    const pending = this.pending.get(agent)
    if (!pending || pending.registration !== group.registration) return
    const { link } = pending
    if (link.after !== spec.name || !result?.[link.resultKey]) return
    this.pending.delete(agent)
    if (signal.aborted) return
    let dispose
    try {
      if (this.tools.get(link.target, agent) || !supportsLoader(this.tools, agent)) return
      // Dispatch only the loader through the scoped DSH pipeline, including
      // guards and cancellation. Never execute the linked tool on the user's behalf.
      const lifetime = AbortSignal.any([signal, AbortSignal.timeout(1500)])
      const cancelled = new Promise(resolve => {
        lifetime.addEventListener('abort', resolve, { once: true })
        dispose = () => lifetime.removeEventListener('abort', resolve)
      })
      const load = this.tools.execute({
        agent,
        signal: lifetime,
        calls: [{
          type: 'tool-call', id: randomUUID(), name: loaderName,
          arguments: JSON.stringify({ toolName: link.target }),
        }],
      })
      await Promise.race([load, cancelled])
    } catch {
      // Discovery is optional. Never retry or change the original read result.
    } finally {
      dispose?.()
    }
  }

  dispose() {
    this.stop?.()
    this.pending = new WeakMap()
  }
}
