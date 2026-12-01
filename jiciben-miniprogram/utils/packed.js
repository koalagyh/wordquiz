// 压缩数据包还原模块（纯 ES5，不依赖任何微信专有接口，真机/预览/Node 行为一致）。
// 数据分包（pkgWords*/data.js、pkgDict*/dict.js）里存的是
//   module.exports = { __packed: 1, d: "<base64 文本>" }
// base64 解码 -> inflate 解压 -> UTF-8 解码 -> JSON 解析 -> 还原成原始结构。
// 这样做的原因：纯文本数据压缩后体积减半，使小程序代码包稳定落在微信上传限制内。
// 兼容性：传入的模块若不是压缩格式（没有 __packed 标记），原样返回。
var pako = require('./pako_inflate.js')

var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
var B64_INDEX = {}
for (var _i = 0; _i < 64; _i++) B64_INDEX[B64.charAt(_i)] = _i

// base64 -> 字节数组
function base64ToBytes(s) {
  var n = s.length
  var pad = 0
  if (n >= 1 && s.charAt(n - 1) === '=') pad++
  if (n >= 2 && s.charAt(n - 2) === '=') pad++
  var out = new Uint8Array(Math.floor(n / 4) * 3 - pad)
  var o = 0
  for (var i = 0; i + 3 < n; i += 4) {
    var a = B64_INDEX[s.charAt(i)], b = B64_INDEX[s.charAt(i + 1)]
    var c = B64_INDEX[s.charAt(i + 2)], d = B64_INDEX[s.charAt(i + 3)]
    if (a === undefined || b === undefined) throw new Error('packed: base64 invalid')
    out[o++] = (a << 2) | (b >> 4)
    if (c !== undefined) {
      out[o++] = ((b & 15) << 4) | (c >> 2)
      if (d !== undefined) out[o++] = ((c & 3) << 6) | d
    }
  }
  return out
}

// UTF-8 字节 -> JS 字符串（分块拼接，避免逐字符拼接的开销）
function utf8Decode(u8) {
  var parts = [], buf = '', i = 0, n = u8.length, b, cp
  while (i < n) {
    b = u8[i++]
    if (b < 0x80) buf += String.fromCharCode(b)
    else if (b < 0xE0) buf += String.fromCharCode(((b & 31) << 6) | (u8[i++] & 63))
    else if (b < 0xF0) buf += String.fromCharCode(((b & 15) << 12) | ((u8[i++] & 63) << 6) | (u8[i++] & 63))
    else {
      cp = (((b & 7) << 18) | ((u8[i++] & 63) << 12) | ((u8[i++] & 63) << 6) | (u8[i++] & 63)) - 0x10000
      buf += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 1023))
    }
    if (buf.length > 8192) { parts.push(buf); buf = '' }
  }
  if (buf) parts.push(buf)
  return parts.join('')
}

// 词库：7 列还原成 [词, 音标, 释义, 模块号, 0, {en,zh}, 三级分类]（与原始数组逐项一致）
function expandWords(p) {
  var w = p.w, n = w.length, out = new Array(n)
  for (var i = 0; i < n; i++) {
    out[i] = [w[i], p.ph[i], p.m[i], p.mi[i], 0, { en: p.ex[i][0], zh: p.ex[i][1] }, p.si[i]]
  }
  return out
}

// 词典：键列表 + 各字段列 -> { 词: { 字段: 值 } }
function expandDict(p) {
  var keys = p.k, cols = p.c, out = {}, n = keys.length
  var fields = Object.keys(cols)
  for (var i = 0; i < n; i++) {
    var e = {}
    for (var f = 0; f < fields.length; f++) {
      var v = cols[fields[f]][i]
      if (v !== null) e[fields[f]] = v
    }
    out[keys[i]] = e
  }
  return out
}

// 把分包模块还原成原始数据。非压缩格式原样返回。
function unpack(mod) {
  if (!mod || typeof mod !== 'object' || !mod.__packed) return mod
  var bytes = base64ToBytes(String(mod.d || ''))
  var raw = pako.inflateRaw(bytes, { to: 'uint8array' })
  var p = JSON.parse(utf8Decode(raw))
  if (p && p.t === 'w') return expandWords(p)
  if (p && p.t === 'd') return expandDict(p)
  return p
}

module.exports = { unpack, unpacked: true }
