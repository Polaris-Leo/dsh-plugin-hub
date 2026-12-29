# 子插件接入契约

多个模块共享记录时按[跨模块共享](sharing.md)核对唯一写入者、读取字段和即时刷新。

## 从使用动作选择能力

| 用户的操作 | `--with` | 应实现的入口 |
| --- | --- | --- |
| 只在面板交互 | `ui` | `client.jsx`，组件内暂存输入 |
| 后台功能或定时器 | `service` | `host.js` 支持无参数的 `run`，供默认面板「执行」 |
| 数据需要跨面板和重启保留 | `ui,service` | 页面调用服务，持久化由服务负责 |
| 一次性会话计算 | `tools` | 工具用独立 `entry` |
| 会话操作指引 | `skills` | 清单声明和纯 Markdown 正文 |
| 无专属页面的会话工具和指令 | `tools,skills` | 工具独立执行，技能引用准确调用名 |
| 页面和会话操作同一份数据 | `ui,service,tools,skills` | 工具用 `method` 与 UI 共用同一服务 |

四种能力可按需非空组合。没有 UI 但声明了服务时仍有默认面板。纯工具和技能出现在「会话工具与技能」。保留工具参数权限和技能的只读边界。

## 清单与调用

先运行目标项目的 `module:new`。以下是把阅读记录模板改成实际业务时可采用的接口。示例约定服务支持添加一本书和读取总数，UI 通过 `call('add', {title})` 写入，工具只读。对应修改页面、服务和指令，不保留原来的计数按钮。

```json
{
  "$schema": "../../schemas/module.schema.json",
  "id": "reading-log",
  "title": "阅读记录",
  "version": "1.0.0",
  "description": "登记已读书目，在对话中查看总数。",
  "capabilities": {
    "ui": { "entry": "client.jsx" },
    "service": { "entry": "host.js" },
    "tools": [
      { "id": "total", "description": "读取已登记的书目数量。", "method": "total", "parameters": {} }
    ],
    "skills": [
      { "id": "summary", "description": "汇报阅读总数。", "entry": "skills/summary/SKILL.md" }
    ]
  }
}
```

- 子目录与 ID 相同。新模块和条目用小写字母开头的小写字母、数字与单连字符，模块最多 48 位。最终调用名最多 64 位。版本是三段无前导零整数，如 `1.0.1`。声明模块内相对路径，使用正斜杠。源清单不写 `type`、`api`、布尔型入口、校验和及未知键。
- 身份前缀为 `reading` 时，上例生成 `reading_reading_log_total` 与 `/reading-reading-log-summary`。对照预检中模块的 `tools` 和 `skills`，斜杠只用于用户调用。工具名的连字符转为下划线。检查不同 ID 切分造成的重名。
- 共享工具声明 `method`，由服务分派。独立工具声明 `entry`，其 JS 导出 `activate()` 并返回处理 `('run', args)` 的函数。两种入口二选一。参数是扁平的名称到 `string`、`number` 或 `boolean` 映射，默认必填。可选名写进 `optional`。在处理函数校验具体值、边界、权限和未知方法。
- 子插件的 SKILL.md 只有随归档传递的正文，描述来自清单。不要依赖其他本地文件。写清触发条件、参数来源、读写边界、结果和不可用时的处理。按上例可写「用户问已读总数时，调用 reading_reading_log_total，报告实际返回的数量。失败时说明原因，不猜测或修改记录。」宿主可能没有 Lazy Tools。若提示延迟加载，按宿主提示加载指定工具后再调用，不新增强制依赖。结果不明的写入先查状态，避免重复。

## 页面、服务和作用域

- 沿用目标模板 `scripts/templates/panel.jsx`。默认导出 `create(React, primitives)`，返回组件。使用传入的官方 Button、Input、Checkbox 等及宿主主题令牌。只为布局增加模块前缀的局部样式，在 `ui.css` 声明。避免另起 React 根、硬编码配色、全局样式或重复绘制宿主导航。没有服务时不调用后台。
- 组件接收 `{call, visible, subscribe}`。可见时先订阅再读快照，通知只表示数据可能变化。清理时注销订阅，使过期异步结果失效，隐藏时保留草稿。处理重复点击、失焦、切换、加载失败、空态和手动重试。不要用轮询代替通知。
- 服务命名导出 `activate(store)`，返回 `(method, args, context) => result`。结果可 JSON 序列化。工具返回值会成为模型可见文本，限制返回范围。启动阶段只读并校验旧状态。仅把 `store.read()` 的缺失值 null 当作未初始化。请求处理时先算出新状态，`store.write(next)` 成功再替换内存，自动通知。纯内存变化用 `store.invalidate()`，读取不通知。不要在读改写中间无保护地 await。Worker 在本版启动和每次请求各有 10 秒超时，长期任务应快速返回可查询的任务 ID。
- 限定对话或工作区时，在 `capabilities.service` 增加 `"context": true`。从第三参数取 `source`、`sessionId`、`workspaceId`。页面可用 `context` 重置范围相关的草稿、选择、确认和在途请求。按范围拒绝缺失标识，不能回退到全部，不能相信模型填的 ID。删除、覆盖、排序前复核目标和业务版本。
- 维护旧版时先读源码和历史归档。旧版单类型模块可能使用顶层 `type`、不同的存储或调用名。不要机械转为组合包。涉及上下文或可选参数时，检查目标的 `scopedBundles` 支持。为旧客户端保留版本时，按目标 `docs/framework.md` 配置 `compat.json` 并保留原归档及其摘要。
