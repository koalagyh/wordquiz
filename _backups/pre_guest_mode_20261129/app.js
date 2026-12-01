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
        if (!user) return
        this.globalData.user = user
        if (state.hasDirty()) state.saveToCloud()
      }).catch(() => {})
    } catch (e) {}
  },
})
