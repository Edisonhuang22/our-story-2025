'use strict';

(function initStorySync() {
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('[storySync] supabase 未加载，进入降级模式');
    installOfflineFallback('同步服务没有加载成功，请刷新页面重试。');
    return;
  }

  function installOfflineFallback(message) {
    var listeners = [];
    function notify() {
      listeners.forEach(function (listener) { listener(null, null); });
    }
    function unreachable() {
      return Promise.reject(new Error(message));
    }
    function notice() {
      var target = document.getElementById('gallery-error') || document.getElementById('mailbox-status');
      if (target) target.textContent = message;
      else if (window.console) console.warn('[storySync] ' + message);
    }
    window.storySync = {
      offline: true,
      getRole: function () { return null; },
      getUserId: function () { return null; },
      hasCachedSession: function () { return false; },
      openAuth: function () { notice(); },
      onAuthChange: function (listener) { listeners.push(listener); listener(null, null); },
      load: unreachable,
      save: unreachable,
      togglePerspectiveStamp: unreachable,
      onPerspectiveChange: function () {},
      onGalleryChange: function () {},
      loadGallery: unreachable,
      getHeroPhotoUrl: function () { return Promise.resolve(''); },
      galleryPhotoUrl: function () { return ''; },
      letterPhotoUrl: function () { return ''; },
      refreshSignedUrls: function () { return Promise.resolve({}); },
      refreshLetterSignedUrls: function () { return Promise.resolve({}); },
      saveGalleryEntry: unreachable,
      deleteGalleryEntry: unreachable,
      softDeleteGalleryMemory: unreachable,
      restoreGalleryMemory: unreachable,
      uploadGalleryPhoto: unreachable,
      uploadGalleryPhotoLegacy: unreachable,
      updateGalleryPhotoMeta: unreachable,
      reorderGalleryPhotos: unreachable,
      setStaticGalleryPhotoHidden: unreachable,
      deleteGalleryPhoto: unreachable,
      purgeGalleryMemory: unreachable,
      loadMailbox: unreachable,
      saveLetter: unreachable,
      markLetterRead: unreachable,
      softDeleteLetter: unreachable,
      restoreLetter: unreachable,
      deleteLetter: unreachable,
      uploadLetterPhoto: unreachable,
      removeLetterPhoto: unreachable,
      downloadLetterPhoto: unreachable,
      checkUnreadLetters: function () { return Promise.resolve(0); },
      exportAllDataZip: unreachable,
      onMailboxChange: function () {},
      compressImage: function (file) { return Promise.resolve(file); },
      compressImagePair: function (file) { return Promise.resolve({ mainBlob: file, thumbBlob: file }); },
      formatError: function (error) { return (error && error.message) || message; },
      notify: notify
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', notice);
    } else {
      notice();
    }
  }

  var DIRECT_SUPABASE_URL = 'https://ewqxttklaaqxybldaklc.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_HzCozccJE_h16H9Mhepibw_yC1Q6TIY';

  function resolveSupabaseBaseUrl() {
    try {
      var meta = document.querySelector('meta[name="story-supabase-url"]');
      if (meta && meta.content) {
        var val = meta.content.trim();
        if (val.startsWith('/')) return location.origin + val.replace(/\/+$/, '');
        if (/^https?:\/\//i.test(val)) return val.replace(/\/+$/, '');
      }
      var custom = localStorage.getItem('story-supabase-proxy-url');
      if (custom && /^https?:\/\//i.test(custom)) return custom.replace(/\/+$/, '');
    } catch (e) {}
    return DIRECT_SUPABASE_URL;
  }

  var SUPABASE_BASE_URL = resolveSupabaseBaseUrl();
  var IS_PROXY_MODE = SUPABASE_BASE_URL !== DIRECT_SUPABASE_URL;

  function rewriteSignedUrl(url) {
    if (!url || !IS_PROXY_MODE) return url || '';
    if (url.indexOf(DIRECT_SUPABASE_URL) === 0) {
      return SUPABASE_BASE_URL + url.slice(DIRECT_SUPABASE_URL.length);
    }
    return url;
  }

  var client = window.supabase.createClient(SUPABASE_BASE_URL, SUPABASE_KEY);
  var currentUser = null;
  var currentRole = null;
  var unreadLetterCount = 0;
  var listeners = [];
  var perspectiveChannel = null;
  var mailboxChannel = null;
  var galleryChannel = null;

  // ---------- 本地缓存键名统一声明（退出登录时一键销毁，杜绝公用设备残留 24h 签名直链） ----------
  var SIGNED_CACHE_KEY = 'story-signed-urls-cache-v4';
  var LETTER_SIGNED_CACHE_KEY = 'story-letter-signed-urls-cache-v1';
  var GALLERY_OFFLINE_CACHE_KEY = 'story-gallery-offline-cache-v1';
  var MAILBOX_OFFLINE_CACHE_KEY = 'story-mailbox-offline-cache-v1';
  var ROLE_CACHE_KEY = 'story-last-role-v1';

  var signedUrls = new Map();
  var letterSignedUrls = new Map();

  function loadUrlMapFromStorage(storageKey, targetMap) {
    try {
      localStorage.removeItem('story-signed-urls-cache-v2');
      localStorage.removeItem('story-signed-urls-cache-v3');
      var raw = localStorage.getItem(storageKey);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      var now = Date.now();
      if (parsed && typeof parsed === 'object') {
        Object.keys(parsed).forEach(function (path) {
          var item = parsed[path];
          if (item && item.url && item.expiresAt > now + 7200000) {
            targetMap.set(path, { url: rewriteSignedUrl(item.url), expiresAt: item.expiresAt });
          }
        });
      }
    } catch (e) {}
  }

  function saveUrlMapToStorage(storageKey, sourceMap) {
    try {
      var record = {};
      sourceMap.forEach(function (entry, path) {
        if (entry && entry.url && entry.expiresAt) {
          record[path] = { url: entry.url, expiresAt: entry.expiresAt };
        }
      });
      localStorage.setItem(storageKey, JSON.stringify(record));
    } catch (e) {}
  }

  loadUrlMapFromStorage(SIGNED_CACHE_KEY, signedUrls);
  loadUrlMapFromStorage(LETTER_SIGNED_CACHE_KEY, letterSignedUrls);

  function clearSensitiveLocalCaches() {
    signedUrls.clear();
    letterSignedUrls.clear();
    unreadLetterCount = 0;
    try {
      localStorage.removeItem(SIGNED_CACHE_KEY);
      localStorage.removeItem(LETTER_SIGNED_CACHE_KEY);
      localStorage.removeItem(GALLERY_OFFLINE_CACHE_KEY);
      localStorage.removeItem(MAILBOX_OFFLINE_CACHE_KEY);
      localStorage.removeItem(ROLE_CACHE_KEY);
      localStorage.removeItem('story-signed-urls-cache-v2');
      localStorage.removeItem('story-signed-urls-cache-v3');
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent('story-clear-sensitive-cache'));
    } catch (e) {}
    try {
      if (window.indexedDB) {
        indexedDB.deleteDatabase('story-mailbox-photos');
      }
    } catch (e) {}
  }

  function hasCachedSession() {
    try {
      if (currentRole) return true;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && /^sb-.*-auth-token$/.test(k)) {
          var v = localStorage.getItem(k);
          if (v && v.indexOf('access_token') !== -1) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  var ready = client.auth.getSession().then(function (result) {
    return setUser(result.data && result.data.session && result.data.session.user);
  }).catch(function () {
    return null;
  });

  async function resolveRole(user) {
    if (!user) return null;
    try {
      var result = await client.rpc('story_member_role');
      if (result.error) {
        console.warn('读取成员身份失败：', result.error);
        return undefined;
      }
      return result.data || null;
    } catch (error) {
      console.warn('读取成员身份异常：', error);
      return undefined;
    }
  }

  // ---------- 右下角防误触账号胶囊 + 轻量功能菜单 ----------
  var accountWrap = document.createElement('div');
  accountWrap.className = 'sync-account-wrap';
  var button = document.createElement('button');
  button.className = 'sync-account';
  button.type = 'button';
  button.hidden = true;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');

  var menu = document.createElement('div');
  menu.className = 'sync-account-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  var isMailboxPage = location.pathname.indexOf('easter-egg.html') !== -1;
  var androidBridge = window.OurStoryAndroid || null;
  var hasNativeUpdater = Boolean(androidBridge && typeof androidBridge.checkForAppUpdate === 'function');
  var hasLegacyAndroidShell = Boolean(androidBridge && !hasNativeUpdater);
  var nativeAppVersionLabel = '';
  if (hasNativeUpdater && typeof androidBridge.getAppVersionInfo === 'function') {
    try {
      var vInfo = JSON.parse(androidBridge.getAppVersionInfo() || '{}');
      if (vInfo && vInfo.versionName) nativeAppVersionLabel = ' (v' + vInfo.versionName + ')';
    } catch (e) {}
  }
  menu.innerHTML =
    '<div class="sync-menu-header" id="sync-menu-role"></div>' +
    (isMailboxPage
      ? '<a class="sync-menu-item" role="menuitem" href="index.html">🏠 回到回忆首页</a>'
      : '<a class="sync-menu-item" role="menuitem" href="easter-egg.html" id="sync-menu-mailbox"><span>💌 我们的信箱</span><span class="sync-unread-pill" id="sync-menu-unread" hidden></span></a>') +
    '<button class="sync-menu-item" role="menuitem" type="button" id="sync-menu-replay-gate">🗺️ 重温江西会合</button>' +
    '<button class="sync-menu-item" role="menuitem" type="button" id="sync-menu-export">📦 导出全部备份 (ZIP)</button>' +
    (hasNativeUpdater
      ? '<button class="sync-menu-item" role="menuitem" type="button" id="sync-menu-app-update">🔄 检查软件更新' + nativeAppVersionLabel + '</button>'
      : (hasLegacyAndroidShell
        ? '<a class="sync-menu-item" role="menuitem" href="app/ourstory-latest.apk" download>🔄 下载新版安装包</a>'
        : '')) +
    '<p class="sync-menu-progress" id="sync-menu-progress" role="status" hidden></p>' +
    '<div class="sync-menu-divider"></div>' +
    '<button class="sync-menu-item is-danger" role="menuitem" type="button" id="sync-menu-signout">🚪 退出登录</button>';

  accountWrap.appendChild(menu);
  accountWrap.appendChild(button);
  document.body.appendChild(accountWrap);

  function closeAccountMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }

  function toggleAccountMenu() {
    if (!currentRole) {
      openAuth();
      return;
    }
    var nextOpen = menu.hidden;
    menu.hidden = !nextOpen;
    button.setAttribute('aria-expanded', String(nextOpen));
  }

  button.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleAccountMenu();
  });

  document.addEventListener('click', function (e) {
    if (!menu.hidden && !accountWrap.contains(e.target)) {
      closeAccountMenu();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menu.hidden) {
      closeAccountMenu();
      button.focus();
    }
  });

  menu.querySelector('#sync-menu-replay-gate').addEventListener('click', function () {
    closeAccountMenu();
    if (typeof window.storyReplayGate === 'function') {
      window.storyReplayGate();
    }
  });

  var exportBtn = menu.querySelector('#sync-menu-export');
  var exportProgress = menu.querySelector('#sync-menu-progress');
  exportBtn.addEventListener('click', async function () {
    if (exportBtn.disabled) return;
    exportBtn.disabled = true;
    exportProgress.hidden = false;
    exportProgress.textContent = '正在整理数据与照片…';
    try {
      await exportAllDataZip(function (msg) {
        exportProgress.textContent = msg;
      });
      exportProgress.textContent = '备份 ZIP 已开始下载 ✓';
      setTimeout(function () {
        exportProgress.hidden = true;
      }, 3200);
    } catch (err) {
      exportProgress.textContent = '导出失败：' + formatSyncError(err);
    } finally {
      exportBtn.disabled = false;
    }
  });

  var appUpdateBtn = menu.querySelector('#sync-menu-app-update');
  if (appUpdateBtn && hasNativeUpdater) {
    appUpdateBtn.addEventListener('click', function () {
      closeAccountMenu();
      try {
        window.OurStoryAndroid.checkForAppUpdate();
      } catch (e) {
        window.alert('无法启动更新检查：' + formatSyncError(e));
      }
    });
  }

  menu.querySelector('#sync-menu-signout').addEventListener('click', async function () {
    closeAccountMenu();
    if (!window.confirm('确定要退出登录吗？\n退出后将自动清理本机缓存的照片链接与离线数据。')) {
      return;
    }
    clearSensitiveLocalCaches();
    try {
      await client.auth.signOut();
    } catch (e) {}
    await setUser(null);
  });

  // ---------- 登录与重置密码弹窗 ----------
  var dialog = document.createElement('dialog');
  dialog.className = 'sync-dialog';
  dialog.innerHTML = '<button class="sync-close" type="button" aria-label="关闭登录窗口">×</button>' +
    '<p class="gallery-kicker">OUR SHARED SPACE</p><h2>登录后同步回忆和信箱</h2>' +
    '<form id="sync-auth-form"><label>邮箱<input id="sync-email" type="email" autocomplete="email" required></label>' +
    '<label>密码<input id="sync-password" type="password" autocomplete="current-password" minlength="8" required></label>' +
    '<div class="sync-actions"><button class="small-btn" type="submit">登录</button><button class="sync-link" id="sync-signup" type="button">第一次使用，注册</button><button class="sync-link" id="sync-forgot" type="button">忘记密码？</button></div>' +
    '<p id="sync-status" role="status"></p></form>';
  document.body.appendChild(dialog);

  var resetDialog = document.createElement('dialog');
  resetDialog.className = 'sync-dialog';
  resetDialog.innerHTML = '<button class="sync-close" type="button" aria-label="关闭重置密码窗口">×</button>' +
    '<p class="gallery-kicker">RESET PASSWORD</p><h2>换一个新密码</h2>' +
    '<p class="sync-intro">设置好之后会自动登录，之前登录的设备需要重新登录一次。</p>' +
    '<form id="sync-reset-form"><label>新密码<input id="sync-new-password" type="password" autocomplete="new-password" minlength="8" required></label>' +
    '<div class="sync-actions"><button class="small-btn" type="submit">保存新密码</button></div>' +
    '<p id="sync-reset-status" role="status"></p></form>';
  document.body.appendChild(resetDialog);

  var form = dialog.querySelector('#sync-auth-form');
  var email = dialog.querySelector('#sync-email');
  var password = dialog.querySelector('#sync-password');
  var status = dialog.querySelector('#sync-status');

  function notify() {
    listeners.forEach(function (listener) { listener(currentUser, currentRole); });
    window.dispatchEvent(new CustomEvent('story-auth-change', { detail: { user: currentUser, role: currentRole } }));
  }

  function updateUnreadUi(count) {
    unreadLetterCount = Math.max(0, Number(count) || 0);
    var pill = menu.querySelector('#sync-menu-unread');
    if (pill) {
      pill.hidden = unreadLetterCount === 0;
      pill.textContent = unreadLetterCount + ' 封新信';
    }
    updateButton();
    try {
      window.dispatchEvent(new CustomEvent('story-unread-letters', { detail: { count: unreadLetterCount } }));
    } catch (e) {}
  }

  function updateButton() {
    button.hidden = !currentRole;
    if (!currentRole) {
      closeAccountMenu();
      button.textContent = '登录以同步回忆和信箱';
      button.classList.remove('is-signed-in');
      button.classList.remove('has-unread');
      return;
    }
    var headerEl = menu.querySelector('#sync-menu-role');
    if (headerEl) headerEl.textContent = '当前登录：' + currentRole;
    button.innerHTML = '';
    var label = document.createElement('span');
    label.textContent = '「' + currentRole + '」 ▾';
    button.appendChild(label);
    if (unreadLetterCount > 0 && !isMailboxPage) {
      var dot = document.createElement('span');
      dot.className = 'sync-account-dot';
      dot.setAttribute('aria-label', unreadLetterCount + ' 封未读新信');
      dot.textContent = String(unreadLetterCount);
      button.appendChild(dot);
      button.classList.add('has-unread');
    } else {
      button.classList.remove('has-unread');
    }
    button.classList.add('is-signed-in');
    button.title = '展开账号与空间菜单';
  }

  async function setUser(user) {
    var previousUserId = currentUser && currentUser.id;
    currentUser = user || null;
    if (!currentUser) {
      currentRole = null;
    } else {
      var resolved = await resolveRole(currentUser);
      if (resolved === undefined) {
        // 断网冷启动时若本地有同一账号上次验证通过的角色，允许离线查看缓存快照
        var cachedRole = null;
        try {
          var saved = JSON.parse(localStorage.getItem(ROLE_CACHE_KEY) || 'null');
          if (saved && saved.uid === currentUser.id && saved.role) cachedRole = saved.role;
        } catch (e) {}
        currentRole = (currentUser.id === previousUserId && currentRole) ? currentRole : cachedRole;
      } else {
        currentRole = resolved;
        try {
          if (resolved) {
            localStorage.setItem(ROLE_CACHE_KEY, JSON.stringify({ uid: currentUser.id, role: resolved }));
          } else {
            localStorage.removeItem(ROLE_CACHE_KEY);
          }
        } catch (e) {}
      }
    }
    document.body.classList.toggle('is-logged-in', Boolean(currentRole));
    document.documentElement.classList.toggle('is-logged-in', Boolean(currentRole));
    updateButton();
    notify();
    if (currentRole) {
      checkUnreadLetters().catch(function () {});
    }
    return currentRole;
  }

  function openAuth() {
    if (currentRole) {
      toggleAccountMenu();
      return;
    }
    status.textContent = '';
    dialog.showModal();
    email.focus();
  }

  dialog.querySelector('.sync-close').addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });

  function isNetworkFetchError(error) {
    if (!error) return false;
    var msg = String(error.message || '');
    var lower = msg.toLowerCase();
    var statusCode = Number(error.status || error.statusCode || 0);
    return (
      error.name === 'AuthRetryableFetchError' ||
      statusCode >= 500 ||
      lower.indexOf('failed to fetch') !== -1 ||
      lower.indexOf('networkerror') !== -1 ||
      lower.indexOf('load failed') !== -1 ||
      (lower.indexOf('fetch') !== -1 && lower.indexOf('error') !== -1)
    );
  }

  function formatSyncError(error) {
    if (!error) return '操作失败，请稍后重试。';
    if (isNetworkFetchError(error)) {
      return '当前网络连接不稳定或服务暂时不可达，请检查网络后重试。';
    }
    return error.message || String(error);
  }

  async function retryOnNetworkError(task, maxRetries) {
    var retries = typeof maxRetries === 'number' ? maxRetries : 2;
    var lastError;
    for (var attempt = 0; attempt <= retries; attempt++) {
      try {
        return await task();
      } catch (error) {
        lastError = error;
        if (!isNetworkFetchError(error) || attempt === retries) throw error;
        await new Promise(function (resolve) { setTimeout(resolve, attempt === 0 ? 600 : 1500); });
      }
    }
    throw lastError;
  }

  function formatAuthError(error) {
    if (!error) return '登录遇到一点问题，请稍后再试。';
    var msg = String(error.message || '');
    var lower = msg.toLowerCase();
    var statusCode = Number(error.status || 0);
    if (isNetworkFetchError(error)) {
      return '同步服务暂时连不上，请检查网络连接后稍后再试。';
    }
    if (lower.indexOf('invalid login credentials') !== -1) {
      return '邮箱或密码不对，请检查后再试。';
    }
    if (lower.indexOf('email not confirmed') !== -1) {
      return '邮箱还没有完成确认，请先去邮箱点开确认链接。';
    }
    if (lower.indexOf('user already registered') !== -1) {
      return '这个邮箱已经注册过了，直接点“登录”就行。';
    }
    if (lower.indexOf('password should be at least') !== -1) {
      return '密码长度至少需要 8 位。';
    }
    if (statusCode === 429 || lower.indexOf('rate limit') !== -1 || lower.indexOf('too many') !== -1) {
      return '操作太频繁了，请稍等一会再试。';
    }
    return msg || '登录遇到一点问题，请稍后再试。';
  }

  async function authenticate(isSignUp) {
    var address = email.value.trim().toLowerCase();
    if (!address) {
      status.textContent = '先填一下邮箱。';
      email.focus();
      return;
    }
    status.textContent = isSignUp ? '正在创建账号…' : '正在登录…';
    var result;
    try {
      result = isSignUp
        ? await client.auth.signUp({ email: address, password: password.value, options: { emailRedirectTo: location.origin + location.pathname } })
        : await client.auth.signInWithPassword({ email: address, password: password.value });
    } catch (error) {
      status.textContent = formatAuthError(error);
      return;
    }
    if (result.error) { status.textContent = formatAuthError(result.error); return; }
    if (isSignUp && !result.data.session) {
      status.textContent = '确认邮件已发出，请到邮箱点开链接后再回来登录。';
      return;
    }
    var role = await setUser(result.data.session && result.data.session.user);
    if (!role) {
      clearSensitiveLocalCaches();
      if (currentUser) await client.auth.signOut();
      status.textContent = '这个邮箱不在共同回忆的名单里。';
      return;
    }
    dialog.close();
  }
  form.addEventListener('submit', function (event) { event.preventDefault(); authenticate(false); });
  dialog.querySelector('#sync-signup').addEventListener('click', function () { authenticate(true); });

  async function requestPasswordReset() {
    var address = email.value.trim().toLowerCase();
    if (!address) {
      status.textContent = '先填一下邮箱，再点“忘记密码”。';
      email.focus();
      return;
    }
    status.textContent = '正在发送重置邮件…';
    var result;
    try {
      result = await client.auth.resetPasswordForEmail(address, {
        redirectTo: location.origin + location.pathname
      });
    } catch (error) {
      status.textContent = formatAuthError(error);
      return;
    }
    if (result.error) { status.textContent = formatAuthError(result.error); return; }
    status.textContent = '重置邮件已发出。去邮箱点开链接就能设置新密码（垃圾箱也翻一下）。';
  }
  dialog.querySelector('#sync-forgot').addEventListener('click', requestPasswordReset);

  var resetForm = resetDialog.querySelector('#sync-reset-form');
  var newPassword = resetDialog.querySelector('#sync-new-password');
  var resetStatus = resetDialog.querySelector('#sync-reset-status');
  resetDialog.querySelector('.sync-close').addEventListener('click', function () { resetDialog.close(); });
  resetDialog.addEventListener('click', function (event) { if (event.target === resetDialog) resetDialog.close(); });
  resetForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    resetStatus.textContent = '正在保存…';
    var result;
    try {
      result = await client.auth.updateUser({ password: newPassword.value });
    } catch (error) {
      resetStatus.textContent = formatAuthError(error);
      return;
    }
    if (result.error) { resetStatus.textContent = formatAuthError(result.error); return; }
    newPassword.value = '';
    resetStatus.textContent = '密码已更新。';
    setTimeout(function () { resetDialog.close(); }, 900);
  });

  // ---------- 各自视角（心声）与 V7 列级平滑降级 ----------
  var supportsSchemaV7 = true;
  var STAMP_LABELS = {
    same_here: '✦ 我也记得这个！',
    misremembered: '🐾 记错小细节啦',
    heart_flutter: '💓 看到这句偷偷心动',
    hug: '🫂 抱抱那天的我们'
  };

  function isMissingColumnError(error) {
    if (!error) return false;
    var code = String(error.code || '');
    var msg = String(error.message || '');
    return code === '42703' || code === 'PGRST204' || /column .* does not exist|could not find .* column/i.test(msg);
  }

  function stripV7EntryFields(source) {
    var copy = Object.assign({}, source);
    delete copy.place_name;
    delete copy.map_x;
    delete copy.map_y;
    return copy;
  }

  async function load(folder) {
    await ready;
    if (!currentRole) return [];
    var cols = supportsSchemaV7
      ? 'folder,author,body,blind_box,partner_stamp,updated_at'
      : 'folder,author,body,updated_at';
    var result = await client.from('memory_perspectives').select(cols).eq('folder', folder);
    if (result.error && supportsSchemaV7 && isMissingColumnError(result.error)) {
      supportsSchemaV7 = false;
      result = await client.from('memory_perspectives').select('folder,author,body,updated_at').eq('folder', folder);
    }
    if (result.error) throw result.error;
    return result.data || [];
  }

  async function save(folder, body, options) {
    await ready;
    if (!currentRole) throw new Error('请先登录');
    var trimmed = String(body || '').trim();
    if (!trimmed) {
      var del = await client.from('memory_perspectives').delete().eq('folder', folder).eq('author', currentRole);
      if (del.error) throw del.error;
      return;
    }
    var payload = { folder: folder, author: currentRole, body: trimmed };
    if (supportsSchemaV7 && options && typeof options.blindBox === 'boolean') {
      payload.blind_box = options.blindBox;
    }
    var result = await client.from('memory_perspectives').upsert(
      payload,
      { onConflict: 'folder,author' }
    );
    if (result.error && supportsSchemaV7 && isMissingColumnError(result.error)) {
      supportsSchemaV7 = false;
      delete payload.blind_box;
      result = await client.from('memory_perspectives').upsert(payload, { onConflict: 'folder,author' });
    }
    if (result.error) throw result.error;
  }

  async function togglePerspectiveStamp(folder, targetAuthor, stamp) {
    await ready;
    if (!currentRole) throw new Error('请先登录');
    var res = await client.rpc('toggle_perspective_stamp', {
      p_folder: folder,
      p_target_author: targetAuthor,
      p_stamp: stamp || null
    });
    if (res.error) throw res.error;
    return res.data || null;
  }

  function onPerspectiveChange(callback) {
    if (perspectiveChannel) client.removeChannel(perspectiveChannel);
    perspectiveChannel = client.channel('memory-perspectives')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'memory_perspectives' }, callback)
      .subscribe();
  }

  function onGalleryChange(callback) {
    if (galleryChannel) client.removeChannel(galleryChannel);
    galleryChannel = client.channel('story-gallery-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'story_gallery_entries' }, callback)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'story_gallery_photos' }, callback)
      .subscribe();
  }

  // ---------- 单次解码双输出图像压缩（消除双倍大图解码引起的手机发热与内存峰值） ----------
  function canvasToWebpOrJpeg(canvas, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) {
        if (blob && blob.size > 0 && blob.type === 'image/webp') {
          resolve(blob);
        } else {
          canvas.toBlob(function (jpegBlob) {
            resolve(jpegBlob);
          }, 'image/jpeg', Math.min(0.9, quality + 0.04));
        }
      }, 'image/webp', quality);
    });
  }

  function decodeImageSource(file) {
    if (typeof window.createImageBitmap === 'function') {
      return createImageBitmap(file).then(function (bmp) {
        return { source: bmp, width: bmp.width, height: bmp.height, close: function () { bmp.close(); } };
      }).catch(function () {
        return decodeViaImageTag(file);
      });
    }
    return decodeViaImageTag(file);
  }

  function decodeViaImageTag(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var objectUrl = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(objectUrl);
        resolve({
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          close: function () {}
        });
      };
      img.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('decode image failed'));
      };
      img.src = objectUrl;
    });
  }

  function isHeicFile(file) {
    var type = String((file && file.type) || '').toLowerCase();
    var name = String((file && file.name) || '').toLowerCase();
    return type === 'image/heic' || type === 'image/heif' || /\.hei[cf]$/.test(name);
  }

  function isVideoFile(file) {
    var type = String((file && file.type) || '').toLowerCase();
    var name = String((file && file.name) || '').toLowerCase();
    return type === 'video/mp4' || type === 'video/webm' || type === 'video/quicktime' || /\.(mp4|webm|mov)$/.test(name);
  }

  function isSupportedGalleryMedia(file) {
    var type = String((file && file.type) || '').toLowerCase();
    if (['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/webm', 'video/quicktime'].includes(type)) {
      return true;
    }
    return isHeicFile(file) || isVideoFile(file);
  }

  async function compressImagePair(file, mainMax, mainQuality, thumbMax, thumbQuality) {
    var maxMain = mainMax || 1920;
    var qMain = mainQuality || 0.82;
    var maxThumb = thumbMax || 480;
    var qThumb = thumbQuality || 0.78;
    var decoded;
    try {
      decoded = await decodeImageSource(file);
    } catch (err) {
      if (isHeicFile(file)) {
        throw new Error('当前浏览器内核暂不支持直接解码 HEIC 照片，请用苹果设备上传或先转为 JPG/PNG');
      }
      return { mainBlob: file, thumbBlob: file };
    }

    try {
      var width = decoded.width;
      var height = decoded.height;
      var maxSide = Math.max(width, height) || 1;
      var mainScale = maxSide > maxMain ? maxMain / maxSide : 1;
      var mainW = Math.max(1, Math.round(width * mainScale));
      var mainH = Math.max(1, Math.round(height * mainScale));

      var mainCanvas = document.createElement('canvas');
      mainCanvas.width = mainW;
      mainCanvas.height = mainH;
      var mainCtx = mainCanvas.getContext('2d');
      if (!mainCtx) return { mainBlob: file, thumbBlob: file };
      mainCtx.imageSmoothingEnabled = true;
      mainCtx.imageSmoothingQuality = 'high';
      mainCtx.drawImage(decoded.source, 0, 0, mainW, mainH);
      decoded.close();

      var mainBlob = (await canvasToWebpOrJpeg(mainCanvas, qMain)) || file;

      // 直接以已解码的 1920px Canvas 为源二次缩放到 480px，无需对千万像素原图做第二次解码
      var mainMaxSide = Math.max(mainW, mainH) || 1;
      var thumbScale = mainMaxSide > maxThumb ? maxThumb / mainMaxSide : 1;
      var thumbW = Math.max(1, Math.round(mainW * thumbScale));
      var thumbH = Math.max(1, Math.round(mainH * thumbScale));

      var thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = thumbW;
      thumbCanvas.height = thumbH;
      var thumbCtx = thumbCanvas.getContext('2d');
      var thumbBlob = mainBlob;
      if (thumbCtx) {
        thumbCtx.imageSmoothingEnabled = true;
        thumbCtx.imageSmoothingQuality = 'high';
        thumbCtx.drawImage(mainCanvas, 0, 0, thumbW, thumbH);
        thumbBlob = (await canvasToWebpOrJpeg(thumbCanvas, qThumb)) || mainBlob;
      }

      mainCanvas.width = 0;
      mainCanvas.height = 0;
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;

      return { mainBlob: mainBlob, thumbBlob: thumbBlob };
    } catch (e) {
      decoded.close();
      return { mainBlob: file, thumbBlob: file };
    }
  }

  async function compressImage(file, maxDimension, quality) {
    var dim = maxDimension || 1920;
    var q = quality || 0.82;
    var decoded;
    try {
      decoded = await decodeImageSource(file);
    } catch (e) {
      if (isHeicFile(file)) {
        throw new Error('当前浏览器内核暂不支持直接解码 HEIC 照片，请用苹果设备上传或先转为 JPG/PNG');
      }
      return file;
    }
    try {
      var maxSide = Math.max(decoded.width, decoded.height) || 1;
      var scale = maxSide > dim ? dim / maxSide : 1;
      var w = Math.max(1, Math.round(decoded.width * scale));
      var h = Math.max(1, Math.round(decoded.height * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      if (!ctx) { decoded.close(); return file; }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(decoded.source, 0, 0, w, h);
      decoded.close();
      var blob = await canvasToWebpOrJpeg(canvas, q);
      canvas.width = 0;
      canvas.height = 0;
      return blob || file;
    } catch (e) {
      decoded.close();
      return file;
    }
  }

  // 短视频时长校验（<= 15 秒）+ 首帧提取 480px WebP 封面缩略图
  function inspectAndPosterizeVideo(file, maxSeconds) {
    var limitSec = maxSeconds || 15.5;
    return new Promise(function (resolve, reject) {
      var video = document.createElement('video');
      var url = URL.createObjectURL(file);
      var cleaned = false;
      var timer = setTimeout(function () {
        cleanup();
        reject(new Error('短视频读取超时，请确认视频编码为标准 MP4 或 WebM'));
      }, 12000);

      function cleanup() {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(timer);
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        URL.revokeObjectURL(url);
      }

      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;

      video.onloadedmetadata = function () {
        if (Number.isFinite(video.duration) && video.duration > limitSec) {
          cleanup();
          reject(new Error('短视频时长为 ' + Math.round(video.duration) + ' 秒，请控制在 15 秒以内（如 Live Photo 动态片段）'));
          return;
        }
        var targetTime = Number.isFinite(video.duration) && video.duration > 0.3 ? 0.15 : 0;
        try {
          video.currentTime = targetTime;
        } catch (e) {
          captureFrame();
        }
      };

      function captureFrame() {
        try {
          var vw = video.videoWidth || 480;
          var vh = video.videoHeight || 360;
          var maxSide = Math.max(vw, vh) || 1;
          var scale = maxSide > 480 ? 480 / maxSide : 1;
          var cw = Math.max(1, Math.round(vw * scale));
          var ch = Math.max(1, Math.round(vh * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no canvas');
          ctx.drawImage(video, 0, 0, cw, ch);
          canvasToWebpOrJpeg(canvas, 0.8).then(function (thumbBlob) {
            canvas.width = 0;
            canvas.height = 0;
            cleanup();
            if (!thumbBlob) reject(new Error('无法生成视频封面'));
            else resolve({ thumbBlob: thumbBlob });
          });
        } catch (err) {
          cleanup();
          reject(new Error('无法提取短视频封面，请使用 H.264 MP4 或 WebM 格式'));
        }
      }

      video.onseeked = captureFrame;
      video.onerror = function () {
        cleanup();
        reject(new Error('浏览器无法解析该视频文件，请使用标准 MP4 或 WebM 短视频'));
      };
      video.src = url;
    });
  }

  // ---------- 通用私有桶批量签名助手 ----------
  async function ensureBatchSignedUrls(bucketName, paths, targetMap, cacheKey) {
    var unique = Array.from(new Set((paths || []).filter(function (p) { return p && !targetMap.has(p); })));
    if (!unique.length) return;
    var batchSize = 60;
    var batches = [];
    for (var b = 0; b < unique.length; b += batchSize) {
      batches.push(unique.slice(b, b + batchSize));
    }
    var batchResults = await Promise.all(batches.map(function (chunk) {
      return client.storage.from(bucketName).createSignedUrls(chunk, 60 * 60 * 24);
    }));
    var now = Date.now();
    batchResults.forEach(function (signed) {
      if (signed && signed.data) {
        signed.data.forEach(function (item) {
          if (item && item.signedUrl) {
            targetMap.set(item.path, {
              url: rewriteSignedUrl(item.signedUrl),
              expiresAt: now + 23 * 3600 * 1000
            });
          }
        });
      }
    });
    saveUrlMapToStorage(cacheKey, targetMap);
  }

  // ---------- 相册读取（含离线只读快照兜底） ----------
  async function loadGallery() {
    await ready;
    if (!currentRole) return { entries: [], photos: [], perspectives: [] };
    var entryColsV7 = 'folder,title,hidden,author,memory_date,body,place_name,map_x,map_y,updated_at,deleted_at';
    var entryColsV6 = 'folder,title,hidden,author,memory_date,body,updated_at,deleted_at';
    var perspColsV7 = 'folder,author,body,blind_box,partner_stamp,updated_at';
    var perspColsV6 = 'folder,author,body,updated_at';
    var photoColumns = 'id,folder,static_src,storage_path,thumb_path,orig_path,media_type,sort_order,caption,hidden,created_at';
    try {
      var results = await Promise.all([
        client.from('story_gallery_entries').select(supportsSchemaV7 ? entryColsV7 : entryColsV6),
        client.from('story_gallery_photos').select(photoColumns)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true }),
        client.from('memory_perspectives').select(supportsSchemaV7 ? perspColsV7 : perspColsV6)
      ]);
      if (supportsSchemaV7 && (isMissingColumnError(results[0].error) || isMissingColumnError(results[2] && results[2].error))) {
        supportsSchemaV7 = false;
        var retryTasks = [
          results[0].error ? client.from('story_gallery_entries').select(entryColsV6) : Promise.resolve(results[0]),
          Promise.resolve(results[1]),
          (results[2] && results[2].error) ? client.from('memory_perspectives').select(perspColsV6) : Promise.resolve(results[2])
        ];
        results = await Promise.all(retryTasks);
      }
      if (results[0].error) throw new Error('回忆记录 HTTP ' + results[0].status + '：' + results[0].error.message);
      if (results[1].error) throw new Error('照片记录 HTTP ' + results[1].status + '：' + results[1].error.message);

      var entries = results[0].data || [];
      var photos = results[1].data || [];
      var perspectives = (results[2] && !results[2].error && Array.isArray(results[2].data)) ? results[2].data : [];

      var allPaths = [];
      photos.forEach(function (p) {
        if (p.storage_path) allPaths.push(p.storage_path);
        if (p.thumb_path) allPaths.push(p.thumb_path);
        if (p.orig_path) allPaths.push(p.orig_path);
      });

      if (allPaths.length > 0) {
        try {
          await ensureBatchSignedUrls('story-gallery', allPaths, signedUrls, SIGNED_CACHE_KEY);
        } catch (signError) {
          console.warn('获取照片签名链接提示：', signError);
          reportSignError(allPaths.length, signError);
        }
      }

      try {
        localStorage.setItem(GALLERY_OFFLINE_CACHE_KEY, JSON.stringify({
          entries: entries,
          photos: photos,
          perspectives: perspectives,
          savedAt: Date.now()
        }));
      } catch (e) {}

      return { entries: entries, photos: photos, perspectives: perspectives, offlineCache: false };
    } catch (err) {
      if (isNetworkFetchError(err)) {
        try {
          var cachedRaw = localStorage.getItem(GALLERY_OFFLINE_CACHE_KEY);
          if (cachedRaw) {
            var cached = JSON.parse(cachedRaw);
            if (cached && Array.isArray(cached.entries)) {
              return {
                entries: cached.entries,
                photos: cached.photos || [],
                perspectives: cached.perspectives || [],
                offlineCache: true,
                savedAt: cached.savedAt
              };
            }
          }
        } catch (cacheErr) {}
      }
      throw err;
    }
  }

  async function getHeroPhotoUrl(galleryData) {
    if (!currentRole) return '';
    // 优先使用 2026.4.21「漂亮合照」在私有桶中的签名 URL（0 额外请求，且与历史合照一致）
    var photos = (galleryData && galleryData.photos) || [];
    var heroRow = photos.find(function (p) { return p.folder === '2026.4.21' && !p.hidden && p.storage_path; });
    if (heroRow && heroRow.storage_path) {
      var existing = galleryPhotoUrl(heroRow.storage_path);
      if (existing) return existing;
    }
    try {
      var rpcRes = await client.rpc('get_hero_photo');
      if (rpcRes && rpcRes.data) {
        if (rpcRes.data.storage_path) {
          await ensureBatchSignedUrls('story-gallery', [rpcRes.data.storage_path], signedUrls, SIGNED_CACHE_KEY);
          var signed = galleryPhotoUrl(rpcRes.data.storage_path);
          if (signed) return signed;
        }
        if (rpcRes.data.data_url) return rpcRes.data.data_url;
      }
    } catch (e) {}
    var firstImg = photos.find(function (p) { return !p.hidden && p.storage_path && p.media_type !== 'video'; });
    return firstImg ? galleryPhotoUrl(firstImg.storage_path) : '';
  }

  function galleryPhotoUrl(path) {
    if (!path) return '';
    if (signedUrls.has(path)) {
      var entry = signedUrls.get(path);
      return typeof entry === 'string' ? entry : (entry && entry.url) || '';
    }
    return '';
  }

  function letterPhotoUrl(path) {
    if (!path) return '';
    if (letterSignedUrls.has(path)) {
      var entry = letterSignedUrls.get(path);
      return typeof entry === 'string' ? entry : (entry && entry.url) || '';
    }
    return '';
  }

  function reportSignError(count, error) {
    try {
      window.dispatchEvent(new CustomEvent('story-sign-error', {
        detail: { count: count || 0, message: (error && error.message) || '' }
      }));
    } catch (e) {}
  }

  async function refreshSignedUrls(paths) {
    if (!paths || !paths.length) return {};
    paths.forEach(function (path) { signedUrls.delete(path); });
    saveUrlMapToStorage(SIGNED_CACHE_KEY, signedUrls);
    try {
      await ensureBatchSignedUrls('story-gallery', paths, signedUrls, SIGNED_CACHE_KEY);
      var refreshed = {};
      paths.forEach(function (p) {
        var u = galleryPhotoUrl(p);
        if (u) refreshed[p] = u;
      });
      return refreshed;
    } catch (e) {
      reportSignError(paths.length, e);
      return {};
    }
  }

  async function refreshLetterSignedUrls(paths) {
    if (!paths || !paths.length) return {};
    paths.forEach(function (path) { letterSignedUrls.delete(path); });
    saveUrlMapToStorage(LETTER_SIGNED_CACHE_KEY, letterSignedUrls);
    try {
      await ensureBatchSignedUrls('story-letter-photos', paths, letterSignedUrls, LETTER_SIGNED_CACHE_KEY);
      var refreshed = {};
      paths.forEach(function (p) {
        var u = letterPhotoUrl(p);
        if (u) refreshed[p] = u;
      });
      return refreshed;
    } catch (e) {
      return {};
    }
  }

  // ---------- 回忆编辑、乐观锁并发保护与 30 天软删除回收站 ----------
  async function saveGalleryEntry(entry, options) {
    await ready;
    if (!currentRole) throw new Error('请先登录');
    var opts = options || {};
    if (opts.expectedUpdatedAt && !opts.forceOverwrite) {
      var current = await client.from('story_gallery_entries')
        .select('folder,title,body,updated_at')
        .eq('folder', entry.folder)
        .maybeSingle();
      if (!current.error && current.data && current.data.updated_at &&
          current.data.updated_at !== opts.expectedUpdatedAt) {
        var conflictErr = new Error('另一半刚刚修改过这条回忆，为避免覆盖对方的内容，请再次点击“保存并同步”确认覆盖，或先暂存草稿刷新查看。');
        conflictErr.code = 'CONFLICT';
        conflictErr.remoteEntry = current.data;
        throw conflictErr;
      }
    }
    var savedRow = null;
    var entryColsV7 = 'folder,title,hidden,author,memory_date,body,place_name,map_x,map_y,updated_at,deleted_at';
    var entryColsV6 = 'folder,title,hidden,author,memory_date,body,updated_at,deleted_at';
    await retryOnNetworkError(async function () {
      var payload = supportsSchemaV7 ? Object.assign({}, entry) : stripV7EntryFields(entry);
      if (payload.deleted_at === undefined) payload.deleted_at = null;
      var result = await client.from('story_gallery_entries')
        .upsert(payload, { onConflict: 'folder' })
        .select(supportsSchemaV7 ? entryColsV7 : entryColsV6)
        .single();
      if (result.error && supportsSchemaV7 && isMissingColumnError(result.error)) {
        supportsSchemaV7 = false;
        var fallbackPayload = stripV7EntryFields(payload);
        result = await client.from('story_gallery_entries')
          .upsert(fallbackPayload, { onConflict: 'folder' })
          .select(entryColsV6)
          .single();
      }
      if (result.error) throw result.error;
      savedRow = result.data;
    });
    return savedRow;
  }

  async function softDeleteGalleryMemory(folder) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_gallery_entries')
      .update({ deleted_at: new Date().toISOString() })
      .eq('folder', folder);
    if (result.error) throw result.error;
  }

  async function restoreGalleryMemory(folder) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_gallery_entries')
      .update({ deleted_at: null, hidden: false })
      .eq('folder', folder);
    if (result.error) throw result.error;
  }

  async function deleteGalleryEntry(folder) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_gallery_entries').delete().eq('folder', folder);
    if (result.error) throw result.error;
  }

  async function uploadGalleryPhoto(folder, file, options) {
    if (!currentRole || !currentUser) throw new Error('请先登录');
    var opts = options || {};
    if (!isSupportedGalleryMedia(file)) {
      throw new Error('格式不支持，请选择 JPG / PNG / WebP / HEIC 照片或 15 秒内 MP4 / WebM 短视频');
    }

    var isVideo = isVideoFile(file);
    var mainBlob;
    var thumbBlob;
    var mainMime = 'image/webp';
    var mainExt = 'webp';
    var mediaType = isVideo ? 'video' : 'image';

    if (isVideo) {
      if (file.size > 20 * 1024 * 1024) {
        throw new Error('短视频体积不能超过 20 MB');
      }
      var inspected = await inspectAndPosterizeVideo(file, 15.5);
      mainBlob = file;
      thumbBlob = inspected.thumbBlob;
      mainMime = file.type || (String(file.name || '').toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4');
      mainExt = mainMime.indexOf('webm') !== -1 ? 'webm' : (mainMime.indexOf('quicktime') !== -1 ? 'mov' : 'mp4');
    } else {
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('单张照片不能超过 25 MB');
      }
      var pair = await compressImagePair(file, 1920, 0.82, 480, 0.78);
      mainBlob = pair.mainBlob;
      thumbBlob = pair.thumbBlob;
      mainMime = mainBlob.type || 'image/webp';
      mainExt = mainMime === 'image/jpeg' ? 'jpg' : 'webp';
    }

    return retryOnNetworkError(async function () {
      var photoId = crypto.randomUUID();
      var mainPath = currentUser.id + '/' + photoId + '.' + mainExt;
      var thumbPath = currentUser.id + '/' + photoId + '_thumb.webp';
      var origPath = null;

      var uploadMain = await client.storage.from('story-gallery').upload(mainPath, mainBlob, { contentType: mainMime, upsert: false });
      if (uploadMain.error) throw uploadMain.error;

      var uploadThumb = await client.storage.from('story-gallery').upload(thumbPath, thumbBlob, { contentType: thumbBlob.type || 'image/webp', upsert: false });
      if (uploadThumb.error) {
        try { await client.storage.from('story-gallery').remove([mainPath]); } catch (e) {}
        throw uploadThumb.error;
      }

      if (opts.keepOriginal && !isVideo) {
        var rawExtMatch = String(file.name || '').match(/\.([a-zA-Z0-9]{2,5})$/);
        var rawExt = rawExtMatch ? rawExtMatch[1].toLowerCase() : 'jpg';
        origPath = currentUser.id + '/' + photoId + '_orig.' + rawExt;
        var origMime = file.type || (isHeicFile(file) ? 'image/heic' : 'image/jpeg');
        var uploadOrig = await client.storage.from('story-gallery').upload(origPath, file, { contentType: origMime, upsert: false });
        if (uploadOrig.error) {
          console.warn('原片归档上传跳过：', uploadOrig.error);
          origPath = null;
        }
      }

      var signList = [mainPath, thumbPath].concat(origPath ? [origPath] : []);
      try {
        await ensureBatchSignedUrls('story-gallery', signList, signedUrls, SIGNED_CACHE_KEY);
      } catch (signError) {}

      var insertPayload = {
        folder: folder,
        storage_path: mainPath,
        thumb_path: thumbPath,
        orig_path: origPath,
        media_type: mediaType,
        sort_order: typeof opts.sortOrder === 'number' ? opts.sortOrder : 0,
        caption: String(opts.caption || '').trim().slice(0, 300),
        hidden: false
      };

      var row = await client.from('story_gallery_photos')
        .insert(insertPayload)
        .select('id,folder,storage_path,thumb_path,orig_path,media_type,sort_order,caption')
        .single();

      if (row.error) {
        try { await client.storage.from('story-gallery').remove(signList); } catch (e) {}
        throw row.error;
      }
      return row.data;
    });
  }

  async function updateGalleryPhotoMeta(photoId, patch) {
    if (!currentRole) throw new Error('请先登录');
    var payload = {};
    if (typeof patch.sort_order === 'number') payload.sort_order = patch.sort_order;
    if (typeof patch.caption === 'string') payload.caption = patch.caption.trim().slice(0, 300);
    if (typeof patch.hidden === 'boolean') payload.hidden = patch.hidden;
    var res = await client.from('story_gallery_photos').update(payload).eq('id', photoId);
    if (res.error) throw res.error;
  }

  async function reorderGalleryPhotos(orderedIds) {
    if (!currentRole) throw new Error('请先登录');
    var tasks = (orderedIds || []).map(function (id, index) {
      return client.from('story_gallery_photos').update({ sort_order: index * 10 }).eq('id', id);
    });
    var results = await Promise.all(tasks);
    var failed = results.find(function (r) { return r && r.error; });
    if (failed) throw failed.error;
  }

  async function uploadGalleryPhotoLegacy(folder, mainBlob, thumbBlob, filenameStem) {
    if (!currentRole || !currentUser) throw new Error('请先登录');
    var stem = filenameStem || crypto.randomUUID();
    var slug = folder.replace(/\./g, '-');
    var mainPath = currentUser.id + '/legacy/' + slug + '/' + stem + '.webp';
    var thumbPath = currentUser.id + '/legacy/' + slug + '/' + stem + '_thumb.webp';

    var upMain = await client.storage.from('story-gallery').upload(mainPath, mainBlob, { contentType: 'image/webp', upsert: true });
    if (upMain.error) throw upMain.error;
    var upThumb = await client.storage.from('story-gallery').upload(thumbPath, thumbBlob, { contentType: 'image/webp', upsert: true });
    if (upThumb.error) throw upThumb.error;

    var row = await client.from('story_gallery_photos').insert({
      folder: folder,
      storage_path: mainPath,
      thumb_path: thumbPath,
      hidden: false
    }).select('id,folder,storage_path,thumb_path').maybeSingle();
    if (row.error && row.error.code !== '23505' && !String(row.error.message || '').includes('duplicate key')) {
      throw row.error;
    }
    return row.data || { folder: folder, storage_path: mainPath, thumb_path: thumbPath };
  }

  async function setStaticGalleryPhotoHidden(folder, src, hidden) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_gallery_photos').upsert(
      { folder: folder, static_src: src, hidden: hidden }, { onConflict: 'folder,static_src' }
    );
    if (result.error) throw result.error;
  }

  async function deleteGalleryPhoto(photo) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_gallery_photos').delete().eq('id', photo.id);
    if (result.error) throw result.error;
    var toRemove = [photo.storage_path, photo.thumb_path, photo.orig_path].filter(Boolean);
    if (toRemove.length > 0) {
      var removal = await client.storage.from('story-gallery').remove(toRemove);
      if (removal.error) console.warn('删除存储照片提示：', removal.error);
    }
  }

  async function purgeGalleryMemory(folder) {
    if (!currentRole) throw new Error('请先登录');
    var photosResult = await client.from('story_gallery_photos').select('id,storage_path,thumb_path,orig_path').eq('folder', folder);
    if (photosResult.error) throw photosResult.error;
    var storagePaths = [];
    (photosResult.data || []).forEach(function (p) {
      if (p.storage_path) storagePaths.push(p.storage_path);
      if (p.thumb_path) storagePaths.push(p.thumb_path);
      if (p.orig_path) storagePaths.push(p.orig_path);
    });
    if (storagePaths.length > 0) {
      try {
        var removal = await client.storage.from('story-gallery').remove(storagePaths);
        if (removal.error) console.warn('存储文件清理提示：', removal.error);
      } catch (storageError) {
        console.warn('存储文件清理异常：', storageError);
      }
    }
    var deletePhotos = await client.from('story_gallery_photos').delete().eq('folder', folder);
    if (deletePhotos.error) throw deletePhotos.error;
    try { await client.from('memory_perspectives').delete().eq('folder', folder); } catch (e) {}
    try { await client.from('story_letters').update({ memory: null }).eq('memory', folder); } catch (e) {}
    var deleteEntry = await client.from('story_gallery_entries').delete().eq('folder', folder);
    if (deleteEntry.error) throw deleteEntry.error;
  }

  // ---------- 信箱同步、签名缩略图、未读提醒、慢递与软删除回收站 ----------
  async function checkUnreadLetters() {
    if (!currentRole) {
      updateUnreadUi(0);
      return 0;
    }
    try {
      var res = await client.from('story_letters')
        .select('id,sender,is_original,read_at,unlock_at,deleted_at');
      if (res.error || !res.data) return unreadLetterCount;
      var now = Date.now();
      var count = res.data.filter(function (l) {
        if (l.is_original || l.deleted_at || l.sender === currentRole || l.read_at) return false;
        if (l.unlock_at && Date.parse(l.unlock_at) > now) return false;
        return true;
      }).length;
      updateUnreadUi(count);
      return count;
    } catch (e) {
      return unreadLetterCount;
    }
  }

  async function loadMailbox() {
    await ready;
    if (!currentRole) return { letters: [], photos: [] };
    try {
      var results = await Promise.all([
        client.from('story_letters').select('id,sender,date,title,body,memory,is_original,read_at,unlock_at,deleted_at,created_at,updated_at'),
        client.from('story_letter_photos').select('id,letter_id,name,storage_path,thumb_path,sort_order,author,created_at')
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true })
      ]);
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;

      var letters = results[0].data || [];
      var photos = results[1].data || [];

      var paths = [];
      photos.forEach(function (p) {
        if (p.storage_path) paths.push(p.storage_path);
        if (p.thumb_path) paths.push(p.thumb_path);
      });
      if (paths.length > 0) {
        try {
          await ensureBatchSignedUrls('story-letter-photos', paths, letterSignedUrls, LETTER_SIGNED_CACHE_KEY);
        } catch (signErr) {
          console.warn('获取信件照片签名提示：', signErr);
        }
      }

      var now = Date.now();
      var unread = letters.filter(function (l) {
        if (l.is_original || l.deleted_at || l.sender === currentRole || l.read_at) return false;
        if (l.unlock_at && Date.parse(l.unlock_at) > now) return false;
        return true;
      }).length;
      updateUnreadUi(unread);

      try {
        localStorage.setItem(MAILBOX_OFFLINE_CACHE_KEY, JSON.stringify({
          letters: letters,
          photos: photos,
          savedAt: Date.now()
        }));
      } catch (e) {}

      return { letters: letters, photos: photos, offlineCache: false };
    } catch (err) {
      if (isNetworkFetchError(err)) {
        try {
          var cachedRaw = localStorage.getItem(MAILBOX_OFFLINE_CACHE_KEY);
          if (cachedRaw) {
            var cached = JSON.parse(cachedRaw);
            if (cached && Array.isArray(cached.letters)) {
              return { letters: cached.letters, photos: cached.photos || [], offlineCache: true, savedAt: cached.savedAt };
            }
          }
        } catch (cacheErr) {}
      }
      throw err;
    }
  }

  async function saveLetter(letter) {
    if (!currentRole || !currentUser) throw new Error('请先登录');
    var payload = {
      id: letter.id,
      sender: currentRole,
      author_id: currentUser.id,
      date: letter.date,
      title: letter.title,
      body: letter.body,
      memory: letter.memory || null,
      unlock_at: letter.unlock_at || null,
      deleted_at: null
    };
    var result = await client.from('story_letters')
      .upsert(payload, { onConflict: 'id' })
      .select('id,sender,date,title,body,memory,read_at,unlock_at,deleted_at,created_at,updated_at')
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function markLetterRead(letterId) {
    if (!currentRole || !letterId) return null;
    var res = await client.rpc('mark_letter_read', { p_letter_id: letterId });
    if (res.error) throw res.error;
    checkUnreadLetters().catch(function () {});
    return res.data || new Date().toISOString();
  }

  async function softDeleteLetter(letterId) {
    if (!currentRole) throw new Error('请先登录');
    var res = await client.from('story_letters')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', letterId);
    if (res.error) throw res.error;
    checkUnreadLetters().catch(function () {});
    return true;
  }

  async function restoreLetter(letterId) {
    if (!currentRole) throw new Error('请先登录');
    var res = await client.from('story_letters')
      .update({ deleted_at: null })
      .eq('id', letterId);
    if (res.error) throw res.error;
    checkUnreadLetters().catch(function () {});
    return true;
  }

  async function uploadLetterPhoto(letterId, file, name, sortOrder) {
    if (!currentRole || !currentUser) throw new Error('请先登录');
    var id = crypto.randomUUID();
    var mainPath = currentUser.id + '/' + letterId + '/' + id + '.webp';
    var thumbPath = currentUser.id + '/' + letterId + '/' + id + '_thumb.webp';
    var pair = await compressImagePair(file, 1920, 0.82, 480, 0.78);

    var uploadMain = await client.storage.from('story-letter-photos').upload(mainPath, pair.mainBlob, {
      contentType: pair.mainBlob.type || 'image/webp',
      upsert: false
    });
    if (uploadMain.error) throw uploadMain.error;

    var uploadThumb = await client.storage.from('story-letter-photos').upload(thumbPath, pair.thumbBlob, {
      contentType: pair.thumbBlob.type || 'image/webp',
      upsert: false
    });
    if (uploadThumb.error) {
      try { await client.storage.from('story-letter-photos').remove([mainPath]); } catch (e) {}
      throw uploadThumb.error;
    }

    try {
      await ensureBatchSignedUrls('story-letter-photos', [mainPath, thumbPath], letterSignedUrls, LETTER_SIGNED_CACHE_KEY);
    } catch (e) {}

    var result = await client.from('story_letter_photos').insert({
      id: id,
      letter_id: letterId,
      name: name,
      storage_path: mainPath,
      thumb_path: thumbPath,
      sort_order: sortOrder,
      author: currentRole
    }).select('id,letter_id,name,storage_path,thumb_path,sort_order,author,created_at').single();
    if (result.error) {
      try { await client.storage.from('story-letter-photos').remove([mainPath, thumbPath]); } catch (e) {}
      throw result.error;
    }
    return result.data;
  }

  async function removeLetterPhoto(photo) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.from('story_letter_photos').delete().eq('id', photo.id);
    if (result.error) throw result.error;
    var paths = [photo.storage_path, photo.thumb_path].filter(Boolean);
    if (paths.length) {
      var removal = await client.storage.from('story-letter-photos').remove(paths);
      if (removal.error) console.warn('信箱照片存储删除提示：', removal.error);
    }
  }

  async function downloadLetterPhoto(path) {
    if (!currentRole) throw new Error('请先登录');
    var result = await client.storage.from('story-letter-photos').download(path);
    if (result.error) throw result.error;
    return result.data;
  }

  async function deleteLetter(letterId) {
    if (!currentRole) throw new Error('请先登录');
    var photosResult = await client.from('story_letter_photos').select('id,storage_path,thumb_path').eq('letter_id', letterId);
    if (photosResult.error) throw photosResult.error;
    var storagePaths = [];
    (photosResult.data || []).forEach(function (p) {
      if (p.storage_path) storagePaths.push(p.storage_path);
      if (p.thumb_path) storagePaths.push(p.thumb_path);
    });
    if (storagePaths.length > 0) {
      try {
        var removal = await client.storage.from('story-letter-photos').remove(storagePaths);
        if (removal.error) console.warn('信件照片存储清理提示：', removal.error);
      } catch (storageError) {
        console.warn('信件照片存储清理异常：', storageError);
      }
    }
    var result = await client.from('story_letters').delete().eq('id', letterId);
    if (result.error) throw result.error;
    checkUnreadLetters().catch(function () {});
    return true;
  }

  function onMailboxChange(callback) {
    if (mailboxChannel) client.removeChannel(mailboxChannel);
    mailboxChannel = client.channel('story-mailbox')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'story_letters' }, function (payload) {
        checkUnreadLetters().catch(function () {});
        if (callback) callback(payload);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'story_letter_photos' }, function (payload) {
        if (callback) callback(payload);
      })
      .subscribe();
  }

  // ---------- 纯原生 JS 无压缩 ZIP 打包导出器（数据逃生舱：JSON + Markdown 纪念册 + 全量照片/视频） ----------
  var CRC32_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32Bytes(bytes) {
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function buildZipBlob(files) {
    var encoder = new TextEncoder();
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var dosDate = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    files.forEach(function (file) {
      var nameBytes = encoder.encode(file.name);
      var data = file.bytes;
      var crc = crc32Bytes(data);

      var local = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 文件名标记
      lv.setUint16(8, 0, true);      // STORE 无损原字节打包
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      var central = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      localParts.push(local, data);
      centralParts.push(central);
      offset += local.length + data.length;
    });

    var centralSize = centralParts.reduce(function (s, p) { return s + p.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob(localParts.concat(centralParts, [end]), { type: 'application/zip' });
  }

  function sanitizeFilenameSegment(str) {
    return String(str || 'untitled').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 50) || 'untitled';
  }

  async function exportAllDataZip(onProgress) {
    await ready;
    if (!currentRole) throw new Error('请先登录');
    var report = typeof onProgress === 'function' ? onProgress : function () {};
    report('正在读取全部回忆、心声与信件…');

    var res = await Promise.all([
      loadGallery(),
      loadMailbox()
    ]);
    var gal = res[0];
    var box = res[1];
    var rawPerspectives = Array.isArray(gal.perspectives) ? gal.perspectives : [];

    var encoder = new TextEncoder();
    var zipEntries = [];

    var activeEntries = (gal.entries || []).filter(function (e) { return !e.deleted_at; })
      .sort(function (a, b) { return String(a.memory_date || a.folder).localeCompare(String(b.memory_date || b.folder)); });
    var activeLetters = (box.letters || []).filter(function (l) { return !l.deleted_at; })
      .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });

    // 判断当前登录成员在各 folder 是否已写心声（含历史归属兼容），用于对未解锁盲盒脱敏防剧透
    var myWrittenFolders = Object.create(null);
    rawPerspectives.forEach(function (p) {
      if (p && p.author === currentRole && String(p.body || '').trim()) {
        myWrittenFolders[p.folder] = true;
      }
    });
    (gal.entries || []).forEach(function (e) {
      if (e && (e.author || '大大布') === currentRole && String(e.body || '').trim()) {
        myWrittenFolders[e.folder] = true;
      }
    });

    function isRowBlindLocked(p) {
      return Boolean(
        p &&
        p.author !== currentRole &&
        p.blind_box &&
        String(p.body || '').trim() &&
        !myWrittenFolders[p.folder]
      );
    }

    var safePerspectives = rawPerspectives.map(function (p) {
      if (!isRowBlindLocked(p)) return p;
      return Object.assign({}, p, { body: '（🎁 记忆盲盒封存中，写下你的视角后即可揭晓）' });
    });

    var safeLetters = (box.letters || []).map(function (l) {
      var lockedFuture = l && l.unlock_at && Date.parse(l.unlock_at) > Date.now() && l.sender !== currentRole;
      if (!lockedFuture) return l;
      return Object.assign({}, l, { body: '（⏳ 时光慢递封存中，将于 ' + l.unlock_at + ' 开启）' });
    });

    // 1. 生成 JSON 完整备份
    var backupJson = {
      exportedAt: new Date().toISOString(),
      exportedBy: currentRole,
      memories: gal.entries || [],
      memoryPhotos: gal.photos || [],
      perspectives: safePerspectives,
      letters: safeLetters,
      letterPhotos: box.photos || []
    };
    zipEntries.push({
      name: 'backup-data.json',
      bytes: encoder.encode(JSON.stringify(backupJson, null, 2))
    });

    // 2. 生成可读的 Markdown 纪念册
    var perspMap = {};
    rawPerspectives.forEach(function (p) {
      if (!perspMap[p.folder]) perspMap[p.folder] = {};
      perspMap[p.folder][p.author] = p;
    });

    var md = ['# 大大布将军与小小二下士 · 我们的故事纪念册', '', '> 导出时间：' + new Date().toLocaleString('zh-CN'), '', '---', '', '## 一、 共同回忆时间线（共 ' + activeEntries.length + ' 段）', ''];
    activeEntries.forEach(function (e) {
      var placeSuffix = e.place_name ? ('（📍 ' + e.place_name + '）') : '';
      md.push('### ' + (e.memory_date || e.folder) + ' · ' + e.title + placeSuffix);
      if (e.body) md.push('', e.body);
      var pm = perspMap[e.folder] || {};
      ['大大布', '小小二'].forEach(function (author) {
        var row = pm[author];
        if (!row || !String(row.body || '').trim()) return;
        if (isRowBlindLocked(row)) {
          md.push('', '- **' + author + '记得的**：> 🎁 记忆盲盒封存中，写下你的视角后即可揭晓');
        } else {
          var stampNote = row.partner_stamp && STAMP_LABELS[row.partner_stamp]
            ? (' _[' + STAMP_LABELS[row.partner_stamp] + ']_')
            : '';
          md.push('', '- **' + author + '记得的**：' + row.body + stampNote);
        }
      });
      md.push('');
    });
    md.push('---', '', '## 二、 我们的信箱（共 ' + activeLetters.length + ' 封）', '');
    activeLetters.forEach(function (l) {
      var lockedFuture = l.unlock_at && Date.parse(l.unlock_at) > Date.now() && l.sender !== currentRole;
      md.push('### ' + l.date + ' · 《' + l.title + '》（' + l.sender + '）', '');
      md.push(lockedFuture ? '> ⏳ 时光慢递信件，将于 ' + l.unlock_at + ' 开启' : (l.body || '（实体信照片）'), '');
    });
    zipEntries.push({
      name: '我们的故事纪念册.md',
      bytes: encoder.encode(md.join('\n'))
    });

    // 3. 收集全部待下载媒体文件（优先下载原片 orig_path，否则下载高清图 storage_path）
    var downloads = [];
    var entryTitleByFolder = {};
    (gal.entries || []).forEach(function (e) { entryTitleByFolder[e.folder] = e.title; });

    var photosByFolder = {};
    (gal.photos || []).forEach(function (p) {
      if (p.hidden) return;
      if (!photosByFolder[p.folder]) photosByFolder[p.folder] = [];
      photosByFolder[p.folder].push(p);
    });

    Object.keys(photosByFolder).forEach(function (folder) {
      var folderLabel = folder + '-' + sanitizeFilenameSegment(entryTitleByFolder[folder] || '');
      photosByFolder[folder].forEach(function (p, idx) {
        var targetPath = p.orig_path || p.storage_path;
        var url = targetPath ? galleryPhotoUrl(targetPath) : (p.static_src || '');
        if (!url) return;
        var extMatch = String(targetPath || url).match(/\.([a-zA-Z0-9]{2,5})(?:$|\?)/);
        var ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
        downloads.push({
          url: url,
          zipPath: '回忆照片/' + folderLabel + '/' + String(idx + 1).padStart(2, '0') + '.' + ext
        });
      });
    });

    var letterTitleById = {};
    (box.letters || []).forEach(function (l) { letterTitleById[l.id] = l.date + '-' + sanitizeFilenameSegment(l.title); });
    (box.photos || []).forEach(function (p, idx) {
      var url = p.storage_path ? letterPhotoUrl(p.storage_path) : '';
      if (!url) return;
      var folderLabel = letterTitleById[p.letter_id] || p.letter_id;
      downloads.push({
        url: url,
        zipPath: '信箱照片/' + folderLabel + '/' + String(idx + 1).padStart(2, '0') + '-' + sanitizeFilenameSegment(p.name || 'page') + '.webp'
      });
    });

    var completed = 0;
    var concurrency = 4;
    var cursor = 0;
    async function worker() {
      while (cursor < downloads.length) {
        var item = downloads[cursor++];
        try {
          var resp = await fetch(item.url);
          if (resp.ok) {
            var buf = new Uint8Array(await resp.arrayBuffer());
            zipEntries.push({ name: item.zipPath, bytes: buf });
          }
        } catch (e) {
          console.warn('导出跳过单张文件：', item.zipPath, e);
        }
        completed++;
        report('正在打包照片与视频（' + completed + ' / ' + downloads.length + '）…');
      }
    }
    var workers = [];
    for (var w = 0; w < Math.min(concurrency, downloads.length); w++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    report('正在生成 ZIP 归档文件…');
    var zipBlob = buildZipBlob(zipEntries);
    var dateStamp = new Date().toISOString().slice(0, 10);
    var zipFilename = '我们的故事全量备份-' + dateStamp + '.zip';
    if (window.OurStoryAndroid && typeof window.OurStoryAndroid.saveDataUrl === 'function') {
      await new Promise(function (resolve) {
        var fr = new FileReader();
        fr.onloadend = function () {
          window.OurStoryAndroid.saveDataUrl(fr.result, zipFilename, 'application/zip');
          resolve();
        };
        fr.readAsDataURL(zipBlob);
      });
      return;
    }
    var dlUrl = URL.createObjectURL(zipBlob);
    var a = document.createElement('a');
    a.href = dlUrl;
    a.download = zipFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(dlUrl); }, 10000);
  }

  client.auth.onAuthStateChange(function (event, session) {
    setTimeout(function () {
      if (event === 'SIGNED_OUT' || !session) {
        clearSensitiveLocalCaches();
      }
      setUser(session && session.user);
      if (event === 'PASSWORD_RECOVERY') {
        if (dialog.open) dialog.close();
        if (!resetDialog.open) {
          resetStatus.textContent = '';
          resetDialog.showModal();
          newPassword.focus();
        }
      }
    }, 0);
  });

  window.storySync = {
    getRole: function () { return currentRole; },
    getUserId: function () { return currentUser && currentUser.id; },
    hasCachedSession: hasCachedSession,
    openAuth: openAuth,
    load: load,
    save: save,
    togglePerspectiveStamp: togglePerspectiveStamp,
    onPerspectiveChange: onPerspectiveChange,
    onGalleryChange: onGalleryChange,
    loadGallery: loadGallery,
    getHeroPhotoUrl: getHeroPhotoUrl,
    galleryPhotoUrl: galleryPhotoUrl,
    letterPhotoUrl: letterPhotoUrl,
    refreshSignedUrls: refreshSignedUrls,
    refreshLetterSignedUrls: refreshLetterSignedUrls,
    saveGalleryEntry: saveGalleryEntry,
    softDeleteGalleryMemory: softDeleteGalleryMemory,
    restoreGalleryMemory: restoreGalleryMemory,
    deleteGalleryEntry: deleteGalleryEntry,
    uploadGalleryPhoto: uploadGalleryPhoto,
    uploadGalleryPhotoLegacy: uploadGalleryPhotoLegacy,
    updateGalleryPhotoMeta: updateGalleryPhotoMeta,
    reorderGalleryPhotos: reorderGalleryPhotos,
    setStaticGalleryPhotoHidden: setStaticGalleryPhotoHidden,
    deleteGalleryPhoto: deleteGalleryPhoto,
    purgeGalleryMemory: purgeGalleryMemory,
    loadMailbox: loadMailbox,
    saveLetter: saveLetter,
    markLetterRead: markLetterRead,
    softDeleteLetter: softDeleteLetter,
    restoreLetter: restoreLetter,
    deleteLetter: deleteLetter,
    uploadLetterPhoto: uploadLetterPhoto,
    removeLetterPhoto: removeLetterPhoto,
    downloadLetterPhoto: downloadLetterPhoto,
    checkUnreadLetters: checkUnreadLetters,
    exportAllDataZip: exportAllDataZip,
    compressImage: compressImage,
    compressImagePair: compressImagePair,
    isSupportedGalleryMedia: isSupportedGalleryMedia,
    isVideoFile: isVideoFile,
    isHeicFile: isHeicFile,
    formatError: formatSyncError,
    onMailboxChange: onMailboxChange,
    onAuthChange: function (listener) { listeners.push(listener); listener(currentUser, currentRole); }
  };
})();
