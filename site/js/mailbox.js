'use strict';

(function initMailbox() {
  var lettersKey = 'story-mailbox-letters';
  var draftKey = 'story-mailbox-draft';
  var originalPhotosKey = 'story-mailbox-original-photos';
  var viewPrefKey = 'story-mailbox-view-mode';
  var originalId = '00000000-0000-0000-0000-000000000001';
  var letters = [];
  var trashedLetters = [];
  var localLetters = [];
  var draft = null;
  var current = null;
  var editingId = null;
  var draftTimer = 0;
  var storageHealthy = true;
  var stackIndex = 0;
  var viewMode = 'stack';
  var searchQuery = '';
  var composePhotos = [];
  var removedComposePhotos = [];
  var photoBusy = false;
  var photoUrls = { compose: [], reader: [] };
  var gallery = [];
  var galleryIndex = 0;
  var dbPromise = null;
  var dbInstance = null;
  var cloudLoadId = 0;
  var cloudRefreshTimer = 0;
  var migrationRole = null;
  var localOriginalPhotos = [];

  var listPanel = document.getElementById('mailbox-list');
  var composePanel = document.getElementById('letter-compose');
  var reader = document.getElementById('letter-reader');
  var readerBodyWrap = document.getElementById('letter-reader-body');
  var sealStage = document.getElementById('letter-seal-stage');
  var readerPhotosSection = document.getElementById('reader-photos-section');
  var list = document.getElementById('letter-list');
  var stackControls = document.getElementById('stack-controls');
  var directoryEl = document.getElementById('letter-directory');
  var filterBar = document.getElementById('mailbox-filter-bar');
  var searchInput = document.getElementById('letter-search');
  var viewStackBtn = document.getElementById('mailbox-view-stack');
  var viewGridBtn = document.getElementById('mailbox-view-grid');
  var recycleBinEl = document.getElementById('mailbox-recycle-bin');
  var offlineBanner = document.getElementById('mailbox-offline-banner');
  var form = document.getElementById('letter-form');
  var status = document.getElementById('mailbox-status');
  var draftStatus = document.getElementById('draft-status');
  var resume = document.getElementById('resume-draft');
  var content = document.getElementById('letter-content');
  var memoryLink = document.getElementById('letter-memory-link');
  var syncNote = document.getElementById('mailbox-sync-note');
  var syncButton = document.getElementById('mailbox-sync-button');
  var deleteButton = document.getElementById('delete-letter');
  var composeDeleteButton = document.getElementById('compose-delete-letter');
  var downloadButton = document.getElementById('download-letter');

  var fields = {};
  ['sender', 'date', 'title', 'body', 'memory'].forEach(function (name) {
    fields[name] = document.getElementById('letter-' + name);
  });
  fields.unlockAt = document.getElementById('letter-unlock-at');
  var original = null;

  try {
    var savedView = localStorage.getItem(viewPrefKey);
    if (savedView === 'grid' || savedView === 'stack') viewMode = savedView;
  } catch (e) {}

  function validLetter(letter, isDraft) {
    return letter && typeof letter.id === 'string' && typeof letter.title === 'string' && typeof letter.body === 'string' &&
      (isDraft && letter.date === '' || /^\d{4}-\d{2}-\d{2}$/.test(letter.date)) && ['大大布', '小小二'].indexOf(letter.sender) !== -1;
  }

  try {
    localLetters = JSON.parse(localStorage.getItem(lettersKey) || '[]');
    if (!Array.isArray(localLetters) || !localLetters.every(function (letter) { return validLetter(letter, false); })) throw new Error('invalid letters');
    localOriginalPhotos = JSON.parse(localStorage.getItem(originalPhotosKey) || '[]');
    if (!Array.isArray(localOriginalPhotos)) throw new Error('invalid original photos');
    draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    if (draft && !validLetter(draft, true)) throw new Error('invalid draft');
  } catch (e) {
    localLetters = [];
    localOriginalPhotos = [];
    draft = null;
    storageHealthy = false;
    status.textContent = '无法读取此浏览器的本机信件，原有存储未被覆盖。登录后的云端信箱仍可读取。';
  }

  function cloneLetter(letter) {
    return Object.assign({}, letter, { photos: (letter.photos || []).slice() });
  }
  function loadLocalMailbox() {
    letters = localLetters.map(cloneLetter);
    trashedLetters = [];
    if (original) original.photos = localOriginalPhotos.slice();
  }
  loadLocalMailbox();

  // 退出登录时立刻释放 IndexedDB 连接与所有 Blob URL，配合 sync.js 彻底销毁敏感缓存
  window.addEventListener('story-clear-sensitive-cache', function () {
    if (dbInstance) {
      try { dbInstance.close(); } catch (e) {}
      dbInstance = null;
    }
    dbPromise = null;
    ['compose', 'reader'].forEach(function (place) {
      photoUrls[place].forEach(function (u) { URL.revokeObjectURL(u); });
      photoUrls[place] = [];
    });
    if (fullUrl) {
      URL.revokeObjectURL(fullUrl);
      fullUrl = '';
    }
    letters = [];
    trashedLetters = [];
    original = null;
    current = null;
  });

  function storySync() { return window.storySync; }
  function role() { return storySync() && storySync().getRole(); }
  function syncing() { return Boolean(role()); }
  function node(tag, className, value) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (value !== undefined && value !== '') el.textContent = value;
    return el;
  }
  function recipient(letter) { return letter.sender === '大大布' ? '小小二' : '大大布'; }

  function isLockedForRecipient(letter) {
    if (!letter || !letter.unlock_at) return false;
    var ts = Date.parse(letter.unlock_at);
    if (!Number.isFinite(ts) || ts <= Date.now()) return false;
    return letter.sender !== role();
  }

  function isScheduledFuture(letter) {
    if (!letter || !letter.unlock_at) return false;
    var ts = Date.parse(letter.unlock_at);
    return Number.isFinite(ts) && ts > Date.now();
  }

  function isUnreadForMe(letter) {
    if (!letter || letter.original || letter.deleted_at) return false;
    if (letter.sender === role()) return false;
    if (isLockedForRecipient(letter)) return false;
    return !letter.read_at;
  }

  function formatDateTimeLabel(isoStr) {
    if (!isoStr) return '';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    return y + '.' + m + '.' + day + ' ' + hh + ':' + mm;
  }

  function toDatetimeLocalValue(isoStr) {
    if (!isoStr) return '';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    return y + '-' + m + '-' + day + 'T' + hh + ':' + mm;
  }

  function formatRemainingDuration(isoStr) {
    var diff = Math.max(0, Date.parse(isoStr) - Date.now());
    var mins = Math.ceil(diff / 60000);
    if (mins < 60) return '约 ' + mins + ' 分钟后';
    var hours = Math.floor(mins / 60);
    if (hours < 24) return '约 ' + hours + ' 小时 ' + (mins % 60) + ' 分钟后';
    var days = Math.floor(hours / 24);
    return '约 ' + days + ' 天 ' + (hours % 24) + ' 小时后';
  }

  function show(panel, focusId) {
    var locked = document.getElementById('mailbox-locked');
    if (!syncing()) {
      if (locked) locked.hidden = false;
      [listPanel, composePanel, reader].forEach(function (el) { if (el) el.hidden = true; });
      return;
    }
    if (locked) locked.hidden = true;
    [listPanel, composePanel, reader].forEach(function (el) { if (el) el.hidden = el !== panel; });
    if (focusId) {
      var target = document.getElementById(focusId);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
  }

  function writeLocalLetters(next) {
    try {
      localStorage.setItem(lettersKey, JSON.stringify(next));
      localLetters = next.map(cloneLetter);
      return true;
    } catch (e) { return false; }
  }
  function saveLocalOriginalPhotos(photos) {
    try {
      localStorage.setItem(originalPhotosKey, JSON.stringify(photos));
      localOriginalPhotos = photos.slice();
      return true;
    } catch (e) { return false; }
  }

  function setSyncNote() {
    if (!syncNote) return;
    var signedIn = role();
    syncNote.textContent = signedIn ? '已登录为' + signedIn + '：信件和实体信照片会自动同步给对方。' : '当前信件只保存在本机。登录后可同步给对方。';
    if (syncButton) syncButton.hidden = Boolean(signedIn);
  }

  function getAllActiveLetters() {
    return (original ? [original] : []).concat(letters).sort(function (a, b) {
      var da = String(a.date || '').replace(/\./g, '-');
      var db = String(b.date || '').replace(/\./g, '-');
      return db.localeCompare(da) || String(b.id).localeCompare(String(a.id));
    });
  }

  function matchesLetterQuery(letter) {
    var q = (searchQuery || '').trim().toLowerCase();
    if (!q) return true;
    var safeBody = isLockedForRecipient(letter) ? '' : (letter.body || '');
    var hay = [letter.title || '', letter.date || '', letter.sender || '', recipient(letter), safeBody].join(' ').toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function setViewMode(nextMode) {
    viewMode = nextMode === 'grid' ? 'grid' : 'stack';
    try { localStorage.setItem(viewPrefKey, viewMode); } catch (e) {}
    if (viewStackBtn) viewStackBtn.setAttribute('aria-pressed', String(viewMode === 'stack'));
    if (viewGridBtn) viewGridBtn.setAttribute('aria-pressed', String(viewMode === 'grid'));
    renderList();
  }

  if (viewStackBtn) viewStackBtn.addEventListener('click', function () { setViewMode('stack'); });
  if (viewGridBtn) viewGridBtn.addEventListener('click', function () { setViewMode('grid'); });
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      searchQuery = searchInput.value;
      renderList();
    });
  }

  function buildLetterBadge(letter) {
    if (isLockedForRecipient(letter)) {
      return node('span', 'letter-badge is-timecapsule', '⏳ 慢递 · ' + formatDateTimeLabel(letter.unlock_at) + ' 开启');
    }
    if (isUnreadForMe(letter)) {
      return node('span', 'letter-badge is-unread', '💌 火漆未拆');
    }
    if (isScheduledFuture(letter) && letter.sender === role()) {
      return node('span', 'letter-badge is-timecapsule', '⏳ 慢递至 ' + formatDateTimeLabel(letter.unlock_at));
    }
    return null;
  }

  function renderRecycleBin() {
    if (!recycleBinEl) return;
    recycleBinEl.replaceChildren();
    if (!syncing() || !trashedLetters.length) {
      recycleBinEl.hidden = true;
      return;
    }
    recycleBinEl.hidden = false;
    var details = document.createElement('details');
    details.className = 'mailbox-trash-details';
    var summary = document.createElement('summary');
    summary.textContent = '🗑️ 信箱回收站（' + trashedLetters.length + ' 封，保留 30 天内可恢复）';
    details.appendChild(summary);

    var wrap = node('div', 'mailbox-trash-list', '');
    var now = Date.now();
    trashedLetters.forEach(function (letter) {
      var delTs = Date.parse(letter.deleted_at) || now;
      var daysLeft = Math.max(0, 30 - Math.floor((now - delTs) / 86400000));
      var row = node('div', 'mailbox-trash-item', '');
      var info = node('span', 'mailbox-trash-info', letter.date + ' · 《' + letter.title + '》（' + letter.sender + '，剩余 ' + daysLeft + ' 天）');
      row.appendChild(info);

      var actions = node('div', 'mailbox-trash-actions', '');
      if (letter.sender === role()) {
        var restoreBtn = node('button', 'gallery-restore', '恢复');
        restoreBtn.type = 'button';
        restoreBtn.addEventListener('click', async function () {
          restoreBtn.disabled = true;
          status.textContent = '正在恢复信件…';
          try {
            await storySync().restoreLetter(letter.id);
            await loadCloudMailbox(false);
            status.textContent = '已恢复信件《' + letter.title + '》。';
          } catch (err) {
            status.textContent = '恢复失败：' + (err.message || '请稍后重试');
            restoreBtn.disabled = false;
          }
        });
        actions.appendChild(restoreBtn);

        var purgeBtn = node('button', 'gallery-purge', '永久抹除');
        purgeBtn.type = 'button';
        purgeBtn.addEventListener('click', async function () {
          if (!window.confirm('⚠️ 确定永久删除信件《' + letter.title + '》吗？\n实体信照片与正文将被物理清除，不可恢复！')) return;
          purgeBtn.disabled = true;
          status.textContent = '正在永久删除…';
          try {
            await storySync().deleteLetter(letter.id);
            await loadCloudMailbox(false);
            status.textContent = '已永久删除信件《' + letter.title + '》。';
          } catch (err) {
            status.textContent = '永久删除失败：' + (err.message || '请稍后重试');
            purgeBtn.disabled = false;
          }
        });
        actions.appendChild(purgeBtn);
      } else {
        actions.appendChild(node('span', 'gallery-base-tag', '仅写信人可管理'));
      }
      row.appendChild(actions);
      wrap.appendChild(row);
    });

    details.appendChild(wrap);
    recycleBinEl.appendChild(details);
  }

  function renderList(direction) {
    var countEl = document.getElementById('letter-count');
    var posEl = document.getElementById('stack-position');
    if (viewStackBtn) viewStackBtn.setAttribute('aria-pressed', String(viewMode === 'stack'));
    if (viewGridBtn) viewGridBtn.setAttribute('aria-pressed', String(viewMode === 'grid'));

    if (!syncing()) {
      list.replaceChildren();
      if (directoryEl) directoryEl.replaceChildren();
      if (countEl) countEl.textContent = '';
      if (posEl) posEl.textContent = '';
      if (filterBar) filterBar.hidden = true;
      if (recycleBinEl) recycleBinEl.hidden = true;
      resume.hidden = true;
      return;
    }

    var all = getAllActiveLetters();
    var unreadTotal = all.filter(isUnreadForMe).length;
    if (countEl) {
      countEl.textContent = all.length + ' 封信' + (unreadTotal ? ' · ' + unreadTotal + ' 封待拆新信' : ' · 按写信日期排列');
    }
    resume.hidden = !draft;
    renderRecycleBin();

    if (viewMode === 'grid') {
      list.hidden = true;
      if (stackControls) stackControls.hidden = true;
      if (filterBar) filterBar.hidden = false;
      if (directoryEl) {
        directoryEl.hidden = false;
        directoryEl.replaceChildren();
        var filtered = all.filter(matchesLetterQuery);
        if (!filtered.length) {
          directoryEl.appendChild(node('p', 'mailbox-empty-hint', searchQuery ? '没有找到匹配的信件，换个词试试吧。' : '信箱里还没有信件。'));
          return;
        }
        filtered.forEach(function (letter) {
          var card = node('button', 'letter-dir-card' + (isUnreadForMe(letter) ? ' is-unread' : '') + (isLockedForRecipient(letter) ? ' is-locked' : ''), '');
          card.type = 'button';
          var top = node('div', 'letter-dir-top', '');
          var t = node('time', '', String(letter.date || '').replace(/-/g, '.'));
          top.appendChild(t);
          var badge = buildLetterBadge(letter);
          if (badge) top.appendChild(badge);
          card.appendChild(top);

          card.appendChild(node('strong', 'letter-dir-title', letter.title));
          card.appendChild(node('span', 'letter-address', letter.sender + ' 写给 ' + recipient(letter)));

          var previewText = isLockedForRecipient(letter)
            ? '时光慢递封存中，到期后方可拆封阅读…'
            : (isUnreadForMe(letter)
                ? '火漆封口完好，轻触拆开阅读…'
                : (String(letter.body || '').replace(/\s+/g, ' ').trim().slice(0, 66) || (letter.photos && letter.photos.length ? '收录了 ' + letter.photos.length + ' 页实体信照片' : '点击拆阅')));
          card.appendChild(node('p', 'letter-dir-excerpt', previewText));

          var foot = node('div', 'letter-dir-foot', '');
          var photoLen = (letter.photos || []).length;
          foot.appendChild(node('span', '', photoLen ? ('📎 ' + photoLen + ' 页字迹') : '电子信笺'));
          foot.appendChild(node('span', 'letter-open-hint', isLockedForRecipient(letter) ? '查看开启时间 →' : (isUnreadForMe(letter) ? '去拆火漆 →' : '打开读信 →')));
          card.appendChild(foot);

          card.addEventListener('click', function () { readLetter(letter); });
          directoryEl.appendChild(card);
        });
      }
      return;
    }

    // 叠放信封模式
    list.hidden = false;
    if (stackControls) stackControls.hidden = false;
    if (filterBar) filterBar.hidden = true;
    if (directoryEl) directoryEl.hidden = true;

    var outgoing = list.querySelector('.letter-envelope:not(:disabled)');
    var animate = direction && outgoing && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var outgoingTransform;
    if (animate) {
      outgoingTransform = getComputedStyle(outgoing).transform;
      outgoing = outgoing.cloneNode(true);
      outgoing.disabled = true;
      outgoing.setAttribute('aria-hidden', 'true');
    }
    list.replaceChildren();

    if (!all.length) {
      if (posEl) posEl.textContent = '0 / 0';
      document.getElementById('previous-envelope').disabled = true;
      document.getElementById('next-envelope').disabled = true;
      return;
    }

    stackIndex = Math.max(0, Math.min(stackIndex, all.length - 1));
    all.forEach(function (letter, index) {
      var button = node('button', 'letter-envelope' + (isUnreadForMe(letter) ? ' is-unread' : '') + (isLockedForRecipient(letter) ? ' is-locked' : ''), '');
      button.type = 'button';
      var depth = (index - stackIndex + all.length) % all.length;
      button.style.setProperty('--depth', depth);
      button.style.zIndex = all.length - depth;
      button.hidden = depth > 2;
      button.disabled = depth !== 0;
      if (depth) button.setAttribute('aria-hidden', 'true');
      button.setAttribute('aria-label', '读信：' + letter.title + '，' + letter.date);

      var headRow = node('div', 'envelope-head-row', '');
      var date = node('time', '', String(letter.date || '').replace(/-/g, '.'));
      date.dateTime = letter.date;
      headRow.appendChild(date);
      var badge = buildLetterBadge(letter);
      if (badge) headRow.appendChild(badge);
      button.appendChild(headRow);

      button.appendChild(node('strong', '', letter.title));
      button.appendChild(node('span', 'letter-address', letter.sender + ' 写给 ' + recipient(letter)));
      if (letter.localOnly) button.appendChild(node('span', '', '仅保存在本机，等待写信人登录同步'));
      var openLabel = isLockedForRecipient(letter)
        ? '查看慢递开启时间 →'
        : (isUnreadForMe(letter) ? '轻触拆开火漆封口 →' : '拆开这封信 →');
      button.appendChild(node('span', 'letter-open', openLabel));
      button.addEventListener('click', function () { readLetter(letter); });
      list.appendChild(button);
    });

    if (animate) {
      var incoming = list.querySelector('.letter-envelope:not(:disabled)');
      if (incoming) {
        var incomingTransform = getComputedStyle(incoming).transform;
        outgoing.style.zIndex = all.length + 1;
        list.appendChild(outgoing);
        var options = { duration: 360, easing: 'cubic-bezier(.22, .61, .36, 1)' };
        outgoing.animate([
          { transform: outgoingTransform, opacity: 1 },
          { transform: 'translateX(' + (-direction * 90) + 'px) rotateZ(' + (-direction * 8) + 'deg) ' + outgoingTransform, opacity: 0 }
        ], options).finished.then(function () { outgoing.remove(); }).catch(function () { outgoing.remove(); });
        incoming.animate([
          { transform: 'translateX(' + (direction * 90) + 'px) rotateZ(' + (direction * 6) + 'deg) ' + incomingTransform, opacity: 0 },
          { transform: incomingTransform, opacity: 1 }
        ], options);
      }
    }
    posEl.textContent = (stackIndex + 1) + ' / ' + all.length;
    document.getElementById('previous-envelope').disabled = stackIndex === 0;
    document.getElementById('next-envelope').disabled = stackIndex === all.length - 1;
  }

  // ---------- 叠放信封移动端左右滑动切信手势 ----------
  (function initEnvelopeSwipe() {
    if (!list) return;
    var sx = 0;
    var sy = 0;
    var active = false;
    list.addEventListener('touchstart', function (e) {
      if (viewMode !== 'stack' || e.touches.length !== 1) { active = false; return; }
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      active = true;
    }, { passive: true });
    list.addEventListener('touchend', function (e) {
      if (!active || viewMode !== 'stack' || !e.changedTouches.length) return;
      active = false;
      var all = getAllActiveLetters();
      if (all.length <= 1) return;
      var dx = e.changedTouches[0].clientX - sx;
      var dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0 && stackIndex < all.length - 1) {
          stackIndex++;
          renderList(1);
        } else if (dx > 0 && stackIndex > 0) {
          stackIndex--;
          renderList(-1);
        }
      }
    }, { passive: true });
  })();

  function canEdit(letter) {
    return Boolean(letter) && !letter.original && (!syncing() || letter.sender === role());
  }
  function canDelete(letter) {
    return Boolean(letter) && !letter.original && (!syncing() || letter.sender === role() || letter.localOnly);
  }

  // ---------- 多段排版渲染 + 智能防重复称呼/落款 ----------
  function hasLeadingSalutation(firstLine, targetRecipient) {
    var trimmed = firstLine.trim();
    if (!trimmed) return false;
    if (trimmed.length <= 20 && /[:：]$/.test(trimmed)) return true;
    if (new RegExp('^(亲爱的|致|给|To\\s+|Dear\\s+|嗨|你好|' + targetRecipient + ')', 'i').test(trimmed) && trimmed.length <= 24) {
      return true;
    }
    return false;
  }

  function hasTrailingSignoff(lastLine, senderName) {
    var trimmed = lastLine.trim();
    if (!trimmed) return false;
    if (/^(——|--|—)/.test(trimmed)) return true;
    if (trimmed.length <= 24 && (trimmed.indexOf(senderName) !== -1 || /^(爱你的|想你的|永远爱你的)/.test(trimmed))) {
      return true;
    }
    return false;
  }

  function splitLetterParagraphs(rawText) {
    var normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
    if (!normalized) return [];
    // 若包含空行则按空行分段，否则按单换行分段，保证每段都有舒适的段落间距
    var blocks = /\n\s*\n/.test(normalized) ? normalized.split(/\n\s*\n/) : normalized.split(/\n+/);
    return blocks.map(function (p) { return p.trim(); }).filter(Boolean);
  }

  function renderUnlockedLetterBody(letter) {
    content.replaceChildren();
    var article = node('article', 'essay', '');
    var header = node('header', 'essay-head', '');
    header.appendChild(node('p', 'essay-date', String(letter.date || '2026.08.19').replace(/-/g, '.')));
    header.appendChild(node('h2', 'essay-title', letter.title || '小作文'));
    if (isScheduledFuture(letter) && letter.sender === role()) {
      header.appendChild(node('p', 'letter-schedule-note', '⏳ 时光慢递：对方将在 ' + formatDateTimeLabel(letter.unlock_at) + ' 解锁拆阅'));
    }
    article.appendChild(header);

    var bodyEl = node('div', 'essay-body', '');
    if (letter.original) {
      if (letter.body) {
        splitLetterParagraphs(letter.body).forEach(function (trimmed) {
          var pClass = 'essay-p';
          if (trimmed.startsWith('——') || trimmed.startsWith('--')) pClass += ' essay-sign';
          bodyEl.appendChild(node('p', pClass, trimmed));
        });
      } else {
        bodyEl.appendChild(node('p', 'essay-p', '正在从云端读取信件内容…'));
      }
    } else {
      var rec = recipient(letter);
      var paras = splitLetterParagraphs(letter.body);
      if (!paras.length) {
        bodyEl.appendChild(node('p', 'essay-p', '给' + rec + '：'));
        bodyEl.appendChild(node('p', 'essay-p essay-empty-note', '（这封信收录在下方纸上字迹照片中）'));
        bodyEl.appendChild(node('p', 'essay-p essay-sign', '——' + letter.sender));
      } else {
        if (!hasLeadingSalutation(paras[0], rec)) {
          bodyEl.appendChild(node('p', 'essay-p', '给' + rec + '：'));
        }
        var alreadySigned = hasTrailingSignoff(paras[paras.length - 1], letter.sender);
        paras.forEach(function (pText, idx) {
          var isLast = idx === paras.length - 1;
          var cls = 'essay-p' + (isLast && alreadySigned ? ' essay-sign' : '');
          bodyEl.appendChild(node('p', cls, pText));
        });
        if (!alreadySigned) {
          bodyEl.appendChild(node('p', 'essay-p essay-sign', '——' + letter.sender));
        }
      }
      if (letter.read_at) {
        bodyEl.appendChild(node('p', 'letter-read-receipt', '💌 首次拆阅于 ' + formatDateTimeLabel(letter.read_at)));
      }
    }

    article.appendChild(bodyEl);
    content.appendChild(article);
  }

  function readLetter(letter) {
    if (!syncing()) {
      if (storySync()) storySync().openAuth();
      return;
    }
    current = letter;
    content.replaceChildren();
    if (sealStage) {
      sealStage.replaceChildren();
      sealStage.hidden = true;
    }

    var lockedFuture = isLockedForRecipient(letter);
    var needsWaxUnseal = !lockedFuture && isUnreadForMe(letter);

    document.getElementById('edit-letter').hidden = !canEdit(letter);
    if (deleteButton) deleteButton.hidden = !canDelete(letter);
    if (downloadButton) downloadButton.hidden = lockedFuture || needsWaxUnseal;

    // 1. 时光慢递尚未到达解锁时刻（收信人视角严格保密）
    if (lockedFuture) {
      if (readerBodyWrap) readerBodyWrap.hidden = true;
      if (sealStage) {
        sealStage.hidden = false;
        var capCard = node('div', 'wax-seal-card is-timecapsule', '');
        capCard.appendChild(node('div', 'wax-seal-icon', '⏳'));
        capCard.appendChild(node('p', 'wax-seal-kicker', 'TIME CAPSULE LETTER'));
        capCard.appendChild(node('h2', '', '《' + letter.title + '》还在时光旅途中'));
        capCard.appendChild(node('p', 'wax-seal-desc', letter.sender + ' 为这封信设定了时光慢递，将于 ' + formatDateTimeLabel(letter.unlock_at) + '（' + formatRemainingDuration(letter.unlock_at) + '）准时为你开启。'));
        sealStage.appendChild(capCard);
      }
      show(reader, 'back-to-mailbox');
      return;
    }

    // 2. 收信人首次拆阅：呈现火漆封口拆信仪式
    if (needsWaxUnseal && sealStage && readerBodyWrap) {
      readerBodyWrap.hidden = true;
      sealStage.hidden = false;
      var sealCard = node('div', 'wax-seal-card', '');
      sealCard.appendChild(node('p', 'wax-seal-kicker', String(letter.date || '').replace(/-/g, '.') + ' · ' + letter.sender + ' 寄出'));
      sealCard.appendChild(node('h2', '', '致 ' + recipient(letter) + ' 亲启'));
      sealCard.appendChild(node('p', 'wax-seal-title', '《' + letter.title + '》'));
      var unsealBtn = node('button', 'wax-seal-stamp', '');
      unsealBtn.type = 'button';
      unsealBtn.setAttribute('aria-label', '拆开火漆封口阅读信件');
      unsealBtn.appendChild(node('span', 'wax-seal-emblem', '♡'));
      unsealBtn.appendChild(node('span', 'wax-seal-cta', '轻触拆开火漆封口'));
      unsealBtn.addEventListener('click', async function () {
        unsealBtn.disabled = true;
        sealCard.classList.add('is-breaking');
        var readIso = new Date().toISOString();
        try {
          if (storySync() && storySync().markLetterRead) {
            var remoteTs = await storySync().markLetterRead(letter.id);
            if (remoteTs) readIso = remoteTs;
          }
        } catch (e) {}
        letter.read_at = readIso;
        setTimeout(function () {
          sealStage.hidden = true;
          sealStage.replaceChildren();
          readerBodyWrap.hidden = false;
          if (downloadButton) downloadButton.hidden = false;
          openUnlockedReaderContent(letter);
          renderList();
        }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420);
      });
      sealCard.appendChild(unsealBtn);
      sealStage.appendChild(sealCard);
      show(reader, 'back-to-mailbox');
      return;
    }

    if (readerBodyWrap) readerBodyWrap.hidden = false;
    openUnlockedReaderContent(letter);
    show(reader, 'letter-content');
  }

  function openUnlockedReaderContent(letter) {
    renderUnlockedLetterBody(letter);
    renderPhotos('reader', letter.photos || []);
    if (readerPhotosSection) {
      var hasPhotos = (letter.photos || []).length > 0;
      var canAddPhotos = !syncing() || letter.original || canEdit(letter);
      readerPhotosSection.hidden = !hasPhotos && !canAddPhotos;
    }
    document.getElementById('reader-photo-input').hidden = syncing() && !letter.original && !canEdit(letter);
    memoryLink.hidden = !letter.memory;
    if (letter.memory) memoryLink.href = 'index.html?memory=' + encodeURIComponent(letter.memory) + '#photos';
  }

  function today() {
    var now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }

  function compose(letter) {
    if (!syncing()) {
      if (storySync()) storySync().openAuth();
      return;
    }
    composePhotos = (letter && letter.photos || []).slice();
    removedComposePhotos = [];
    renderPhotos('compose', composePhotos);
    editingId = letter && letter.id !== 'draft' ? letter.id : null;
    fields.sender.value = role() || letter && letter.sender || '大大布';
    fields.sender.disabled = syncing();
    fields.date.value = letter ? letter.date : today();
    fields.title.value = letter ? letter.title : '';
    fields.body.value = letter ? letter.body : '';
    fields.memory.value = letter && letter.memory || '';
    if (fields.unlockAt) {
      fields.unlockAt.value = letter && letter.unlock_at ? toDatetimeLocalValue(letter.unlock_at) : '';
    }
    fields.title.setCustomValidity('');
    fields.body.setCustomValidity('');
    document.getElementById('compose-title').textContent = editingId ? '修改这封信' : '写一封信';
    if (composeDeleteButton) composeDeleteButton.hidden = !editingId || !canDelete(letter);
    draftStatus.textContent = syncing() ? '草稿只保存在此浏览器，收进信箱后会同步。' : '草稿会自动保存在此浏览器。';
    show(composePanel, 'compose-title');
  }

  function values() {
    var unlockIso = null;
    if (fields.unlockAt && fields.unlockAt.value) {
      var parsed = new Date(fields.unlockAt.value);
      if (!isNaN(parsed.getTime())) unlockIso = parsed.toISOString();
    }
    return {
      id: editingId || 'draft',
      sender: role() || fields.sender.value,
      date: fields.date.value,
      title: fields.title.value,
      body: fields.body.value,
      memory: fields.memory.value,
      unlock_at: unlockIso,
      photos: composePhotos.slice()
    };
  }

  function saveDraft() {
    clearTimeout(draftTimer);
    if (!storageHealthy) return false;
    var value = values();
    try {
      if (value.title.trim() || value.body.trim() || value.photos.length) {
        localStorage.setItem(draftKey, JSON.stringify(value));
        draft = value;
        draftStatus.textContent = '草稿已保存在此浏览器';
      } else {
        localStorage.removeItem(draftKey);
        draft = null;
        draftStatus.textContent = '还没有写下内容';
      }
      return true;
    } catch (e) {
      draftStatus.textContent = '草稿未能保存，请先复制文字留存。';
      return false;
    }
  }

  function clearDraft() {
    try { localStorage.removeItem(draftKey); } catch (e) {}
    draft = null;
  }

  form.addEventListener('input', function () {
    fields.title.setCustomValidity('');
    fields.body.setCustomValidity('');
    draftStatus.textContent = '正在保存草稿…';
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 300);
  });

  // ---------- 信箱照片存储与签名极速缩略图（彻底淘汰并发全量 download 二进制 Blob） ----------
  function photoStore(mode, action) {
    if (!dbPromise) dbPromise = new Promise(function (resolve, reject) {
      var request = indexedDB.open('story-mailbox-photos', 1);
      request.onupgradeneeded = function () {
        if (!request.result.objectStoreNames.contains('photos')) {
          request.result.createObjectStore('photos');
        }
      };
      request.onsuccess = function () {
        dbInstance = request.result;
        resolve(request.result);
      };
      request.onerror = function () { dbPromise = null; reject(request.error); };
    });
    return dbPromise.then(function (db) {
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction('photos', mode);
        var request = action(transaction.objectStore('photos'));
        transaction.oncomplete = function () { resolve(request.result); };
        transaction.onerror = transaction.onabort = function () { reject(transaction.error); };
      });
    });
  }

  async function readLocalPhotoBlob(photo) {
    var fallback = await photoStore('readonly', function (store) { return store.get(photo.id); });
    if (!fallback) throw new Error('missing local photo');
    return fallback;
  }

  async function uploadUnsyncedPhotos(letterId, photos) {
    var saved = [];
    for (var index = 0; index < photos.length; index++) {
      var photo = photos[index];
      if (photo.storage_path) {
        saved.push(photo);
        continue;
      }
      var blob = await readLocalPhotoBlob(photo);
      saved.push(await storySync().uploadLetterPhoto(letterId, blob, photo.name || ('page-' + (index + 1) + '.webp'), index));
      try {
        await photoStore('readwrite', function (store) { return store.delete(photo.id); });
      } catch (e) {}
    }
    return saved;
  }

  async function saveCloudLetter(letter) {
    var saved = await storySync().saveLetter(letter);
    editingId = saved.id;
    saved.photos = await uploadUnsyncedPhotos(saved.id, letter.photos || []);
    for (var i = 0; i < removedComposePhotos.length; i++) {
      await storySync().removeLetterPhoto(removedComposePhotos[i]);
    }
    return saved;
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (photoBusy) { draftStatus.textContent = '照片还在处理，请稍候。'; return; }
    var letter = values();
    fields.title.setCustomValidity(letter.title.trim() ? '' : '请填写信的标题');
    fields.body.setCustomValidity(letter.body.trim() || letter.photos.length ? '' : '请填写电子版内容，或添加实体信件照片');
    if (!form.reportValidity()) return;
    if (!syncing() && !storageHealthy) { draftStatus.textContent = '当前无法保存，请先复制文字留存。'; return; }
    clearTimeout(draftTimer);
    letter.id = editingId || crypto.randomUUID();
    letter.title = letter.title.trim();
    try {
      if (syncing()) {
        draftStatus.textContent = '正在同步信件和照片…';
        letter = await saveCloudLetter(letter);
        letters = letters.filter(function (item) { return item.id !== letter.id; }).concat([letter]);
        status.textContent = letter.unlock_at && Date.parse(letter.unlock_at) > Date.now()
          ? '时光慢递信件已封存同步，将在设定时刻为对方开启。'
          : '这封信和实体信照片已同步给对方。';
      } else {
        var next = letters.filter(function (item) { return item.id !== letter.id; }).concat([letter]);
        if (!writeLocalLetters(next)) throw new Error('local storage failed');
        letters = next;
        status.textContent = '这封信已收进当前浏览器的信箱。';
      }
      clearDraft();
      renderList();
      readLetter(letter);
    } catch (err) {
      draftStatus.textContent = syncing() ? ('同步失败：' + storySync().formatError(err) + '（草稿仍保存在此浏览器）') : '信件未能保存，请先复制文字留存。';
      saveDraft();
    }
  });

  document.getElementById('write-letter').addEventListener('click', function () { compose(draft); });
  resume.addEventListener('click', function () { compose(draft); });
  document.getElementById('cancel-letter').addEventListener('click', function () { saveDraft(); renderList(); show(listPanel, 'mailbox-list-title'); });
  document.getElementById('back-to-mailbox').addEventListener('click', function () { renderList(); show(listPanel, 'mailbox-list-title'); });
  document.getElementById('edit-letter').addEventListener('click', function () {
    if (draft && draft.id !== current.id) {
      status.textContent = '还有一封未完成的草稿，请先收进信箱，再修改其他信件。';
      renderList();
      show(listPanel, 'mailbox-list-title');
      return;
    }
    compose(current);
  });

  // 软删除移入信箱 30 天回收站
  async function deleteLetterAction(letter) {
    if (!letter || !canDelete(letter)) return;
    var letterTitle = letter.title || '这封信';
    var isCloud = syncing() && !letter.localOnly;
    var promptMsg = isCloud
      ? '确定将信件《' + letterTitle + '》移入回收站吗？\n移入后保留 30 天，可在信箱底部回收站随时恢复。'
      : '确定删除本机信件《' + letterTitle + '》吗？';
    if (!window.confirm(promptMsg)) return;

    var controlsToDisable = [deleteButton, composeDeleteButton].filter(Boolean);
    controlsToDisable.forEach(function (btn) { btn.disabled = true; });

    status.textContent = isCloud ? '正在移入回收站…' : '正在删除信件…';
    try {
      if (isCloud) {
        await storySync().softDeleteLetter(letter.id);
        letter.deleted_at = new Date().toISOString();
        trashedLetters.unshift(letter);
      }

      letters = letters.filter(function (item) { return item.id !== letter.id; });
      var nextLocal = localLetters.filter(function (item) { return item.id !== letter.id; });
      writeLocalLetters(nextLocal);

      if (draft && draft.id === letter.id) {
        clearDraft();
      }

      photoUrls.reader.forEach(function (url) { URL.revokeObjectURL(url); });
      photoUrls.reader = [];
      photoUrls.compose.forEach(function (url) { URL.revokeObjectURL(url); });
      photoUrls.compose = [];

      editingId = null;
      current = null;
      composePhotos = [];
      removedComposePhotos = [];

      renderList();
      show(listPanel, 'mailbox-list-title');
      status.textContent = isCloud ? '已将《' + letterTitle + '》移入信箱回收站（30 天内可恢复）。' : '这封信已删除。';
    } catch (err) {
      status.textContent = '操作失败：' + (err.message || '请稍后重试');
    } finally {
      controlsToDisable.forEach(function (btn) { btn.disabled = false; });
    }
  }

  if (deleteButton) {
    deleteButton.addEventListener('click', function () {
      if (current) deleteLetterAction(current);
    });
  }
  if (composeDeleteButton) {
    composeDeleteButton.addEventListener('click', function () {
      var target = (editingId && letters.find(function (item) { return item.id === editingId; })) || current;
      if (target) deleteLetterAction(target);
    });
  }

  document.getElementById('download-letter').addEventListener('click', function () {
    if (!current || isLockedForRecipient(current)) return;
    var text = current.date + '\n\n' + content.innerText;
    var txtBlob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var txtName = current.date + '-' + current.title.replace(/[\\/:*?"<>|]/g, '_') + '.txt';
    if (window.OurStoryAndroid && typeof window.OurStoryAndroid.saveDataUrl === 'function') {
      var fr = new FileReader();
      fr.onloadend = function () {
        window.OurStoryAndroid.saveDataUrl(fr.result, txtName, 'text/plain');
      };
      fr.readAsDataURL(txtBlob);
      return;
    }
    var url = URL.createObjectURL(txtBlob);
    var link = document.createElement('a');
    link.href = url;
    link.download = txtName;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  function populateMemoryOptions() {
    if (!storySync()) return;
    storySync().loadGallery().then(function (res) {
      if (!res || !res.entries) return;
      fields.memory.replaceChildren(node('option', '', '不关联回忆'));
      fields.memory.options[0].value = '';
      res.entries.filter(function (e) { return !e.deleted_at && !e.hidden; }).forEach(function (entry) {
        var label = (entry.memory_date || entry.folder) + ' · ' + entry.title;
        var option = node('option', '', label);
        option.value = entry.folder;
        fields.memory.appendChild(option);
      });
      fields.memory.disabled = false;
      if (!composePanel.hidden && draft) fields.memory.value = draft.memory || '';
    }).catch(function () {
      fields.memory.disabled = true;
    });
  }

  document.getElementById('previous-envelope').addEventListener('click', function () { stackIndex--; renderList(-1); });
  document.getElementById('next-envelope').addEventListener('click', function () { stackIndex++; renderList(1); });

  function saveReaderPhotos(photos) {
    if (syncing()) {
      if (current.original && !saveLocalOriginalPhotos(photos.filter(function (photo) { return !photo.storage_path; }))) throw new Error('local storage failed');
    } else if (current.original) {
      if (!saveLocalOriginalPhotos(photos)) throw new Error('local storage failed');
    } else if (writeLocalLetters(letters.map(function (letter) { return letter.id === current.id ? Object.assign({}, letter, { photos: photos }) : letter; }))) {
      letters = localLetters.map(cloneLetter);
    } else {
      throw new Error('local storage failed');
    }
    current.photos = photos;
  }

  function canRemovePhoto(photo) {
    return !photo.storage_path || photo.author === role();
  }

  async function removePhoto(place, photo) {
    var photos = place === 'compose' ? composePhotos : current.photos || [];
    var next = photos.filter(function (item) { return item.id !== photo.id; });
    if (place === 'compose') {
      if (photo.storage_path) removedComposePhotos.push(photo);
      else {
        photoStore('readwrite', function (store) { return store.delete(photo.id); }).catch(function () {});
      }
      composePhotos = next;
      saveDraft();
      renderPhotos(place, next);
      return;
    }
    try {
      if (photo.storage_path && syncing()) await storySync().removeLetterPhoto(photo);
      saveReaderPhotos(next);
      status.textContent = photo.storage_path ? '照片已从双方信箱移除。' : '照片已从当前浏览器移除。';
      renderPhotos(place, next);
    } catch (e) {
      status.textContent = '未能同步照片修改，请重试。';
    }
  }

  async function resolvePhotoDisplayUrl(place, photo, preferFull) {
    if (photo.storage_path && storySync() && typeof storySync().letterPhotoUrl === 'function') {
      var targetPath = preferFull ? photo.storage_path : (photo.thumb_path || photo.storage_path);
      var signed = storySync().letterPhotoUrl(targetPath) || storySync().letterPhotoUrl(photo.storage_path);
      if (!signed && typeof storySync().refreshLetterSignedUrls === 'function') {
        var refreshed = await storySync().refreshLetterSignedUrls([photo.storage_path, photo.thumb_path].filter(Boolean));
        signed = refreshed[targetPath] || refreshed[photo.storage_path] || '';
      }
      if (signed) return signed;
    }
    var blob = await readLocalPhotoBlob(photo);
    var objUrl = URL.createObjectURL(blob);
    if (place && photoUrls[place]) photoUrls[place].push(objUrl);
    return objUrl;
  }

  async function renderPhotos(place, photos) {
    var container = document.getElementById(place + '-photos');
    var version = String(Number(container.dataset.version || 0) + 1);
    container.dataset.version = version;
    photoUrls[place].forEach(function (url) { URL.revokeObjectURL(url); });
    photoUrls[place] = [];
    container.replaceChildren();
    if (!photos.length) {
      container.appendChild(node('p', 'photo-empty', '还没有收录实体信照片'));
      return;
    }

    var resolved = await Promise.all(photos.map(async function (photo, index) {
      try {
        var thumbUrl = await resolvePhotoDisplayUrl(place, photo, false);
        return { photo: photo, url: thumbUrl, index: index };
      } catch (err) {
        return { photo: photo, error: err, index: index };
      }
    }));
    if (container.dataset.version !== version) return;

    resolved.forEach(function (item) {
      var photo = item.photo;
      var index = item.index;
      if (item.error || !item.url) {
        container.appendChild(node('p', '', '第 ' + (index + 1) + ' 页照片暂无法读取，请刷新重试。'));
        return;
      }
      var card = node('div', 'photo-card', '');
      var button = node('button', 'photo-thumbnail', '');
      button.type = 'button';
      var img = document.createElement('img');
      img.src = item.url;
      img.alt = '第 ' + (index + 1) + ' 页：' + (photo.name || '');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.onerror = async function () {
        if (photo.storage_path && storySync() && storySync().refreshLetterSignedUrls) {
          var ref = await storySync().refreshLetterSignedUrls([photo.storage_path, photo.thumb_path].filter(Boolean));
          var fallback = ref[photo.thumb_path] || ref[photo.storage_path];
          if (fallback && img.src !== fallback) img.src = fallback;
        }
      };
      button.appendChild(img);
      button.addEventListener('click', (function (page) {
        return function () {
          gallery = photos.slice();
          galleryIndex = page;
          document.getElementById('photo-viewer').showModal();
          showPhoto();
        };
      })(index));
      card.appendChild(button);
      card.appendChild(node('span', '', '第 ' + (index + 1) + ' 页'));
      if (canRemovePhoto(photo)) {
        var remove = node('button', 'mail-link', '移除');
        remove.type = 'button';
        remove.addEventListener('click', (function (itemPhoto) {
          return function () { removePhoto(place, itemPhoto); };
        })(photo));
        card.appendChild(remove);
      }
      container.appendChild(card);
    });
  }

  ['compose', 'reader'].forEach(function (place) {
    var input = document.getElementById(place + '-photo-input');
    input.addEventListener('change', async function () {
      if (photoBusy || !storageHealthy) return;
      photoBusy = true;
      var files = Array.from(input.files);
      var message = place === 'compose' ? draftStatus : status;
      var controls = Array.from(document.querySelectorAll('#letter-form button, #cancel-letter, #back-to-mailbox, #edit-letter, #delete-letter, #compose-delete-letter, input[type=file]'));
      controls.forEach(function (el) { el.disabled = true; });
      message.textContent = '正在压缩并保存照片…';
      try {
        for (var i = 0; i < files.length; i++) {
          var file = files[i];
          var isHeic = storySync() && storySync().isHeicFile && storySync().isHeicFile(file);
          if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type) && !isHeic) {
            throw new Error('请使用 JPG、PNG、WebP 或 HEIC 照片。');
          }
          if (file.size > 20 * 1024 * 1024) throw new Error('单张照片不能超过 20 MB。');

          if (place !== 'compose' && syncing()) {
            // 阅读页在线补传：直接单次解码生成大图+缩略图上传私有桶，无需把原图塞进 IndexedDB
            var uploaded = await storySync().uploadLetterPhoto(current.id, file, file.name, (current.photos || []).length);
            current.photos = (current.photos || []).concat([uploaded]);
          } else {
            // 写信草稿暂存：先压缩为 ~180KB 高清 WebP 再写入 IndexedDB，防止多选 10MB 原图撑爆移动端存储
            var compressed = storySync() && storySync().compressImage
              ? await storySync().compressImage(file, 1920, 0.82)
              : file;
            var photo = { id: crypto.randomUUID(), name: file.name };
            await photoStore('readwrite', function (store) { return store.put(compressed, photo.id); });
            if (place === 'compose') {
              composePhotos.push(photo);
              fields.body.setCustomValidity('');
              if (!saveDraft()) throw new Error('draft storage failed');
            } else {
              saveReaderPhotos((current.photos || []).concat([photo]));
            }
          }
        }
        message.textContent = place === 'compose' && syncing()
          ? '照片已压缩暂存，收进信箱时将自动同步。'
          : syncing() ? '照片已同步给对方。' : '照片已保存在当前浏览器，点击缩略图可放大。';
      } catch (e) {
        message.textContent = e.message || '部分照片未能保存，请检查图片格式后重试。';
      } finally {
        photoBusy = false;
        input.value = '';
        controls.forEach(function (el) { el.disabled = false; });
        renderPhotos(place, place === 'compose' ? composePhotos : (current && current.photos) || []);
      }
    });
  });

  var viewer = document.getElementById('photo-viewer');
  var viewerScroll = document.getElementById('photo-viewer-scroll');
  var fullImage = document.getElementById('photo-full');
  var fullUrl = '';
  var viewVersion = 0;

  async function showPhoto() {
    var version = ++viewVersion;
    fullImage.removeAttribute('src');
    fullImage.classList.remove('actual-size');
    document.getElementById('photo-zoom').textContent = '查看原尺寸';
    document.getElementById('photo-page').textContent = (galleryIndex + 1) + ' / ' + gallery.length;
    document.getElementById('photo-previous').disabled = galleryIndex === 0;
    document.getElementById('photo-next').disabled = galleryIndex === gallery.length - 1;
    var item = gallery[galleryIndex];
    if (!item) return;
    try {
      if (item.storage_path && storySync() && storySync().letterPhotoUrl) {
        var signed = storySync().letterPhotoUrl(item.storage_path);
        if (!signed && storySync().refreshLetterSignedUrls) {
          var ref = await storySync().refreshLetterSignedUrls([item.storage_path]);
          signed = ref[item.storage_path] || '';
        }
        if (version !== viewVersion || !viewer.open) return;
        if (signed) {
          fullImage.src = signed;
          fullImage.alt = '实体信件第 ' + (galleryIndex + 1) + ' 页';
          return;
        }
      }
      var blob = await readLocalPhotoBlob(item);
      if (version !== viewVersion || !viewer.open) return;
      if (fullUrl) URL.revokeObjectURL(fullUrl);
      fullUrl = URL.createObjectURL(blob);
      fullImage.src = fullUrl;
      fullImage.alt = '实体信件第 ' + (galleryIndex + 1) + ' 页';
    } catch (e) {
      document.getElementById('photo-page').textContent = '照片读取失败';
    }
  }

  document.getElementById('photo-close').addEventListener('click', function () { viewer.close(); });
  viewer.addEventListener('close', function () {
    viewVersion++;
    fullImage.removeAttribute('src');
    if (fullUrl) { URL.revokeObjectURL(fullUrl); fullUrl = ''; }
  });
  document.getElementById('photo-previous').addEventListener('click', function () { if (galleryIndex > 0) { galleryIndex--; showPhoto(); } });
  document.getElementById('photo-next').addEventListener('click', function () { if (galleryIndex < gallery.length - 1) { galleryIndex++; showPhoto(); } });
  document.getElementById('photo-zoom').addEventListener('click', function () {
    var actual = fullImage.classList.toggle('actual-size');
    this.textContent = actual ? '适应屏幕' : '查看原尺寸';
  });

  if (viewerScroll) {
    var vsx = 0;
    var vsy = 0;
    viewerScroll.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1 && !fullImage.classList.contains('actual-size')) {
        vsx = e.touches[0].clientX;
        vsy = e.touches[0].clientY;
      }
    }, { passive: true });
    viewerScroll.addEventListener('touchend', function (e) {
      if (!e.changedTouches.length || fullImage.classList.contains('actual-size')) return;
      var dx = e.changedTouches[0].clientX - vsx;
      var dy = e.changedTouches[0].clientY - vsy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0 && galleryIndex < gallery.length - 1) { galleryIndex++; showPhoto(); }
        else if (dx > 0 && galleryIndex > 0) { galleryIndex--; showPhoto(); }
      }
    }, { passive: true });
  }

  function applyCloudMailbox(data) {
    var photosByLetter = Object.create(null);
    (data.photos || []).forEach(function (photo) {
      var item = Object.assign({}, photo);
      if (!photosByLetter[item.letter_id]) photosByLetter[item.letter_id] = [];
      photosByLetter[item.letter_id].push(item);
    });

    var allRemote = data.letters || [];
    trashedLetters = allRemote.filter(function (letter) {
      return !letter.is_original && letter.id !== originalId && Boolean(letter.deleted_at);
    }).map(function (letter) {
      return Object.assign({}, letter, { photos: photosByLetter[letter.id] || [] });
    });

    letters = allRemote.filter(function (letter) {
      return !letter.is_original && letter.id !== originalId && !letter.deleted_at;
    }).map(function (letter) {
      return Object.assign({}, letter, { photos: photosByLetter[letter.id] || [] });
    });

    var remoteOriginal = allRemote.find(function (letter) {
      return letter.is_original || letter.id === originalId;
    });
    if (remoteOriginal) {
      original = {
        id: originalId,
        date: (remoteOriginal.date || '2026.08.19').replace(/-/g, '.'),
        title: remoteOriginal.title || '小作文',
        sender: remoteOriginal.sender || '大大布',
        body: remoteOriginal.body || '',
        original: true,
        read_at: remoteOriginal.read_at || remoteOriginal.created_at,
        photos: (photosByLetter[originalId] || []).concat(localOriginalPhotos)
      };
    } else {
      original = null;
    }

    var remoteIds = new Set(allRemote.map(function (letter) { return letter.id; }));
    letters = letters.concat(localLetters.filter(function (letter) { return !remoteIds.has(letter.id); }).map(function (letter) {
      return Object.assign(cloneLetter(letter), { localOnly: true });
    }));
  }

  async function migrateLocalMailbox(data) {
    if (data.offlineCache) return { letters: 0, originalPhotos: false };
    var remoteIds = Object.create(null);
    (data.letters || []).forEach(function (letter) { remoteIds[letter.id] = true; });
    var migrated = 0;
    for (var index = 0; index < localLetters.length; index++) {
      var letter = localLetters[index];
      if (letter.sender !== role() || remoteIds[letter.id]) continue;
      await storySync().saveLetter(letter);
      await uploadUnsyncedPhotos(letter.id, letter.photos || []);
      migrated++;
    }
    var originalPhotosMigrated = false;
    if (localOriginalPhotos.length) {
      await uploadUnsyncedPhotos(originalId, localOriginalPhotos);
      localOriginalPhotos = [];
      try { localStorage.removeItem(originalPhotosKey); } catch (e) {}
      originalPhotosMigrated = true;
    }
    return { letters: migrated, originalPhotos: originalPhotosMigrated };
  }

  async function loadCloudMailbox(migrate) {
    var requestId = ++cloudLoadId;
    status.textContent = '正在读取双方信箱…';
    try {
      var data = await storySync().loadMailbox();
      if (requestId !== cloudLoadId || !syncing()) return;

      if (offlineBanner) {
        if (data.offlineCache) {
          offlineBanner.hidden = false;
          offlineBanner.textContent = '当前处于离线浏览模式：已展示上次登录缓存的信件内容，联网后将自动同步。';
        } else {
          offlineBanner.hidden = true;
          offlineBanner.textContent = '';
        }
      }

      applyCloudMailbox(data);
      renderList();
      var migration = migrate ? await migrateLocalMailbox(data) : { letters: 0, originalPhotos: false };
      if (migration.letters || migration.originalPhotos) data = await storySync().loadMailbox();
      if (requestId !== cloudLoadId || !syncing()) return;
      applyCloudMailbox(data);
      renderList();
      populateMemoryOptions();
      status.textContent = data.offlineCache
        ? '离线缓存已加载。'
        : (migration.letters ? '已同步并迁移 ' + migration.letters + ' 封本机信件。' : '双方信箱已同步。');
      if (letters.some(function (letter) { return letter.localOnly; })) {
        status.textContent += ' 还有本机信件，待写信人登录后同步。';
      }
    } catch (e) {
      if (requestId === cloudLoadId) {
        if (migrate) migrationRole = null;
        status.textContent = '信箱同步暂不可用，请检查网络后刷新重试。';
      }
    }
  }

  function updateMailboxForAuth() {
    setSyncNote();
    var locked = document.getElementById('mailbox-locked');
    fields.sender.disabled = syncing();
    if (syncing()) {
      if (locked) locked.hidden = true;
      listPanel.hidden = false;
      fields.sender.value = role();
      if (migrationRole === role()) return;
      migrationRole = role();
      loadLocalMailbox();
      renderList();
      loadCloudMailbox(true);
    } else {
      if (offlineBanner) offlineBanner.hidden = true;
      if (locked) locked.hidden = false;
      listPanel.hidden = true;
      composePanel.hidden = true;
      reader.hidden = true;
      cloudLoadId++;
      migrationRole = null;
      loadLocalMailbox();
      renderList();
    }
  }

  var lockedLoginBtn = document.getElementById('mailbox-locked-login');
  if (lockedLoginBtn) lockedLoginBtn.addEventListener('click', function () { storySync().openAuth(); });
  if (syncButton) syncButton.addEventListener('click', function () { storySync().openAuth(); });
  if (storySync()) {
    storySync().onAuthChange(updateMailboxForAuth);
    storySync().onMailboxChange(function () {
      if (!syncing() || !composePanel.hidden) return;
      clearTimeout(cloudRefreshTimer);
      cloudRefreshTimer = setTimeout(function () { loadCloudMailbox(false); }, 350);
    });
  }
  setSyncNote();
  renderList();
})();
