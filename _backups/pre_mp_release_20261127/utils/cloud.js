// 云服务初始化（微信小程序专用入口）
const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram')
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics')

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_1yxjmTVOp52tt48HPNdutP_ls7EqIpEFyK7R3Qw882NrdOgNEltSLMu',
  workBuddyOAuthClientId: 'cb_jq6QyEPkOkJXPcpz0JxS_wbapp_1yxjmTVOp52tt48HPNdutP',
  wx: createDiagnosticWx(wx),
})

module.exports = { cloud }
