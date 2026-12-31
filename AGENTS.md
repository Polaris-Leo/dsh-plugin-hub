# 在 DSH 子插件中心创建子模块

<!-- original-only -->
新建独立框架或按现有范式增加子模块时，先看[框架与子模块开发范式](docs/pattern.md)。新框架从 `npm run framework:new -- reading --title 阅读中心` 开始。已有框架直接在其项目中运行 `module:new`。
面向其他设备的开发技能在 [skills/dsh-hub-dev](skills/dsh-hub-dev/SKILL.md)。修改框架生成器、模板或接入契约时同步维护技能，执行 `npm run skill:sync`。构建市场会自动同步。发布前运行 `npm run skill:check`，将技能变更纳入同一提交和完整开发包，见[同步步骤](DEVELOPMENT.md#发布时同步开发技能)。
<!-- end-original -->

适用于 `@nakiripolaris/dsh-plugin-hub` v0.10.2 仓库。所有命令从含 `package.json` 和 `plugins/` 的根目录执行。用户说「子插件」「子模块」时，默认目标是框架内部模块。只给框架本身配置 DSH 组合包、Cordis 和宿主入口。

跨模块数据联动先读[共享契约](docs/modules.md#跨模块只读共享)。只由来源写入，提供方列出读者与字段，读者按需申请最少字段。按需使用 `--share-with` 与 `--read-from` 生成配对模板，不在框架写死业务 ID、跨模块读文件或轮询。测试先装读者、撤权、卸载重装、切换窗口和通知无业务内容。

## 页面入口

默认不新增 DSH「插件」页顶部标签（`plugins.tab`）。子模块、设置和详情统一使用框架内部导航。保留已有框架入口和 ID。新框架先检查模板的默认注册，已有工作台和包详情时不再重复加顶栏入口。不要修改 DSH 源码、安装文件或覆盖宿主全局样式。按[工作台与会话入口](docs/framework.md#工作台与会话入口)核对标签数量和按钮可达性。

## 操作顺序

1. 阅读 [接入规范](docs/modules.md) 和 [源清单 Schema](schemas/module.schema.json)。查看 `plugins/` 是否已有同用途或同 ID 的模块。修改已有模块时保留 ID、数据和调用名，给已分发过的变更提高版本号。
2. 选择最少需要的能力。仅交互用 `ui`，常驻逻辑或持久数据用 `service`，会话操作用 `tools`，指令用 `skills`。一个业务模块用一份清单。新格式写 `capabilities` 并省略 `type`。
3. 新检出时运行 `npm ci`。用 `npm run module:new -- <id> --title "模块名" --with ui,service,tools,skills` 创建，按需求删去不需要的能力。替换示例描述、逻辑、技能正文及示例名称。若目录已存在，检查后编辑原文件。新模块一般只需改 `plugins/<id>/` 和相关测试。
4. 页面默认导出 `create(React, primitives)`，返回接收 `{ call, visible, subscribe }` 的组件。共享业务逻辑放在 `activate(store)` 返回的处理函数内。UI 调 `call(method, args)`，工具声明同名 `method`。共享数据页面在可见时先用 `subscribe(refresh)` 订阅，再读一次快照，隐藏和卸载时退订。成功的 `store.write` 自动通知，只在内存变化时用 `store.invalidate()`，不要在读取中发通知。独立工具使用 `entry`，由 `activate()` 返回的处理函数接收 `run` 方法。按会话或工作区处理数据时，在服务声明 `context: true`，从框架传入的第三参数读取归属。缺少上下文时拒绝对应范围，不接受模型传入的会话 ID。保留旧框架用户的兼容版本时按框架维护规范提供 `compat.json` 和原归档。不要自行连接管理 RPC、注册原生插件或写入用户的 DSH 配置。
5. 执行 `node scripts/market.mjs --check --json`。检查退出码为 0、`ok` 为 true、`modules` 包含目标 ID。使用返回的真实工具名和技能名核对正文。缺少项时先排查路径、字段和导出。对业务方法补正常、错误和状态恢复用例。
6. 需要交付本地市场时运行 `npm run market`，检查生成差异。随后运行 `npm test`。在可信代码和可用的 DSH 环境下用 `npm run demo` 验证安装、调用、切换、停用、更新与卸载。只需预检或只读审阅时跳过写市场操作。demo 在临时副本中构建市场。
7. 交付时列出模块 ID 和版本、能力及调用名、入口、数据与外部访问范围、变更文件、已验和未验项目。区分静态检查、模拟宿主、真实 Web、Desktop 和真实模型调用。未经用户授权不要修改日常 Desktop、向外部模型发送数据或发布。

如现有契约无法实现需求，指出具体缺口，按[框架维护规范](docs/framework.md)评估变更。不要用额外的根清单字段或编辑生成物绕过限制。

## 给其他工具的任务示例

> 在本仓库按 AGENTS.md 和 docs/modules.md 新增 reading-count。一个模块同时提供计数 UI、持久化服务、查询工具和统计摘要技能。页面增加一次计数后，工具读到相同结果。技能只读，不自行修改数据。验证停用和重新启用、错误参数及同名冲突。交付源码、测试与本地市场，不安装到日常 Desktop，不发布。
