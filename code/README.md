# code — 代码目录说明

> 本项目的代码目前分布在根目录下的独立工程目录中（未迁移到 `code/` 下），这里说明各代码目录的位置与作用。

| 目录 | 说明 |
|---|---|
| `wordquiz/` | 网页版（静态 PWA，`index.html` 单文件 + `sw.js` + 词典分片 `dictdata0~5.js`） |
| `jiciben-miniprogram/` | 微信小程序（原生 WXML/WXSS/JS，含压缩数据分包 `pkgWords*` / `pkgDict*`） |
| `apk-build/` | Android APK（Capacitor WebView 工程） |
| `android-build/` | Android 构建环境（SDK 等） |
| `wordbook/` | 词库提取的 Python 脚本与中间数据（朗文 PDF 词汇提取） |

> 说明：应你「一个独立的代码文件夹」的要求新建了 `code/`。当前各代码目录仍在根目录原位置（历史形成），如需统一迁移到 `code/` 下，请告知，我会在迁移后同步更新所有引用路径。
