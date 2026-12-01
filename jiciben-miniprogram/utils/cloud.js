// 云服务初始化（微信小程序专用入口）
// SDK 以单文件形式内置在 utils/workbuddy-cloud-sdk.js（等同「构建 npm」产物），
// 这样上传代码包时无需依赖 node_modules，也就不会被 npm 构建状态卡住。
const { createMiniProgramWorkBuddyCloud } = require('./workbuddy-cloud-sdk.js')
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics')

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_1yxjmTVOp52tt48HPNdutP_ls7EqIpEFyK7R3Qw882NrdOgNEltSLMu',
  workBuddyOAuthClientId: 'cb_jq6QyEPkOkJXPcpz0JxS_wbapp_1yxjmTVOp52tt48HPNdutP',
  wx: createDiagnosticWx(wx),
})

module.exports = { cloud }
