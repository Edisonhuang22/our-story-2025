'use strict';

var CACHE_NAME = 'our-story-shell-v2';
var SHELL_ASSETS = [
  './',
  './index.html',
  './easter-egg.html',
  './manifest.webmanifest',
  './img/icons/icon-192.png',
  './img/icons/apple-touch-icon.png',
  './img/gate/china-map.svg',
  './img/gate/boy.webp',
  './img/gate/girl.webp',
  './img/hero.webp'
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
  // 只缓存同源静态外壳，Supabase API / 签名图片直连网络不拦截
  if (url.origin !== self.location.origin) return;

  var isStaticMedia = /\.(?:png|webp|svg|jpg|jpeg|ico)$/i.test(url.pathname);
  if (isStaticMedia) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  // HTML / CSS / JS / manifest 走网络优先，保证推送后立刻生效，离线时回退本地外壳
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
        if (req.mode === 'navigate') return caches.match('./index.html');
        throw new Error('offline');
      });
    })
  );
});
