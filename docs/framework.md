# 子插件中心框架维护规范 · v0.9.0

DSH 只安装 `@nakiripolaris/dsh-plugin-hub` 一个组合包。框架初装为空，每个子模块以一个 ID、一个版本、一份归档和一条本地记录为单位安装与管理。添加模块请按[子模块接入规范](modules.md)操作。只有修改宿主对接、市场格式或运行时行为时，才需要改动下列框架代码。

框架的标签、技能提供者、RPC、调用前缀、数据目录和本地市场变量统一从 [identity.json](../framework/identity.json) 读取。包名与 Cordis 行还需分别核对 package.json 和 patch。

## 延迟加载的后续工具

[tool-links.js](../framework/tool-links.js) 读取框架包内的 `hub.toolLinks`。独立脚手架默认不带规则。规则只关联同一启用模块的工具。仅记录当前 Agent 的用户消息匹配了哪条规则，不保存正文，不解析待办标题和工具结果中的指令。

<!-- original-only -->
当前框架在普通消息或指定技能中识别排序用语。清单读取成功且返回队列版本后，如果排序工具还不可见，就通过当前 Agent 的 DSH 派发接口调用一次兼容的 `defer_execute_tool`。只传工具名，下一模型步骤才能使用声明。实际排序仍由模型发起，需带最新的任务和队列版本。加载失败不重发写操作，不更改工具权限或常驻配置。其他斜杠技能不触发此规则。

回归时只延迟排序工具，在两个独立 Agent 验证清单调用前后的工具可见性。第一次排序应只派发一次，另一 Agent 的工具仍被延迟。复测只读技能、无加载器、拒绝和取消。若没有先查清单、没有命中排序用语或加载器不兼容，仍按原技能流程处理。
<!-- end-original -->

## 从哪一层改起

| 维护目标 | 实现入口 | 需要保持的约定 |
| --- | --- | --- |
| DSH 装配 | [package.json](../package.json)、[Cordis patch](../cordis.patch.yml)、[index.js](../framework/index.js) | Cordis 配置 ID 为 `polaris-plugin-hub`。宿主注入 `profileContext`、`tools`、`skills`。连接、Web 服务和设置可用时注册管理 RPC，处理请求前等待本地模块启动流程结束。 |
| 中心页面 | [client.jsx](../framework/client.jsx)、[module.jsx](../framework/module.jsx)、[view.js](../framework/view.js) | `plugins.tab` 使用相同 ID，`plugins.bundle.config` 使用完整包名。两处共用面板。保留私有属性名 `hubView`，避免与包详情的 `view` 冲突。 |
| 市场与安装 | [market.mjs](../scripts/market.mjs)、[catalog.js](../framework/catalog.js)、[runtime.js](../framework/runtime.js) | 构建与安装共用 `validate` 和 `decode`。前者校验目录，后者核对归档。已安装页直接读取本地记录，市场不可用时仍可管理。 |
| 后台与会话 | [worker.js](../framework/worker.js)、[capabilities.js](../framework/capabilities.js)、[contributions.js](../framework/contributions.js) | `Hub` 管理常驻服务，`Contributions` 按模块注册和撤销工具、技能。单一类型与组合包共用注册流程，保留原有存档格式。 |

宿主兼容范围以 `engines` 为准，当前声明 Node `^22.19.0 || >=24`、DSH `>=0.4.0-rc.1 <0.5.0-0`。调整前应逐版验证实际接口。框架版本、子模块版本、市场 `schema` 和归档 `api` 分别维护。

[窗口会话](../framework/session-view.js) 根据 DSH 当前窗口选中的对话和工作区成员关系更新面板。[调用上下文](../framework/invocation.js) 按工具执行方解析实际会话。只有声明 `capabilities.service.context` 的模块可接收上下文。宿主升级后需用同目录不同工作区、子会话、上下文缺失和切换时的旧请求验证这两个入口。

## 工作台与会话入口

[页面注册](../framework/surfaces.jsx) 为主页面和左侧图标使用同一个框架 ID，保留插件标签与包配置入口。主页面的返回按钮通过布局服务恢复会话，顶部使用宿主预留宽度。宽窗口在子模块旁显示可折叠的导航，窄窗口沿用横向切换。已安装列表和工作台共用置顶顺序。

可选的 `identity.sessionPanel` 由框架维护者指定模块 ID、标题和最低三段版本。由宿主能力和本地记录共同决定是否提供会话入口。默认空框架不指定模块。只打开当前会话，出现无目标、非活动标签、上下文不一致、旧版本或停用时不可借用上一个会话。左侧底部入口和各面板共用一个变化订阅，监听时只读取本地安装记录，无需访问市场。最后一个消费者离开时释放连接。标签关闭后丢弃未提交草稿。

回归时用两个隔离会话交替添加、勾选、恢复任务，在另一会话检查没有串入标题或草稿。通过工具写入后验证可见页直接刷新。停用与重新启用时检查入口、旧修订和数据。窄桌面需核实返回按钮没有被系统控件覆盖。

## 两条构建路径

- **构建框架包**用 `npm run build`。[build.mjs](../scripts/build.mjs) 把客户端和样式编入 `lib/client.js`，复用宿主的 React 与 UI 组件。`npm pack` 会触发构建。核对归档包含 `framework/*.js`、`framework/identity.json`、`lib/client.js`、`cordis.patch.yml` 和包元数据，排除 `plugins/` 与 `market/`。
- **生成子模块市场**用 `npm run market`。构建器扫描 `plugins/` 下非隐藏子目录，由 [manifest.mjs](../scripts/manifest.mjs) 校验并转换源清单，用 esbuild 将浏览器和 Node 入口分别打成 ES2022 ESM，解码归档后检查跨包调用名冲突。先写临时目录，逐个替换归档，最后替换 `market/index.json`。维护市场时一起提交模块源码、目录和引用的归档。无需逐个发布 npm 包。

`npm run module:check` 在内存中走同一构建与校验流程，不写入市场，也不比较磁盘上已有的市场文件。它能发现打包和声明错误，服务启动、UI 渲染和宿主注册仍需单独验证。

市场来源依次为进程的 `DSH_HUB_DIR`、私有框架包的 `hub.localDir`、当前 profile 保存的仓库、包内 `hub.repository`。本地路径指向**包含 `market/` 的根目录**。远端只读取公开 GitHub 仓库的 `main/market/`，拒绝重定向，单次请求超时 30 秒。未设置来源时从市场页连接仓库。

### 市场目录和归档

`market/index.json` 使用 `schema: 2`，上限 1 MiB。各数组共计最多 500 项，含兼容条目。每个客户端只展示每个 ID 的一个版本。以下是构建器的分组规则，保留分组可让旧客户端跳过不认识的能力。

| 目录数组 | 目录中的 `type` | 归档 `api` | 归档附加内容 |
| --- | --- | --- | --- |
| `items`，必有 | `ui`、`service` | 1 | 通过通用入口提供 UI 或后台。v0.3 只读此数组。 |
| `extensions` | `tool`、`skill` | 1 | 工具携带 `parameters`，技能携带正文 `content`。 |
| `bundles` | `bundle` | 2 | `capabilities`、`tools`、`skills`。源码以 `capabilities` 声明，省略 `type`。 |
| `scopedBundles` | `bundle` | 2 | 使用服务上下文或工具可选参数。旧客户端跳过本组。 |

每组内 ID 必须唯一。仅允许 `scopedBundles` 覆盖同 ID 且版本严格更低的组合包。新框架优先选择新版，旧框架仍使用 `bundles` 中的兼容版本。安装记录始终只有一份。

模块首次启用这些能力时，如需继续向旧框架提供原版本，在该模块源码目录添加 `compat.json`。填写旧包的 `version`、`sha256`、`description` 和可选 `notes`，并保留 `market/` 中已发布的对应归档。构建器核对摘要并解码旧包，拒绝引用不匹配或仍要求新能力的归档。无兼容声明时旧客户端不会收到新包。示例见[兼容声明](../plugins/todo/compat.json)。

目录项含 `id`、`title`、`description`、`type`、`version`、`sha256`，可有 `icon`、`notes` 和 `bytes`。组合包另含规范化的 `capabilities`。归档名为 `<id>-<version>.hub.json`，上限 2 MiB。校验针对归档原始字节（包括构建器写入的末尾换行），摘要为小写十六进制 SHA-256。摘要只能说明内容与目录相符，仍需核对来源。

归档均含 `api`、`id`、`type`、`version` 和字符串 `client`、`css`、`host`，缺省入口用空串。组合包把 UI、服务入口转为布尔标记，工具和技能描述移除文件路径。目录与归档的规范化声明必须一致。两组内容数组按声明顺序对应，工具使用共享方法时占位为 `null`，独立工具放代码，技能放正文。改格式时同步检查[源码清单 Schema](../schemas/module.schema.json)、构建、目录校验、解码、旧记录读取和接入示例。

## 中心内部 RPC

中心通过 `connection.rpc.call('/polaris-plugin-hub', action, input)` 调用 [endpoint](../framework/index.js)。子模块页面由框架注入 `call(method, args)`，无需获取宿主连接或自行拼装管理请求。所有操作均要求 `peer.principal.kind === 'owner'`。下表前四项允许只读，其余还要求 `settings.writable === true`。

| action | input | 成功时的 `value` 与条件 |
| --- | --- | --- |
| `library` | `{}` | `{ items, writable }`，仅本地，状态为 `current` 或 `broken`。 |
| `list` | `{}` 或 `{ offline: true }` | `{ source, local, items, warning, canEdit, writable }`，合并市场与本地，离线时跳过目录下载。 |
| `reminders` | `{}` | `[{ id, message }]`，仅运行中服务的非空提醒。 |
| `watch` | `{ cursor? }` | 返回 `{ cursor, changes }`。首次或失效时 `changes` 为 `null`，客户端应补读快照。 |
| `connect` | `{ source, repo }` | 校验目录后保存新仓库。传回原 `source`，`repo` 用 `owner/repo` 或仓库主页。仅无本地开发源且无安装记录时允许。 |
| `install`、`update` | `{ id, revision }` | 重新读取市场，分别要求状态为 `new`、`update`。返回结果提示。 |
| `enable`、`disable`、`pin`、`unpin` | `{ id, localRevision }` | 要求相应状态确有变化。启停返回提示，置顶操作返回空串。 |
| `reload` | `{ id, localRevision }` | 仅限本地校验通过、已启用且 `canReload` 为真的异常模块，重新读取已保存的数据并注册能力。 |
| `remove` | `{ id, localRevision, purge? }` | 返回卸载提示。仅记录声明了组合服务且 `purge === true` 时尝试清除数据，清除失败会在提示中说明。 |
| `active` | `{ id, localRevision }` | 确认中心未关闭、记录已启用且修订匹配，返回 `true`。不探测 Worker 健康状态。 |
| `open` | `{ id, localRevision }` | 通过 `active` 且有面板时返回 `{ client, css, item }`。 |
| `call` | `{ id, localRevision, method, args? }` | 通过 `active` 后将字符串方法名与参数交给同一摘要的常驻服务，返回 JSON 值。服务负责检查方法与业务参数。 |

成功响应为 `{ ok: true, value }`。业务失败为 `{ ok: false, error: { code: 'plugin-hub/rejected', message, details: {} } }`，只向页面显示可公开的提示。连接中断时先刷新核对结果，避免重复执行有副作用的操作。

**两种修订值均从响应原样回传**。`revision` 来自 `list`，覆盖来源、目录项和本地状态。`localRevision` 取决于 ID、归档摘要、启用状态和实例标识，置顶不会改变它。框架在内存中为每个模块维护实例标识，安装、启停、更新、恢复、卸载成功后轮换。新宿主不复用旧标识。卸载后同 ID 对应的市场安装确认也会失效。失败回滚和置顶不轮换实例标识。过期时重新读取并确认操作。展示已安装能力时优先用 `installedType`、`installedCapabilities` 和 `installed`，以免提前展示新版本能力。

### 多窗口回归

用临时数据在窗口 A 勾选卸载时清除数据，在窗口 B 先置顶，确认 A 仍保留选择。再停用后立即启用，或卸载后同版本重装。A 收到本地列表通知后应关闭旧确认并提示，即使错过中间状态也不能将旧操作用于新实例。用保留的旧请求复测，核对数据文件未变、新技能与工具可用、旧入口失效、再次打开卸载默认保留数据。另测活动请求阻止卸载、注册失败回滚和重启后刷新。此机制只保护同一宿主下的操作，不能协调多个进程共享数据。

## 变更通知

每个中心面板通过 [Feed](../framework/live.js) 共享一个等待变更的 RPC。客户端用上一次响应的游标续订。服务端 [Changes](../framework/events.js) 在游标仍为最新时挂起，收到变化后立即返回。空闲时没有定时数据查询。服务端最多保留 128 条通知和 128 个待命请求。超出历史范围、宿主重启或重连均以新快照恢复。取消请求、所有者连接结束或宿主退出会清理等待者。传输失败后客户端退避重试，重连后补读，避免重放写入。

- `data` 只携带模块 ID 和本地修订。Worker 原子写入成功或主动调用 `store.invalidate()` 后通知。框架从当前实例绑定身份，忽略旧 Worker。只有对应修订的可见页面收到回调。
- `reminders` 在提醒变化时通知中心。待办服务按下个截止时间设置单次定时器。
- `library` 由安装管理操作成功或当前 Worker 异常退出触发。中心复核本地列表与提醒。浏览 GitHub 时仍由用户发起检查更新。

事件只在同一 DSH 宿主的窗口间传播，不监听其他进程直接修改文件。用 [订阅测试](../test/live.test.js) 覆盖身份、隔离、注销、重连和历史溢出，在两个窗口验证同一任务在 UI 和工具写入后自动同步，并检查空闲时的请求数量。

## 生命周期与失败恢复

每个 profile 在 `<profileContext.dir>/plugin-hub/` 下保存 `repository`、`modules/<id>.json` 和可选的 `data/<id>.json`。安装记录包含 `item`、`enabled`、`pinned` 和 Base64 编码的 `payload`。启动时逐条复验，损坏记录保留为异常项，可卸载后重装。启动失败的服务可先停用再启用。框架退出释放运行实例，保留本地文件。v0.2 的独立 DSH 包仍由宿主管理，迁移需另行核对。

### 安装与升级

1. `Hub.change` 排他创建 `change.lock`，写入 PID，锁冲突时拒绝本次操作。异常退出后先确认共享此配置的 DSH 进程已退出，再核对 PID，确认失效后才移走残留锁。
2. 校验修订、版本和归档。版本按三段十进制整数比较。只允许升级。市场低于本地为 `ahead`，同版本不同摘要为 `repacked`，市场缺项为 `orphan`，均保留本地内容。修复已发布模块需提高版本号。
3. 新安装默认启用。更新保留启用与置顶状态。替换或停用旧常驻服务前，如有未完成请求则拒绝，否则暂停接单。对启用的候选项试启动独立工具和常驻服务。停用状态下的更新只校验并保存，等启用时再启动和注册。
4. 原子替换单个安装文件，注册工具，全部成功后切换技能目录与运行实例，再终止旧服务。候选启动失败保留原记录。工具注册中途失败时撤销部分注册，尝试恢复旧工具和记录，恢复旧服务接单。首次安装失败则移除新记录。

原子替换只覆盖单个文件。进程崩溃、恢复写入失败、页面加载异常和外部副作用均无整体回滚保证。批量更新由客户端逐项调用，停止只跳过后续项，断线后核实已完成项。

卸载前先检查常驻后台，存在未完成请求时拒绝卸载，否则暂停接单。删除安装记录失败时恢复接单。卸载先删除记录，再撤销工具和技能、停止服务，默认保留数据。同 ID 重装会复用数据，换源后也应核对数据兼容性。管理锁不保护服务数据，多进程共用一个 profile 时应避免并发写入。

### 单个模块的故障恢复

`library` 和 `list` 的本地状态通过 `issue` 区分后台退出（`exited`）、请求超时（`timeout`）、启动或注册失败（`startup`）和记录损坏（`damaged`）。不向页面传递异常正文。常驻服务退出后撤下该模块的工具和技能，通过 `library` 事件通知页面。普通业务错误不终止服务。

在「已安装」中对异常模块点击「重新加载」。服务端在管理锁内复查本地修订、启用状态和可恢复性，等待旧服务结束，从已校验的本地包启动并重新注册。无需下载，不改写安装记录，不自动重放中断的操作。已写盘的数据可恢复，内存计时、未保存输入及撤销记录可能丢失。损坏的安装记录禁止执行，需保留数据并从可信市场重装。

回归时终止一个组合服务，核对该模块的工具与技能撤下、其他模块仍可用。模拟注册冲突后再试，核对旧工具与旧面板失效、新面板收到通知、数据与置顶不变。另测只读、非所有者、未启用、重复请求和离线恢复。

### 运行时边界

- **页面**首次打开时加载客户端工厂，传入宿主 React 和 UI 组件。面板接收 `call`、`visible`、`subscribe`。仅有后台也会提供调用 `run` 的默认面板。纯工具和技能通过会话使用。页面按 ID 和本地修订保留，隐藏时卸下样式，切换版本、停用、卸载或关闭中心时释放。隐藏页面暂停接收数据变化，重新显示时由子模块读取快照。
- **后台服务**启用时各有一个常驻 Worker。仅组合服务获得 `activate(store)`，其他 Worker 调用 `activate()`。启动和每次请求各限 10 秒，任一超时会终止该 Worker 并拒绝其全部挂起请求。异步请求可交错，服务自行串行化写入。`store.write` 约定仅在请求处理中调用，当前实现只检查是否收到过首个请求。
- **独立工具**每次调用新建 Worker，执行 `run`，结束或取消时终止。声明 `method` 的工具与 UI 共享服务，取消后丢弃结果，已发出的操作仍可能完成。两种工具都按声明检查必填参数和类型，拒绝额外字段，向 DSH 输出文本。会话仍受宿主工具策略约束。
- **技能提供者** `polaris-plugin-hub` 仅服务本地会话，按 ID、摘要、名称和本次注册标识读取正文。变更后调用 `invalidate()` 并发送 `plugin-manager/changed`，客户端刷新已打开的菜单。外部同名来源由 DSH 决定优先级。已进入会话历史的内容不会随卸载删除。

只从可信来源安装。页面在宿主上下文运行，Worker 拥有本机用户权限，技能正文会影响助手行为。管理 RPC 的所有者校验仅覆盖中心接口，工具和技能走各自的 DSH 调度路径。

## 框架变更验收

在仓库根目录按[开发入口](../DEVELOPMENT.md)准备依赖。以下是回归清单，按实际执行范围分别记录单元测试、模拟宿主、Web 和 Desktop 结果。

- [ ] 运行 `npm run market`、`npm test`、`npm pack --dry-run --json`，核对归档边界。重点检查[安装和权限](../test/hub.test.js)、[组合包和失败恢复](../test/bundle.test.js)、[页面状态](../test/view.test.js)。
- [ ] 用 `npm run demo` 在临时 Web 配置从标签页和包详情分别进入。初装为空，安装模块后原生列表只增加框架。切换、返回、置顶应保留输入。返回后检查焦点是否回到对应卡片，停用后确认旧页面失效。
- [ ] 预热已有会话的技能菜单。用组合模块从页面写入，调用查询工具核对结果。若提供写工具，再反向验证页面更新。核对技能的正文和来源，逐次停用、启用、更新、卸载后复查工具执行和菜单。
- [ ] 覆盖错误摘要、过期修订、并发变更、只读和非所有者请求。模拟候选启动失败和第二个工具注册失败，确认旧版仍可用。另测停用更新、保留数据重装、显式清除。演示退出时会清理配置，离线重启测试要另用可跨重启保留的隔离配置。
