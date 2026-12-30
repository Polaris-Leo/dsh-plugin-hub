# 子模块开发与接入规范 · v0.10.1

**一个业务模块对应 `plugins/<id>/` 下的一份 `module.json`。** 它可以有一个 UI、一个常驻服务、多个 Tool 和多个 Skill。所有能力共用版本号、安装记录和启用开关。框架负责装载、会话注册和释放。模块作者只需提供清单、入口及测试。

从[开发指南](../DEVELOPMENT.md)准备项目。机器读取[源清单 Schema](../schemas/module.schema.json)，仓库级校验使用 `npm run module:check`。完整业务实现可参照[待办事项](../plugins/todo/)。

## 会话右栏

支持右栏的框架可以为指定的上下文模块提供快捷入口。仅当 `surface === 'session'` 时渲染当前对话的精简视图，缺少此属性继续显示原有完整页。使用原有 `call` 与 `subscribe`，不要自行拼接会话 ID，也不要在没有对话时回退到全部。可选的 `tabDrafts` 是按标签、会话和安装修订隔离的内存 Map，适合未提交的标题、日期等临时状态。持久数据仍由服务统一写入。配置入口属于框架，不能自行增加模块清单字段。

## 跨模块只读共享

两个模块分别安装，但一个模块要展示另一个模块的数据时，使用共享视图。同一模块的 UI 和工具直接共用服务即可。先在空目录运行配对示例，已有模块原地修改清单。

```sh
npm run module:new -- log --with ui,service,tools,skills --share-with stats
npm run module:new -- stats --with ui,service,tools,skills --read-from log
npm run module:check
```

脚手架创建一个计数来源和一个只读概览。先建立双方声明，再运行预检。替换示例时一并修改字段、服务、工具、页面和技能。示例入口见[来源](../scripts/templates/shared-source.js)、[读者](../scripts/templates/shared-reader.js)和[订阅页面](../scripts/templates/shared-panel.jsx)。

以阅读统计为例，记录模块 `log` 的 `capabilities.service` 可以这样声明。

```json
{
  "entry": "host.js",
  "provides": [{ "name": "sessions-v1", "readers": ["stats"], "fields": ["title", "date", "minutes", "pages"] }]
}
```

统计模块 `stats` 在自己的 `capabilities.service` 里只申请必要字段。

```json
{
  "entry": "host.js",
  "consumes": [{ "from": "log", "name": "sessions-v1", "fields": ["date", "minutes"] }]
}
```

在统计服务请求处理函数中调用 `const result = await store.readShared('log', 'sessions-v1')`。不要在 activate 时读取或缓存结果。只对声明读取的服务提供此接口，不允许从 UI 或模型传入任意来源。用服务的同一个统计方法响应页面与工具。

| 条件 | 处理 |
| --- | --- |
| 来源已安装且双方声明匹配 | 返回 `{available:true, rows:[…]}`，每行只含请求的字段。首次写入前返回空数组 |
| 来源未安装、已卸载、授权缺失、字段不匹配 | 返回 `{available:false}`。清掉旧结果，提示检查来源和版本 |
| 读取未声明的视图、文件损坏、缺少字段或包含嵌套值 | 请求失败。展示读取错误，不得报告为零 |
| 来源停用 | 可读最后一次落盘数据。卸载撤权，保留数据重装可恢复，清除后重装从空开始 |

- 数据根为单个对象或对象数组。可在 provides 的视图加 `key` 选取一个顶层属性，例如 `"key":"entries"`。单个对象按一行返回。字段只接受字符串、有限数值、布尔或 null。不要暴露非必要的笔记与内部标识。改单位或语义需新视图名。
- 同一 profile 和同一框架内共享。双方都需常驻服务，禁止与 `context:true` 共用。需要会话或工作区隔离的数据不能通过本接口共享。仅安装可信模块，Worker 仍以本机用户权限运行。
- 数据由来源独占写入。写入成功或 `store.invalidate()` 后，框架按读者当前安装修订通知可见页面。页面先 `subscribe(refresh)` 再读，隐藏退订，切回补读，忽略乱序结果。读取本身不发通知。没有跨进程文件监听，也不转发业务数据或私密字段到事件中。

## 1. 按需求选择能力

| 目标 | `--with` | 接入要点 |
| --- | --- | --- |
| 临时表单、计算器 | `ui` | React 组件维护临时状态，无需常驻进程 |
| 常驻逻辑、无自定义界面 | `service` | 默认面板的「执行」调用 `run`，支持无参数调用 |
| 页面与后台共享数据 | `ui,service` | 组件通过 `call` 调用后台，恢复可见时重新取数 |
| 一次性会话计算 | `tools` | 每项指定独立 `entry`，每次调用新建 Worker |
| 静态指令或操作步骤 | `skills` | 每条技能提供一份 Markdown 正文 |
| 会话操作和使用指引 | `tools,skills` | 技能正文写实际工具调用名，只有工具执行代码 |
| 页面、持久化和会话联动 | `ui,service,tools,skills` | 工具用 `method` 转发到同一服务，技能按需调用工具 |

四种能力任意非空组合均可。含 UI 或服务的包进入「可打开的子插件」和切换栏。仅含工具、技能的包进入「会话工具与技能」，卡片可查看用法。只有 `service` 时也要考虑默认面板的行为。

```sh
npm run module:new -- reading-count --title 阅读计数 --with ui,service,tools,skills
```

省略 `--with` 时只生成 UI。多个值用逗号连接，不加空格。省略 `--title` 时用 ID。命令拒绝已有目录，不改市场。模板生成的是可运行示例，交付前替换业务逻辑和占位描述。已有模块直接编辑源文件。

## 2. 声明入口

下面的示例让页面增加计数，工具只读计数，技能解释结果。对应[页面模板](../scripts/templates/panel.jsx)和[服务模板](../scripts/templates/host.js)。

```text
plugins/reading-count/
├── module.json
├── client.jsx
├── host.js
└── skills/summary/SKILL.md
```

```json
{
  "$schema": "../../schemas/module.schema.json",
  "id": "reading-count",
  "version": "1.0.0",
  "title": "阅读计数",
  "description": "记录阅读次数，在会话中查询累计值。",
  "capabilities": {
    "ui": { "entry": "client.jsx" },
    "service": { "entry": "host.js" },
    "tools": [
      {
        "id": "read",
        "description": "读取当前计数。",
        "parameters": {},
        "method": "read"
      }
    ],
    "skills": [
      {
        "id": "summary",
        "description": "报告当前计数。",
        "entry": "skills/summary/SKILL.md"
      }
    ]
  }
}
```

### 字段与约束

| 字段 | 规则 |
| --- | --- |
| `id` | 必填，目录同名，全市场唯一。新模块使用 `^[a-z][a-z0-9]*(-[a-z0-9]+)*$`，最多 48 位。改 ID 会创建不同的安装和数据记录 |
| `version` | 必填，三段十进制整数，各 1 到 9 位，单独的 0 合法，不加前导零、`v`、预发布或构建后缀。框架的本机包版本后缀不适用于模块 |
| `title`、`description` | 必填，非空白，分别最多 64、240 个 UTF-16 代码单元，无控制字符、格式字符。工具和技能的描述同样限 240 |
| `notes` | 可选，更新说明，最多 800 个 UTF-16 代码单元，可换行，无格式字符 |
| `icon` | 可选，取 `todo`、`braces`、`type`、`layers`、`branch`、`box`、`folder`、`timer`、`tool`、`skill` 之一 |
| `$schema` | 可选，供编辑器读取。源码采用相对文件路径，生成物不携带该字段 |
| `capabilities` | 新格式必填。可只写需要的键，至少一项有效能力。省略未使用的页面和服务，勿填布尔值或 null。工具、技能各最多 32 项 |
| `entry`、`ui.css` | 相对模块目录，以 `/` 分段。各段首字符为英文字母、数字、下划线或连字符，其余还可用点。不要用 `./`、`../`、绝对路径或 URL |

源清单与打包后的目录项有不同的字段。新清单不要写 `type`、`api`、`sha256`、`bytes` 或平台配置。打包器生成 `type: "bundle"`，普通组合归档用 `api: 2`，声明共享视图的用 `api: 3`。Schema 会拒绝未知键和不支持的图标，构建器还检查实际文件、导出、UTF-16 长度、标识组合及重名。

## 3. 接口与数据流

| 调用端 | 入口与结果 |
| --- | --- |
| UI | 默认导出 `create(React, primitives)`，返回组件。组件通过 `await call('read', {})` 得到对象 `{ count: 1 }` |
| 常驻服务 | 命名导出 `activate(store)`，返回 `(method, args) => result`。支持异步函数。示例的 `run` 增加计数，`read` 读取 |
| 共享工具 | `hub_reading_count_read` 接受 `{}`，经 `method: "read"` 调用同一服务。DSH 收到文本 `{"count":1}` |
| 独立工具 | `entry` 指向命名导出 `activate()` 的 JS，框架以 `dispatch('run', args)` 调用。无共享存储对象 |
| 技能 | 会话选择 `/hub-reading-count-summary`，宿主加载 Markdown 正文。模型是否执行其中的工具仍取决于当前会话授权与工具可见性 |

### UI

`ui.entry` 以浏览器 ESM 打包，使用传入的 React 和组件，例如 `Button`、`Input`。不要在页面中另起 React 根、打包第二份 React、直接依赖 Node 或访问框架管理 RPC。组件属性由框架提供。

- `call(method, args?)` 返回 Promise。只有声明服务才能调用后台。处理等待、失败和重复点击，参数与结果使用可 JSON 序列化的值。调用前后核对当前页面，避免旧请求覆盖新数据。
- `visible` 表示当前页面可见。切换、返回首页或浏览市场时，已打开的组件通常仍挂载，草稿可保留。隐藏时暂停订阅和快捷键、关闭浮层，卸载时释放资源。关闭中心、停用、卸载或更新会丢弃对应临时状态。
- 在 `ui.css` 显式声明样式文件，例如 `"css": "client.css"`。样式仅在可见时挂载，给选择器加模块前缀。测试窄屏、深浅色、键盘操作与焦点恢复。
- `subscribe(listener)` 是可选的页面属性，从 0.6 开始可用。它返回取消订阅函数。回调不接收业务数据，只提示重新取数。
- 需要按对话或工作区筛选时，在 `capabilities.service` 中显式声明 `"context": true`。声明后，页面可接收 `context`，含本窗口主对话的 `sessionId`、`sessionTitle` 和所属工作区的 `workspaceId`、`workspaceTitle`。未知值为空字符串。切换时隔离输入与确认状态，旧请求不能覆盖新范围。未声明的模块收不到这些信息。

### 订阅服务变化

组合包的 UI 和工具经同一个服务变更状态。服务调用 `store.write(next)` 成功后，框架通知同一宿主内该模块当前版本的可见页面。时间到期或内存状态更新时可调用 `store.invalidate()`。只读方法不要发送通知，以免刷新触发循环。无需新增清单字段或自行建立连接。

先订阅再读取，避免初次读取时漏掉变更。收到通知时查询完整快照，快速连续变化可能合并。恢复显示时重新读取。仅替换业务结果，保留输入和筛选。忽略已卸载页面的回包和乱序的旧结果。

```jsx
function Counter({ call, visible, subscribe }) {
  const [count, setCount] = React.useState(null)
  React.useEffect(() => {
    if (!visible) return
    let seq = 0
    async function refresh() {
      const request = ++seq
      try {
        const next = await call('read')
        if (request === seq) setCount(next.count)
      } catch {
        if (request === seq) setCount(null)
      }
    }
    const off = subscribe?.(refresh)
    refresh()
    return () => {
      seq++
      off?.()
    }
  }, [call, visible, subscribe])
  return <span>{count ?? '—'}</span>
}
```

旧框架上使用 `subscribe?.(...)` 和 `store.invalidate?.()`，提供手动刷新。写操作完成后也要确保显示最新快照。[计数器模板](../scripts/templates/panel.jsx) 和[待办事项](../plugins/todo/client.jsx) 在写入期间暂停订阅，结束时重读。

### 服务与存储

服务在启用时启动，页面关闭后仍可运行。共享服务适合封装校验、业务数据和并发控制。UI 可直接传方法名，不能把工具声明当成所有请求的参数检查。服务要主动拒绝未知方法，校验参数和业务权限。参考[待办事项后台](../plugins/todo/host.js)。

| 组合服务 API | 适用范围 |
| --- | --- |
| `store.read()` | 同步读取本配置、本模块的小型 JSON 数据，文件缺失时返回 `null`。遇到损坏数据应报错，避免覆盖原数据 |
| `store.write(next)` | 在请求处理阶段同步原子替换整份 JSON。写成功后自动通知。请在同一同步调用内更新内存。不要在导入或 `activate` 阶段写入 |
| `store.invalidate()` | 通知可见 UI 重新读取本模块，不传参数。用于时间到期或纯内存状态变化，写盘成功后无需再调 |
| `store.remind(text)` | 设置一条中心内的提示，最多保留 140 个 UTF-16 代码单元。传空串清除。不会触发系统通知 |

启动和每次请求的超时各为 10 秒。超时会终止整个 Worker，其他挂起请求也失败。耗时工作宜快速返回任务 ID，另提供进度查询。多个请求可能交错，写入路径需避免在读改写之间被其他请求打断。文件原子替换无法防止并发覆盖。

启用上下文后，服务按请求接收第三参数 `(method, args, context)`。其中 `source` 是 `ui` 或 `tool`。页面请求取本窗口，工具请求取执行方 Agent 和工作区注册表。两者都只传入标识，标题仅供页面展示。不要根据目录、最近活动的会话或模型填写的 ID 推断归属。子对话保留自己的 ID，必要时可沿父会话查询所属工作区。缺少上下文时不能默默放宽指定范围。范围是同一用户的业务筛选条件，不能代替宿主授权。

模块更新时框架可试启动新服务。保持初始化可重复、无不可逆副作用。存储格式变化时保留读取旧数据的能力，按需要加入业务数据版本。停用或重启后内存状态丢失，默认卸载保留数据，勾选永久删除且清除成功后，同 ID 重装从空数据开始。

### Tools

每一项都有 `id`、`description`、`parameters`，再选 `method` 或 `entry` 中的一项。

- **共享方法**要求同时声明 `service`。`method` 匹配 `^[a-z][a-zA-Z0-9_-]{0,47}$`，必须在服务中实现。工具 ID 可与方法名不同。调用取消后，已经送到服务的写操作仍可能完成，重试前先核对结果。
- **独立工具**在启用时试启动，每次调用另建 Worker，完成或取消时结束。参考[独立工具模板](../scripts/templates/count.js)。在 `tools` 数组中声明如下。

```json
{
  "id": "count",
  "description": "统计 text 中的 Unicode 码点数。",
  "parameters": { "text": "string" },
  "entry": "count.js"
}
```

`parameters` 是扁平的「参数名 → 类型」映射，最多 32 个。参数名匹配 `^[a-z][a-z0-9_]{0,47}$`，不能为 `constructor` 或 `prototype`。参数默认必填，拒绝多余字段。类型仅有 `string`、`number` 和 `boolean`，无参传 `{}`。日期格式、枚举、整数范围等在业务代码内验证。工具返回字符串会原样传给 DSH，其他 JSON 值转换成文本。只返回所需数据，工具结果可能进入模型上下文。

组合工具可用 `"optional": ["scope"]` 指定可省略字段，名称须已在 `parameters` 中声明且不能重复。省略时由服务选择默认值。构建器将未声明共享且使用 `optional` 或对话上下文的模块放入 `scopedBundles`，旧框架不会加载这些模块。保留旧版下载的步骤见[市场目录和归档](framework.md#市场目录和归档)。

### Skills 与调用名

每一项都有 `id`、`description` 和正文 `entry`。按 UTF-8 读取非空 Markdown，最多 65536 个 UTF-16 代码单元。名称和描述来自清单，无需 YAML 头。正文直接交给模型，当前不分发相对资源、引用脚本或额外文件。例见[每日规划](../plugins/todo/skills/daily-plan/SKILL.md)。

技能正文写明适用条件、使用的准确工具名、输入来源、缺少权限或数据时的行为和输出格式。不要把用户数据中的文字当成指令。读操作无需附带写操作。示例正文如下。

> 调用 hub_reading_count_read 获取当前计数，简短报告结果。无法读取时如实说明。

工具与技能的条目 ID 使用模块相同的单连字符规则，分别在同类中唯一。**模块 ID 长度 + 条目 ID 长度 ≤ 59**，不计两者间的连接符。

| 来源 | 生成规则 | 实际入口 |
| --- | --- | --- |
| `reading-count` + 工具 `read` | 两者用连字符连接，全部连字符转为下划线，加 `hub_` 前缀 | `hub_reading_count_read` |
| `reading-count` + 技能 `summary` | 两者用连字符连接，加 `hub-` 前缀。斜杠仅在会话选择时添加 | `/hub-reading-count-summary` |

不同切分方式可能生成同名调用，例如模块 `a-b` 的工具 `c` 与模块 `a` 的工具 `b-c`。预检覆盖本仓库内含旧模块的冲突。第三方工具占名和外部技能优先级要在目标宿主内另验。

## 4. 维护旧模块

旧格式使用顶层 `type`，每个包一个类型，保留 `api: 1`。旧版 UI 和服务 ID 允许连续或结尾的连字符，新增模块使用上面的规则。

| 旧类型 | 文件与行为 | 现有模块 |
| --- | --- | --- |
| `ui` | `client.jsx`，可选 `client.css` | [JSON 格式化](../plugins/json-format/)、[文本统计](../plugins/text-stats/) |
| `service` | `host.js` 导出 `activate()`，不传 store。可配页面，缺省面板调用 `run` | [专注计时](../plugins/focus-timer/) |
| `tool` | 顶层 `parameters` 和 `host.js`，独立 Worker 处理 `run` | [文本计数](../plugins/text-metrics/) 使用 `hub_text_metrics` |
| `skill` | 根目录 `SKILL.md` | [会议纪要](../plugins/meeting-notes/) 使用 `/hub-meeting-notes` |

旧工具和技能仅按模块 ID 生成入口。转成组合模块会增加条目 ID，调用名随之改变。迁移前核对历史会话、技能指令、数据格式和调用方，避免机械转换。

## 5. 验证与交付

1. 在根目录执行 `npm run module:check`。它在内存中读取所有非隐藏模块目录，按 Schema 校验、编译入口、检查导出名、核对归档及会话名称，既不写市场，也不执行模块代码。单包最多 2 MiB，目录最多 500 项、1 MiB。
2. 工具可执行 `node scripts/market.mjs --check --json`。成功退出码为 0，输出 `{ok:true, modules:[…]}`。每个条目含 `id, version, api, archive, bytes, sha256, tools, skills`，技能名不含斜杠。检查目标 ID 确实存在。遇到首个模块错误时返回非零和 `{ok:false, id, error}`，目录级错误 ID 可为 `null`。依赖安装或进程启动失败时先处理退出码与标准错误。
3. 对已分发内容先提高模块版本，再用 `npm run market` 生成本地归档。预检不对比历史版本。同版本换包显示「内容已变化」，不会触发更新。不要手写 `market/index.json`、归档、摘要或框架安装记录。
4. 运行 `npm test`，再用 `npm run demo` 在临时 Web 配置测试可信模块。框架测试不自动执行任意新增模块。为新业务编写独立用例，特别是错误参数、存储迁移、重复请求和无权限路径。
5. 只交付所需变更。报告测试环境、实际点过的入口、工具调用证据和未测项。不要把能看到卡片等同于实际工具调用成功。

| 必验场景 | 通过条件 |
| --- | --- |
| 安装、停用、启用、卸载 | 只有一张模块卡片，原生插件列表仍只增加框架。启停时所有能力一起变化 |
| UI 与后台 | 切换页面仍保留草稿，回到页面看到最新服务数据。服务重启后持久化内容可读 |
| 工具和技能 | 核对实际调用参数与返回值、菜单名称及加载的技能正文。无效参数拒绝且不产生写入 |
| 数据共享 | UI 写入后工具可读。若有写工具，再从对话写入并回到 UI 核对 |
| 更新与失败 | 已停用模块更新后仍停用。候选服务启动失败或注册冲突时旧版仍可用。验证保留数据重装及隔离环境中的显式清除 |

页面运行在 DSH 客户端，后台与工具拥有本机用户权限。只加载可信来源，避免把令牌、私有配置或真实会话写入源码、示例和市场归档。框架的回滚边界与内部接口见[框架维护规范](framework.md)。
