const { cloud } = require('./utils/cloud.js')

App({
  globalData: {
    appName: '记词本',
    version: '1.0.10',
    user: null,
  },

  ensureSession() {
    if (!this.sessionPromise) {
      this.sessionPromise = cloud.auth.getSession()
    }
    return this.sessionPromise
  },

  onLaunch() {
    // iOS 上 innerAudioContext 默认遵守侧边静音拨片：静音键打开时，点喇叭完全没声音。
    // 学习和词典的发音都是用户主动点击触发的，明确不受静音键影响。
    try {
      if (typeof wx.setInnerAudioOption === 'function') {
        wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: true, speakerOn: true })
      }
    } catch (e) {}
  },

  resetSession() {
    this.sessionPromise = null
  },

  // 切后台前把未同步的改动补传一次；回到前台再补一次并静默续期
  onHide() {
    try {
      const state = require('./utils/state.js')
      if (state.hasDirty()) state.saveToCloud()
    } catch (e) {}
  },

  onShow() {
    try {
      const state = require('./utils/state.js')
      state.recoverUser().then(user => {
        // 没有恢复出账号 = 游客：不标记登录态，state.js 不会发起任何联网推送
        state.setLoggedIn(!!user)
        if (!user) { this.globalData.user = null; return }
        this.globalData.user = user
        if (state.hasDirty()) state.saveToCloud()
      }).catch(() => {})
    } catch (e) {}
  },
})
