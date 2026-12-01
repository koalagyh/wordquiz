// 微信分享统一配置
// 页面必须声明 onShareAppMessage / onShareTimeline，微信才会点亮「转发给朋友」「分享到朋友圈」
var DEFAULT_TITLE = '记词本 · 测测你的掌握程度'
var DEFAULT_PATH = '/pages/index/index'

// 转发给朋友
function message(title, path, imageUrl) {
  return {
    title: title || DEFAULT_TITLE,
    path: path || DEFAULT_PATH,
    imageUrl: imageUrl || '',
  }
}

// 分享到朋友圈（朋友圈不支持自定义 path，只能带 query）
function timeline(title, query, imageUrl) {
  return {
    title: title || DEFAULT_TITLE,
    query: query || '',
    imageUrl: imageUrl || '',
  }
}

module.exports = {
  DEFAULT_TITLE: DEFAULT_TITLE,
  DEFAULT_PATH: DEFAULT_PATH,
  message: message,
  timeline: timeline,
}
