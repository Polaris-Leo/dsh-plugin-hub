---
name: dsh-hub-dev
description: 使用 DeepSeek Harness 的 dsh-plugin-hub 范式创建独立的 DSH 框架插件、内部子插件市场和子模块，或给原版及派生框架增加、升级、验证 UI、后台服务、Tools 和 Skills。适用于 framework:new、module:new、多模块共存、子插件间只读数据共享和事件驱动即时同步。不用于普通单体插件、单独编写 Agent Skill 或管理已安装插件。
---

# DSH 框架与子插件开发

先确定**用户希望在哪里安装和管理功能**。一个框架是一个 DSH 组合包，初装为空。每个子插件的所有能力共享同一安装记录、版本和启停开关。原生插件列表只出现框架。开发 Skill 本身供 Agent 使用，不要放进业务市场。

| 请求 | 工作目录与做法 |
| --- | --- |
| 新的独立入口、市场和数据 | 按下文从空框架开始。要求完整业务时，在生成的项目里继续实现模块 |
| 给现有中心增加功能 | 直接进入用户指定的目标框架，跳到「实现子插件」 |
| 修改已存在的模块 | 先检查 `plugins/<id>/`、历史市场归档、数据和会话调用名，原地演进 |
| 多个子插件共用数据、统计随记录变化 | 先读[共享与即时同步](references/sharing.md)，使用来源授权和读者字段声明 |
| 多个模块都需要新的框架机制 | 先证实接入契约无法满足，再读目标的 `docs/framework.md`，一起更新运行时、校验、生成器、说明和回归测试 |

只在目标有歧义且会影响仓库或安装边界时询问。先读目标的 `AGENTS.md`、`DEVELOPMENT.md`、`package.json`、`framework/identity.json`，有 `docs/pattern.md` 时也读它。尊重用户未提交的改动。不要假设当前目录、包名前缀或市场指向原版。

**默认不新增 DSH「插件」页顶部标签（`plugins.tab`）。** 子模块、市场、设置和详情统一在框架内部切换。保留既有入口，不改 DSH 源码、安装文件或宿主全局样式。新框架默认不绑定会话模块。仅在目标框架明确提供会话入口时，根据 `surface` 渲染当前对话视图并沿用上下文调用，兼容没有该属性的完整页面。不要在市场清单中自行增加宿主插槽。

文中 `SKILL` 表示本文件所在目录的绝对路径，先按实际安装位置赋值。命令按 POSIX shell 展示，其他环境按各自的路径语法传参。模板与原版仓库同一提交，见[配套版本与市场摘要](assets/versions.json)。创建独立项目使用 Node.js `^22.19.0 || >=24`、npm，目标 DSH `>=0.4.0-rc.1 <0.5.0-0`。已有项目以自己的脚本、Schema 和宿主版本为准。

## 新建独立框架

1. 阅读[框架来源与隔离](references/framework.md)，确认技能来自可信仓库。使用[创建脚本](scripts/new-framework.mjs)，它默认离线运行技能自带的原版 `framework:new` 生成器。针对其他版本或本地改动，可用 `--source` 指定可信的原版源码根目录。不要在 Skill 目录里开发业务。
2. 从目标父目录执行下例。替换短名、标题和新目录。短名用 3–12 位小写字母或数字，以字母开头，避开 `hub` 和已有框架。目录必须在源仓库外且尚不存在。仅在用户指定公开市场时加 `--repo owner/repo`。
3. 检查生成项目的 `framework/client.jsx`。本版模板只注册工作台和包配置两个管理入口。使用旧模板创建新项目时检查并去掉重复的 `plugins.tab` 注册。核验空市场、唯一标识及安装包边界。只要空框架时到此完成构建和验收，不自动附送示例。

```sh
node "$SKILL/scripts/new-framework.mjs" reading --title "阅读中心" --out ./dsh-reading-hub
cd dsh-reading-hub
npm ci
node "$SKILL/scripts/check.mjs" --empty --market
npm test
```

## 实现子插件

在**目标框架根目录**读取 `docs/modules.md` 和 `schemas/module.schema.json`。新检出且未装依赖时按锁文件安装。先列出验收动作和数据归属，按[接入契约](references/modules.md)选最少能力。新建时运行目标项目的生成器，旧目录不要重建。

```sh
npm run module:new -- reading-log --title "阅读记录" --with ui,service,tools,skills
```

- 一个业务只建一份 `plugins/<id>/module.json`。逐项实现用户要求的功能，替换脚手架的计数逻辑、参数、占位描述、技能正文与测试。不要为模块创建 npm 包、Cordis 行或管理 RPC。
- 复用目标 DSH 的官方组件和主题。UI 与会话共享状态走同一服务。按上下文隔离数据，写后事件通知、隐藏退订。技能正文引用预检给出的真实工具名。
- 已分发模块改动时提高模块版本，保留旧数据与调用名。检查有无兼容归档。普通业务改动不联动修改框架版本。

## 跨模块共享

先检查目标框架是否支持共享视图。符合条件时按[双模块示例与验收步骤](references/sharing.md)生成一对模块。用 `--share-with <读者ID>` 和 `--read-from <来源ID>`，两端均需 service。单一来源写入，读者按需 `await store.readShared(from, name)`。不要硬编码文件路径、调用管理 RPC 或增加轮询。缺少来源、数据为空和读取失败是三种状态。对话和工作区隔离数据禁止通过全局共享接口转发。

## 验收与交付

先看[验证、故障和交付](references/verification.md)。只在可信项目运行命令。下例用实际 ID 替换 `reading-log`。预检不写市场，只读审查到预检为止。

```sh
node "$SKILL/scripts/check.mjs" --module reading-log
npm run market
node "$SKILL/scripts/check.mjs" --module reading-log --market
npm test
node "$SKILL/scripts/smoke.mjs" reading-log
```

`check` 调用目标的预检并输出 JSON，确认退出码、`ok`、版本、`manifest`、调用名，逐项核对 `warnings` 和技能正文。旧项目没有这些接口时先按其开发指南验证，不要用新模板覆盖旧项目。`smoke` 会以本机权限启动指定模块，使用临时数据和模拟注册表。它不替代业务测试或真实 DSH。

交付框架时执行 `npm pack --dry-run --json` 核对文件，按需用 `npm pack` 生成安装包。列明入口、ID、版本、数据和网络范围、准确工具名及斜杠指令、产物位置、已验与未验项目。分清本地模拟、真实 Web、原生 Desktop、真实模型。安装到日常环境、向模型发消息、创建远端仓库及发布分别按用户授权执行。
