// 只读诊断：用 WorkBuddy 自带的微信官方 miniprogram-ci 在本地编译一份工程副本，
// 量出微信上传时实际看到的「每个分包编译后体积」。不上传、不联网提交。
const path = require('path')
const fs = require('fs')

const CI_DIR = 'C:/Users/wangg/.workbuddy/binaries/node/miniprogram-ci/2.1.31/node_modules/miniprogram-ci'
const projectPath = process.argv[2]
if (!projectPath) { console.error('用法: node ci_compile_check.js <工程目录>'); process.exit(2) }

// 必须用 dist/ci/index.js 这个入口的 Project + getCompiledResult（两者配套），
// 顶层 dist/index.js 导出的是另一套不含文件系统方法的工程类。
const ci = require(path.join(CI_DIR, 'dist/ci/index.js'))
const LIMIT = 2 * 1024 * 1024

function mb(n) { return (n / 1024).toFixed(1) + ' KB' }

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) walk(p, base, out)
    else out.push({ file: path.relative(base, p).replace(/\\/g, '/'), size: st.size })
  }
  return out
}

function groupByPackage(files, subRoots) {
  const groups = { '(主包)': 0 }
  subRoots.forEach(r => { groups[r] = 0 })
  let total = 0
  for (const f of files) {
    const root = subRoots.find(r => f.file === r || f.file.startsWith(r + '/'))
    const key = root || '(主包)'
    groups[key] = (groups[key] || 0) + f.size
    total += f.size
  }
  return { groups, total }
}

function report(title, files, subRoots) {
  const { groups, total } = groupByPackage(files, subRoots)
  console.log('\n=== ' + title + ' ===')
  let over = 0
  Object.keys(groups).forEach(k => {
    const flag = groups[k] > LIMIT ? '  <!! 超过 2048KB' : ''
    if (groups[k] > LIMIT) over++
    console.log('  ' + k.padEnd(14) + mb(groups[k]).padStart(12) + flag)
  })
  console.log('  ' + '合计'.padEnd(12) + mb(total).padStart(14))
  return over
}

;(async () => {
  try {
    const project = new ci.Project({
      appid: 'touristappid',
      type: 'miniProgram',
      projectPath,
      privateKey: 'unused-for-local-compile',
      ignores: ['node_modules/**/*']
    })
    const appJson = JSON.parse(fs.readFileSync(path.join(projectPath, 'app.json'), 'utf8'))
    const subRoots = (appJson.subPackages || appJson.subpackages || []).map(s => s.root.replace(/\/$/, ''))

    // 1) 磁盘源码体积（对照）
    const srcFiles = walk(projectPath, projectPath, []).filter(f => f.file !== 'project.config.json' && f.file !== 'project.private.config.json')
    report('磁盘源码体积（对照）', srcFiles, subRoots)

    // 2) 微信上传工具编译后的体积
    // 2.1.x 的签名: getCompiledResult({ project, setting, onProgressUpdate, threads, includedMap }, 可选输出zip路径)
    const result = await ci.getCompiledResult({
      project,
      setting: { es6: true, es7: true, minify: true, minifyJS: true, minifyWXML: true, minifyWXSS: true, autoPrefixWXSS: true },
      onProgressUpdate: () => {}
    })
    const compiled = Object.keys(result).map(k => ({ file: k.replace(/^\//, ''), size: Buffer.isBuffer(result[k]) ? result[k].length : Buffer.byteLength(String(result[k])) }))
    const over = report('微信官方上传工具编译后体积（上传时实际判定依据）', compiled, subRoots)
    console.log('\n结论: ' + (over ? '有 ' + over + ' 个包超过单包 2048KB 上限' : '所有包均在 2048KB 上限内'))
    process.exit(0)
  } catch (e) {
    console.error('\n编译失败:', e && (e.stack || e.message || JSON.stringify(e)))
    process.exit(1)
  }
})()
