/* 单词测验 PWA — Service Worker
   策略：
   - 静态资源（HTML/CSS/JS/图标/manifest）：预缓存 + 更新时cache；
     HTML 采用 network-first 保证发版后能拿到最新页面，离线回退缓存。
   - 云服务 API / 第三方请求：一律直连网络，永不缓存（保证登录与同步数据实时）。 */
var CACHE = 'wordquiz-v56';
var PRECACHE = [
  './',
  './index.html',
  './words.js?v=40',
  './dict-test.html',
  './dict-version.json',
  './sentencepack.js',
  './sentence.js',
  './dictdata0.js',
  './dictdata1.js',
  './dictdata2.js',
  './dictdata3.js',
  './dictdata4.js',
  './dictdata5.js',
  './cloud-sdk.global.js',
  './xlsx.full.min.js',
  './manifest.json',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function(c){
    return c.addAll(PRECACHE).catch(function(){ /* 单个失败不阻断安装 */ });
  }));
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if(k !== CACHE) return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function isStatic(url){
  if(url.origin !== self.location.origin) return false;
  var p = url.pathname.toLowerCase();
  // 只缓存白名单后缀与根路径，其他（含 .cloud/ 云服务接口）一律不碰
  if(p === '/' || p === '/index.html' || /\/$/.test(p)) return true;
  return /\.(html|js|css|json|webmanifest|png|svg|ico|woff2?)$/.test(p);
}

self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  var url = new URL(req.url);
  if(!isStatic(url)) return; // 云服务 API / 外部资源：浏览器直连

  // HTML 导航：network-first
  if(req.mode === 'navigate' || url.pathname === '/' || /index\.html$/.test(url.pathname)){
    e.respondWith(
      fetch(req, {cache:'reload'}).then(function(res){
        if(res && res.ok){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put('./index.html', copy); });
        }
        return res;
      }).catch(function(){
        return caches.match('./index.html').then(function(r){
          return r || caches.match('./');
        });
      })
    );
    return;
  }

  // 其余静态资源：stale-while-revalidate
  e.respondWith(
    caches.match(req).then(function(hit){
      var net = fetch(req).then(function(res){
        if(res && res.ok){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(req, copy); });
        }
        return res;
      }).catch(function(){ return hit; });
      return hit || net;
    })
  );
});
