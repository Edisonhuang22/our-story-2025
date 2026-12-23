'use strict';

/* ---------- Hero 载入淡入与顶部操作 ---------- */
document.body.classList.add('loaded');

var heroMemoryBtn = document.getElementById('hero-memory-btn') || document.querySelector('.pill-btn[href="#photos"]');
var heroMailboxBtn = document.getElementById('hero-mailbox-btn');
var heroUnreadBadge = document.getElementById('hero-unread-badge');

if (heroMemoryBtn) {
  heroMemoryBtn.addEventListener('click', function (event) {
    event.preventDefault();
    if (!window.storySync || !window.storySync.getRole()) {
      window.storySync && window.storySync.openAuth();
      return;
    }
    document.getElementById('photos').scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start'
    });
  });
}

window.addEventListener('story-unread-letters', function (event) {
  var count = (event && event.detail && event.detail.count) || 0;
  if (heroUnreadBadge) {
    heroUnreadBadge.hidden = count <= 0;
    heroUnreadBadge.textContent = count + ' 封新信';
  }
});

var heroPortraitEl = document.getElementById('hero-portrait');
if (heroPortraitEl) {
  heroPortraitEl.addEventListener('click', function () {
    if (!window.storySync || !window.storySync.getRole()) {
      window.storySync && window.storySync.openAuth();
    }
  });
}

var memoryLockedLoginBtn = document.getElementById('memory-locked-login');
if (memoryLockedLoginBtn) {
  memoryLockedLoginBtn.addEventListener('click', function () {
    window.storySync && window.storySync.openAuth();
  });
}

/* ---------- 固定合照的轻微倾斜 ---------- */
(function initHeroPortraitTilt() {
  var hero = document.querySelector('.hero');
  var portrait = hero && hero.querySelector('.hero-portrait-pos');
  if (!portrait || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  hero.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var rect = hero.getBoundingClientRect();
    var x = (e.clientX - rect.left) / rect.width - 0.5;
    var y = (e.clientY - rect.top) / rect.height - 0.5;
    portrait.style.transform = 'perspective(900px) rotateX(' + (-y * 5).toFixed(1) + 'deg) rotateY(' + (x * 5).toFixed(1) + 'deg) rotate(3deg)';
  });
  hero.addEventListener('pointerleave', function () {
    portrait.style.transform = '';
  });
})();

/* ---------- 当前浏览状态（视图 / 年月 / 搜索 / 照片球角度与缩放） ---------- */
var memoryVisit = {
  view: 'orbit',
  year: 'all',
  month: 'all',
  query: '',
  scrollY: 0,
  yaw: -0.48,
  pitch: -0.08,
  zoom: 1
};

/* ---------- 照片故事球 ---------- */
var orbitEl = document.getElementById('memory-orbit');
var orbitStage = document.getElementById('orbit-stage');
var orbitDate = document.getElementById('orbit-date');
var orbitTitle = document.getElementById('orbit-title');
var orbitCount = document.getElementById('orbit-count');
var galleryError = document.getElementById('gallery-error');
var offlineBanner = document.getElementById('gallery-offline-banner');
var onThisDayBox = document.getElementById('on-this-day');
var orbitProfile = getOrbitProfile();

var EMPTY_PHOTO = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

window.addEventListener('story-sign-error', function (event) {
  var detail = (event && event.detail) || {};
  if (!galleryError) return;
  galleryError.textContent = '有 ' + (detail.count || '部分') + ' 张照片的访问链接获取失败，刷新页面可重试。';
});

document.documentElement.dataset.orbitProfile = orbitProfile.name;
if (orbitProfile.reducedEffects) document.documentElement.classList.add('orbit-reduced-fx');

function getOrbitProfile() {
  var touchDevice = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 700;
  var memory = navigator.deviceMemory || 0;
  var cores = navigator.hardwareConcurrency || 0;
  var saveData = Boolean(navigator.connection && navigator.connection.saveData);
  var lowPower = (memory > 0 && memory <= 4) || (cores > 0 && cores <= 4) || saveData;

  if (touchDevice && lowPower) {
    return { name: 'touch-lite', maxNodes: 36, visibilityThreshold: -0.25, reducedEffects: true };
  }
  if (touchDevice) {
    return { name: 'touch', maxNodes: 52, visibilityThreshold: -0.38, reducedEffects: true };
  }
  if (lowPower) {
    return { name: 'balanced', maxNodes: 72, visibilityThreshold: -0.45, reducedEffects: true };
  }
  // 桌面端放开每段回忆仅 1 张的限制，充分呈现多图回忆并支持缩放调节密度
  return { name: 'desktop-full', maxNodes: 110, onePhotoPerStory: false, visibilityThreshold: -0.56, reducedEffects: false };
}

function selectOrbitPhotos(stories, maxNodes, onePhotoPerStory) {
  if (onePhotoPerStory) {
    var firstPhotos = Object.create(null);
    stories.forEach(function (_story, storyIndex) {
      firstPhotos[storyIndex + ':0'] = true;
    });
    return firstPhotos;
  }
  var total = stories.reduce(function (sum, story) { return sum + story.photos.length; }, 0);
  if (total <= maxNodes) return null;

  var selected = Object.create(null);
  var extras = [];
  stories.forEach(function (story, storyIndex) {
    selected[storyIndex + ':0'] = true;
    for (var photoIndex = 1; photoIndex < story.photos.length; photoIndex++) {
      extras.push(storyIndex + ':' + photoIndex);
    }
  });

  var remaining = Math.max(0, maxNodes - stories.length);
  for (var i = 0; i < remaining && extras.length > 0; i++) {
    selected[extras[Math.floor(i * extras.length / remaining)]] = true;
  }
  return selected;
}

var stories = [];
var gallery = { entries: [], photos: [] };
var textLoadId = 0;
var memoryLocked = document.getElementById('memory-locked');
var galleryToolbar = document.getElementById('gallery-toolbar');
var orbitPanel = document.getElementById('orbit-panel');
var timelinePanel = document.getElementById('timeline-panel');
var footprintPanel = document.getElementById('footprint-panel');
var linkedMemory = new URLSearchParams(location.search).get('memory');

function syncUrlMemoryParam(folder) {
  try {
    var url = new URL(location.href);
    if (folder) {
      url.searchParams.set('memory', folder);
    } else {
      url.searchParams.delete('memory');
    }
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch (e) {}
}

function buildStoriesFromGallery(data) {
  if (!data || !data.entries) return [];
  var photosByFolder = {};
  var seenPhotoKeys = new Set();

  (data.photos || []).forEach(function (row) {
    if (row.hidden) return;
    var photoKey = row.storage_path || (row.folder + ':' + row.static_src) || row.id;
    if (seenPhotoKeys.has(photoKey)) return;
    seenPhotoKeys.add(photoKey);

    if (!photosByFolder[row.folder]) photosByFolder[row.folder] = [];
    var rawSrc = row.storage_path ? window.storySync.galleryPhotoUrl(row.storage_path) : (row.static_src || '');
    var rawThumb = row.thumb_path ? window.storySync.galleryPhotoUrl(row.thumb_path) : rawSrc;
    var origSrc = row.orig_path ? window.storySync.galleryPhotoUrl(row.orig_path) : '';
    var src = rawSrc || EMPTY_PHOTO;
    var thumb = rawThumb || (row.media_type === 'video' ? EMPTY_PHOTO : src);

    photosByFolder[row.folder].push({
      src: src,
      thumb: thumb,
      card: thumb,
      origSrc: origSrc,
      mediaType: row.media_type || 'image',
      sortOrder: typeof row.sort_order === 'number' ? row.sort_order : 0,
      caption: row.caption || '',
      uploadId: row.id,
      staticSrc: row.static_src || '',
      storagePath: row.storage_path,
      thumbPath: row.thumb_path,
      origPath: row.orig_path || null,
      createdAt: row.created_at
    });
  });

  // 按 sort_order 升序（第 1 张即为封面），相同时兼容历史编号与上传时间
  Object.keys(photosByFolder).forEach(function (f) {
    photosByFolder[f].sort(function (a, b) {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      var aNum = a.storagePath && a.storagePath.match(/\/legacy\/[^/]+\/(\d+)\.webp$/);
      var bNum = b.storagePath && b.storagePath.match(/\/legacy\/[^/]+\/(\d+)\.webp$/);
      if (aNum && bNum) return Number(aNum[1]) - Number(bNum[1]);
      if (a.createdAt && b.createdAt) return a.createdAt.localeCompare(b.createdAt);
      return 0;
    });
  });

  var perspectivesByFolder = {};
  var perspectiveMetaByFolder = {};
  (data.perspectives || []).forEach(function (row) {
    if (!row || !row.folder || !row.author) return;
    if (!perspectivesByFolder[row.folder]) perspectivesByFolder[row.folder] = {};
    if (!perspectiveMetaByFolder[row.folder]) perspectiveMetaByFolder[row.folder] = {};
    perspectivesByFolder[row.folder][row.author] = row.body || '';
    perspectiveMetaByFolder[row.folder][row.author] = {
      blindBox: Boolean(row.blind_box),
      partnerStamp: row.partner_stamp || null,
      updatedAt: row.updated_at || null
    };
  });

  var role = window.storySync.getRole();
  var result = data.entries.map(function (entry) {
    var photos = photosByFolder[entry.folder] || [];
    var parts = (entry.memory_date || entry.folder).split(/[-.]/);
    var dateFormatted = parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日';
    return {
      event: {
        folder: entry.folder,
        title: entry.title,
        date: dateFormatted,
        text: role ? entry.body || '' : '',
        perspectives: role ? Object.assign({}, perspectivesByFolder[entry.folder] || {}) : {},
        perspectiveMeta: role ? Object.assign({}, perspectiveMetaByFolder[entry.folder] || {}) : {},
        placeName: role ? (entry.place_name || '') : '',
        mapX: (role && typeof entry.map_x === 'number') ? entry.map_x : null,
        mapY: (role && typeof entry.map_y === 'number') ? entry.map_y : null,
        author: entry.author || '大大布',
        memoryDate: entry.memory_date,
        updatedAt: entry.updated_at || null,
        deletedAt: entry.deleted_at || null
      },
      photos: photos,
      hidden: entry.hidden,
      deletedAt: entry.deleted_at || null
    };
  });

  result = result.filter(function (story) {
    return !story.hidden && !story.deletedAt && story.photos.length > 0;
  });
  result.sort(function (a, b) {
    var left = (a.event.memoryDate || a.event.folder).split(/[-.]/).map(Number);
    var right = (b.event.memoryDate || b.event.folder).split(/[-.]/).map(Number);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  });
  return result;
}

function updateGalleryAuthState(role) {
  var heroImg = document.getElementById('hero-img');
  if (heroImg && !role) {
    heroImg.removeAttribute('src');
  }
  if (heroMailboxBtn) {
    heroMailboxBtn.hidden = !role;
  }
  if (heroMemoryBtn) {
    heroMemoryBtn.innerHTML = role ? '打开我们的回忆 <span aria-hidden="true">↓</span>' : '登录查看回忆 <span aria-hidden="true">🔒</span>';
  }
  if (memoryLocked) memoryLocked.hidden = Boolean(role);
  if (galleryToolbar) galleryToolbar.hidden = !role;
  if (!role) {
    if (offlineBanner) offlineBanner.hidden = true;
    if (onThisDayBox) onThisDayBox.hidden = true;
    if (orbitPanel) orbitPanel.hidden = true;
    if (timelinePanel) timelinePanel.hidden = true;
    if (footprintPanel) footprintPanel.hidden = true;
    if (window.closeMemoryModal) window.closeMemoryModal();
    var editorDialog = document.getElementById('gallery-editor');
    if (editorDialog && editorDialog.open) editorDialog.close();
  } else {
    if (orbitPanel) orbitPanel.hidden = memoryVisit.view !== 'orbit';
    if (timelinePanel) timelinePanel.hidden = memoryVisit.view !== 'timeline';
    if (footprintPanel) footprintPanel.hidden = memoryVisit.view !== 'footprint';
  }
}

function renderOnThisDay(activeStories) {
  if (!onThisDayBox) return;
  var role = window.storySync && window.storySync.getRole();
  if (!role || !activeStories || !activeStories.length) {
    onThisDayBox.hidden = true;
    onThisDayBox.replaceChildren();
    return;
  }
  var now = new Date();
  var curYear = now.getFullYear();
  var curMonth = now.getMonth() + 1;
  var curDay = now.getDate();

  var matched = [];
  activeStories.forEach(function (story, idx) {
    var parts = (story.event.memoryDate || story.event.folder).split(/[-.]/).map(Number);
    if (parts.length >= 3 && parts[1] === curMonth && parts[2] === curDay && parts[0] < curYear) {
      matched.push({ story: story, index: idx, yearsAgo: curYear - parts[0] });
    }
  });

  onThisDayBox.replaceChildren();
  if (!matched.length) {
    onThisDayBox.hidden = true;
    return;
  }

  onThisDayBox.hidden = false;
  matched.forEach(function (item) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'on-this-day-card';
    var thumbImg = document.createElement('img');
    thumbImg.src = item.story.photos[0].thumb || item.story.photos[0].src;
    thumbImg.alt = '';
    thumbImg.loading = 'lazy';
    var copy = document.createElement('span');
    copy.className = 'on-this-day-copy';
    var kicker = document.createElement('small');
    kicker.textContent = '✨ 那年今日 · ' + item.yearsAgo + ' 年前的今天';
    var heading = document.createElement('strong');
    heading.textContent = item.story.event.date + ' · ' + item.story.event.title;
    var action = document.createElement('em');
    action.textContent = '点开重温 →';
    copy.append(kicker, heading, action);
    btn.append(thumbImg, copy);
    btn.addEventListener('click', function () {
      openMemory(item.index, 0, btn);
    });
    onThisDayBox.appendChild(btn);
  });
}

async function loadPrivateHeroImage(currentGallery) {
  var heroImg = document.getElementById('hero-img');
  if (!heroImg || !window.storySync || !window.storySync.getRole()) return;
  if (typeof window.storySync.getHeroPhotoUrl === 'function') {
    var url = await window.storySync.getHeroPhotoUrl(currentGallery);
    if (url && window.storySync.getRole()) {
      heroImg.src = url;
    }
  }
}

async function refreshGallery() {
  var requestId = ++textLoadId;
  var role = window.storySync && window.storySync.getRole ? window.storySync.getRole() : null;
  updateGalleryAuthState(role);
  if (!role) {
    stories = [];
    renderOrbit(stories);
    initMemoryViews(stories);
    return;
  }
  galleryError.textContent = '';
  try {
    gallery = await window.storySync.loadGallery();
    if (requestId !== textLoadId || !window.storySync.getRole()) return;

    if (offlineBanner) {
      if (gallery.offlineCache) {
        offlineBanner.hidden = false;
        offlineBanner.textContent = '当前处于离线浏览模式：已展示上次登录缓存的回忆文字与已缓存图片，联网后将自动刷新。';
      } else {
        offlineBanner.hidden = true;
        offlineBanner.textContent = '';
      }
    }

    loadPrivateHeroImage(gallery);
    stories = buildStoriesFromGallery(gallery);
    renderOnThisDay(stories);
    renderOrbit(stories);
    initMemoryViews(stories);
    initMemoryModal(stories);
    if (window.initGalleryEditor) window.initGalleryEditor(stories, gallery);
    window.dispatchEvent(new Event('story-gallery-text-change'));
    if (linkedMemory) {
      var linkedIndex = stories.findIndex(function (story) { return story.event.folder === linkedMemory; });
      if (linkedIndex >= 0) {
        document.getElementById('photos').scrollIntoView();
        openMemory(linkedIndex, 0, orbitEl);
      }
      linkedMemory = null;
    }
  } catch (error) {
    galleryError.textContent = '回忆读取失败：' + (error.message || '请刷新重试');
  }
}
window.storyRefreshGallery = refreshGallery;

var realtimeTimer = 0;
var pendingRealtimeRefresh = false;

if (window.storySync && window.storySync.onAuthChange) {
  window.storySync.onAuthChange(async function (_user, role) {
    updateGalleryAuthState(role);
    stories.forEach(function (story) { story.event.text = ''; });
    if (gallery.entries) gallery.entries.forEach(function (entry) { delete entry.body; });
    window.dispatchEvent(new Event('story-gallery-text-change'));
    if (!role) {
      stories = [];
      renderOrbit(stories);
      initMemoryViews(stories);
      if (window.storyFootprint && typeof window.storyFootprint.clearFootprintView === 'function') {
        window.storyFootprint.clearFootprintView();
      }
      return;
    }
    await refreshGallery();
  });

  if (typeof window.storySync.onGalleryChange === 'function') {
    window.storySync.onGalleryChange(function () {
      if (!window.storySync.getRole()) return;
      var editorDialog = document.getElementById('gallery-editor');
      if (editorDialog && editorDialog.open) {
        pendingRealtimeRefresh = true;
        return;
      }
      clearTimeout(realtimeTimer);
      realtimeTimer = setTimeout(function () {
        refreshGallery();
      }, 500);
    });
  }
} else {
  galleryError.textContent = '同步服务没有加载成功，请刷新页面重试。';
}

(function watchEditorCloseForRealtime() {
  var editorDialog = document.getElementById('gallery-editor');
  if (!editorDialog) return;
  editorDialog.addEventListener('close', function () {
    if (pendingRealtimeRefresh && window.storySync && window.storySync.getRole()) {
      pendingRealtimeRefresh = false;
      refreshGallery();
    }
  });
})();

/* ---------- 盲盒防剧透与卡片摘要公共助手 ---------- */
function getEffectiveAuthorPerspective(story, author) {
  if (!story || !story.event) return '';
  var pMap = story.event.perspectives || {};
  if (Object.prototype.hasOwnProperty.call(pMap, author)) {
    return String(pMap[author] || '').trim();
  }
  var creator = story.event.author || '大大布';
  if (creator === author && !Object.prototype.hasOwnProperty.call(pMap, creator) && String(story.event.text || '').trim()) {
    return String(story.event.text || '').trim();
  }
  return '';
}
window.getEffectiveAuthorPerspective = getEffectiveAuthorPerspective;

function isStoryPerspectiveBlindLocked(story, targetAuthor, viewerRole) {
  if (!viewerRole || !story || !story.event || targetAuthor === viewerRole) return false;
  var targetBody = getEffectiveAuthorPerspective(story, targetAuthor);
  if (!targetBody) return false;
  var metaMap = story.event.perspectiveMeta || {};
  var targetMeta = metaMap[targetAuthor];
  if (!targetMeta || !targetMeta.blindBox) return false;
  var myBody = getEffectiveAuthorPerspective(story, viewerRole);
  return !myBody;
}
window.isStoryPerspectiveBlindLocked = isStoryPerspectiveBlindLocked;

function buildStoryCardExcerpt(story, viewerRole) {
  if (!viewerRole) return '登录后查看回忆文字';
  var partner = viewerRole === '大大布' ? '小小二' : '大大布';
  var myBody = getEffectiveAuthorPerspective(story, viewerRole);
  if (myBody) return myBody;
  if (isStoryPerspectiveBlindLocked(story, partner, viewerRole)) {
    return '🎁 ' + partner + '封存了一段记忆盲盒，点开写下你的视角即可揭晓';
  }
  var partnerBody = getEffectiveAuthorPerspective(story, partner);
  if (partnerBody) return partnerBody;
  var firstPhoto = story.photos && story.photos[0];
  return story.event.text || (firstPhoto && firstPhoto.caption) || '';
}
window.buildStoryCardExcerpt = buildStoryCardExcerpt;

/* ---------- 时间轴、年份导航与搜索 ---------- */
var viewsInitialized = false;
function initMemoryViews(stories) {
  var orbitPanel = document.getElementById('orbit-panel');
  var timelinePanel = document.getElementById('timeline-panel');
  var footprintPanel = document.getElementById('footprint-panel');
  var orbitButton = document.getElementById('view-orbit');
  var timelineButton = document.getElementById('view-timeline');
  var footprintButton = document.getElementById('view-footprint');
  var monthSelect = document.getElementById('memory-month');
  var yearsContainer = document.getElementById('timeline-years');
  var searchInput = document.getElementById('memory-search');
  var timeline = document.getElementById('timeline-list');
  var summary = document.getElementById('gallery-summary');
  var years = [];
  var months = [];

  function partsOf(story) {
    return (story.event.memoryDate || story.event.folder).split(/[-.]/).map(Number);
  }
  function yearOf(story) { return String(partsOf(story)[0]); }
  function monthOf(story) { var p = partsOf(story); return p[0] + '.' + p[1]; }
  function monthLabel(month) { var parts = month.split('.'); return parts[0] + ' 年 ' + parts[1] + ' 月'; }
  function makeText(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  function matchesFilters(story) {
    if (memoryVisit.year !== 'all' && yearOf(story) !== memoryVisit.year) return false;
    if (memoryVisit.month !== 'all' && monthOf(story) !== memoryVisit.month) return false;
    var q = (memoryVisit.query || '').trim().toLowerCase();
    if (!q) return true;
    var viewer = window.storySync && window.storySync.getRole();
    var p = story.event.perspectives || {};
    var safeBig = isStoryPerspectiveBlindLocked(story, '大大布', viewer) ? '' : (p['大大布'] || '');
    var safeLittle = isStoryPerspectiveBlindLocked(story, '小小二', viewer) ? '' : (p['小小二'] || '');
    var haystack = [
      story.event.title || '',
      story.event.date || '',
      story.event.folder || '',
      story.event.placeName || '',
      story.event.text || '',
      safeBig,
      safeLittle
    ].concat(story.photos.map(function (item) { return item.caption || ''; })).join(' ').toLowerCase();
    return haystack.indexOf(q) !== -1;
  }

  function makeCard(story, index) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'memory-card';
    button.dataset.storyIndex = String(index);
    button.setAttribute('aria-label', story.event.date + '，' + story.event.title + '，查看回忆');
    var photo = story.photos[0];
    var mediaWrap = makeText('span', 'memory-card-media', '');
    var image = document.createElement('img');
    image.src = photo.thumb || photo.src;
    image.alt = '';
    image.width = 560;
    image.height = 350;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = function () {
      if (photo.src && image.src !== photo.src && photo.mediaType !== 'video') image.src = photo.src;
    };
    mediaWrap.appendChild(image);
    if (story.photos.some(function (p) { return p.mediaType === 'video'; })) {
      mediaWrap.appendChild(makeText('span', 'memory-card-video-badge', '▶ 动态'));
    }
    button.appendChild(mediaWrap);

    var copy = makeText('span', 'memory-card-copy', '');
    copy.appendChild(makeText('span', 'memory-card-date', story.event.date));
    copy.appendChild(makeText('strong', '', story.event.title));
    var currentRole = window.storySync.getRole();
    var cardExcerpt = buildStoryCardExcerpt(story, currentRole);
    copy.appendChild(makeText('span', 'memory-card-excerpt', cardExcerpt));
    var meta = makeText('span', 'memory-card-meta', '');
    var videoCount = story.photos.filter(function (p) { return p.mediaType === 'video'; }).length;
    var photoOnlyCount = story.photos.length - videoCount;
    var countLabel = videoCount
      ? (photoOnlyCount ? photoOnlyCount + ' 张照片 · ' + videoCount + ' 段视频' : videoCount + ' 段短视频')
      : (story.photos.length + ' 张照片');
    meta.appendChild(makeText('span', '', countLabel));
    meta.appendChild(makeText('span', '', '打开回忆 ↗'));
    copy.appendChild(meta);
    button.appendChild(copy);
    button.addEventListener('click', function () { openMemory(index, 0, button); });
    return button;
  }

  stories.forEach(function (story) {
    var y = yearOf(story);
    var m = monthOf(story);
    if (years.indexOf(y) === -1) years.push(y);
    if (months.indexOf(m) === -1) months.push(m);
  });

  if (memoryVisit.year !== 'all' && years.indexOf(memoryVisit.year) === -1) {
    memoryVisit.year = 'all';
  }

  function rebuildYearButtons() {
    if (!yearsContainer) return;
    yearsContainer.replaceChildren();
    var allList = ['all'].concat(years);
    allList.forEach(function (yr) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'year-pill';
      btn.textContent = yr === 'all' ? '全部年份' : (yr + ' 年');
      btn.setAttribute('aria-pressed', String(memoryVisit.year === yr));
      btn.addEventListener('click', function () {
        memoryVisit.year = yr;
        if (yr !== 'all' && memoryVisit.month !== 'all' && memoryVisit.month.indexOf(yr + '.') !== 0) {
          memoryVisit.month = 'all';
        }
        rebuildYearButtons();
        rebuildMonthOptions();
        renderTimeline();
        updateSummary();
      });
      yearsContainer.appendChild(btn);
    });
  }

  function rebuildMonthOptions() {
    monthSelect.replaceChildren();
    var defaultOpt = document.createElement('option');
    defaultOpt.value = 'all';
    defaultOpt.textContent = '全部月份';
    monthSelect.appendChild(defaultOpt);
    var visibleMonths = months.filter(function (m) {
      return memoryVisit.year === 'all' || m.indexOf(memoryVisit.year + '.') === 0;
    });
    visibleMonths.forEach(function (month) {
      var option = document.createElement('option');
      option.value = month;
      option.textContent = monthLabel(month);
      monthSelect.appendChild(option);
    });
    monthSelect.value = visibleMonths.indexOf(memoryVisit.month) !== -1 ? memoryVisit.month : 'all';
    memoryVisit.month = monthSelect.value;
  }

  rebuildYearButtons();
  rebuildMonthOptions();
  if (searchInput && searchInput.value !== memoryVisit.query) {
    searchInput.value = memoryVisit.query;
  }

  function renderTimeline() {
    timeline.replaceChildren();
    if (!window.storySync || !window.storySync.getRole()) return;
    var renderedSections = 0;
    months.forEach(function (month) {
      if (memoryVisit.year !== 'all' && month.indexOf(memoryVisit.year + '.') !== 0) return;
      if (monthSelect.value !== 'all' && monthSelect.value !== month) return;
      var matchedIndices = [];
      stories.forEach(function (story, index) {
        if (monthOf(story) === month && matchesFilters(story)) {
          matchedIndices.push(index);
        }
      });
      if (!matchedIndices.length) return;
      var section = document.createElement('section');
      section.className = 'timeline-month';
      section.appendChild(makeText('h3', '', monthLabel(month)));
      var entries = makeText('div', 'timeline-entries', '');
      matchedIndices.forEach(function (idx) {
        entries.appendChild(makeCard(stories[idx], idx));
      });
      section.appendChild(entries);
      timeline.appendChild(section);
      renderedSections++;
    });

    if (renderedSections === 0 && stories.length > 0) {
      timeline.appendChild(makeText('p', 'timeline-empty', '没有找到匹配的回忆，试试换个关键词或切换年份吧。'));
    }
  }

  function renderFootprint() {
    if (window.storyFootprint && typeof window.storyFootprint.renderFootprintView === 'function') {
      window.storyFootprint.renderFootprintView(stories, {
        onOpenMemory: function (idx, sourceBtn) {
          openMemory(idx, 0, sourceBtn);
        }
      });
    }
  }

  function updateSummary() {
    var shown = memoryVisit.view === 'timeline' ? stories.filter(matchesFilters) : stories;
    var count = shown.reduce(function (sum, story) { return sum + story.photos.length; }, 0);
    summary.textContent = shown.length + ' 段回忆 · ' + count + ' 张影像';
  }

  function setView(view) {
    var role = window.storySync && window.storySync.getRole();
    var resolvedView = (view === 'timeline' || view === 'footprint') ? view : 'orbit';
    memoryVisit.view = resolvedView;
    orbitPanel.hidden = !role || resolvedView !== 'orbit';
    timelinePanel.hidden = !role || resolvedView !== 'timeline';
    if (footprintPanel) footprintPanel.hidden = !role || resolvedView !== 'footprint';
    orbitButton.setAttribute('aria-pressed', String(resolvedView === 'orbit'));
    timelineButton.setAttribute('aria-pressed', String(resolvedView === 'timeline'));
    if (footprintButton) footprintButton.setAttribute('aria-pressed', String(resolvedView === 'footprint'));
    if (resolvedView === 'timeline') renderTimeline();
    if (resolvedView === 'footprint') renderFootprint();
    updateSummary();
  }

  if (!viewsInitialized) {
    viewsInitialized = true;
    orbitButton.addEventListener('click', function () { setView('orbit'); });
    timelineButton.addEventListener('click', function () { setView('timeline'); });
    if (footprintButton) footprintButton.addEventListener('click', function () { setView('footprint'); });
    monthSelect.addEventListener('change', function () {
      memoryVisit.month = monthSelect.value;
      renderTimeline();
      updateSummary();
    });
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        memoryVisit.query = searchInput.value;
        renderTimeline();
        updateSummary();
      });
    }
    window.addEventListener('story-gallery-text-change', function () {
      if (memoryVisit.view === 'timeline') renderTimeline();
      if (memoryVisit.view === 'footprint') renderFootprint();
    });
  }
  setView(memoryVisit.view);
}

function normalize(v) {
  var length = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function roundedRectPath(ctx, x, y, w, h, r) {
  var radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function hexToRgba(hex, alpha) {
  var value = parseInt(hex.slice(1), 16);
  var r = (value >> 16) & 255;
  var g = (value >> 8) & 255;
  var b = value & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

var orbitTeardown = null;
var orbitResume = null;
var visitedRoamFolders = new Set();

function renderOrbit(stories) {
  if (orbitTeardown) {
    orbitTeardown();
    orbitTeardown = null;
  }
  orbitResume = null;
  orbitStage.replaceChildren();
  orbitEl.classList.remove('is-ready');
  orbitEl.classList.remove('is-hovering-photo');

  var roamBtn = document.getElementById('orbit-roam');
  var captionBtn = document.getElementById('orbit-caption-btn');
  var openCue = document.getElementById('orbit-open-cue');

  var nodes = [];
  var storyCenters = [];
  var clusterColors = ['#8f83d8', '#e28b8b', '#75a998', '#d49a54', '#8aa6d1'];
  var goldenAngle = Math.PI * (3 - Math.sqrt(5));
  var selectedPhotos = selectOrbitPhotos(stories, orbitProfile.maxNodes, orbitProfile.onePhotoPerStory);

  stories.forEach(function (story, storyIndex) {
    var t = stories.length === 1 ? 0.5 : storyIndex / (stories.length - 1);
    var y = 1 - 2 * t;
    var ring = Math.sqrt(Math.max(0, 1 - y * y));
    var angle = storyIndex * goldenAngle;
    var center = [Math.cos(angle) * ring, y, Math.sin(angle) * ring];
    var helper = Math.abs(center[1]) > 0.86 ? [1, 0, 0] : [0, 1, 0];
    var tangentX = normalize(cross(helper, center));
    var tangentY = normalize(cross(center, tangentX));
    var clusterColor = clusterColors[storyIndex % clusterColors.length];

    storyCenters.push({
      storyIndex: storyIndex,
      vector: center,
      clusterColor: clusterColor,
      z: -1,
      depth: 0,
      px: 0,
      py: 0
    });

    story.photos.forEach(function (photo, photoIndex) {
      if (selectedPhotos && !selectedPhotos[storyIndex + ':' + photoIndex]) return;

      var localAngle = photoIndex * goldenAngle + storyIndex * 0.31;
      var localRadius = story.photos.length === 1 ? 0 : 0.075 + 0.048 * Math.sqrt(photoIndex);
      var vector = normalize([
        center[0] + tangentX[0] * Math.cos(localAngle) * localRadius + tangentY[0] * Math.sin(localAngle) * localRadius,
        center[1] + tangentX[1] * Math.cos(localAngle) * localRadius + tangentY[1] * Math.sin(localAngle) * localRadius,
        center[2] + tangentX[2] * Math.cos(localAngle) * localRadius + tangentY[2] * Math.sin(localAngle) * localRadius
      ]);

      var tiltRad = ((((photoIndex * 7 + storyIndex * 3) % 13) - 6) * Math.PI) / 180;
      var thumbUrl = photo.thumb || (photo.mediaType !== 'video' ? photo.src : '');
      var fallbackUrl = photo.mediaType !== 'video' && photo.src && photo.src !== thumbUrl ? photo.src : '';

      nodes.push({
        vector: vector,
        storyIndex: storyIndex,
        photoIndex: photoIndex,
        clusterColor: clusterColor,
        clusterIndex: storyIndex % clusterColors.length,
        cosTilt: Math.cos(tiltRad),
        sinTilt: Math.sin(tiltRad),
        thumbUrl: thumbUrl && thumbUrl !== EMPTY_PHOTO ? thumbUrl : '',
        fallbackUrl: fallbackUrl && fallbackUrl !== EMPTY_PHOTO ? fallbackUrl : '',
        isVideo: photo.mediaType === 'video',
        sprite: null,
        loadStarted: false,
        z: -1,
        px: 0,
        py: 0,
        scale: 1,
        opacity: 0
      });
    });
  });

  orbitEl.dataset.orbitProfile = orbitProfile.name;
  orbitEl.dataset.orbitNodes = String(nodes.length);
  if (!nodes.length) {
    orbitDate.textContent = '';
    orbitTitle.textContent = '还没有照片回忆';
    orbitCount.textContent = '';
    if (roamBtn) roamBtn.disabled = true;
    if (captionBtn) {
      captionBtn.disabled = true;
      captionBtn.classList.remove('is-roam-landed');
    }
    if (openCue) openCue.hidden = true;
    return;
  }
  if (roamBtn) roamBtn.disabled = false;
  if (captionBtn) captionBtn.disabled = false;
  if (openCue) openCue.hidden = false;

  var canvas = document.createElement('canvas');
  canvas.className = 'orbit-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  orbitStage.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  orbitEl.classList.add('is-ready');

  var state = {
    yaw: memoryVisit.yaw,
    pitch: memoryVisit.pitch,
    zoom: Math.max(0.7, Math.min(1.68, memoryVisit.zoom || 1)),
    vx: 0,
    vy: 0
  };
  var drag = {
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    time: 0,
    lastMoveTime: 0,
    pointerId: null
  };
  var activePointers = new Map();
  var pinchStartDist = 0;
  var pinchStartZoom = 1;

  var zoomInBtn = document.getElementById('orbit-zoom-in');
  var zoomOutBtn = document.getElementById('orbit-zoom-out');
  var zoomResetBtn = document.getElementById('orbit-zoom-reset');

  function updateZoomLabel() {
    if (zoomResetBtn) {
      zoomResetBtn.textContent = Math.round(state.zoom * 100) + '%';
    }
  }
  updateZoomLabel();

  function setZoom(nextZoom) {
    var clamped = Math.max(0.7, Math.min(1.68, nextZoom));
    if (Math.abs(clamped - state.zoom) < 0.002) return;
    state.zoom = clamped;
    memoryVisit.zoom = clamped;
    updateZoomLabel();
    dirty = true;
    if (!frame) drawOrbit();
  }

  var activeNodeIndex = -1;
  var hoveredNode = null;
  var roamAnim = null;
  var roamLandedTimer = 0;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var inView = false;
  var frame = 0;
  var lastFrame = performance.now();
  var disposed = false;
  var dirty = true;

  var viewW = 0;
  var viewH = 0;
  var dpr = 1;
  var centerX = 0;
  var centerY = 0;
  var radius = 0;
  var cardW = 92;
  var cardH = 69;
  var cardRadius = 16;
  var borderW = 3;
  var spritePad = 14;
  var spriteScale = 2;
  var spriteLogicalW = cardW + spritePad * 2;
  var spriteLogicalH = cardH + spritePad * 2;
  var lastDrawn = [];
  var placeholders = [];

  function drawFrameTemplate(targetCanvas, clusterColor) {
    var sw = Math.max(1, Math.round(spriteLogicalW * spriteScale));
    var sh = Math.max(1, Math.round(spriteLogicalH * spriteScale));
    targetCanvas.width = sw;
    targetCanvas.height = sh;
    var sctx = targetCanvas.getContext('2d');
    if (!sctx) return;

    sctx.setTransform(spriteScale, 0, 0, spriteScale, 0, 0);
    sctx.clearRect(0, 0, spriteLogicalW, spriteLogicalH);

    var x = spritePad;
    var y = spritePad;

    sctx.save();
    sctx.shadowColor = 'rgba(62, 53, 83, 0.22)';
    sctx.shadowBlur = 12;
    sctx.shadowOffsetX = 0;
    sctx.shadowOffsetY = 5;
    roundedRectPath(sctx, x, y, cardW, cardH, cardRadius);
    sctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    sctx.fill();
    sctx.restore();

    roundedRectPath(sctx, x - 0.5, y - 0.5, cardW + 1, cardH + 1, cardRadius + 0.5);
    sctx.strokeStyle = hexToRgba(clusterColor, 0.45);
    sctx.lineWidth = 1;
    sctx.stroke();

    var ix = x + borderW;
    var iy = y + borderW;
    var iw = cardW - borderW * 2;
    var ih = cardH - borderW * 2;
    var ir = Math.max(4, cardRadius - borderW);

    sctx.save();
    roundedRectPath(sctx, ix, iy, iw, ih, ir);
    sctx.clip();
    sctx.fillStyle = '#f6f3fb';
    sctx.fillRect(ix, iy, iw, ih);
    sctx.fillStyle = hexToRgba(clusterColor, 0.16);
    sctx.fillRect(ix, iy, iw, ih);
    sctx.restore();
  }

  function drawCardSprite(targetCanvas, clusterIndex, img, isVideo) {
    var template = placeholders[clusterIndex];
    if (!template) return;
    targetCanvas.width = template.width;
    targetCanvas.height = template.height;
    var sctx = targetCanvas.getContext('2d');
    if (!sctx) return;

    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    sctx.drawImage(template, 0, 0);

    if (!img || !img.naturalWidth || !img.naturalHeight) return;

    sctx.setTransform(spriteScale, 0, 0, spriteScale, 0, 0);
    var ix = spritePad + borderW;
    var iy = spritePad + borderW;
    var iw = cardW - borderW * 2;
    var ih = cardH - borderW * 2;
    var ir = Math.max(4, cardRadius - borderW);

    sctx.save();
    roundedRectPath(sctx, ix, iy, iw, ih, ir);
    sctx.clip();

    var imgRatio = img.naturalWidth / img.naturalHeight;
    var boxRatio = iw / ih;
    var srcX = 0;
    var srcY = 0;
    var srcW = img.naturalWidth;
    var srcH = img.naturalHeight;
    if (imgRatio > boxRatio) {
      srcW = img.naturalHeight * boxRatio;
      srcX = (img.naturalWidth - srcW) * 0.5;
    } else {
      srcH = img.naturalWidth / boxRatio;
      srcY = (img.naturalHeight - srcH) * 0.5;
    }
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(img, srcX, srcY, srcW, srcH, ix, iy, iw, ih);

    var sheen = sctx.createLinearGradient(ix, iy, ix + iw * 0.65, iy + ih * 0.65);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    sctx.fillStyle = sheen;
    sctx.fillRect(ix, iy, iw, ih);

    if (isVideo) {
      sctx.fillStyle = 'rgba(38, 31, 56, 0.62)';
      sctx.beginPath();
      sctx.arc(ix + iw - 14, iy + ih - 14, 9, 0, Math.PI * 2);
      sctx.fill();
      sctx.fillStyle = '#fff';
      sctx.beginPath();
      sctx.moveTo(ix + iw - 16.5, iy + ih - 18);
      sctx.lineTo(ix + iw - 10, iy + ih - 14);
      sctx.lineTo(ix + iw - 16.5, iy + ih - 10);
      sctx.closePath();
      sctx.fill();
    }
    sctx.restore();
  }

  function buildPlaceholders() {
    placeholders = clusterColors.map(function (color) {
      var c = document.createElement('canvas');
      drawFrameTemplate(c, color);
      return c;
    });
  }

  function syncCanvasSize() {
    var w = orbitEl.clientWidth;
    var h = orbitEl.clientHeight;
    if (!w || !h) return false;
    var nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === viewW && h === viewH && nextDpr === dpr) return true;

    viewW = w;
    viewH = h;
    dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(viewW * dpr));
    canvas.height = Math.max(1, Math.round(viewH * dpr));

    var isMobile = viewW <= 760;
    centerX = viewW * 0.5;
    centerY = viewH * (isMobile ? 0.46 : 0.48);
    radius = Math.min(viewW, viewH) * (viewW < 600 ? 0.37 : 0.4);

    var nextCardW = isMobile
      ? Math.max(72, Math.min(92, viewW * 0.23))
      : Math.max(78, Math.min(118, viewW * 0.085));
    var sizeChanged = Math.abs(nextCardW - cardW) > 6 || !placeholders.length;
    cardW = nextCardW;
    cardH = cardW * 0.75;
    cardRadius = isMobile ? 14 : Math.max(14, Math.min(20, viewW * 0.016));
    borderW = isMobile ? 2 : 3;
    spritePad = isMobile ? 10 : 14;
    spriteScale = Math.min(dpr * 1.15, 2.2);
    spriteLogicalW = cardW + spritePad * 2;
    spriteLogicalH = cardH + spritePad * 2;

    if (sizeChanged) {
      buildPlaceholders();
    }
    dirty = true;
    return true;
  }

  var bakeQueue = [];
  var pendingQueue = [];
  var activeLoads = 0;
  var MAX_CONCURRENT_LOADS = 6;
  var activeImages = new Set();

  function enqueueBake(node, img) {
    if (disposed) return;
    bakeQueue.push({ node: node, img: img });
    dirty = true;
    if (!frame && inView && !document.hidden) startAnimation();
  }

  function processBakeQueue() {
    var budget = 4;
    while (budget-- > 0 && bakeQueue.length > 0) {
      var job = bakeQueue.shift();
      var off = job.node.sprite || document.createElement('canvas');
      drawCardSprite(off, job.node.clusterIndex, job.img, job.node.isVideo);
      job.node.sprite = off;
      dirty = true;
    }
  }

  function pumpImageLoads() {
    while (!disposed && activeLoads < MAX_CONCURRENT_LOADS && pendingQueue.length > 0) {
      var node = pendingQueue.shift();
      if (!node || !node.thumbUrl) continue;
      loadNodeImage(node, node.thumbUrl, false);
    }
  }

  function loadNodeImage(node, url, isFallback) {
    activeLoads++;
    var img = new Image();
    img.decoding = 'async';
    activeImages.add(img);

    function done() {
      activeImages.delete(img);
      activeLoads = Math.max(0, activeLoads - 1);
      pumpImageLoads();
    }

    img.onload = function () {
      if (disposed) { done(); return; }
      if (typeof img.decode === 'function') {
        img.decode().then(function () {
          enqueueBake(node, img);
          done();
        }, function () {
          enqueueBake(node, img);
          done();
        });
      } else {
        enqueueBake(node, img);
        done();
      }
    };

    img.onerror = function () {
      activeImages.delete(img);
      activeLoads = Math.max(0, activeLoads - 1);
      if (!disposed && !isFallback && node.fallbackUrl) {
        loadNodeImage(node, node.fallbackUrl, true);
      } else {
        pumpImageLoads();
      }
    };

    img.src = url;
  }

  function startPriorityImageLoads() {
    var sinY = Math.sin(state.yaw);
    var cosY = Math.cos(state.yaw);
    var sinX = Math.sin(state.pitch);
    var cosX = Math.cos(state.pitch);

    var ordered = nodes.slice().sort(function (a, b) {
      var az1 = -a.vector[0] * sinY + a.vector[2] * cosY;
      var az2 = a.vector[1] * sinX + az1 * cosX;
      var bz1 = -b.vector[0] * sinY + b.vector[2] * cosY;
      var bz2 = b.vector[1] * sinX + bz1 * cosX;
      return bz2 - az2;
    });

    ordered.forEach(function (node) {
      if (!node.loadStarted && node.thumbUrl) {
        node.loadStarted = true;
        pendingQueue.push(node);
      }
    });
    pumpImageLoads();
  }

  function drawOrbit() {
    if (!viewW || !viewH) {
      if (!syncCanvasSize()) return;
    }

    var sinY = Math.sin(state.yaw);
    var cosY = Math.cos(state.yaw);
    var sinX = Math.sin(state.pitch);
    var cosX = Math.cos(state.pitch);
    var threshold = orbitProfile.visibilityThreshold;
    var nearest = -1;
    var nearestZ = -2;
    var visibleList = [];
    var zoomedRadius = radius * state.zoom;
    var cardZoomFactor = Math.pow(state.zoom, 0.35);

    for (var scIdx = 0; scIdx < storyCenters.length; scIdx++) {
      var sc = storyCenters[scIdx];
      var sv = sc.vector;
      var sx1 = sv[0] * cosY + sv[2] * sinY;
      var sz1 = -sv[0] * sinY + sv[2] * cosY;
      var sy2 = sv[1] * cosX - sz1 * sinX;
      var sz2 = sv[1] * sinX + sz1 * cosX;
      var sDepth = (sz2 + 1) * 0.5;
      var sPersp = 0.7 + sDepth * 0.38;
      sc.z = sz2;
      sc.depth = sDepth;
      sc.px = centerX + sx1 * zoomedRadius * sPersp;
      sc.py = centerY + sy2 * zoomedRadius * sPersp;
    }

    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var v = node.vector;
      var x1 = v[0] * cosY + v[2] * sinY;
      var z1 = -v[0] * sinY + v[2] * cosY;
      var y2 = v[1] * cosX - z1 * sinX;
      var z2 = v[1] * sinX + z1 * cosX;

      node.z = z2;
      if (z2 > nearestZ) {
        nearestZ = z2;
        nearest = i;
      }
      if (z2 <= threshold) continue;

      var depth = (z2 + 1) * 0.5;
      var perspective = 0.7 + depth * 0.38;
      node.px = centerX + x1 * zoomedRadius * perspective;
      node.py = centerY + y2 * zoomedRadius * perspective;
      node.scale = (0.46 + depth * 0.72) * cardZoomFactor;
      node.opacity = 0.07 + depth * Math.sqrt(depth) * 0.93;
      visibleList.push(node);
    }

    visibleList.sort(function (a, b) { return a.z - b.z; });
    lastDrawn = visibleList;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, viewW, viewH);

    var nearestNode = nearest >= 0 ? nodes[nearest] : null;
    var focusRef = hoveredNode || nearestNode;
    var focusedStoryIndex = focusRef ? focusRef.storyIndex : -1;

    // 底层 A：相邻回忆簇之间的时间流向轨道虚线（触屏轻量模式下省略以保障 60fps）
    if (!orbitProfile.reducedEffects && storyCenters.length >= 2) {
      ctx.save();
      ctx.setLineDash([3, 6]);
      for (var k = 0; k < storyCenters.length - 1; k++) {
        var ca = storyCenters[k];
        var cb = storyCenters[k + 1];
        if (ca.z <= -0.22 || cb.z <= -0.22) continue;
        var midX = (ca.px + cb.px) * 0.5;
        var midY = (ca.py + cb.py) * 0.5;
        var cpx = midX + (midX - centerX) * 0.14;
        var cpy = midY + (midY - centerY) * 0.14;
        var isAdjFocus = k === focusedStoryIndex || (k + 1) === focusedStoryIndex;
        var trackDepth = Math.max(0.16, Math.min(ca.depth, cb.depth));
        ctx.lineWidth = isAdjFocus ? 1.35 : 1;
        ctx.strokeStyle = 'rgba(120, 105, 182, ' + ((isAdjFocus ? 0.34 : 0.16) * trackDepth).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(ca.px, ca.py);
        ctx.quadraticCurveTo(cpx, cpy, cb.px, cb.py);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 底层 B：同一段回忆内的星座引力连线（触屏轻量模式下仅绘制当前聚焦星簇）
    var clustersByStory = Object.create(null);
    for (var vi = 0; vi < visibleList.length; vi++) {
      var vn = visibleList[vi];
      if (vn.z <= -0.05) continue;
      if (orbitProfile.reducedEffects && vn.storyIndex !== focusedStoryIndex) continue;
      if (!clustersByStory[vn.storyIndex]) clustersByStory[vn.storyIndex] = [];
      clustersByStory[vn.storyIndex].push(vn);
    }
    var clusterKeys = Object.keys(clustersByStory);
    if (clusterKeys.length) {
      ctx.save();
      for (var ck = 0; ck < clusterKeys.length; ck++) {
        var sKey = Number(clusterKeys[ck]);
        var cList = clustersByStory[sKey];
        if (cList.length < 2) continue;
        cList.sort(function (a, b) { return a.photoIndex - b.photoIndex; });
        var isFocusCluster = sKey === focusedStoryIndex;
        ctx.lineWidth = isFocusCluster ? 1.65 : 1.05;
        for (var cm = 1; cm < cList.length; cm++) {
          var starA = cList[cm - 1];
          var starB = cList[cm];
          var alpha = (isFocusCluster ? 0.62 : 0.24) * Math.min(starA.opacity, starB.opacity);
          ctx.strokeStyle = hexToRgba(starA.clusterColor, Math.max(0.08, Math.min(0.75, alpha)));
          ctx.beginPath();
          ctx.moveTo(starA.px, starA.py);
          ctx.lineTo(starB.px, starB.py);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    var halfSW = spriteLogicalW * 0.5;
    var halfSH = spriteLogicalH * 0.5;
    var halfCW = cardW * 0.5;
    var halfCH = cardH * 0.5;

    for (var j = 0; j < visibleList.length; j++) {
      var item = visibleList[j];
      var inFocusedCluster = item.storyIndex === focusedStoryIndex;
      var breath = inFocusedCluster ? 1.045 : 1;
      var s = item.scale * breath * dpr;
      var m11 = item.cosTilt * s;
      var m12 = item.sinTilt * s;
      var sprite = item.sprite || placeholders[item.clusterIndex];

      ctx.setTransform(m11, m12, -m12, m11, item.px * dpr, item.py * dpr);
      ctx.globalAlpha = item.opacity;
      if (sprite) {
        ctx.drawImage(sprite, -halfSW, -halfSH, spriteLogicalW, spriteLogicalH);
      }

      if (item === nearestNode || item === hoveredNode) {
        roundedRectPath(ctx, -halfCW - 1, -halfCH - 1, cardW + 2, cardH + 2, cardRadius + 1);
        ctx.strokeStyle = item.clusterColor;
        ctx.lineWidth = item === hoveredNode ? 3 : 2.5;
        ctx.stroke();
      } else if (inFocusedCluster) {
        roundedRectPath(ctx, -halfCW - 0.5, -halfCH - 0.5, cardW + 1, cardH + 1, cardRadius + 0.5);
        ctx.strokeStyle = hexToRgba(item.clusterColor, 0.55);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    dirty = false;

    if (nearest >= 0 && nearest !== activeNodeIndex) {
      activeNodeIndex = nearest;
      var story = stories[nodes[nearest].storyIndex];
      orbitDate.textContent = story.event.date;
      orbitTitle.textContent = story.event.title;
      orbitCount.textContent = story.photos.length + ' 张影像';
    }
  }

  function isPaused() {
    return disposed || !inView || document.hidden || document.body.classList.contains('modal-open');
  }

  function animate(now) {
    if (isPaused()) {
      frame = 0;
      return;
    }

    var delta = Math.min(40, Math.max(0, now - lastFrame));
    lastFrame = now;

    if (bakeQueue.length > 0) {
      processBakeQueue();
    }

    var moving = drag.active || activePointers.size >= 2;
    if (roamAnim) {
      var rt = Math.min(1, Math.max(0, (now - roamAnim.startTime) / roamAnim.duration));
      var ease = 1 - Math.pow(1 - rt, 4);
      state.yaw = roamAnim.startYaw + (roamAnim.targetYaw - roamAnim.startYaw) * ease;
      state.pitch = roamAnim.startPitch + (roamAnim.targetPitch - roamAnim.startPitch) * ease;
      moving = true;
      if (rt >= 1) {
        roamAnim = null;
        memoryVisit.yaw = state.yaw;
        memoryVisit.pitch = state.pitch;
        pulseCaptionLanded();
      }
    } else if (!moving && !reducedMotion) {
      state.yaw += state.vx * delta + 0.000035 * delta;
      state.pitch += state.vy * delta;
      var decay = Math.pow(0.94, delta / 16);
      state.vx *= decay;
      state.vy *= decay;
      if (Math.abs(state.vx) < 0.000002) state.vx = 0;
      if (Math.abs(state.vy) < 0.000002) state.vy = 0;
      state.pitch = Math.max(-1.25, Math.min(1.25, state.pitch));
      moving = true;
    }

    if (moving || dirty) {
      drawOrbit();
    }

    if (!reducedMotion || Boolean(roamAnim) || drag.active || activePointers.size >= 2 || bakeQueue.length > 0) {
      frame = requestAnimationFrame(animate);
    } else {
      frame = 0;
    }
  }

  function startAnimation() {
    if (frame || isPaused()) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(animate);
  }
  orbitResume = startAnimation;

  function hitTest(clientX, clientY, isTouch) {
    if (!lastDrawn.length) return null;
    var rect = orbitEl.getBoundingClientRect();
    var mx = clientX - rect.left;
    var my = clientY - rect.top;
    var slop = isTouch ? 6 : 2;
    var halfW = cardW * 0.5 + slop;
    var halfH = cardH * 0.5 + slop;

    for (var i = lastDrawn.length - 1; i >= 0; i--) {
      var node = lastDrawn[i];
      if (node.z <= 0.03) continue;
      var dx = mx - node.px;
      var dy = my - node.py;
      var lx = (dx * node.cosTilt + dy * node.sinTilt) / node.scale;
      var ly = (-dx * node.sinTilt + dy * node.cosTilt) / node.scale;
      if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) {
        return node;
      }
    }
    return null;
  }

  var observer = new IntersectionObserver(function (entries) {
    inView = Boolean(entries[0] && entries[0].isIntersecting);
    if (inView) {
      syncCanvasSize();
      dirty = true;
      drawOrbit();
      startAnimation();
    }
  }, { threshold: 0.05 });
  observer.observe(orbitEl);

  var resizeObserver = null;
  function onResize() {
    if (syncCanvasSize()) {
      drawOrbit();
    }
  }
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(orbitEl);
  }
  window.addEventListener('resize', onResize);

  function onVisibilityChange() {
    if (!document.hidden && inView) startAnimation();
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  function getPinchDistance() {
    var pts = Array.from(activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    roamAnim = null;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { orbitEl.setPointerCapture(e.pointerId); } catch (err) {}

    if (activePointers.size === 2) {
      // 双指捏合缩放模式：暂停单指旋转
      drag.active = false;
      drag.moved = true;
      pinchStartDist = getPinchDistance();
      pinchStartZoom = state.zoom;
      orbitEl.classList.remove('is-dragging');
      startAnimation();
      return;
    }

    if (activePointers.size > 2) return;

    drag.active = true;
    drag.moved = false;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.time = performance.now();
    drag.lastMoveTime = drag.time;
    drag.pointerId = e.pointerId;
    state.vx = 0;
    state.vy = 0;
    orbitEl.classList.add('is-dragging');
    startAnimation();
  }

  function onPointerMove(e) {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.size >= 2) {
      var dist = getPinchDistance();
      if (pinchStartDist > 12 && dist > 12) {
        setZoom(pinchStartZoom * (dist / pinchStartDist));
      }
      return;
    }

    if (!drag.active) {
      if (e.pointerType === 'mouse') {
        var hit = hitTest(e.clientX, e.clientY, false);
        if (hit !== hoveredNode) {
          hoveredNode = hit;
          orbitEl.classList.toggle('is-hovering-photo', Boolean(hit));
          dirty = true;
          if (!frame) drawOrbit();
        }
      }
      return;
    }
    if (e.pointerId !== drag.pointerId) return;

    var now = performance.now();
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    var elapsed = Math.max(4, now - drag.time);
    var totalDist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (totalDist > 6) drag.moved = true;

    state.yaw += dx * 0.006;
    state.pitch = Math.max(-1.25, Math.min(1.25, state.pitch - dy * 0.005));

    var instVx = Math.max(-0.012, Math.min(0.012, (dx * 0.006) / elapsed));
    var instVy = Math.max(-0.01, Math.min(0.01, (-dy * 0.005) / elapsed));
    state.vx = state.vx * 0.45 + instVx * 0.55;
    state.vy = state.vy * 0.45 + instVy * 0.55;

    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.time = now;
    drag.lastMoveTime = now;
    dirty = true;
    if (reducedMotion || !frame) drawOrbit();
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    try { orbitEl.releasePointerCapture(e.pointerId); } catch (err) {}
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    var wasMoved = drag.moved;
    var elapsedSinceMove = performance.now() - drag.lastMoveTime;
    drag.active = false;
    drag.pointerId = null;
    orbitEl.classList.remove('is-dragging');

    if (elapsedSinceMove > 80) {
      state.vx = 0;
      state.vy = 0;
    }

    if (!wasMoved) {
      var hit = hitTest(e.clientX, e.clientY, e.pointerType !== 'mouse');
      if (hit) {
        openMemory(hit.storyIndex, hit.photoIndex, orbitEl);
      }
    }
  }

  function onPointerCancel(e) {
    activePointers.delete(e.pointerId);
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    drag.moved = false;
    drag.pointerId = null;
    state.vx = 0;
    state.vy = 0;
    orbitEl.classList.remove('is-dragging');
  }

  function onPointerLeave() {
    if (hoveredNode) {
      hoveredNode = null;
      orbitEl.classList.remove('is-hovering-photo');
      dirty = true;
      if (!frame) drawOrbit();
    }
  }

  function onWheel(e) {
    var rect = orbitEl.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var my = e.clientY - rect.top;
    var insideSphere = Math.hypot(mx - centerX, my - centerY) <= radius * 0.98;
    // 触控板捏合（ctrlKey）或光标位于球体核心圆内时滚轮调节球体缩放，外侧留白正常滚动页面
    if (!e.ctrlKey && !e.metaKey && !insideSphere) return;
    e.preventDefault();
    var step = e.deltaY < 0 ? 0.08 : -0.08;
    setZoom(state.zoom + step);
  }

  function pulseCaptionLanded() {
    if (!captionBtn) return;
    clearTimeout(roamLandedTimer);
    captionBtn.classList.add('is-roam-landed');
    roamLandedTimer = setTimeout(function () {
      captionBtn.classList.remove('is-roam-landed');
    }, 1100);
  }

  function onRoamClick() {
    if (!stories.length || !nodes.length) return;
    var curStoryIdx = activeNodeIndex >= 0 && nodes[activeNodeIndex] ? nodes[activeNodeIndex].storyIndex : -1;
    if (curStoryIdx >= 0 && stories[curStoryIdx]) {
      visitedRoamFolders.add(stories[curStoryIdx].event.folder);
    }
    var candidates = [];
    stories.forEach(function (s, idx) {
      if (idx !== curStoryIdx && !visitedRoamFolders.has(s.event.folder)) {
        candidates.push(idx);
      }
    });
    if (!candidates.length) {
      visitedRoamFolders.clear();
      if (curStoryIdx >= 0 && stories[curStoryIdx] && stories.length > 1) {
        visitedRoamFolders.add(stories[curStoryIdx].event.folder);
      }
      stories.forEach(function (_s, idx) {
        if (stories.length === 1 || idx !== curStoryIdx) candidates.push(idx);
      });
    }
    var targetIdx = candidates[Math.floor(Math.random() * candidates.length)];
    visitedRoamFolders.add(stories[targetIdx].event.folder);

    var targetNode = null;
    for (var ni = 0; ni < nodes.length; ni++) {
      if (nodes[ni].storyIndex === targetIdx) {
        if (!targetNode || nodes[ni].photoIndex < targetNode.photoIndex) {
          targetNode = nodes[ni];
        }
      }
    }
    var tv = targetNode ? targetNode.vector : storyCenters[targetIdx].vector;
    var baseYaw = Math.atan2(-tv[0], tv[2]);
    var targetPitch = Math.max(-1.25, Math.min(1.25, Math.atan2(tv[1], Math.hypot(tv[0], tv[2]))));
    hoveredNode = null;
    state.vx = 0;
    state.vy = 0;

    var preferInstant = reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (preferInstant) {
      roamAnim = null;
      state.yaw = baseYaw;
      state.pitch = targetPitch;
      memoryVisit.yaw = state.yaw;
      memoryVisit.pitch = state.pitch;
      dirty = true;
      drawOrbit();
      pulseCaptionLanded();
      return;
    }

    var twoPi = Math.PI * 2;
    var diff = ((baseYaw - state.yaw) % twoPi + twoPi) % twoPi;
    var targetYaw = state.yaw + (diff < 0.35 ? diff + twoPi : diff);
    roamAnim = {
      startYaw: state.yaw,
      targetYaw: targetYaw,
      startPitch: state.pitch,
      targetPitch: targetPitch,
      startTime: performance.now(),
      duration: 1050
    };
    inView = true;
    startAnimation();
  }

  function onCaptionClick() {
    if (activeNodeIndex < 0 || !nodes[activeNodeIndex]) return;
    var active = nodes[activeNodeIndex];
    openMemory(active.storyIndex, active.photoIndex, captionBtn || orbitEl);
  }

  function onZoomInClick() { setZoom(state.zoom + 0.14); }
  function onZoomOutClick() { setZoom(state.zoom - 0.14); }
  function onZoomResetClick() { setZoom(1); }

  function onKeyDown(e) {
    var handled = true;
    roamAnim = null;
    if (e.key === 'ArrowLeft') state.yaw -= 0.18;
    else if (e.key === 'ArrowRight') state.yaw += 0.18;
    else if (e.key === 'ArrowUp') state.pitch = Math.min(1.25, state.pitch + 0.14);
    else if (e.key === 'ArrowDown') state.pitch = Math.max(-1.25, state.pitch - 0.14);
    else if (e.key === '+' || e.key === '=') setZoom(state.zoom + 0.14);
    else if (e.key === '-' || e.key === '_') setZoom(state.zoom - 0.14);
    else if (e.key === '0') setZoom(1);
    else if (e.key === 'Enter' && activeNodeIndex >= 0) {
      var active = nodes[activeNodeIndex];
      openMemory(active.storyIndex, active.photoIndex, orbitEl);
    } else handled = false;
    if (handled) {
      e.preventDefault();
      dirty = true;
      drawOrbit();
    }
  }

  orbitEl.addEventListener('pointerdown', onPointerDown);
  orbitEl.addEventListener('pointermove', onPointerMove);
  orbitEl.addEventListener('pointerup', onPointerUp);
  orbitEl.addEventListener('pointercancel', onPointerCancel);
  orbitEl.addEventListener('pointerleave', onPointerLeave);
  orbitEl.addEventListener('wheel', onWheel, { passive: false });
  orbitEl.addEventListener('keydown', onKeyDown);
  if (zoomInBtn) zoomInBtn.addEventListener('click', onZoomInClick);
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', onZoomOutClick);
  if (zoomResetBtn) zoomResetBtn.addEventListener('click', onZoomResetClick);
  if (roamBtn) roamBtn.addEventListener('click', onRoamClick);
  if (captionBtn) captionBtn.addEventListener('click', onCaptionClick);

  orbitTeardown = function () {
    disposed = true;
    roamAnim = null;
    clearTimeout(roamLandedTimer);
    if (captionBtn) captionBtn.classList.remove('is-roam-landed');
    memoryVisit.yaw = state.yaw;
    memoryVisit.pitch = state.pitch;
    memoryVisit.zoom = state.zoom;
    orbitResume = null;
    cancelAnimationFrame(frame);
    frame = 0;
    observer.disconnect();
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    orbitEl.removeEventListener('pointerdown', onPointerDown);
    orbitEl.removeEventListener('pointermove', onPointerMove);
    orbitEl.removeEventListener('pointerup', onPointerUp);
    orbitEl.removeEventListener('pointercancel', onPointerCancel);
    orbitEl.removeEventListener('pointerleave', onPointerLeave);
    orbitEl.removeEventListener('wheel', onWheel);
    orbitEl.removeEventListener('keydown', onKeyDown);
    if (zoomInBtn) zoomInBtn.removeEventListener('click', onZoomInClick);
    if (zoomOutBtn) zoomOutBtn.removeEventListener('click', onZoomOutClick);
    if (zoomResetBtn) zoomResetBtn.removeEventListener('click', onZoomResetClick);
    if (roamBtn) roamBtn.removeEventListener('click', onRoamClick);
    if (captionBtn) captionBtn.removeEventListener('click', onCaptionClick);
    orbitEl.classList.remove('is-dragging');
    orbitEl.classList.remove('is-hovering-photo');
    activePointers.clear();
    pendingQueue.length = 0;
    bakeQueue.length = 0;
    activeImages.forEach(function (img) {
      img.onload = null;
      img.onerror = null;
    });
    activeImages.clear();
    nodes.forEach(function (n) {
      if (n.sprite) { n.sprite.width = 0; n.sprite.height = 0; n.sprite = null; }
    });
    placeholders.forEach(function (c) { c.width = 0; c.height = 0; });
    placeholders.length = 0;
  };

  syncCanvasSize();
  drawOrbit();
  startPriorityImageLoads();
}

/* ---------- 照片与文字详情弹窗 + 页内全屏缩放查看器 ---------- */
var openMemory = function () {};
var modalInitialized = false;
var activeFolder = null;

function initMemoryModal(_stories) {
  if (_stories) stories = _stories;
  if (modalInitialized) {
    var activeModal = document.getElementById('memory-modal');
    if (activeFolder && activeModal && !activeModal.hidden) {
      var newIndex = stories.findIndex(function (s) { return s.event.folder === activeFolder; });
      if (newIndex >= 0) {
        openMemory(newIndex, 0, null);
      } else if (window.closeMemoryModal) {
        window.closeMemoryModal();
      }
    }
    return;
  }
  modalInitialized = true;

  var modal = document.getElementById('memory-modal');
  var dialog = modal.querySelector('.memory-dialog');
  var closeBtn = document.getElementById('modal-close');
  var imageWrap = document.getElementById('detail-image-wrap');
  var image = document.getElementById('detail-image');
  var video = document.getElementById('detail-video');
  var thumbs = document.getElementById('detail-thumbs');
  var prevBtn = document.getElementById('detail-prev');
  var nextBtn = document.getElementById('detail-next');
  var originalBtn = document.getElementById('detail-original');
  var origDownloadLink = document.getElementById('detail-orig-download');
  var photoCount = document.getElementById('detail-photo-count');
  var photoCaption = document.getElementById('detail-photo-caption');
  var date = document.getElementById('detail-date');
  var detailPlace = document.getElementById('detail-place');
  var title = document.getElementById('detail-title');
  var mainStorySection = document.getElementById('detail-story-section');
  var mainStoryBody = document.getElementById('detail-story-body');

  var lightbox = document.getElementById('memory-lightbox');
  var lightboxStage = document.getElementById('lightbox-stage');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxCount = document.getElementById('lightbox-count');
  var lightboxPrev = document.getElementById('lightbox-prev');
  var lightboxNext = document.getElementById('lightbox-next');
  var lightboxZoomBtn = document.getElementById('lightbox-zoom');
  var lightboxCloseBtn = document.getElementById('lightbox-close');

  var currentStory = 0;
  var currentPhoto = 0;
  var returnFocus = null;
  var hideTimer = 0;
  var photoRequestId = 0;
  var previewRequests = Object.create(null);

  var perspectiveForms = {
    '大大布': document.getElementById('big-perspective-form'),
    '小小二': document.getElementById('little-perspective-form')
  };
  var perspectiveTexts = {
    '大大布': document.getElementById('big-perspective-text'),
    '小小二': document.getElementById('little-perspective-text')
  };
  var perspectiveDisplays = {
    '大大布': document.getElementById('big-perspective-display'),
    '小小二': document.getElementById('little-perspective-display')
  };
  var perspectiveStatuses = {
    '大大布': document.getElementById('big-perspective-status'),
    '小小二': document.getElementById('little-perspective-status')
  };
  var perspectiveEditBtns = {
    '大大布': document.getElementById('big-perspective-edit'),
    '小小二': document.getElementById('little-perspective-edit')
  };
  var perspectiveCancelBtns = {
    '大大布': document.getElementById('big-perspective-cancel'),
    '小小二': document.getElementById('little-perspective-cancel')
  };
  var perspectiveBlindMasks = {
    '大大布': document.getElementById('big-perspective-blind-mask'),
    '小小二': document.getElementById('little-perspective-blind-mask')
  };
  var perspectiveUnlockBtns = {
    '大大布': document.getElementById('big-perspective-unlock'),
    '小小二': document.getElementById('little-perspective-unlock')
  };
  var perspectiveBlindWraps = {
    '大大布': document.getElementById('big-perspective-blind-wrap'),
    '小小二': document.getElementById('little-perspective-blind-wrap')
  };
  var perspectiveBlindInputs = {
    '大大布': document.getElementById('big-perspective-blind'),
    '小小二': document.getElementById('little-perspective-blind')
  };
  var perspectiveStampBars = {
    '大大布': document.getElementById('big-perspective-stamp-bar'),
    '小小二': document.getElementById('little-perspective-stamp-bar')
  };
  var perspectiveStampBadges = {
    '大大布': document.getElementById('big-perspective-stamp-badge'),
    '小小二': document.getElementById('little-perspective-stamp-badge')
  };
  var perspectiveStampPickers = {
    '大大布': document.getElementById('big-perspective-stamp-picker'),
    '小小二': document.getElementById('little-perspective-stamp-picker')
  };
  var STAMP_LABELS = {
    same_here: '✦ 我也记得这个！',
    misremembered: '🐾 记错小细节啦',
    heart_flutter: '💓 看到这句偷偷心动',
    hug: '🫂 抱抱那天的我们'
  };
  var editingPerspective = {
    '大大布': false,
    '小小二': false
  };

  var perspectiveLogin = document.getElementById('perspective-login');
  var perspectiveLoginButton = document.getElementById('perspective-login-button');
  var editMemoryButton = document.getElementById('detail-edit-memory');
  var perspectiveRows = {};
  var perspectiveMetaRows = {};
  var perspectiveLoadId = 0;
  var background = document.querySelectorAll('body > header, body > main, body > .egg-footer');

  // 兼容旧数据：若某段旧回忆的 entries.body 非空且创建者尚无独立 perspective 行，则将其自然归属到创建者视角下展示
  function getLegacyAttributedAuthor(story) {
    if (!story || !story.event) return null;
    var text = (story.event.text || '').trim();
    if (!text) return null;
    var creator = story.event.author || '大大布';
    if (!Object.prototype.hasOwnProperty.call(perspectiveRows, creator)) {
      return creator;
    }
    return null;
  }

  function renderMainStory() {
    var role = window.storySync && window.storySync.getRole();
    var story = stories[currentStory];
    if (!mainStorySection || !mainStoryBody || !story) return;
    var text = (story.event.text || '').trim();
    var attributedTo = getLegacyAttributedAuthor(story);
    mainStorySection.hidden = !role || !text || Boolean(attributedTo);
    if (mainStorySection.hidden) {
      mainStoryBody.textContent = '';
      return;
    }
    mainStoryBody.textContent = text;
    mainStoryBody.classList.remove('is-empty-hint');
  }

  function perspectiveBody(author) {
    if (Object.prototype.hasOwnProperty.call(perspectiveRows, author)) {
      return perspectiveRows[author] || '';
    }
    var story = stories[currentStory];
    if (story && getLegacyAttributedAuthor(story) === author) {
      return (story.event.text || '').trim();
    }
    return '';
  }

  function isModalAuthorBlindLocked(author, viewerRole) {
    if (!viewerRole || author === viewerRole) return false;
    var targetText = perspectiveBody(author);
    if (!targetText) return false;
    var meta = perspectiveMetaRows[author];
    if (!meta || !meta.blindBox) return false;
    return !Boolean(perspectiveBody(viewerRole));
  }

  function syncStoryPerspectivesBack(story) {
    if (!story || !story.event) return;
    story.event.perspectives = Object.assign({}, perspectiveRows);
    story.event.perspectiveMeta = Object.assign({}, perspectiveMetaRows);
  }

  function renderPerspectives() {
    var role = window.storySync && window.storySync.getRole();
    renderMainStory();
    ['大大布', '小小二'].forEach(function (author) {
      var blockEl = document.getElementById(author === '大大布' ? 'big-perspective-block' : 'little-perspective-block');
      if (blockEl) blockEl.hidden = !role;
      if (!role) return;

      var body = perspectiveBody(author);
      var isSelf = role === author;
      var isEditing = isSelf && editingPerspective[author];
      var isLocked = isModalAuthorBlindLocked(author, role);
      var otherAuthor = author === '大大布' ? '小小二' : '大大布';
      var meta = perspectiveMetaRows[author] || {};

      if (blockEl) blockEl.classList.toggle('is-blind-locked', isLocked);

      if (isLocked) {
        perspectiveDisplays[author].hidden = true;
        perspectiveDisplays[author].textContent = '';
        perspectiveDisplays[author].classList.remove('is-empty-hint');
        if (perspectiveBlindMasks[author]) perspectiveBlindMasks[author].hidden = false;
        if (perspectiveStampBars[author]) perspectiveStampBars[author].hidden = true;
      } else {
        if (perspectiveBlindMasks[author]) perspectiveBlindMasks[author].hidden = true;
        perspectiveDisplays[author].hidden = isEditing;
        perspectiveDisplays[author].textContent = body || (isSelf ? '还没有写下你的专属心声。' : '对方还没有写下这一段心声。');
        perspectiveDisplays[author].classList.toggle('is-empty-hint', !body);

        var stampBar = perspectiveStampBars[author];
        var stampBadge = perspectiveStampBadges[author];
        var stampPicker = perspectiveStampPickers[author];
        if (stampBar && stampBadge && stampPicker) {
          var stampVal = meta.partnerStamp && STAMP_LABELS[meta.partnerStamp] ? meta.partnerStamp : null;
          if (!isEditing && Boolean(body)) {
            stampBadge.hidden = !stampVal;
            stampBadge.textContent = stampVal ? (otherAuthor + '盖戳 · ' + STAMP_LABELS[stampVal]) : '';
            stampPicker.hidden = isSelf;
            Array.prototype.forEach.call(stampPicker.querySelectorAll('.stamp-chip'), function (chip) {
              var active = chip.dataset.stamp === stampVal;
              chip.classList.toggle('is-active', active);
              chip.setAttribute('aria-pressed', String(active));
            });
            stampBar.hidden = stampBadge.hidden && stampPicker.hidden;
          } else {
            stampBar.hidden = true;
          }
        }
      }

      if (perspectiveEditBtns[author]) {
        perspectiveEditBtns[author].hidden = !isSelf || isEditing;
        perspectiveEditBtns[author].textContent = body ? '修改心声' : '＋ 写下心声';
      }

      if (perspectiveBlindWraps[author]) {
        var partnerAlreadyWrote = Boolean(perspectiveBody(otherAuthor));
        perspectiveBlindWraps[author].hidden = partnerAlreadyWrote;
      }

      perspectiveForms[author].hidden = !isEditing;
    });
    if (role) {
      editMemoryButton.textContent = '编辑回忆 / 管理照片';
    }
    perspectiveLogin.hidden = Boolean(role);
  }

  async function loadPerspectives(preserveEditing) {
    if (!stories[currentStory]) return;
    var curStory = stories[currentStory];
    var folder = curStory.event.folder;
    var requestId = ++perspectiveLoadId;
    perspectiveRows = Object.assign({}, curStory.event.perspectives || {});
    perspectiveMetaRows = Object.assign({}, curStory.event.perspectiveMeta || {});
    if (!preserveEditing) {
      editingPerspective['大大布'] = false;
      editingPerspective['小小二'] = false;
    }
    renderPerspectives();
    if (!window.storySync || !window.storySync.getRole()) return;
    try {
      var rows = await window.storySync.load(folder);
      if (requestId !== perspectiveLoadId || !stories[currentStory] || folder !== stories[currentStory].event.folder) return;
      perspectiveRows = {};
      perspectiveMetaRows = {};
      rows.forEach(function (row) {
        if (row && row.author) {
          perspectiveRows[row.author] = row.body || '';
          perspectiveMetaRows[row.author] = {
            blindBox: Boolean(row.blind_box),
            partnerStamp: row.partner_stamp || null,
            updatedAt: row.updated_at || null
          };
        }
      });
      syncStoryPerspectivesBack(stories[currentStory]);
      if (!Object.prototype.hasOwnProperty.call(perspectiveRows, '小小二') && window.storySync.getRole() === '小小二') {
        try {
          var legacyLittle = localStorage.getItem('story-perspective:' + folder);
          if (legacyLittle) {
            editingPerspective['小小二'] = true;
            perspectiveTexts['小小二'].value = legacyLittle;
            perspectiveStatuses['小小二'].textContent = '已带入本机旧心声，点“保存心声”即可同步。';
          }
        } catch (e) {}
      }
      renderPerspectives();
      window.dispatchEvent(new Event('story-gallery-text-change'));
    } catch (err) {
      var role = window.storySync.getRole();
      if (role) perspectiveStatuses[role].textContent = '心声读取暂不可用，请稍后刷新重试。';
    }
  }

  function startEditingMyPerspective(author) {
    if (!window.storySync || window.storySync.getRole() !== author) return;
    var other = author === '大大布' ? '小小二' : '大大布';
    var hadBody = Boolean(perspectiveBody(author));
    var otherHasBody = Boolean(perspectiveBody(other));
    editingPerspective[author] = true;
    perspectiveTexts[author].value = perspectiveBody(author);
    if (perspectiveBlindInputs[author]) {
      perspectiveBlindInputs[author].checked = otherHasBody
        ? false
        : (hadBody ? Boolean(perspectiveMetaRows[author] && perspectiveMetaRows[author].blindBox) : true);
    }
    perspectiveStatuses[author].textContent = '';
    renderPerspectives();
    perspectiveTexts[author].focus();
  }

  ['大大布', '小小二'].forEach(function (author) {
    if (perspectiveEditBtns[author]) {
      perspectiveEditBtns[author].addEventListener('click', function () {
        startEditingMyPerspective(author);
      });
    }
    if (perspectiveUnlockBtns[author]) {
      perspectiveUnlockBtns[author].addEventListener('click', function () {
        var myRole = window.storySync && window.storySync.getRole();
        if (myRole && myRole !== author) {
          startEditingMyPerspective(myRole);
        }
      });
    }
    if (perspectiveStampPickers[author]) {
      perspectiveStampPickers[author].addEventListener('click', async function (e) {
        var btn = e.target.closest('.stamp-chip');
        if (!btn || !stories[currentStory]) return;
        var myRole = window.storySync && window.storySync.getRole();
        if (!myRole || myRole === author || typeof window.storySync.togglePerspectiveStamp !== 'function') return;
        var folder = stories[currentStory].event.folder;
        var currentStamp = (perspectiveMetaRows[author] && perspectiveMetaRows[author].partnerStamp) || null;
        var nextStamp = currentStamp === btn.dataset.stamp ? null : btn.dataset.stamp;
        btn.disabled = true;
        try {
          var saved = await window.storySync.togglePerspectiveStamp(folder, author, nextStamp);
          if (!perspectiveMetaRows[author]) perspectiveMetaRows[author] = { blindBox: false, partnerStamp: null, updatedAt: null };
          perspectiveMetaRows[author].partnerStamp = saved || null;
          syncStoryPerspectivesBack(stories[currentStory]);
          renderPerspectives();
        } catch (err) {
          if (perspectiveStatuses[myRole]) {
            perspectiveStatuses[myRole].textContent = '盖戳失败：' + window.storySync.formatError(err);
          }
        } finally {
          btn.disabled = false;
        }
      });
    }
    if (perspectiveCancelBtns[author]) {
      perspectiveCancelBtns[author].addEventListener('click', function () {
        editingPerspective[author] = false;
        perspectiveStatuses[author].textContent = (partnerWasLocked && body)
          ? '✦ 默契达成，这一天拼完整啦'
          : '';
        renderPerspectives();
      });
    }
    perspectiveForms[author].addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!window.storySync || window.storySync.getRole() !== author) return;
      var folder = stories[currentStory].event.folder;
      var body = perspectiveTexts[author].value.trim();
      var hadExisting = Boolean(perspectiveBody(author));
      if (!body && !hadExisting) {
        perspectiveStatuses[author].textContent = '请先写下心声内容。';
        return;
      }
      if (!body && hadExisting && !window.confirm('确定清空你在这段回忆下的心声吗？')) {
        return;
      }
      var otherAuthor = author === '大大布' ? '小小二' : '大大布';
      var partnerWasLocked = isModalAuthorBlindLocked(otherAuthor, author);
      var wantBlindBox = Boolean(
        body &&
        perspectiveBlindWraps[author] &&
        !perspectiveBlindWraps[author].hidden &&
        perspectiveBlindInputs[author] &&
        perspectiveBlindInputs[author].checked
      );
      perspectiveStatuses[author].textContent = '正在同步…';
      try {
        var story = stories[currentStory];
        var clearingLegacy = Boolean(story && getLegacyAttributedAuthor(story) === author);
        await window.storySync.save(folder, body, { blindBox: wantBlindBox });
        if (clearingLegacy && typeof window.storySync.saveGalleryEntry === 'function') {
          var parts = folder.split('.');
          var fallbackDate = parts[0] + '-' + parts[1].padStart(2, '0') + '-' + parts[2].padStart(2, '0');
          await window.storySync.saveGalleryEntry({
            folder: folder,
            title: story.event.title,
            body: '',
            author: story.event.author || '大大布',
            memory_date: story.event.memoryDate || fallbackDate,
            place_name: story.event.placeName || '',
            map_x: story.event.mapX,
            map_y: story.event.mapY,
            hidden: false,
            deleted_at: null
          });
          story.event.text = '';
        }
        if (body) {
          perspectiveRows[author] = body;
          var prevMeta = perspectiveMetaRows[author] || {};
          perspectiveMetaRows[author] = {
            blindBox: wantBlindBox,
            partnerStamp: prevMeta.partnerStamp || null,
            updatedAt: new Date().toISOString()
          };
        } else {
          delete perspectiveRows[author];
          delete perspectiveMetaRows[author];
        }
        syncStoryPerspectivesBack(story);
        try { localStorage.removeItem('story-perspective:' + folder); } catch (_) {}
        editingPerspective[author] = false;
        perspectiveStatuses[author].textContent = (partnerWasLocked && body)
          ? '✦ 默契达成，这一天拼完整啦'
          : '';
        renderPerspectives();
        if (partnerWasLocked && body) {
          var partnerBlock = document.getElementById(otherAuthor === '大大布' ? 'big-perspective-block' : 'little-perspective-block');
          if (partnerBlock) {
            partnerBlock.classList.remove('is-unsealing');
            void partnerBlock.offsetWidth;
            partnerBlock.classList.add('is-unsealing');
          }
        }
        window.dispatchEvent(new Event('story-gallery-text-change'));
      } catch (err) {
        perspectiveStatuses[author].textContent = '同步失败：' + window.storySync.formatError(err);
      }
    });
    perspectiveTexts[author].addEventListener('input', function () {
      perspectiveStatuses[author].textContent = '尚未保存';
    });
  });

  editMemoryButton.addEventListener('click', function () {
    var role = window.storySync.getRole();
    if (!role) return;
    if (window.storyGalleryEditor) window.storyGalleryEditor.editStory();
  });

  perspectiveLoginButton.addEventListener('click', function () { window.storySync.openAuth(); });
  window.storySync.onAuthChange(function () { renderPerspectives(); loadPerspectives(); });
  window.addEventListener('story-gallery-text-change', renderPerspectives);
  window.storySync.onPerspectiveChange(function (payload) {
    if (!stories[currentStory]) return;
    var changedFolder = (payload.new && payload.new.folder) || (payload.old && payload.old.folder);
    if (changedFolder === stories[currentStory].event.folder) loadPerspectives(true);
  });

  function stopDetailVideo() {
    if (!video) return;
    try { video.pause(); } catch (e) {}
    video.removeAttribute('src');
    video.hidden = true;
  }

  function preloadPhoto(photo) {
    if (!photo || photo.mediaType === 'video') return;
    var thumb = photo.thumb || photo.src;
    if (thumb && !previewRequests[thumb]) {
      var p1 = new Image();
      previewRequests[thumb] = p1;
      p1.decoding = 'async';
      p1.src = thumb;
    }
    var full = photo.src;
    if (full && !previewRequests[full]) {
      var p2 = new Image();
      previewRequests[full] = p2;
      p2.decoding = 'async';
      p2.src = full;
    }
  }

  function loadPhoto(photo, instantThumb, fullSrc) {
    var requestId = ++photoRequestId;
    var story = stories[currentStory];

    if (origDownloadLink) {
      if (photo.origSrc) {
        origDownloadLink.href = photo.origSrc;
        origDownloadLink.hidden = false;
      } else {
        origDownloadLink.removeAttribute('href');
        origDownloadLink.hidden = true;
      }
    }

    if (photoCaption) {
      var cap = (photo.caption || '').trim();
      photoCaption.hidden = !cap;
      photoCaption.textContent = cap;
    }

    if (photo.mediaType === 'video') {
      image.hidden = true;
      image.removeAttribute('src');
      originalBtn.hidden = true;
      if (video) {
        video.hidden = false;
        if (instantThumb && instantThumb !== EMPTY_PHOTO) video.poster = instantThumb;
        else video.removeAttribute('poster');
        video.src = fullSrc;
      }
      return;
    }

    stopDetailVideo();
    image.hidden = false;
    image.alt = story.event.title + '，第' + (currentPhoto + 1) + '张照片';
    if (photo.w && photo.h) { image.width = photo.w; image.height = photo.h; }
    else { image.removeAttribute('width'); image.removeAttribute('height'); }

    originalBtn.hidden = false;

    if (!fullSrc || fullSrc === instantThumb) {
      image.src = instantThumb;
      image.classList.remove('is-loading');
      originalBtn.textContent = '全屏放大';
      originalBtn.disabled = false;
      return;
    }

    if (previewRequests[fullSrc] && previewRequests[fullSrc].complete && previewRequests[fullSrc].naturalWidth) {
      image.src = fullSrc;
      image.classList.remove('is-loading');
      originalBtn.textContent = '全屏放大';
      originalBtn.disabled = false;
      return;
    }

    image.src = instantThumb;
    image.classList.add('is-loading');
    originalBtn.disabled = false;
    originalBtn.textContent = '高清载入中…';

    image.onerror = function () {
      if (requestId !== photoRequestId) return;
      if (!fullSrc || fullSrc === instantThumb) {
        image.classList.remove('is-loading');
        originalBtn.disabled = false;
        originalBtn.textContent = '照片加载失败，点击重试';
      }
    };

    var fullImg = new Image();
    fullImg.decoding = 'async';
    fullImg.onload = function () {
      if (requestId !== photoRequestId) return;
      previewRequests[fullSrc] = fullImg;
      image.src = fullSrc;
      image.classList.remove('is-loading');
      originalBtn.textContent = '全屏放大';
      originalBtn.disabled = false;
    };
    fullImg.onerror = function () {
      if (requestId !== photoRequestId) return;
      image.classList.remove('is-loading');
      originalBtn.disabled = false;
      originalBtn.textContent = (image.naturalWidth > 0) ? '原图加载失败，点击重试' : '照片加载失败，点击重试';
    };
    fullImg.src = fullSrc;
  }

  function showPhoto(index) {
    var story = stories[currentStory];
    if (!story || !story.photos.length) return;
    currentPhoto = (index + story.photos.length) % story.photos.length;
    var photo = story.photos[currentPhoto];
    if (window.storyGalleryEditor) window.storyGalleryEditor.showPhoto(photo);
    var instantThumb = photo.thumb || photo.src;
    var fullSrc = photo.src;
    loadPhoto(photo, instantThumb, fullSrc);
    photoCount.textContent = (currentPhoto + 1) + ' / ' + story.photos.length;
    Array.prototype.forEach.call(thumbs.children, function (thumb, thumbIndex) {
      var selected = thumbIndex === currentPhoto;
      thumb.classList.toggle('is-active', selected);
      thumb.setAttribute('aria-current', selected ? 'true' : 'false');
      if (selected) thumb.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
    preloadPhoto(story.photos[(currentPhoto + 1) % story.photos.length]);
    preloadPhoto(story.photos[(currentPhoto - 1 + story.photos.length) % story.photos.length]);
    if (lightbox && lightbox.open) {
      syncLightboxPhoto();
    }
  }

  function buildThumbs(story) {
    thumbs.innerHTML = '';
    story.photos.forEach(function (photo, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'detail-thumb' + (photo.mediaType === 'video' ? ' is-video' : '');
      button.setAttribute('aria-label', '查看第' + (index + 1) + (photo.mediaType === 'video' ? '段视频' : '张照片'));
      var bg = photo.thumb || (photo.mediaType !== 'video' ? photo.src : '');
      if (bg && bg !== EMPTY_PHOTO) {
        button.style.backgroundImage = 'url("' + bg.replace(/"/g, '%22') + '")';
      }
      button.style.backgroundSize = 'cover';
      button.style.backgroundPosition = 'center';
      if (photo.mediaType === 'video') {
        button.textContent = '▶';
      }
      button.addEventListener('click', function () { showPhoto(index); });
      thumbs.appendChild(button);
    });
  }

  // ---------- 详情大图左右滑动切图手势 ----------
  (function initDetailSwipe() {
    if (!imageWrap) return;
    var startX = 0;
    var startY = 0;
    var tracking = false;

    imageWrap.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { tracking = false; return; }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });

    imageWrap.addEventListener('touchend', function (e) {
      if (!tracking || !e.changedTouches.length) return;
      tracking = false;
      var story = stories[currentStory];
      if (!story || story.photos.length <= 1) return;
      var dx = e.changedTouches[0].clientX - startX;
      var dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        showPhoto(dx < 0 ? currentPhoto + 1 : currentPhoto - 1);
      }
    }, { passive: true });
  })();

  // ---------- 页内全屏可双指/双击缩放 Lightbox（杜绝 Android APK 跳出外部浏览器） ----------
  var lbScale = 1;
  var lbX = 0;
  var lbY = 0;
  var lbPointers = new Map();
  var lbPinchDist = 0;
  var lbPinchScale = 1;
  var lbPanStart = null;
  var lbLastTap = 0;

  function applyLightboxTransform() {
    if (!lightboxImg) return;
    if (lbScale <= 1.01) {
      lbScale = 1;
      lbX = 0;
      lbY = 0;
    }
    lightboxImg.style.transform = 'translate3d(' + lbX.toFixed(1) + 'px,' + lbY.toFixed(1) + 'px,0) scale(' + lbScale.toFixed(3) + ')';
    if (lightboxZoomBtn) {
      lightboxZoomBtn.textContent = lbScale > 1.1 ? '适应屏幕' : '放大 2×';
    }
  }

  function resetLightboxTransform() {
    lbScale = 1;
    lbX = 0;
    lbY = 0;
    applyLightboxTransform();
  }

  function syncLightboxPhoto() {
    if (!lightbox || !stories[currentStory]) return;
    var story = stories[currentStory];
    var photo = story.photos[currentPhoto];
    if (!photo || photo.mediaType === 'video') {
      if (lightbox.open) lightbox.close();
      return;
    }
    resetLightboxTransform();
    lightboxImg.src = photo.src || photo.thumb;
    lightboxImg.alt = story.event.title + '（第 ' + (currentPhoto + 1) + ' 张）';
    lightboxCount.textContent = (currentPhoto + 1) + ' / ' + story.photos.length;
    lightboxPrev.disabled = story.photos.length <= 1;
    lightboxNext.disabled = story.photos.length <= 1;
  }

  function openLightbox() {
    if (!lightbox || !stories[currentStory]) return;
    var photo = stories[currentStory].photos[currentPhoto];
    if (!photo || photo.mediaType === 'video') return;
    syncLightboxPhoto();
    if (!lightbox.open) lightbox.showModal();
  }

  if (lightbox && lightboxStage) {
    lightboxCloseBtn.addEventListener('click', function () { lightbox.close(); });
    lightboxPrev.addEventListener('click', function () { showPhoto(currentPhoto - 1); });
    lightboxNext.addEventListener('click', function () { showPhoto(currentPhoto + 1); });
    lightboxZoomBtn.addEventListener('click', function () {
      if (lbScale > 1.1) resetLightboxTransform();
      else { lbScale = 2.2; lbX = 0; lbY = 0; applyLightboxTransform(); }
    });
    lightbox.addEventListener('close', function () {
      lbPointers.clear();
      lightboxImg.removeAttribute('src');
      resetLightboxTransform();
    });

    lightboxStage.addEventListener('wheel', function (e) {
      e.preventDefault();
      var next = Math.max(1, Math.min(4.2, lbScale + (e.deltaY < 0 ? 0.25 : -0.25)));
      lbScale = next;
      applyLightboxTransform();
    }, { passive: false });

    lightboxStage.addEventListener('pointerdown', function (e) {
      lbPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { lightboxStage.setPointerCapture(e.pointerId); } catch (_) {}
      if (lbPointers.size === 2) {
        var pts = Array.from(lbPointers.values());
        lbPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        lbPinchScale = lbScale;
        lbPanStart = null;
      } else if (lbPointers.size === 1) {
        lbPanStart = { x: e.clientX, y: e.clientY, origX: lbX, origY: lbY, moved: false };
      }
    });

    lightboxStage.addEventListener('pointermove', function (e) {
      if (!lbPointers.has(e.pointerId)) return;
      lbPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (lbPointers.size === 2) {
        var pts = Array.from(lbPointers.values());
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (lbPinchDist > 12) {
          lbScale = Math.max(1, Math.min(4.2, lbPinchScale * (dist / lbPinchDist)));
          applyLightboxTransform();
        }
      } else if (lbPointers.size === 1 && lbPanStart) {
        var dx = e.clientX - lbPanStart.x;
        var dy = e.clientY - lbPanStart.y;
        if (Math.hypot(dx, dy) > 8) lbPanStart.moved = true;
        if (lbScale > 1.02) {
          lbX = lbPanStart.origX + dx;
          lbY = lbPanStart.origY + dy;
          applyLightboxTransform();
        }
      }
    });

    function endLbPointer(e) {
      lbPointers.delete(e.pointerId);
      try { lightboxStage.releasePointerCapture(e.pointerId); } catch (_) {}
      if (lbPointers.size === 0 && lbPanStart) {
        var dx = e.clientX - lbPanStart.x;
        var dy = e.clientY - lbPanStart.y;
        var wasMoved = lbPanStart.moved;
        lbPanStart = null;

        if (!wasMoved) {
          var now = Date.now();
          if (now - lbLastTap < 300) {
            // 双击切换 1x / 2.2x
            if (lbScale > 1.1) resetLightboxTransform();
            else { lbScale = 2.2; lbX = 0; lbY = 0; applyLightboxTransform(); }
            lbLastTap = 0;
          } else {
            lbLastTap = now;
            if (e.target === lightboxStage && lbScale <= 1.02) {
              lightbox.close();
            }
          }
        } else if (lbScale <= 1.02) {
          // 1x 状态下左右滑切图、下滑关闭
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
            showPhoto(dx < 0 ? currentPhoto + 1 : currentPhoto - 1);
          } else if (dy > 85 && Math.abs(dy) > Math.abs(dx) * 1.4) {
            lightbox.close();
          }
        }
      }
    }
    lightboxStage.addEventListener('pointerup', endLbPointer);
    lightboxStage.addEventListener('pointercancel', function (e) {
      lbPointers.delete(e.pointerId);
      lbPanStart = null;
    });
  }

  image.addEventListener('click', function () {
    var story = stories[currentStory];
    var photo = story && story.photos[currentPhoto];
    if (photo && photo.mediaType !== 'video' && !originalBtn.textContent.includes('重试')) {
      openLightbox();
    }
  });

  openMemory = function (storyIndex, photoIndex, source) {
    if (!window.storySync || !window.storySync.getRole()) {
      if (window.storySync && window.storySync.openAuth) window.storySync.openAuth();
      return;
    }
    currentStory = storyIndex;
    if (source) returnFocus = source;
    var story = stories[storyIndex];
    if (!story) return;
    activeFolder = story.event.folder;
    syncUrlMemoryParam(activeFolder);
    if (window.storyGalleryEditor) window.storyGalleryEditor.openStory(story);
    date.textContent = story.event.date;
    if (detailPlace) {
      var pName = (story.event.placeName || '').trim();
      detailPlace.hidden = !pName;
      detailPlace.textContent = pName ? ('📍 ' + pName) : '';
    }
    title.textContent = story.event.title;
    Object.keys(perspectiveStatuses).forEach(function (author) { perspectiveStatuses[author].textContent = ''; });
    Object.keys(perspectiveTexts).forEach(function (author) { perspectiveTexts[author].value = ''; });
    loadPerspectives();
    buildThumbs(story);
    preloadPhoto(story.photos[photoIndex]);
    showPhoto(photoIndex);
    clearTimeout(hideTimer);
    modal.hidden = false;
    document.body.classList.add('modal-open');
    background.forEach(function (el) { el.inert = true; });
    dialog.scrollTop = 0;
    modal.querySelector('.detail-copy').scrollTop = 0;
    requestAnimationFrame(function () {
      modal.classList.add('is-open');
      dialog.focus();
    });
  };

  function closeModal() {
    activeFolder = null;
    syncUrlMemoryParam(null);
    if (lightbox && lightbox.open) lightbox.close();
    stopDetailVideo();
    if (modal.hidden) return;
    modal.classList.remove('is-open');
    document.body.classList.remove('modal-open');
    if (orbitResume) orbitResume();
    background.forEach(function (el) { el.inert = false; });
    hideTimer = setTimeout(function () {
      modal.hidden = true;
      photoRequestId++;
      image.src = '';
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
    }, 220);
  }
  window.closeMemoryModal = closeModal;

  closeBtn.addEventListener('click', closeModal);
  modal.querySelector('[data-modal-close]').addEventListener('click', closeModal);
  prevBtn.addEventListener('click', function () { showPhoto(currentPhoto - 1); });
  nextBtn.addEventListener('click', function () { showPhoto(currentPhoto + 1); });

  originalBtn.addEventListener('click', async function () {
    var photo = stories[currentStory] && stories[currentStory].photos[currentPhoto];
    if (!photo) return;
    if (originalBtn.textContent.includes('重试')) {
      originalBtn.disabled = true;
      originalBtn.textContent = '正在重新获取…';
      if (photo.storagePath && window.storySync && window.storySync.refreshSignedUrls) {
        try {
          var refreshed = await window.storySync.refreshSignedUrls([photo.storagePath, photo.thumbPath].filter(Boolean));
          if (refreshed[photo.storagePath]) photo.src = refreshed[photo.storagePath];
          if (refreshed[photo.thumbPath]) photo.thumb = refreshed[photo.thumbPath];
        } catch (_) {}
      }
      loadPhoto(photo, photo.thumb || photo.src, photo.src);
    } else {
      openLightbox();
    }
  });

  modal.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeModal(); return; }
    var editing = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT';
    if (!editing && e.key === 'ArrowLeft') { e.preventDefault(); showPhoto(currentPhoto - 1); return; }
    if (!editing && e.key === 'ArrowRight') { e.preventDefault(); showPhoto(currentPhoto + 1); return; }
    if (e.key !== 'Tab') return;
    var focusable = Array.prototype.filter.call(
      modal.querySelectorAll('button:not([disabled]), a[href]:not([hidden]), textarea, input'),
      function (el) { return el.getClientRects().length; }
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

/* ---------- 爱心粒子 ---------- */
(function makeHearts() {
  var layer = document.getElementById('hearts');
  if (!layer || document.documentElement.classList.contains('orbit-reduced-fx')) return;
  for (var i = 0; i < 16; i++) {
    var h = document.createElement('span');
    h.className = 'heart';
    h.textContent = '♥';
    h.style.left = (Math.random() * 100) + '%';
    h.style.fontSize = (8 + Math.random() * 10) + 'px';
    h.style.animationDuration = (11 + Math.random() * 12) + 's';
    h.style.animationDelay = (-Math.random() * 20) + 's';
    layer.appendChild(h);
  }
})();
