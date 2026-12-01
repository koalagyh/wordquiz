const { cloud } = require('../../utils/cloud.js')
const share = require('../../utils/share.js')

const REMEMBER_KEY = 'jiciben_remember_v1'
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000

Page({
  onShareAppMessage() { return share.message() },
  onShareTimeline() { return share.timeline() },
  data: {
    view: 'login',            // login | signup
    mode: 'password',         // password | code
    phone: '', pwd: '', code: '',
    sgPhone: '', sgCode: '', sgPwd: '', sgPwd2: '',
    remember: true,
    msg: '', sgMsg: '',
    codeText: '获取验证码', codeDisabled: false,
    sgCodeText: '获取验证码', sgCodeDisabled: false,
    submitting: false, sgSubmitting: false, wxLoading: false,
  },

  onLoad() {
    this._pendingOtp = null
    this._sgOtp = null
    this._codeTimer = null
    this._sgCodeTimer = null
  },

  onUnload() {
    if (this._codeTimer) clearInterval(this._codeTimer)
    if (this._sgCodeTimer) clearInterval(this._sgCodeTimer)
  },

  // ---- 输入 ----
  onPhone(e) { this.setData({ phone: e.detail.value, msg: '' }); this._pendingOtp = null },
  onPwd(e) { this.setData({ pwd: e.detail.value, msg: '' }) },
  onCode(e) { this.setData({ code: e.detail.value, msg: '' }) },
  onSgPhone(e) { this.setData({ sgPhone: e.detail.value, sgMsg: '' }); this._sgOtp = null },
  onSgPwd(e) { this.setData({ sgPwd: e.detail.value, sgMsg: '' }) },
  onSgPwd2(e) { this.setData({ sgPwd2: e.detail.value, sgMsg: '' }) },
  onSgCode(e) { this.setData({ sgCode: e.detail.value, sgMsg: '' }) },
  toggleRemember() { this.setData({ remember: !this.data.remember }) },
  switchMode(e) {
    const v = e.currentTarget.dataset.v
    if (v === this.data.mode) return
    this._pendingOtp = null
    if (this._codeTimer) { clearInterval(this._codeTimer); this._codeTimer = null; this.setData({ codeText: '获取验证码', codeDisabled: false }) }
    this.setData({ mode: v, msg: '' })
  },
  toSignup() { this.setData({ view: 'signup', sgMsg: '' }) },
  toLogin() { this.setData({ view: 'login', msg: '' }) },

  // 不登录，回去继续以游客身份使用
  skipLogin() {
    const pages = getCurrentPages()
    if (pages.length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/index/index' })
  },

  _validPhone(p) { return /^1\d{10}$/.test(p) },

  // ---- 微信一键登录 ----
  wxLogin() {
    if (this.data.wxLoading) return
    this.setData({ wxLoading: true, msg: '' })
    const self = this
    wx.login({
      success(res) {
        if (!res.code) { self.setData({ wxLoading: false, msg: '微信登录失败，请重试' }); return }
        const appid = wx.getAccountInfoSync().miniProgram.appId
        cloud.auth.signInWithWechat(res.code, appid).then(r => {
          self.setData({ wxLoading: false })
          if (r && r.error) { self.setData({ msg: r.error.message || '微信登录失败，请重试' }); return }
          const session = r && r.data && (r.data.session || r.data.user) ? (r.data.session || r.data) : null
          const user = (r && r.data && r.data.user) ? r.data.user : (session && session.user)
          if (!user) { self.setData({ msg: '微信登录未完成，请重试' }); return }
          self._afterSignIn(user)
        }).catch(err => {
          self.setData({ wxLoading: false, msg: '微信登录失败，请重试' })
          console.error('[登录] 微信登录异常', (err && err.message) || '')
        })
      },
      fail(err) {
        self.setData({ wxLoading: false, msg: '微信登录失败：' + (err.errMsg || '请重试') })
      },
    })
  },

  // ---- 验证码 ----
  sendCode() {
    const phone = this.data.phone.replace(/\s/g, '')
    if (!this._validPhone(phone)) { this.setData({ msg: '请输入正确的 11 位手机号' }); return }
    this.setData({ msg: '正在发送验证码…', codeDisabled: true })
    const self = this
    cloud.auth.sendOtp({ phone }).then(sent => {
      if (sent && sent.error) { self.setData({ msg: sent.error.message || '验证码发送失败', codeDisabled: false }); return }
      self._pendingOtp = { phone, verificationId: sent.data.verificationId, isExistingUser: sent.data.isExistingUser }
      self.setData({ msg: '验证码已发送，请查收短信' })
      let left = 60
      self.setData({ codeText: left + 's 后重发' })
      self._codeTimer = setInterval(() => {
        left--
        if (left <= 0) { clearInterval(self._codeTimer); self._codeTimer = null; self.setData({ codeText: '获取验证码', codeDisabled: false }) }
        else self.setData({ codeText: left + 's 后重发' })
      }, 1000)
    }).catch(() => { this.setData({ msg: '验证码发送失败，请稍后重试', codeDisabled: false }) })
  },

  sgSendCode() {
    const phone = this.data.sgPhone.replace(/\s/g, '')
    if (!this._validPhone(phone)) { this.setData({ sgMsg: '请输入正确的 11 位手机号' }); return }
    this.setData({ sgMsg: '正在发送验证码…', sgCodeDisabled: true })
    const self = this
    cloud.auth.sendOtp({ phone }).then(sent => {
      if (sent && sent.error) { self.setData({ sgMsg: sent.error.message || '验证码发送失败', sgCodeDisabled: false }); return }
      self._sgOtp = { phone, verificationId: sent.data.verificationId, isExistingUser: sent.data.isExistingUser }
      self.setData({ sgMsg: sent.data.isExistingUser ? '该手机号已注册，请返回登录' : '验证码已发送，请查收短信' })
      let left = 60
      self.setData({ sgCodeText: left + 's 后重发' })
      self._sgCodeTimer = setInterval(() => {
        left--
        if (left <= 0) { clearInterval(self._sgCodeTimer); self._sgCodeTimer = null; self.setData({ sgCodeText: '获取验证码', sgCodeDisabled: false }) }
        else self.setData({ sgCodeText: left + 's 后重发' })
      }, 1000)
    }).catch(() => { this.setData({ sgMsg: '验证码发送失败，请稍后重试', sgCodeDisabled: false }) })
  },

  // ---- 登录 ----
  doLogin() {
    if (this.data.submitting) return
    const phone = this.data.phone.replace(/\s/g, ''), pwd = this.data.pwd, code = this.data.code.trim()
    if (!this._validPhone(phone)) { this.setData({ msg: '请输入正确的 11 位手机号' }); return }
    if (this.data.mode === 'password' && pwd.length < 6) { this.setData({ msg: '密码至少 6 位' }); return }
    this.setData({ submitting: true, msg: '正在登录…' })
    const self = this
    let task
    if (this.data.mode === 'password') {
      task = cloud.auth.signInWithPassword({ phone, password: pwd })
    } else {
      if (!this._pendingOtp || this._pendingOtp.phone !== phone) { this.setData({ submitting: false, msg: '请先获取验证码' }); return }
      if (!code) { this.setData({ submitting: false, msg: '请输入验证码' }); return }
      task = cloud.auth.verifyOtp({
        phone: this._pendingOtp.phone, verificationId: this._pendingOtp.verificationId,
        isExistingUser: this._pendingOtp.isExistingUser, token: code,
        password: this._pendingOtp.isExistingUser ? undefined : pwd,
      }).then(v => {
        if (!self._pendingOtp.isExistingUser) return { error: { message: '该手机号在小程序尚未注册（与网页/APK 账号独立）。请点右上角「注册」，或用下方微信一键登录。' } }
        return v
      })
    }
    task.then(result => {
      self.setData({ submitting: false })
      if (result && result.error) { self.setData({ msg: result.error.message || '登录失败，请重试' }); return }
      const session = result && result.data && (result.data.session || result.data.user) ? (result.data.session || result.data) : result
      const user = (result && result.data && result.data.user) ? result.data.user : (session && session.user)
      if (!user) { self.setData({ msg: '登录未完成，请重试' }); return }
      if (pwd && pwd.length >= 6) self._remember(phone, pwd)
      self._afterSignIn(user)
    }).catch(err => { self.setData({ submitting: false, msg: '登录失败：' + ((err && err.message) || '请重试') }) })
  },

  // ---- 注册 ----
  doSignup() {
    if (this.data.sgSubmitting) return
    const phone = this.data.sgPhone.replace(/\s/g, ''), code = this.data.sgCode.trim()
    const pwd = this.data.sgPwd, pwd2 = this.data.sgPwd2
    if (!this._validPhone(phone)) { this.setData({ sgMsg: '请输入正确的 11 位手机号' }); return }
    if (!this._sgOtp || this._sgOtp.phone !== phone) { this.setData({ sgMsg: '请先获取验证码' }); return }
    if (!code) { this.setData({ sgMsg: '请输入验证码' }); return }
    if (pwd.length < 6) { this.setData({ sgMsg: '密码至少 6 位' }); return }
    if (pwd !== pwd2) { this.setData({ sgMsg: '两次输入的密码不一致，请重新确认' }); return }
    if (this._sgOtp.isExistingUser) { this.setData({ sgMsg: '该手机号已注册，请返回登录' }); return }
    this.setData({ sgSubmitting: true, sgMsg: '正在注册…' })
    const self = this
    cloud.auth.verifyOtp({
      phone: this._sgOtp.phone, verificationId: this._sgOtp.verificationId,
      isExistingUser: false, token: code, password: pwd,
    }).then(v => {
      self.setData({ sgSubmitting: false })
      if (v && v.error) { self.setData({ sgMsg: v.error.message || '注册失败，请重试' }); return }
      const session = v && v.data && (v.data.session || v.data.user) ? (v.data.session || v.data) : v
      const user = (v && v.data && v.data.user) ? v.data.user : (session && session.user)
      if (!user) { self.setData({ sgMsg: '注册未完成，请重试' }); return }
      self._remember(phone, pwd)
      self.setData({ view: 'login' })
      self._afterSignIn(user)
    }).catch(err => { self.setData({ sgSubmitting: false, sgMsg: '注册失败：' + ((err && err.message) || '请重试') }) })
  },

  // ---- 免登录凭证 ----
  _remember(phone, pwd) {
    if (!this.data.remember) { try { wx.removeStorageSync(REMEMBER_KEY) } catch (e) {} ; return }
    try {
      const enc = () => { try { return wx.base64ToArrayBuffer ? pwd : pwd } catch (e) { return pwd } }
      wx.setStorageSync(REMEMBER_KEY, { p: phone, s: enc(), t: Date.now() })
    } catch (e) {}
  },
  clearRemember() { try { wx.removeStorageSync(REMEMBER_KEY) } catch (e) {} },

  _afterSignIn(user) {
    getApp().globalData.user = user
    getApp().resetSession()
    require('../../utils/state.js').setLoggedIn(true)
    wx.reLaunch({ url: '/pages/index/index' })
  },
})
