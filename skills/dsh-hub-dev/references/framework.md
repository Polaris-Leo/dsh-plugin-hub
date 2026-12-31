# 取得生成器并检查隔离

## 来源选择

本技能在 `Polaris-Leo/dsh-plugin-hub` 仓库的 `skills/dsh-hub-dev` 目录，与框架和市场一起维护。Git 技能、完整开发包或整目录复制都能独立运行。将 `SKILL.md` 的父目录设成 `SKILL`。检查 [versions.json](../assets/versions.json) 可了解配套的原版框架和市场版本，开发已有项目时以目标自己的清单为准。

```sh
node "$SKILL/scripts/new-framework.mjs" --help
```

默认把随仓库生成的 `assets/framework.json.gz` 解到临时目录并运行其中的生成器，结束后清理。仅使用可信版本。生成框架不联网，生成后 `npm ci` 需要缓存或网络。若技能资源不完整，重新取得整个目录。原版 0.8.6 示例链接会固定到已验证的源码提交。

需要指定版本时，在创建命令末尾加 `--source /path/to/dsh-plugin-hub`，提供含生成器的原版源码。也可在原版源码根目录直接运行 `npm run framework:new -- reading --title 阅读中心 --out ../dsh-reading-hub`。安装用的 tgz 缺少开发工具。派生框架一般只提供 `module:new`。

## 设计新中心

以短名 `reading` 为例，核对以下各层。改显示名时沿用原 ID。已分发项目改变下列标识前先设计安装记录、存储和历史指令的迁移。

| 项目 | 示例 | 核验位置 |
| --- | --- | --- |
| 原生包、Cordis、工作台、技能提供者 | `dsh-reading-hub` | package.json、cordis.patch.yml、framework/identity.json |
| 管理 RPC、数据目录 | `/dsh-reading-hub`、profile 下 `dsh-reading-hub/` | framework/index.js 和 identity.json |
| 工具、技能 | `reading_…`、`/reading-…` | 预检 JSON 和实际宿主注册 |
| 本地市场 | `DSH_READING_HUB_DIR` | 指向含 market 的项目根，仅对测试进程设置 |
| 在线市场 | `package.json` 的 `hub.repository` | 指定公开仓库 main 分支的 market 目录。省略时保持未连接 |

新框架默认 `private: true`，无示例模块、原中心的业务工具联动或预装用户数据。框架和业务模块各自维护版本。独立框架不会自动继承上游修改。无需为了本地安装移除 private。避免用批量字符串替换复制整个业务仓库。

## 扩展框架时

- 从工作台、包详情、安装入口及已有标签验证。管理操作按宿主所有者权限及可写状态校验，服务准备成功再切换，失败保留旧实例、数据与注册。
- 若改清单，联动 Schema、源码校验、市场生成、安装解码、存量兼容、生成模板和示例。区分框架版本、模块版本、市场 schema 和归档 api。
- 同宿主多窗口按实例修订拒绝旧请求。启停、重装、更新、重载后旧确认失效，普通切换和置顶保留状态。用两个独立框架和同名业务模块验证注册、存储、页面样式与生命周期隔离。
