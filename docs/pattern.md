# 一个 DSH 框架，多个业务模块

决定复用范围时先问一句，用户希望在哪里安装、管理和卸载这些功能？

独立安装不要求新增「插件」页顶部标签。默认不新增 `plugins.tab`，检查生成项目的默认注册。新功能和子模块复用框架内部导航，已有框架保留原入口。详见[工作台与会话入口](framework.md#工作台与会话入口)。

| 用户想要的结果 | 从哪里开始 | 业务代码放在哪 |
| --- | --- | --- |
| 已有框架里增加功能，沿用它的市场和安装记录 | 在**目标框架**中执行 `module:new` | `plugins/<模块 ID>/` |
| 另一个可单独安装的中心，拥有自己的入口、市场、数据和模块 | 在本仓库执行一次 `framework:new`，再进入新项目 | 新项目的 `plugins/<模块 ID>/` |
| 现有框架的能力不足，多个模块都需要相同机制 | 先验证缺口，再按[框架规范](framework.md)扩展 | `framework/`、对应测试和接入文档 |
| 只需要单个原生插件或独立指令 | 按宿主插件或 Skill 规范开发 | 无需引入市场和模块运行时 |

## 交给另一台设备上的 Agent

[dsh-hub-dev](../skills/dsh-hub-dev/SKILL.md) 与框架和子插件在同一个仓库维护。使用 Git 技能管理器时，填写 `Polaris-Leo/dsh-plugin-hub`，子目录填 `skills/dsh-hub-dev`。跟随默认分支可获取框架与市场更新，需要复现时可固定到同一提交。也可以从完整开发包复制该目录给其他 Agent，保留 scripts、references 和 assets。

单独安装该目录即可离线生成框架。安装新工程的 npm 依赖需要缓存或网络。若开发本地未发布的框架源码，给创建脚本传 `--source` 指向原版开发根目录。

> 使用 $dsh-hub-dev，创建短名为 reading 的独立阅读中心。新增 reading-log，页面可登记书名，工具只读总数，技能汇报结果。验证重启后记录保留、停用后会话入口撤下，交付工程、框架安装包和本地市场。不发布。

> 使用 $dsh-hub-dev，在当前框架增加字数统计工具和摘要技能。沿用现有市场和前缀，不增加页面或新框架。交付前检查技能正文使用了实际生成的工具名。

## 先从空框架开始

以下示例从本仓库根目录执行。需要 Node.js `^22.19.0 || >=24`、npm。新框架生成器只读取仓库源码，不联网，不安装插件。目标应位于本仓库以外，父目录必须存在。新项目默认放在当前仓库旁边。

```sh
npm run framework:new -- reading --title 阅读中心
cd ../dsh-reading-hub
npm ci
npm test
npm run module:check
```

此时 `plugins/` 只有 Git 占位文件，市场应有 0 项。新项目包含运行时、构建脚本、模块模板、Schema、测试和 Agent 指引。它独立维护，后续改动不会自动同步到其他项目。默认 `private: true`，没有预设在线仓库。可在生成时加 `--out ../新目录` 或 `--repo owner/repo`。后者只设置读取公开仓库 `main/market/` 的默认来源，不会创建或发布仓库。

短名用 3 至 12 位小写字母和数字，以字母开头。原框架保留 `hub`。同一宿主内选不同短名，避免工具或技能与已有注册项冲突。首次分发后保持标识稳定。改显示名时只调整 [identity.json](../framework/identity.json) 的 `title`。改动存储目录、包名或前缀需要迁移计划。

| 隔离项 | 原框架 | 示例新框架 |
| --- | --- | --- |
| DSH 组合包 | `@nakiripolaris/dsh-plugin-hub` | `dsh-reading-hub` |
| Cordis 行、工作台、技能提供者 | `polaris-plugin-hub` | `dsh-reading-hub` |
| 管理 RPC | `/polaris-plugin-hub` | `/dsh-reading-hub` |
| profile 下数据目录 | `plugin-hub/` | `dsh-reading-hub/` |
| 本地市场根目录变量 | `DSH_HUB_DIR` | `DSH_READING_HUB_DIR` |
| 工具与技能前缀 | `hub_`、`hub-` | `reading_`、`reading-` |

## 再增加业务模块

在目标项目执行。向现有中心加功能时直接从这一步开始。下例演示 UI、持久服务、Tool 和 Skill 同属一个安装包。按需删减 `--with`，详见[能力选择表](modules.md#1-按需求选择能力)。

```sh
npm run module:new -- reading-count --title 阅读计数 --with ui,service,tools,skills
node scripts/market.mjs --check --json
npm run market
npm test
npm run demo
```

预检只编译和校验。检查返回的模块 ID、工具名、技能名和摘要。构建市场后，`demo` 会再次构建并使用临时 Web 配置，需安装兼容的 DSH CLI 与 pnpm。只运行可信代码。结束后按 Ctrl+C 退出。

1. 先在「已安装」确认没有预装内容。到市场安装阅读计数，点击「加一」，在页面看到 1。
2. 新框架中调用 `reading_reading_count_read` 应读回 1，技能 `/reading-reading-count-summary` 应引用它。在原框架中前缀为 `hub`。以预检输出为准。
3. 只停用这个模块，确认页面、工具和技能一起撤下。重新启用后计数仍是 1。用临时数据验证卸载保留、清除后重装及失败更新回滚。
4. 替换示例业务与描述，新增正常、错误、迁移用例。对已分发的模块提高版本，重新预检并构建市场。框架和模块版本可独立演进。

## 两个独立安装的模块共用数据

例如阅读记录持久化明细，阅读统计读取最少字段。按[共享约定](modules.md#跨模块只读共享)生成双方，按[开发 Skill 的阅读实例](../skills/dsh-hub-dev/references/sharing.md)替换业务。不要在框架内写死模块 ID 或让统计直接打开记录文件。

## 把职责放对位置

- 框架负责安装、校验、生命周期、权限、注册、页面切换和事件传输。入口见 [Hub](../framework/index.js)、[宿主注册](../framework/contributions.js)、[订阅](../framework/live.js)。
- 模块负责业务规则、存储格式和 UI。共享状态由服务管理。UI 的 `call` 与工具的 `method` 走同一处理函数。写入成功后通知，可见页面先订阅再读快照，隐藏时退订。技能只描述如何调用已授权的工具。
- 从[计数器](../scripts/templates/panel.jsx)起步，复杂业务参考[待办事项](../plugins/todo/)。同一个业务只注册一份清单。无需把模块加入原生插件列表。
- 测试按明确 ID 选择可信样例，避免自动执行新加入的业务模块。用 `npm pack --dry-run --json` 核对框架包中没有市场、业务模块、测试或本地配置。

## 派生项目的额外验收

在同一个临时 DSH profile 内安装原版和派生框架，分别指向两个本地市场。两个项目各自生成同名模块，界面分别写入 1 和 2。核对工具分别返回 1 和 2、技能来源和正文正确。仅停用、启用、卸载其中一边，另一边应持续可用，原生插件清单保持不变。单独启动两次无法验证共存。

## 可直接交给 Agent 的任务

> 按本仓库 docs/pattern.md 新建 reading 阅读中心，保留独立空市场。在新项目按 AGENTS.md 新建 reading-count 模块，提供计数页面、持久服务、只读工具和摘要技能。验证同宿主两个框架互不影响。只做本地开发，不修改日常配置，不发布。

> 在已有子插件中心按范式新增收藏夹模块，提供页面、持久化服务和查询工具。沿用现有市场，检查 ID 与工具名冲突。验证切换时保留草稿、重启后收藏保留、停用时工具撤下。交付源码、测试和本地市场，不发布。
