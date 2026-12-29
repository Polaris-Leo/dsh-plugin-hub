# 多个子插件如何共享数据

## 开发前先确定数据归属

同一模块内的 UI 和工具直接调用同一服务。只有需要独立安装、停用、更新的两个模块，才设计跨模块读取。为每组数据确定唯一写入者、读者 ID、所需字段、范围、数据保留方式和版本。让用户知道哪些字段会进入工具回执和会话模型。

先在目标项目查找 `capabilities.service.provides`、`consumes`、`store.readShared` 和 `sharedBundles`，并执行 `node scripts/create-module.mjs --help`。旧派生框架可能仍需迁移。不能只看版本号，不能把最新版模板盖到在用项目。没有这些能力时，说明缺口，先在副本完成框架迁移与测试。不要给通用框架加入业务模块 ID、绝对路径或读取其他模块文件的特例。

当前能力限同一框架、同一 profile 下明确允许共享的持久化数据。需要按会话或工作区隔离、跨框架写入或执行对方命令时，不能套用此方案。不得为了共享去掉 `context: true`。服务 Worker 仍有本机用户权限，字段过滤只约束框架接口。

## 从可运行的配对示例开始

仅在新目录使用。已存在的模块直接编辑原清单和服务，保持原 ID、工具名和存储格式。

```sh
npm run module:new -- log --title 阅读记录 --with ui,service,tools,skills --share-with stats
npm run module:new -- stats --title 阅读统计 --with ui,service,tools,skills --read-from log
node "$SKILL/scripts/check.mjs" --module stats
```

两个命令生成相互匹配的计数示例。两端齐备后再预检。完成真实需求时，一并替换计数数据、UI、工具、技能、描述和测试。不要只改标题。下例假设记录服务原本保存数组。

**记录模块**在 `capabilities.service` 中声明：

```json
{
  "entry": "host.js",
  "provides": [
    { "name": "sessions-v1", "readers": ["stats"], "fields": ["title", "date", "minutes", "pages"] }
  ]
}
```

**统计模块**按实际用途缩小字段。举例只按日统计时长，仅需日期和分钟数。

```json
{
  "entry": "host.js",
  "consumes": [
    { "from": "log", "name": "sessions-v1", "fields": ["date", "minutes"] }
  ]
}
```

**统计服务**在请求内读取，UI 与统计工具共用方法。示例只算累计时长，完整业务应补齐日期、范围、单位和异常校验。

```js
export function activate(store) {
  return async method => {
    if (method !== 'summary') throw Error('Unknown method')
    const data = await store.readShared('log', 'sessions-v1')
    if (!data.available) return { available: false }
    let minutes = 0
    for (const row of data.rows) {
      if (!Number.isSafeInteger(row.minutes) || row.minutes < 1) throw Error('Invalid duration')
      minutes += row.minutes
    }
    return { available: true, minutes }
  }
}
```

- 只有声明的读者可调用该接口。将来源和视图固定在服务里，工具参数不接受任意模块名、字段或文件路径。返回新对象，写入只走来源自己的服务。禁止统计模块维护另一份记录副本。
- 来源用 `store.write(next)` 成功提交，再更新内存。勿额外触发通知。读取本身不能写盘或触发 `invalidate()`。读者无需注册第二个后台监听器。可见页面用 `subscribe(refresh)` 后立即读快照，切回和重连时补读，用序号忽略旧响应。离开时退订。参考目标项目的 `scripts/templates/shared-panel.jsx`。
- 名称作为版本契约。字段新增不会自动交给旧读者。字段改名、含义或单位变化时使用新名称并保留旧视图过渡。根为记录对象或数组。若记录嵌在顶层 `entries`，由来源加 `"key": "entries"`。每个请求字段都必须存在且为标量或 null。不要将笔记、标识或嵌套对象整包传递。
- 来源未安装、卸载或双方版本不匹配时显示来源不可用，引导检查安装或版本。停用来源仍能读取历史。已安装且从未写入时返回空数组。损坏和调用失败单独报错，不可显示成零或继续展示上次总数。技能正文也要写明此规则。

## 交付前实际核对

1. 同时核对预检中的 `sharing` 路由、两份 `manifest`、`api: 3` 与市场 `sharedBundles`。少一个读者、越权字段、重复视图应被拒绝。确认旧框架只能看到兼容归档。分别运行两个模块的 smoke，单模块 smoke 不证明联动。
2. 只用临时 profile 和合成数据。先装统计，再装记录。在两个窗口各打开一个模块。用 UI 和工具分别写入，核对统计 UI、工具回执及技能指引。检查真正收到的字段，不要只断言最终总数。订阅事件里不得出现业务内容。
3. 验证切走再返回、写入失败、同名不同框架、停用来源、重启、卸载保留、重装和明确清除。更新撤权后旧页面应立即停止显示数据。反向订阅不会递归传播。交付时标明实测层级与未测项，禁止未经授权使用日常数据。
