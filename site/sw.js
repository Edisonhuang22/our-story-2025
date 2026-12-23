'use strict';

var CACHE_NAME = 'our-story-shell-v4-034ba884';
var SHELL_ASSETS = [
  './',
  './index.html',
  './easter-egg.html',
  './404.html',
  './manifest.webmanifest',
  './css/style.css',
  './css/mailbox.css',
  './css/egg.css',
  './js/gate.js',
  './js/vendor/supabase-2.118.0.min.js',
  './js/sync.js',
  './js/footprint.js',
  './js/gallery-editor.js',
  './js/app.js',
  './js/mailbox.js',
  './js/egg.js',
  './js/pwa.js',
  './img/icons/icon-192.png',
  './img/icons/apple-touch-icon.png',
  './img/gate/china-map.svg',
  './img/gate/boy.webp',
  './img/gate/girl.webp'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.allSettled(SHELL_ASSETS.map(function (url) { return cache.add(url); }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key !== CACHE_NAME ? caches.delete(key) : Promise.resolve();
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  // 仅缓存同源静态外壳，绝不拦截或缓存 Supabase API / 私有照片签名直链 / APK 更新包
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/supabase/') !== -1) return;
  if (url.pathname.indexOf('/app/') !== -1) return;

  var isStaticMedia = /\.(?:png|webp|svg|jpg|jpeg|ico)$/i.test(url.pathname);
  if (isStaticMedia) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return caches.match(req, { ignoreSearch: true }).then(function (fallbackCached) {
          if (fallbackCached) return fallbackCached;
          return fetch(req).then(function (res) {
            if (res && res.ok) {
              var copy = res.clone();
              caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
            }
            return res;
          });
        });
      })
    );
    return;
  }

  // HTML / CSS / JS / manifest 走网络优先，离线时精确匹配或忽略 ?v= 回退到预缓存外壳
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (cached) {
        if (cached) return cached;
        return caches.match(req, { ignoreSearch: true }).then(function (noQueryCached) {
          if (noQueryCached) return noQueryCached;
          if (req.mode === 'navigate') return caches.match('./index.html');
          throw new Error('offline');
        });
      });
    })
  );
});
