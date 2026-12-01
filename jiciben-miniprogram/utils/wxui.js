// wx UI 反馈方法兼容层：部分预览/模拟环境缺少 showLoading / showToast / showModal 等，
// 直接调用会抛错并中断页面生命周期。这里统一降级为 console 输出，保证流程不中断。
// 真机与微信开发者工具中这些方法存在，行为与原生完全一致。

function showLoading(o) {
  if (typeof wx.showLoading === 'function') wx.showLoading(o)
  else console.info('[loading]', o && o.title)
}
function hideLoading() {
  if (typeof wx.hideLoading === 'function') wx.hideLoading()
}
function showToast(o) {
  if (typeof wx.showToast === 'function') wx.showToast(o)
  else console.info('[toast]', o && o.title)
}
function hideToast() {
  if (typeof wx.hideToast === 'function') wx.hideToast()
}
function showModal(o) {
  o = o || {}
  if (typeof wx.showModal === 'function') { wx.showModal(o); return }
  // 缺失时默认「确定」，避免依赖 success 的 Promise 永久挂起
  console.info('[modal]', o.title, o.content)
  if (typeof o.success === 'function') o.success({ confirm: true, cancel: false })
  if (typeof o.complete === 'function') o.complete({ confirm: true, cancel: false })
}

module.exports = { showLoading, hideLoading, showToast, hideToast, showModal }
