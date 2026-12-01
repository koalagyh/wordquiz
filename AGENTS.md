# AGENTS.md — 记词本 项目总览

> 本文件是项目入口文档，供 AI 助手 / 协作者快速了解项目全貌。详细内容见各分目录文档。

## 项目简介

**记词本**：一个跨三端（网页 / Android APK / 微信小程序）的单词学习、测验、词典查询工具。词库源自《朗文日常情景单词书》(Word by Word Picture Dictionary 英汉双语版)。

## 目录结构

```
.
├── docs/                 # 产品文档区（PRD、需求迭代记录、关键决策）
│   ├── PRD.md
│   ├── 需求迭代记录.md
│   └── 关键决策.md
├── assets/
│   ├── design/           # 设计素材（效果图、UI 参考）
│   ├── bug/              # 测试报错截图
│   └── reference/        # 参考图、灵感收集
├── notes/                # 学习笔记（踩坑 + 技术方案）
│   ├── 踩坑记录.md
│   └── 技术方案.md
├── code/                 # 代码目录（说明文档，实际代码见下）
├── wordquiz/             # 网页版（静态 PWA）
├── jiciben-miniprogram/  # 微信小程序（原生）
├── apk-build/            # Android APK（Capacitor WebView）
├── android-build/        # Android 构建环境（SDK）
├── wordbook/             # 词库提取脚本与中间数据
├── .workbuddy/memory/    # 工作记忆（每日日志 + 长期笔记）
└── _backups/             # 关键改动前的备份
```

## 核心约定（务必遵守）

1. **三端并行交付**：网页版 + Android APK + 微信小程序。任何功能更改/修复都必须同时改三端，不能只改一处。
2. **登录方式**：网页/APK 用「验证码 + 密码 + 注册」（无微信登录）；小程序用 `wx.login`。
3. **三端都是游客模式**（微信审核要求 + 三端一致）：打开即进首页，不登录可用全部本机功能；登录入口在首页右上角，由用户主动选择。**不要**把启动页/首页改回强制登录页，也不要在检测不到账号时跳登录页。游客登录时与账号云端记录合并（小程序 `state.mergeSnapshots`，网页 `mergeGuestIntoRemote`），不覆盖。网页改完必须同步升级 `sw.js` 缓存版本，APK 加载线上页会自动跟随。
4. **小程序数据分包是压缩存储**：`pkgWords*`、`pkgDict*` 不是明文，改数据必须改 `.worktmp/pack_data.js` 重新生成，再跑 `.worktmp/verify_packed.js` 校验。
5. **词条顺序/索引绝对不动**：进度按 `progress[词索引]` 存；游客记录合并也依赖下标一致。
6. **小程序包里只放 js/json/wxml/wxss** 四种文件类型。
7. **网页改版必须升 SW 缓存版本号**（`sw.js` 的 `CACHE`）。

## 快速入口

- 产品需求 → `docs/PRD.md`
- 需求演进史 → `docs/需求迭代记录.md`
- 技术决策 → `docs/关键决策.md`
- 踩坑经验 → `notes/踩坑记录.md`
- 技术方案 → `notes/技术方案.md`

## 线上信息

- 网页版：https://wordquiz-longman.app.workbuddy.host/?sharecode=SY2MONYEEF
- 网页 appId：`wbapp_NT0GKJAVE6ZVNZlR99BHof`
- 小程序 appId：`wbapp_1yxjmTVOp52tt48HPNdutP`
- 小程序备案号：粤ICP备2026189999号-1X

## 发布流程

- **网页版**：`workbuddy_sites_deploy`（复用 appId + domainPrefix=wordquiz-longman）。
- **小程序**：应用卡 → 右上「分享 / Share」→ 先「更新」→ 发体验版验证 → 发正式版提审。
- **排查发布失败**：`C:/Users/wangg/.workbuddy/logs/renderer.log` 搜 `publish failed` 看 `raw=`。
