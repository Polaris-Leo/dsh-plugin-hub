import '../scripts/isolated-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { activate } from '../plugins/todo/host.js'
import { capabilities } from '../framework/capabilities.js'

const A = { source: 'tool', sessionId: 'alpha', workspaceId: 'work' }
const B = { ...A, sessionId: 'beta' }
const C = { ...A, sessionId: 'gamma', workspaceId: 'other' }
const owner = { ...A, source: 'ui' }
const legacy = { id: 'old', title: '历史', due: '', createdAt: '2026-01-01T00:00', completedAt: null }
const ref = ({ id, revision }) => ({ id, revision })
function setup() {
  let saved = [legacy], writes = 0
  const store = { read: () => structuredClone(saved), write(next) { saved = structuredClone(next); writes++ }, remind() {} }
  let service = activate(store)
  const call = (ctx, method, args = {}) => service(method, args, ctx)
  const list = (ctx, scope) => call(ctx, 'list', scope ? { scope } : {}).tasks
  const add = (ctx, title, scope) => call(ctx, 'create', { title, due: '', ...(scope ? { scope } : {}) })
  return { call, list, add, writes: () => writes, restart: () => { service = activate(store) } }
}

test('对话默认隔离，同工作区汇总，全部保留历史及未归属任务，重启不丢绑定', () => {
  const { list, add, restart, writes, call } = setup()
  assert.equal(writes(), 0)
  assert.deepEqual(list(A), [])
  const a = add(A, '甲')
  const b = add(B, '乙')
  add(C, '丙')
  add(A, '共享', 'workspace')
  add(A, '全局', 'all')
  restart()
  assert.deepEqual(list(A), [a])
  assert.deepEqual(list(B), [b])
  assert.deepEqual(list(A, 'workspace').map(t => t.title), ['甲','乙','共享'])
  assert.deepEqual(list(C, 'workspace').map(t => t.title), ['丙'])
  assert.deepEqual(list(C, 'all').map(t => t.title), ['历史','甲','乙','丙','共享','全局'])
  const view = call(owner, 'list', { scope: 'session' })
  assert.deepEqual(view.counts, { session: 1, workspace: 3, all: 6 })
  assert.deepEqual(view.tasks, [a])
  assert.ok(!Object.hasOwn(call(A, 'list'), 'counts'))
  assert.equal(writes(), 5)
})

test('无上下文不扩大工具查询，不能伪造当前会话，越界单条或批量写入无副作用', () => {
  const { add, call, list, writes } = setup()
  const a = add(A, '同名'), b = add(B, '同名'), c = add(C, '同名')
  const before = list(A, 'all')
  assert.throws(() => list({ source:'tool' }))
  assert.throws(() => list({ source:'tool',sessionId:'a' }, 'workspace'))
  assert.throws(() => list(A, 'other'))
  assert.throws(() => call(B, 'complete', {id:a.id, sessionId:A.sessionId}))
  for (const method of ['complete','delete','edit','reopen','move']) {
    assert.throws(() => call(C, method, { ...ref(a), scope: 'workspace', target:'session',title:'改',due:'' }))
  }
  const batch = (items, scope) => call(A, 'batch-delete', { scope, items_json: JSON.stringify(items.map(ref)) })
  assert.throws(() => batch([a,b], 'session'))
  assert.throws(() => batch([a,c], 'workspace'))
  assert.equal(writes(), 3)
  assert.deepEqual(list(A, 'all'), before)
  assert.equal(batch([a,b], 'workspace').count,2)
  assert.deepEqual(list(A, 'workspace'), [])
})

test('历史任务可明确移动，解绑可逆，旧修订不能跨范围生效', () => {
  const { call, list } = setup()
  const old = list(A,'all')[0]
  const moved = call(A,'move',{...ref(old),scope:'all',target:'session'})
  assert.equal(moved.id,old.id)
  assert.notEqual(moved.revision,old.revision)
  assert.deepEqual(list(B,'workspace'),[moved])
  assert.throws(() => call(B,'move',{...ref(moved),target:'session'}))
  const shared = call(B,'move',{...ref(moved),scope:'workspace',target:'workspace'})
  assert.deepEqual(list(A),[])
  assert.deepEqual(list(A,'workspace'),[shared])
  const back = call(B,'move',{...ref(shared),scope:'workspace',target:'all'})
  assert.deepEqual(list(B,'workspace'),[])
  assert.notEqual(back.revision,old.revision)
  assert.throws(() => call(B,'delete',{...ref(old),scope:'all'}))
})

test('范围队列只取一项，不能跨会话抢占、代交付或替用户验收', () => {
  const { call, list } = setup()
  const items_json = JSON.stringify(['一','二'].map(title=>({title,due:''})))
  const { results } = call(A, 'batch-create', {items_json})
  assert.deepEqual(list(A),results)
  const first = call(A, 'next')
  assert.equal(first.title,'一')
  assert.equal(first.work,'active')
  assert.deepEqual(call(A,'next'),first)
  assert.throws(() => call(B,'next',{scope:'workspace'}))
  assert.throws(() => call(B,'submit',{...ref(first),scope:'workspace',result:'抢占'}))
  const review = call(A,'submit',{...ref(first),result:'已验证'})
  assert.equal(review.work,'review')
  assert.equal(review.completedAt,null)
  assert.throws(() => call(A,'accept',ref(review)))
  assert.throws(() => call(A,'complete',{id:review.id}))
  assert.throws(() => call(A,'batch-complete',{items_json:JSON.stringify([ref(results[1]),ref(review)])}))
  const second = call(A,'next')
  assert.equal(second.title,'二')
  const accepted = call(owner,'accept',ref(review))
  assert.ok(accepted.completedAt)
  assert.equal(accepted.result,'已验证')
  const reopened = call(A,'reopen',ref(accepted))
  assert.ok(!reopened.work && !reopened.completedAt)
  const reset = call(owner,'reset',ref(second))
  assert.ok(!reset.work)
  assert.throws(() => call(A,'submit',{...ref(second),result:'过期'}))
})

test('只允许显式声明上下文、有效可选参数，旧模块能力不改变', () => {
  const tool = { id:'list', description:'查询', parameters:{scope:'string'}, optional:['scope'], method:'list' }
  const spec = {ui:true,service:true,tools:[tool],skills:[],context:true}
  assert.deepEqual(capabilities('item',spec),spec)
  assert.throws(()=>capabilities('item',{...spec,context:'yes'}))
  assert.throws(()=>capabilities('item',{...spec,service:false,tools:[]}))
  for(const optional of [['scope','scope'],['missing'],{},null])
    assert.throws(()=>capabilities('item',{...spec,tools:[{...tool,optional}]}))
})

test('调整顺序只交换本范围内相邻的待领任务，不影响隐藏项，过期或跨范围请求被拒绝', () => {
  const { add, list, call, writes } = setup()
  const one = add(A, '甲')
  const hidden = add(C, '另一个工作区')
  const two = add(A, '乙')
  const order = { ...ref(two), scope: 'session', direction: -1, neighbor: one.id, neighborRevision: one.revision }
  assert.throws(() => call(owner, 'order', { ...order, neighbor: hidden.id }))
  assert.throws(() => call(A, 'order', order))
  call(owner, 'order', order)
  assert.deepEqual(list(A, 'all').map(t => t.title), ['历史', '乙', '另一个工作区', '甲'])
  assert.deepEqual(list(C), [hidden])
  assert.throws(() => call(owner, 'order', order))
  assert.equal(writes(), 4)
  assert.equal(call(A, 'next').title, '乙')
})

test('工作区共享批量创建后跨会话领取，工作区外不可见；仅返回标签，隐藏关联标识', () => {
  const { call, list, restart } = setup()
  const items_json = JSON.stringify(['检测','确认'].map(title => ({title,due:''})))
  const created = call(A, 'batch-create', { scope: 'workspace', items_json })
  assert.deepEqual(list(A), [])
  assert.deepEqual(list(B), [])
  assert.deepEqual(list(B, 'workspace'), created.results)
  assert.deepEqual(list(C, 'workspace'), [])
  const first = call(B,'next',{scope:'workspace'})
  assert(!Object.hasOwn(first,'owner') && !Object.hasOwn(first,'claimedBy'))
  restart()
  assert.deepEqual(call(B,'next',{scope:'workspace'}), first)
  assert.throws(() => call(A,'submit',{...ref(first),scope:'workspace',result:'抢占'}))
  const receipt = call(B,'submit',{...ref(first),scope:'workspace',result:'已执行'})
  const view = call(owner,'list',{scope:'workspace'})
  assert.equal(view.locations[receipt.id], 'workspace')
  assert.equal(view.tasks[0].work,'review')
  assert.equal(view.tasks[0].completedAt,null)
  assert.throws(() => call(owner,'accept',{...ref(receipt),scope:'session'}))
  const accepted = call(owner,'accept',{...ref(receipt),scope:'workspace'})
  assert.deepEqual(list(B,'workspace')[0],accepted)
})
