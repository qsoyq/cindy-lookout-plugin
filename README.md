# 守望 Lookout

<img src="lookout/icon.png" width="96" alt="探头狐">

[![Test and package](https://github.com/qsoyq/cindy-lookout-plugin/actions/workflows/check.yml/badge.svg)](https://github.com/qsoyq/cindy-lookout-plugin/actions/workflows/check.yml)
[![Release](https://github.com/qsoyq/cindy-lookout-plugin/actions/workflows/release.yml/badge.svg)](https://github.com/qsoyq/cindy-lookout-plugin/actions/workflows/release.yml)
[English](lookout/README.md) · [中文](lookout/README.zh-CN.md) · [Releases](https://github.com/qsoyq/cindy-lookout-plugin/releases)

在 Cindy 桌面端给一项任务配一个旁观者。主模型照常工作，守望把最近的工具活动交给辅助模型复核。发现风险时，它能在原任务插话，留下一条带时间、依据和投递结果的记录。

## 用法

需要支持工具旁听与目标投递的 Cindy Desktop 0.1.209 或更高版本。下载 Release 中的 `.cindy` 或从 Actions 的 `lookout-cindy` 构建产物解压取得，导入 Cindy，核对权限。也可以从源码打包。

打开插件面板，选择本机普通任务，填写目标和约束。默认仅记录，勾选主动插话后可在同一任务内提醒。也可以在目标任务中直接说：

> 开启守望。检查全选是否误选了折叠分组里的项目，发现问题请主动插话。

在「模型与任务」选择复核模型，未指定时用宿主辅助模型链。无需新建伙伴。面板关闭后复核继续，可说「停止守望」。同时只支持一项任务，切换前先停止。

## 复核与边界

- 宿主按全局订阅投递工具事件。守望先匹配任务 ID，仅对选中的任务处理开启后的输入、结果和错误。没有桌面截图、历史回读、跨机旁听、阻断执行或代改文件的功能。停用单个项目不会关闭全局订阅。
- 每批最多 6 个新片段，另带上一批最后 2 个片段作上下文。片段上限 950 字符，按调用 ID 合并重复摘要与正文。超限会丢弃旧片段。辅助模型会收到关注点和这些片段，可能收费。常见敏感字段会遮盖，无法保证完全脱敏，请避开含机密的任务。
- 默认每次 30 分钟或 30 次复核，以先到者为准。设置页可调整。两次复核开始至少相隔 15 秒。同类同级提示两分钟内去重。每分钟最多投递一次，每次守望最多六次。达到插话上限仍可记录。
- 仅采纳模型自报置信度至少 0.9 的预警或纠偏，仍有误报和漏报。插话使用固定分类提示，引导原任务用 `lookout_status` 读取具体依据，避免将模型原文作为指令直接转发。务必独立核实。宿主可能改为排队并启动新一轮。投递被拒或结果未知时停止，不自动重发。
- 仅时长与次数偏好写入插件 KV。时间线保存在内存中，清空、重启或新一轮守望会替换记录。停止后不再发起复核，不能撤回已经提交的请求或任务消息。宿主及模型供应商的数据留存遵循其各自设置。

## 开发

插件源码位于 `lookout/`。纯沙箱运行，无 Node 后台服务和第三方运行时依赖。需要 Node.js ≥ 22.15、zip 和 unzip。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

输出为 `dist/lookout-<version>.cindy`，包根目录包含 ghost.json。对接契约见 [Cindy](https://github.com/makecindy/cindy)。仓库结构、打包和发布脚本参考 [Beacon](https://github.com/qsoyq/cindy-beacon-plugin)、[Shuttle](https://github.com/qsoyq/cindy-shuttle-plugin) 和 [Timbre](https://github.com/qsoyq/cindy-timbre-plugin)。

## 发布

1. 在 PR 中更新 `lookout/ghost.json` 的 `version` 和 `releaseNotes`。版本遵循 SemVer，支持预发布，不含构建元数据。CI 不代改版本。
2. 提交 PR 时，Test and package 运行测试并打包。合入 main 后，[Release](https://github.com/qsoyq/cindy-lookout-plugin/actions/workflows/release.yml) 复用同一套检查，比较合并前后的版本，并核对提交与 PR 的关联。直接推送、未升版、已有同名标签或 Release 均跳过自动发布。
3. 符合条件时下载同一工作流中已测试的包，核对 ZIP、插件 ID、版本，生成 SHA-256 和说明，针对合并提交创建 GitHub Release 与 v 版本标签。预发布版不标 Latest。不会向 Cindy 社区市场投稿。

首次建仓没有可供比较的旧版本。仅当仓库还没有任何标签或 Release 时，可在 Actions → Release → Run workflow 选择 main，输入清单中的完整版本号（不带 v）补发首版。工作流会复核 main 最新提交和清单版本。后续版本随升版 PR 自动发布。

工作流使用仓库自带的 GITHUB_TOKEN，发布作业需要读取 PR 和写入仓库内容。若需撤回功能，用新 PR 回退代码并提高补丁版本，不复用已发布标签。
