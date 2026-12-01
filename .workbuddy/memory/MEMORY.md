
## 三端并行开发约定（2026-11-20 用户明确）
- 本项目的交付永远是三个端：**网页版、Android APK、微信小程序**。今后任何功能更改/修复都必须同时改这三端，不能只改一处。
- 登录方式：网页版与 APK **取消微信一键登录**（平台无法从浏览器/WebView 拉起微信 App），只保留「手机验证码登录 + 手机号+密码登录 + 注册(两次密码)」；微信小程序端用 `wx.login` 实现微信一键登录。
- 网页：wordquiz/index.html；APK：apk-build（Capacitor WebView 加载线上页，前端改动会跟随）；小程序：jiciben-miniprogram（新建）。
- 线上：https://wordquiz-longman.app.workbuddy.host/?sharecode=SY2MONYEEF（appId wbapp_NT0GKJAVE6ZVNZlR99BHof）。

## 三端统一游客模式（2026-11-29 起，微信审核强制 + 三端一致）
- 审核驳回原因：「未浏览体验功能服务，即要求授权手机号码、头像、称呼进行授权登录」。
- 规则：任何端打开都直接进首页，无账号进游客模式（可用全部本机功能、记录不上云），登录入口在首页顶栏由用户主动点，登录页留「暂不登录，先体验一下」。**不要**改回强制登录页，也不要在首页检测不到账号时跳登录。
- 小程序启动页必须是 `pages/index/index`；游客登录时 `state.mergeSnapshots` 与账号云端记录逐词合并（同一词取 last 更大者），不覆盖。依赖「内置词在前、导入词在后」的下标稳定。回归脚本：`.worktmp/guest_flow_test.js`、`.worktmp/page_flow_test.js`（改 state.js / 首页登录逻辑后必跑）。
- 网页/APK：`wordquiz/index.html` 用 `wordquiz_guest_dirty_v1` 标记游客改动，登录时 `mergeGuestIntoRemote` 按词内容指纹映射下标后合并再上传；云端读失败不写库。退出必须 `clearSessionCache()`。网页改动后必须升 `sw.js` 的 CACHE（现为 `wordquiz-v51`）；APK 加载线上页自动跟随。
- 发布规范：网页上线需用户当轮明确同意；小程序应用卡更新后，用户需在面板分享→体验版→正式版重新提审，并删后台隐私指引里的「剪切板」行。
- 用户 2026-11-29 建了开发工作区 docs/ assets/ notes/ code/ + AGENTS.md；代码保持原位（用户确认「保持现状」）。有新需求/决策/踩坑要同步到对应文档。

## 小程序数据分包是压缩存储（2026-11-27 起，勿直接改）
- jiciben-miniprogram 的 pkgWords*/data.js、pkgDict*/dict.js 不是明文数据，格式为 `module.exports={__packed:1,d:"<base64>"}`（列式重排 JSON → deflate → base64）。**要改数据必须改 `.worktmp/pack_data.js` 后重新生成**，不要手改这些文件；改完必须跑 `.worktmp/verify_packed.js`（与 `_backups/pre_compress_20261127/` 原始数据逐项比对）。
- 解压靠主包 utils/packed.js + utils/pako_inflate.js；经 require.async 加载后必须过 `packed.unpack()` 才是原始结构。
- 起因：明文时总包 15.7MB 导致「小程序代码上传失败」（冒号后无原因）；压缩后总包约 8.2MB、最大单包 846KB。经实测能上传的包都 ≤ 5.6MB、单包 ≤ 1.29MB，后续加数据要控制在压缩后总包 ≤ 8MB、单包 ≤ 1MB。
- 小程序包里只放 js/json/wxml/wxss 四种文件类型，不要引入 .txt 等其它类型。
- 发布失败排查：真实报错在 `C:/Users/wangg/.workbuddy/logs/renderer.log` 搜 `publish failed` 看 `raw=`；`小程序代码上传失败，请重试：` 后为空 = 微信未给原因，优先怀疑包体。

## 小程序分包 / 发音两条硬规则（2026-11-30）
- **分包路径：静态字面量 + 相对引用文件自身算层级**。`pages/detail/detail.js` 引 `../../pkgDictN/dict.js`（写 `../pkgDictN/...` 只到 `pages/`，文件不存在 → 真机永远读不到，词典详情只剩释义/例句）；`utils/*.js` 引 `../pkgWordsN/data.js`。禁止 `'../pkgDict' + n + '/dict.js'` 这类拼接（真机解析不到分包依赖）。`release_check.js` 第 [5] 节会 `path.resolve` 逐个校验并断言无拼接，改分包代码后必跑。读取失败不要缓存空对象。
- **发音音源特性**：有道 `dictvoice` 只对单词有效（整句一律 500 + JSON）→ 例句用百度 TTS 优先、单词用有道 `type=1` 优先；百度 `gettts` 带 `Referer` 返回 200 但 size=0（空音频=无声），网页必须 `referrerPolicy='no-referrer'`。iOS 还要 `wx.setInnerAudioOption({obeyMuteSwitch:false})` + 实例 `a.obeyMuteSwitch=false`，否则静音键下没声音。
- **⚠️ 小程序服务器域名被平台托管锁死（2026-11-30 确认）**：后台「开发管理→服务器域名」显示"已托管给第三方，不能在此进行管理"，**开发者无法自助添加 downloadFile/request 合法域名**。所以"让用户去后台加音频域名"这条建议无效，不要再提。真机 `InnerAudioContext` 播远程音频必须命中 downloadFile 白名单，否则 `url not in domain list`（errCode 10003）。只有两条出路：① 平台侧用 `modify_domain` 代加域名；② 后台「设置→第三方设置→插件管理」加**微信同声传译**插件（`wx069ba97219f66d99`，`plugin.textToSpeech` 返回本地临时文件，无需域名）。**必须先加插件再写 `app.json` 的 `plugins`，顺序反了编译报插件未授权、发布失败**。域名问题不影响上传与审核。
- 三端「词典详情」最下方的 ECDICT/WordNet/GPT 免责小字已按用户要求删除，别再加回来。小程序词典扩展词条覆盖词库 92.7%（21942/23664），无词条时只有本地朗文释义属正常。
