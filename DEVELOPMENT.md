# DSH 子插件中心开发指南 · v0.10.2

<!-- original-only -->
新建独立框架或按现有范式增加子模块时，先看[框架与子模块开发范式](docs/pattern.md)。新框架从 `npm run framework:new -- reading --title 阅读中心` 开始。已有框架直接在其项目中运行 `module:new`。

跨设备开发请使用同仓库的 [dsh-hub-dev](skills/dsh-hub-dev/SKILL.md)，见[安装与示例](docs/pattern.md#交给另一台设备上的-agent)。

### 发布时同步开发技能

1. 框架改动运行 `npm run skill:sync`。子插件改动运行 `npm run market`，成功后会自动同步技能。技能使用同一份生成器输入清单。`assets/framework.json.gz` 只收录生成空框架所需的源码，`assets/versions.json` 记录框架版本、宿主范围和当前市场归档摘要。不要手工修改生成文件。
2. 更新接入契约时同步检查技能正文、参考文档和验证脚本。执行 `npm run skill:check`、`npm test` 和 `npm pack --dry-run`。CI 从 Git 单独导出技能目录，验证从空项目到第一个模块的流程。
3. 将技能变更和对应框架或市场变更一起提交。完整开发包从同一发布提交执行 `git archive --format=zip --prefix=dsh-plugin-hub/ -o ../dsh-plugin-hub-devkit.zip HEAD`，保留整个 skills/dsh-hub-dev 目录。技能沿用仓库提交更新，无需单独发版。框架运行包和业务市场都不预装开发技能。
<!-- end-original -->

一套 DSH 框架管理多个子模块。框架只提供运行环境、已安装页和市场。模块单独构建，用户安装时才加载，升级一个模块通常无需重打框架包。

| 目标 | 从这里开始 |
| --- | --- |
| 新建页面、服务、工具或技能 | [子模块开发与接入](docs/modules.md) · [待办事项完整示例](plugins/todo/module.json) |
| 让代码生成工具创建模块 | [Agent 工作步骤](AGENTS.md) · [源清单 JSON Schema](schemas/module.schema.json) · [模板](scripts/templates/) |
| 维护市场、宿主 RPC、注册与回滚 | [框架维护规范](docs/framework.md) |
| 复核可执行约定 | [生成与预检测试](test/authoring.test.js) · [生命周期测试](test/bundle.test.js) |

## 从空目录到第一个模块

下列命令从本仓库根目录执行。使用 Node.js `^22.19.0 || >=24` 与 npm。新检出项目先运行 `npm ci`。只做源码检查和单元测试，无需先启动 DSH。

```sh
npm run module:new -- reading-count --title 阅读计数 --with ui,service,tools,skills
npm run module:check
npm test
```

这会在 `plugins/reading-count/` 生成一个计数示例。打开 `module.json`，把示例描述、页面、服务方法和技能正文换成业务内容。预检不会写入市场。只想阅读示例时直接查看 [模板目录](scripts/templates/)，无需创建。

## 让其他窗口和对话共享变更

生成带 `ui,service` 的模块时，[计数器模板](scripts/templates/panel.jsx) 已包含订阅。用同一个 Web 宿主的两个窗口打开它，在一边增加计数，另一边应自动更新。停在页面不操作时没有定时读取。恢复连接后两边应显示相同计数。详见[订阅示例](docs/modules.md#订阅服务变化)。

## 按当前对话和工作区筛选

需要隔离任务时，在模块的 `capabilities.service` 声明 `"context": true`，在工具中按需声明 `optional` 参数。服务从处理函数第三个参数读取对话和工作区标识。详细契约见[接入规范](docs/modules.md)。用同一工作区的两个会话及另一工作区的会话核对范围，保持页面打开再通过工具写入。还要验证旧用户升级后能找到未归属数据。

## 生成本地市场并试用

```sh
npm run market
npm test
npm run demo
```

`market` 更新工作区的目录和归档，连接本地市场的 Desktop 下次检查时也可见。测试覆盖框架及固定示例，新模块需补充自己的业务测试。`demo` 只在临时副本构建市场和框架，使用 pnpm、兼容的 DSH CLI 和临时 `DSH_HOME` 启动 Web。可通过 `DSH_BIN` 指定 CLI。按 Ctrl+C 正常退出后清理临时配置。上述命令不执行发布。

1. 从左侧工作台或「插件 → 我的」中对应包的设置打开「子插件市场」。安装「阅读计数」，返回「已安装」，打开后点击「加一」。首次应显示 1。
2. 在允许使用对应工具的测试会话中请助手调用 `hub_reading_count_read`，核对执行记录中的数值。输入 `/hub-reading-count-summary`，选择技能并要求报告当前计数。
3. 停用后检查页面、工具和技能是否同时撤下。重新启用应保留计数。卸载默认保留数据，选中清除数据后重装应回到 0。用专门的测试数据验证清除路径。

## 分清三种产物

- **子模块源码**位于 `plugins/<id>/`。新设计统一用 `capabilities`。保留旧模块的现有格式，避免无意改变会话调用名。
- **市场**位于 `market/`。由 `npm run market` 生成 `index.json` 和 `<id>-<version>.hub.json`。交接时一起提供模块源码、相关测试、市场索引与对应归档。不要手改摘要或归档。
- **框架**由 `npm run build` 编译客户端，`npm pack` 构建完整 DSH 安装包。安装包不附带子模块。管理自己的测试源时，`DSH_HUB_DIR` 指向包含 `market/` 的仓库根目录，启动 DSH 前设置。私有 Desktop 体验包也可通过 `hub.localDir` 指定目录，保留其安装用的本机 tgz 和市场路径。

开发仓库的脚本、文档和 Schema 仅供开发使用。运行时兼容、来源优先级、目录大小、数据路径、故障恢复和发布前回归详见[框架维护规范](docs/framework.md)。
