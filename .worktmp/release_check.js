// 发布前只读体检：页面完整性、WXML 配对/事件绑定、分享方法、分包引用、强制登录跳转、版本号
// 用法: node .worktmp/release_check.js <小程序目录>
const fs = require('fs'), path = require('path')
const root = process.argv[2]
const rd = p => fs.readFileSync(path.join(root, p), 'utf8')
const app = JSON.parse(rd('app.json'))
let fail = 0
const ok = (c, m) => { console.log((c ? '  PASS  ' : '  FAIL  ') + m); if (!c) fail++ }
const pages = app.pages.slice()
;(app.subPackages || []).forEach(sp => sp.pages.forEach(p => pages.push(sp.root.replace(/\/$/, '') + '/' + p)))

console.log('[1] 页面文件完整性（' + pages.length + ' 页）')
pages.forEach(p => {
  const miss = ['js', 'json', 'wxml'].filter(ext => !fs.existsSync(path.join(root, p + '.' + ext)))
  ok(!miss.length, p + (miss.length ? '  缺少: ' + miss.join(',') : '  js/json/wxml 齐全'))
})

console.log('[2] 首页是启动页且无强制登录')
ok(app.pages[0] === 'pages/index/index', 'app.pages[0] = ' + app.pages[0])
const idx = rd('pages/index/index.js')
ok(!/reLaunch\(\{[^}]*login/.test(idx) && !/redirectTo\(\{[^}]*login/.test(idx) && !/switchTab/.test(idx), '首页没有任何跳转到登录页的 reLaunch/redirectTo')
ok(/goLogin\(\)\s*\{\s*wx\.navigateTo/.test(idx), '登录入口是用户主动点击后 navigateTo（可返回）')
const lg = rd('pages/login/login.js')
ok(/skipLogin/.test(lg) && /暂不登录/.test(rd('pages/login/login.wxml')), '登录页有「暂不登录」返回入口')
ok(!/getPhoneNumber|getUserProfile|getUserInfo|chooseAvatar|nickname/.test(rd('pages/index/index.wxml') + rd('pages/login/login.wxml')), '首页/登录页没有手机号、头像、昵称授权按钮')

console.log('[3] WXML 配对与事件绑定')
const VOID = new Set(['input', 'image', 'icon', 'import', 'include', 'wxs', 'progress', 'slider', 'switch', 'checkbox', 'radio', 'textarea', 'camera', 'live-player', 'live-pusher', 'canvas', 'map', 'video', 'audio', 'web-view'])
pages.forEach(p => {
  const src = rd(p + '.wxml')
  const stack = []
  let bad = null
  const re = /<\/?([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g
  let m
  while ((m = re.exec(src))) {
    const full = m[0], tag = m[1]
    if (full.startsWith('</')) {
      const top = stack.pop()
      if (top !== tag) { bad = '闭合不匹配: 期望 </' + top + '> 实际 </' + tag + '>'; break }
    } else if (!full.endsWith('/>') && !VOID.has(tag)) stack.push(tag)
  }
  if (!bad && stack.length) bad = '未闭合: ' + stack.join(',')
  ok(!bad, p + '.wxml ' + (bad || '标签配对正确'))
  const js = rd(p + '.js')
  const methods = new Set()
  js.replace(/^\s{2}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm, (x, n) => { methods.add(n); return x })
  js.replace(/^\s{2}([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/gm, (x, n) => { methods.add(n); return x })
  const handlers = new Set()
  src.replace(/\b(?:bind|catch|capture-bind|capture-catch|mut-bind)[:]?[A-Za-z]+\s*=\s*["']([A-Za-z_$][\w$]*)["']/g, (x, fn) => { handlers.add(fn); return x })
  const miss = [...handlers].filter(h => !methods.has(h))
  ok(!miss.length, p + '.wxml ' + (miss.length ? '绑定了不存在的方法: ' + miss.join(',') : handlers.size + ' 个事件处理函数都存在'))
  // 分包占位页（pages/blank/blank）只是为满足「分包至少含一个页面」的规则，没有任何入口会打开，不要求分享方法
  if (/\/pages\/blank\/blank$/.test(p)) { console.log('  SKIP  ' + p + '  分包占位页，无入口可达'); return }
  ok(/onShareAppMessage\s*\(/.test(js) && /onShareTimeline\s*\(/.test(js), p + ' 转发 + 朋友圈分享方法齐全')
})

console.log('[4] 分包引用方式（主包不得静态同步 require 分包）')
const walk = (d, out = []) => { fs.readdirSync(d).forEach(n => { const q = path.join(d, n); if (n === 'node_modules') return; fs.statSync(q).isDirectory() ? walk(q, out) : out.push(q) }); return out }
const subRoots = (app.subPackages || []).map(s => s.root.replace(/\/$/, ''))
const mainJs = walk(root).filter(f => /\.js$/.test(f) && !subRoots.some(r => path.relative(root, f).replace(/\\/g, '/').startsWith(r + '/')) && !/workbuddy-cloud-sdk|workbuddy-data-access|workbuddy-cloud-diagnostics|xlsx\.mini/.test(f))
mainJs.forEach(f => {
  const rel = path.relative(root, f).replace(/\\/g, '/')
  const src = fs.readFileSync(f, 'utf8')
  const hits = []
  src.replace(/require\(\s*(['"])([^'"]+)\1\s*\)/g, (x, q, p) => { if (/pkg(Words|Dict|Import)\d*\//.test(p)) hits.push(p); return x })
  ok(!hits.length, rel + (hits.length ? '  静态同步引用了分包: ' + hits.join(' ') : '  无静态分包 require（走 require.async + 运行时回退）'))
})

console.log('[5] 分包数据路径能否解析到真实文件（相对引用文件本身）')
mainJs.forEach(f => {
  const rel = path.relative(root, f).replace(/\\/g, '/')
  if (!/require\.async/.test(fs.readFileSync(f, 'utf8'))) return
  const src = fs.readFileSync(f, 'utf8')
  const paths = []
  // 只检查字符串字面量路径（拼接写法本身就解析不了，单列一条）
  src.replace(/(['"])(\.\.\/[^'"]*pkg(?:Words|Dict|Import)\d*\/[^'"]+)\1/g, (x, q, p) => { paths.push(p); return x })
  const bad = paths.filter(p => !fs.existsSync(path.resolve(path.dirname(f), p)))
  ok(paths.length > 0 && !bad.length, rel + (paths.length ? '  ' + paths.length + ' 条分包路径' + (bad.length ? '  解析失败: ' + bad.join(' ') : '全部存在') : '  未找到分包路径字面量'))
  const concat = /require\.async\s*\(\s*['"][^'"]*['"]\s*\+/.test(src)
  ok(!concat, rel + (concat ? '  require.async 使用了拼接路径（真机解析不到）' : '  require.async 全部为静态路径'))
})

console.log('[6] 其它')
ok(!app.preloadRule, 'app.json 无 preloadRule（历史 80058 根因）')
ok(!app.tabBar, '无 tabBar（无需图标文件）')
const types = {}
walk(root).forEach(f => { const e = path.extname(f); types[e || '(none)'] = (types[e || '(none)'] || 0) + 1 })
ok(Object.keys(types).every(t => ['.js', '.json', '.wxml', '.wxss'].includes(t)), '文件类型仅 ' + Object.keys(types).join(' '))
const sizeOf = r => walk(path.join(root, r)).reduce((m, f) => m + fs.statSync(f).size, 0)
const subSizes = subRoots.map(r => [r, sizeOf(r)])
const pkgBytes = subSizes.reduce((n, x) => n + x[1], 0)
const allBytes = walk(root).reduce((m, f) => m + fs.statSync(f).size, 0)
const maxSub = subSizes.slice().sort((a, b) => b[1] - a[1])[0]
console.log('  INFO  源码体积: 主包 ' + ((allBytes - pkgBytes) / 1024).toFixed(0) + 'KB, 最大单分包 ' + maxSub[0] + ' ' + (maxSub[1] / 1024).toFixed(0) + 'KB, 总包 ' + (allBytes / 1048576).toFixed(2) + 'MB（未压缩；历史同量级 8.2MB 可上传）')
ok(maxSub[1] < 2 * 1024 * 1024, '所有分包源码均低于 2048KB')
ok(/version:\s*'1\.0\.\d+'/.test(rd('app.js')), '版本号 ' + (rd('app.js').match(/version:\s*'([^']+)'/) || [])[1])
const pc = JSON.parse(rd('project.config.json'))
const ig = JSON.stringify((pc.packOptions || {}).ignore || [])
ok(/node_modules/.test(ig), 'project.config.json 已忽略 node_modules')
ok(Array.isArray(JSON.parse(rd('.wbapp_1yxjmTVOp52tt48HPNdutP.privacy.json'))), '隐私声明文件存在且为合法数组')

console.log(fail ? '\n结论: ' + fail + ' 项未通过' : '\n结论: 全部通过')
process.exit(fail ? 1 : 0)
