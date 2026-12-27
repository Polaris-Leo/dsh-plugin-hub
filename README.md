# DSH 子插件中心

在 DeepSeek Harness 中用一个框架管理多个子插件。DSH 的已安装列表只显示「子插件中心」，每个子插件的界面、后台服务、工具和技能都由中心统一管理。

## 安装

1. 从 [GitHub Releases](https://github.com/Polaris-Leo/dsh-plugin-hub/releases/tag/v0.7.0) 下载框架安装包 `nakiripolaris-dsh-plugin-hub-0.7.0.tgz`，保留原文件，无需解压。开发包 `dsh-plugin-hub-0.7.0-devkit.zip` 供开发者和 Agent 使用。
2. 在 DSH 的插件安装页输入下载文件的完整本地路径，确认包名为 `@nakiripolaris/dsh-plugin-hub`，安装并启用。使用命令行管理 Web 配置时，也可以在下载目录执行以下命令。

   ```sh
   dsh plugin --profile web add ./nakiripolaris-dsh-plugin-hub-0.7.0.tgz
   ```

3. 打开「插件 → 子插件中心 → 子插件市场」，按需安装子插件。首次安装不预装任何模块，默认从 [Polaris-Leo/dsh-plugin-hub 的市场目录](https://github.com/Polaris-Leo/dsh-plugin-hub/tree/main/market) 读取。已保存的仓库选择优先，开发环境还可以通过 `DSH_HUB_DIR` 指定本地仓库。

框架声明支持 DSH `>=0.3.0-rc.1 <0.4.0-0` 和 Node.js `^22.19.0 || >=24`。访问在线市场需要能连接 `raw.githubusercontent.com`。已安装的模块可以离线打开。

## 从旧版升级

已使用 **v0.7.0** 的用户无需重新安装框架。较早版本可在原 DSH 配置中升级框架，保留已装模块、任务数据、启用和置顶状态。升级会重载页面，请先保存未提交的输入。

「待办事项」1.0.0 和 1.1.0 用户可在「子插件中心 → 子插件市场 → 检查更新」中单独将待办升级到 **1.2.0**。升级保留现有任务，支持通过对话修改和删除任务，并即时同步到已打开的待办页。

## 选择子插件

| 子插件 | 使用方式 |
| --- | --- |
| 专注计时 | 启动后台倒计时，切换页面后继续计时 |
| JSON 格式化 | 校验、格式化或压缩 JSON |
| 文本统计 | 查看字符、行数和 UTF-8 字节数 |
| 文本计数工具 | 在会话中调用 `hub_text_metrics` |
| 会议纪要 | 在会话中选择 `/hub-meeting-notes` |
| 待办事项 | 在界面和会话中管理同一份任务列表 |

点击已安装的卡片打开工具，用顶部切换栏切换页面。输入和操作状态仅在本次打开的子插件中心内保留。关闭中心、更新、停用或卸载模块会清除对应页面的临时状态。

在「子插件市场」安装和更新模块。Tool 和 Skill 启用后可在会话中使用，点击卡片查看用法。框架初装为空。请只安装可信来源的模块，后台代码和工具具有本机用户权限，技能正文可影响助手行为。

## 组合型子插件

一个卡片代表一个安装包。在「管理」中查看全部能力、停用或卸载。组合包的界面、后台、工具和技能一起更新，卸载默认保留后台数据。

「待办事项」支持添加、编辑、勾选、按日期筛选和到期提醒。任务保存在当前配置，提醒仅在子插件中心显示。会话可通过 `hub_todo_create`、`hub_todo_list`、`hub_todo_complete` 创建、查询、完成待办。选择 `/hub-todo-daily-plan` 或 `/hub-todo-weekly` 可只读整理清单。查询时完整清单会提供给当前会话模型。

待办 **1.2.0** 新增对话修改和删除。可以说「把整理读书笔记改名为整理阅读摘录，保留原截止时间」「清除整理阅读摘录的截止时间」或「删除待办『整理阅读摘录』」。删除会永久移除该项，保留记录请改用完成。对话写入成功后，已打开的清单自动同步。

接入时先调用 `hub_todo_list` 核对唯一目标，重名时向用户确认。将目标的 `id` 与 `revision` 原样传给 `hub_todo_edit` 或 `hub_todo_delete`。编辑还需传完整的 `title` 和 `due`，未改字段沿用原值，清除截止时间传空字符串。若任务已发生变化，旧请求会被拒绝，请重新核对后再操作。

## 开发独立框架或子模块

需要复用这套架构时，请看[框架与子模块开发范式](docs/pattern.md)。源码中的 `framework:new` 可生成独立空框架，`module:new` 可在目标框架内创建业务模块。

在源码仓库中从 [开发指南](DEVELOPMENT.md) 开始。自动化工具请先读 [AGENTS.md](AGENTS.md)，按 [子模块接入规范](docs/modules.md) 和 [清单 Schema](schemas/module.schema.json) 生成代码。新模块可参考[订阅示例](docs/modules.md#订阅服务变化)和[计数器模板](scripts/templates/panel.jsx)。执行 `npm run module:check` 可在写入市场前核对入口与会话调用名。
