import * as React from 'react'
import { Button, Checkbox, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { badges, names } from './view.js'
import { Icon } from './icons.jsx'

export function SharingDetails({ capabilities }) {
  if (!capabilities?.provides && !capabilities?.consumes) return null
  return (
    <div className="ph-info">
      {capabilities.provides?.map(v => (
        <p key={v.name}>向 {v.readers.join('、')} 共享 {v.name} 的字段 {v.fields.join('、')}。</p>
      ))}
      {capabilities.consumes?.map(v => (
        <p key={v.from + '/' + v.name}>只读 {v.from} 的 {v.name}，字段为 {v.fields.join('、')}。</p>
      ))}
      按当前配置共享。停用来源后仍可读取历史，卸载来源后停止共享。
    </div>
  )
}

export function Batch({ rows, source, close, run }) {
  const [chosen, select] = React.useState(() => new Set(rows.map((r) => r.id)))
  const count = chosen.size
  return (
    <Modal
      open
      title="批量更新"
      onClose={close}
      closeLabel="关闭"
      className="ph-dialog"
      contentClassName="ph-scroll"
      footer={
        <>
          <Button variant="outline" onClick={close}>
            取消
          </Button>
          <Button
            disabled={!count}
            variant="primary"
            onClick={() =>
              run(
                'batch',
                rows.filter((r) => chosen.has(r.id)),
              )
            }
          >
            更新所选（{count}）
          </Button>
        </>
      }
    >
      <div className="ph-detail">
        <p>仅列出当前筛选结果中可更新的子插件。更新会保留各自的启用状态。</p>
        <Checkbox
          modalAutofocus
          label="全选"
          checked={count === rows.length}
          indeterminate={count > 0 && count < rows.length}
          onChange={(on) => select(new Set(on ? rows.map((r) => r.id) : []))}
        />
        <div>
          {rows.map((r) => (
            <div className="ph-batch-item" key={r.id}>
              <div className="ph-row">
                <Checkbox
                  label={r.title}
                  checked={chosen.has(r.id)}
                  onChange={(on) => {
                    const next = new Set(chosen)
                    if (on) next.add(r.id)
                    else next.delete(r.id)
                    select(next)
                  }}
                />
                <span className="ph-version">
                  v{r.installed}
                  <Icon name="arrow" size={14} />
                  <b>v{r.version}</b>
                </span>
              </div>
              <div className="ph-muted">
                {r.id}
                {!r.enabled ? ' · 已停用' : ''}
              </div>
              {r.capabilities && (
                <p>
                  {badges(r.capabilities).join(' · ')}
                  <br />
                  {names(r)
                    .map((x) => x.name)
                    .join('、')}
                </p>
              )}
              <SharingDetails capabilities={r.capabilities} />
              {r.notes && <p>{r.notes}</p>}
              <details>
                <summary>查看归档校验值</summary>
                <code>SHA-256 · {r.sha256}</code>
              </details>
            </div>
          ))}
        </div>
        <p className="ph-info">
          来源为 {source}。确认后将依次更新，界面代码在 DSH
          页面运行，工具和后台代码拥有本机用户权限，技能指令会影响助手行为。离开市场会停止后续更新。
        </p>
      </div>
    </Modal>
  )
}
