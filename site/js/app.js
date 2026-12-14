'use strict';

/* ---------- Hero 载入淡入 ---------- */
document.body.classList.add('loaded');

var heroMemoryBtn = document.getElementById('hero-memory-btn') || document.querySelector('.pill-btn[href="#photos"]');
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

/* ---------- 当前位置（视图 / 月份 / 照片球角度） ---------- */
var memoryVisit = { view: 'orbit', month: 'all', scrollY: 0, yaw: -0.48, pitch: -0.08 };

/* ---------- 照片故事球 ---------- */
var orbitEl = document.getElementById('memory-orbit');
var orbitStage = document.getElementById('orbit-stage');
var orbitDate = document.getElementById('orbit-date');
var orbitTitle = document.getElementById('orbit-title');
var orbitCount = document.getElementById('orbit-count');
var galleryError = document.getElementById('gallery-error');
var orbitProfile = getOrbitProfile();

// 签名链接缺失时用它占位，避免 <img src=""> 再去请求一次当前页面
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
    return { name: 'touch-lite', maxNodes: 34, visibilityThreshold: -0.25, reducedEffects: true };
  }
  if (touchDevice) {
    return { name: 'touch', maxNodes: 46, visibilityThreshold: -0.38, reducedEffects: true };
  }
  if (lowPower) {
    return { name: 'balanced', maxNodes: 64, visibilityThreshold: -0.45, reducedEffects: true };
  }
  return { name: 'desktop-single', maxNodes: Infinity, onePhotoPerStory: true, visibilityThreshold: -0.56, reducedEffects: false };
}

function selectOrbitPhotos(stories, maxNodes, onePhotoPerStory) {
  if (onePhotoPerStory) {
    var firstPhotos = Object.create(null);
    stories.forEach(function (story, storyIndex) {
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
  for (var i = 0; i < remaining; i++) {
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
var linkedMemory = new URLSearchParams(location.search).get('memory');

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
    // 私有桶没有可用签名时拿不到 URL，用占位图兜底，避免生成必然 403 的链接
    var src = rawSrc || EMPTY_PHOTO;
    var thumb = rawThumb || src;

    photosByFolder[row.folder].push({
      src: src,
      thumb: thumb,
      card: thumb,
      uploadId: row.id,
      staticSrc: row.static_src || '',
      storagePath: row.storage_path,
      thumbPath: row.thumb_path,
      createdAt: row.created_at
    });
  });

  // 同一回忆内的照片严格排序（历史照片按序号 1, 2, ...；新上传照片按时间排序）
  Object.keys(photosByFolder).forEach(function (f) {
    photosByFolder[f].sort(function (a, b) {
      var aNum = a.storagePath && a.storagePath.match(/\/legacy\/[^/]+\/(\d+)\.webp$/);
      var bNum = b.storagePath && b.storagePath.match(/\/legacy\/[^/]+\/(\d+)\.webp$/);
      if (aNum && bNum) return Number(aNum[1]) - Number(bNum[1]);
      if (a.createdAt && b.createdAt) return a.createdAt.localeCompare(b.createdAt);
      return 0;
    });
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
        author: entry.author || '大大布',
        memoryDate: entry.memory_date
      },
      photos: photos,
      hidden: entry.hidden
    };
  });

  result = result.filter(function (story) { return !story.hidden && story.photos.length > 0; });
  result.sort(function (a, b) {
    var left = (a.event.memoryDate || a.event.folder).split(/[-.]/).map(Number);
    var right = (b.event.memoryDate || b.event.folder).split(/[-.]/).map(Number);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  });
  return result;
}

function updateGalleryAuthState(role) {
  var heroImg = document.getElementById('hero-img');
  if (heroImg) {
    if (role) {
      if (!heroImg.src || heroImg.src.indexOf('hero.webp') === -1) {
        heroImg.src = heroImg.dataset.src || 'img/hero.webp';
      }
    } else {
      heroImg.removeAttribute('src');
    }
  }
  if (heroMemoryBtn) {
    heroMemoryBtn.innerHTML = role ? '打开我们的回忆 <span aria-hidden="true">↓</span>' : '登录查看回忆 <span aria-hidden="true">🔒</span>';
  }
  if (memoryLocked) memoryLocked.hidden = Boolean(role);
  if (galleryToolbar) galleryToolbar.hidden = !role;
  if (!role) {
    if (orbitPanel) orbitPanel.hidden = true;
    if (timelinePanel) timelinePanel.hidden = true;
    if (window.closeMemoryModal) window.closeMemoryModal();
    var editorDialog = document.getElementById('gallery-editor');
    if (editorDialog && editorDialog.open) editorDialog.close();
  } else {
    if (memoryVisit.view === 'timeline') {
      if (timelinePanel) timelinePanel.hidden = false;
      if (orbitPanel) orbitPanel.hidden = true;
    } else {
      if (orbitPanel) orbitPanel.hidden = false;
      if (timelinePanel) timelinePanel.hidden = true;
    }
  }
}

// 保存/删除之后不再整页刷新：重新拉一次数据就地重绘，
// 滚动位置、打开着的详情弹窗、正在看的那张照片都保留下来。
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
    stories = buildStoriesFromGallery(gallery);
    renderOrbit(stories);
    initMemoryViews(stories);
    initMemoryModal(stories);
    // 编辑器只初始化一次：重复调用只更新数据，不会叠加监听（见 gallery-editor.js 的 ready 守卫）
    if (window.initGalleryEditor) window.initGalleryEditor(stories, gallery);
    window.dispatchEvent(new Event('story-gallery-text-change'));
    if (linkedMemory) {
      var linkedIndex = stories.findIndex(function (story) { return story.event.folder === linkedMemory; });
      if (linkedIndex >= 0) {
        document.getElementById('photos').scrollIntoView();
        openMemory(linkedIndex, 0, orbitEl);
        linkedMemory = null;
      }
    }
  } catch (error) {
    galleryError.textContent = '回忆读取失败：' + (error.message || '请刷新重试');
  }
}
window.storyRefreshGallery = refreshGallery;

if (window.storySync && window.storySync.onAuthChange) {
  window.storySync.onAuthChange(async function (_user, role) {
    updateGalleryAuthState(role);
    // 换账号或退出时先把正文清空，避免前一个账号的文字残留在页面上
    stories.forEach(function (story) { story.event.text = ''; });
    if (gallery.entries) gallery.entries.forEach(function (entry) { delete entry.body; });
    window.dispatchEvent(new Event('story-gallery-text-change'));
    if (!role) {
      stories = [];
      renderOrbit(stories);
      initMemoryViews(stories);
      return;
    }
    await refreshGallery();
  });
} else {
  galleryError.textContent = '同步服务没有加载成功，请刷新页面重试。';
}

var viewsInitialized = false;
function initMemoryViews(stories) {
  var orbitPanel = document.getElementById('orbit-panel');
  var timelinePanel = document.getElementById('timeline-panel');
  var orbitButton = document.getElementById('view-orbit');
  var timelineButton = document.getElementById('view-timeline');
  var monthSelect = document.getElementById('memory-month');
  var timeline = document.getElementById('timeline-list');
  var summary = document.getElementById('gallery-summary');
  var months = [];

  function monthOf(story) { return (story.event.memoryDate || story.event.folder).split(/[-.]/).slice(0, 2).map(Number).join('.'); }
  function monthLabel(month) { var parts = month.split('.'); return parts[0] + ' 年 ' + parts[1] + ' 月'; }
  function makeText(tag, className, text) {
    var el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }
  function makeCard(story, index) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'memory-card';
    button.dataset.storyIndex = String(index);
    button.setAttribute('aria-label', story.event.date + '，' + story.event.title + '，查看回忆');
    var photo = story.photos[0];
    var image = document.createElement('img');
    image.src = photo.thumb || photo.src;
    image.alt = '';
    image.width = 560;
    image.height = 350;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = function () {
      if (photo.src && image.src !== photo.src) image.src = photo.src;
    };
    button.appendChild(image);
    var copy = makeText('span', 'memory-card-copy', '');
    copy.appendChild(makeText('span', 'memory-card-date', story.event.date));
    copy.appendChild(makeText('strong', '', story.event.title));
    copy.appendChild(makeText('span', 'memory-card-excerpt', window.storySync.getRole() ? story.event.text : '登录后查看回忆文字'));
    var meta = makeText('span', 'memory-card-meta', '');
    meta.appendChild(makeText('span', '', story.photos.length + ' 张照片'));
    meta.appendChild(makeText('span', '', '打开回忆 ↗'));
    copy.appendChild(meta);
    button.appendChild(copy);
    button.addEventListener('click', function () { openMemory(index, 0, button); });
    return button;
  }
  stories.forEach(function (story) {
    var month = monthOf(story);
    if (months.indexOf(month) === -1) months.push(month);
  });

  // 重置并重新生成月份选项（避免重复 append）
  monthSelect.replaceChildren();
  var defaultOpt = document.createElement('option');
  defaultOpt.value = 'all';
  defaultOpt.textContent = '全部月份';
  monthSelect.appendChild(defaultOpt);
  months.forEach(function (month) {
    var option = document.createElement('option');
    option.value = month;
    option.textContent = monthLabel(month);
    monthSelect.appendChild(option);
  });
  monthSelect.value = months.indexOf(memoryVisit.month) !== -1 ? memoryVisit.month : 'all';

  function renderTimeline() {
    timeline.replaceChildren();
    if (!window.storySync || !window.storySync.getRole()) return;
    months.forEach(function (month) {
      if (monthSelect.value !== 'all' && monthSelect.value !== month) return;
      var section = document.createElement('section');
      section.className = 'timeline-month';
      section.appendChild(makeText('h3', '', monthLabel(month)));
      var entries = makeText('div', 'timeline-entries', '');
      stories.forEach(function (story, index) {
        if (monthOf(story) === month) entries.appendChild(makeCard(story, index));
      });
      section.appendChild(entries);
      timeline.appendChild(section);
    });
  }
  function updateSummary() {
    var shown = stories.filter(function (story) { return memoryVisit.view === 'orbit' || monthSelect.value === 'all' || monthOf(story) === monthSelect.value; });
    var count = shown.reduce(function (sum, story) { return sum + story.photos.length; }, 0);
    summary.textContent = shown.length + ' 段回忆 · ' + count + ' 张照片';
  }
  function setView(view) {
    var role = window.storySync && window.storySync.getRole();
    memoryVisit.view = view;
    orbitPanel.hidden = !role || view !== 'orbit';
    timelinePanel.hidden = !role || view !== 'timeline';
    orbitButton.setAttribute('aria-pressed', String(view === 'orbit'));
    timelineButton.setAttribute('aria-pressed', String(view === 'timeline'));
    if (view === 'timeline') renderTimeline();
    updateSummary();
  }

  if (!viewsInitialized) {
    viewsInitialized = true;
    orbitButton.addEventListener('click', function () { setView('orbit'); });
    timelineButton.addEventListener('click', function () { setView('timeline'); });
    monthSelect.addEventListener('change', function () {
      memoryVisit.month = monthSelect.value;
      renderTimeline();
      updateSummary();
    });
    window.addEventListener('story-gallery-text-change', renderTimeline);
  }
  setView(memoryVisit.view === 'timeline' ? 'timeline' : 'orbit');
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

function renderOrbit(stories) {
  // 每次重绘前先拆掉上一轮的动画循环、观察器和事件监听：
  // 登录态变化 / token 刷新都会再次调用本函数，不清理会累积出多套 rAF 与重复节点。
  if (orbitTeardown) {
    orbitTeardown();
    orbitTeardown = null;
  }
  orbitResume = null;
  orbitStage.replaceChildren();
  orbitEl.classList.remove('is-ready');
  orbitEl.classList.remove('is-hovering-photo');

  var nodes = [];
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
      var thumbUrl = photo.thumb || photo.src;
      var fallbackUrl = photo.src && photo.src !== thumbUrl ? photo.src : '';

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
    return;
  }

  var canvas = document.createElement('canvas');
  canvas.className = 'orbit-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  orbitStage.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  orbitEl.classList.add('is-ready');

  var state = { yaw: memoryVisit.yaw, pitch: memoryVisit.pitch, vx: 0, vy: 0 };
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
  var activeNodeIndex = -1;
  var hoveredNode = null;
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

    // 只为 5 种回忆簇颜色各烘焙一次阴影与相框底板，每张照片复用底板，彻底避免逐张计算 shadowBlur
    sctx.save();
    sctx.shadowColor = 'rgba(62, 53, 83, 0.22)';
    sctx.shadowBlur = 12;
    sctx.shadowOffsetX = 0;
    sctx.shadowOffsetY = 5;
    roundedRectPath(sctx, x, y, cardW, cardH, cardRadius);
    sctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    sctx.fill();
    sctx.restore();

    // 1px 同色系外描边（区分不同回忆簇）
    roundedRectPath(sctx, x - 0.5, y - 0.5, cardW + 1, cardH + 1, cardRadius + 0.5);
    sctx.strokeStyle = hexToRgba(clusterColor, 0.45);
    sctx.lineWidth = 1;
    sctx.stroke();

    // 内层柔色底板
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

  function drawCardSprite(targetCanvas, clusterIndex, img) {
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

    // object-fit: cover 居中裁切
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

    // 轻柔左上角高光
    var sheen = sctx.createLinearGradient(ix, iy, ix + iw * 0.65, iy + ih * 0.65);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    sctx.fillStyle = sheen;
    sctx.fillRect(ix, iy, iw, ih);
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
      : Math.max(82, Math.min(132, viewW * 0.095));
    var sizeChanged = Math.abs(nextCardW - cardW) > 6 || !placeholders.length;
    cardW = nextCardW;
    cardH = cardW * 0.75;
    cardRadius = isMobile ? 14 : Math.max(14, Math.min(22, viewW * 0.017));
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

  // ---------- 异步图片预解码与分帧烘焙队列（加载期间也绝不掉帧） ----------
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
    // 已复用底板阴影，每张烘焙耗时极低；每帧最多处理 4 张确保平滑无长任务
    var budget = 4;
    while (budget-- > 0 && bakeQueue.length > 0) {
      var job = bakeQueue.shift();
      var off = job.node.sprite || document.createElement('canvas');
      drawCardSprite(off, job.node.clusterIndex, job.img);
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
      node.px = centerX + x1 * radius * perspective;
      node.py = centerY + y2 * radius * perspective;
      node.scale = 0.46 + depth * 0.72;
      node.opacity = 0.07 + depth * Math.sqrt(depth) * 0.93;
      visibleList.push(node);
    }

    visibleList.sort(function (a, b) { return a.z - b.z; });
    lastDrawn = visibleList;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, viewW, viewH);

    var halfSW = spriteLogicalW * 0.5;
    var halfSH = spriteLogicalH * 0.5;
    var halfCW = cardW * 0.5;
    var halfCH = cardH * 0.5;
    var nearestNode = nearest >= 0 ? nodes[nearest] : null;

    for (var j = 0; j < visibleList.length; j++) {
      var item = visibleList[j];
      var s = item.scale * dpr;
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
      orbitCount.textContent = story.photos.length + ' 张照片';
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

    var moving = drag.active;
    if (!drag.active && !reducedMotion) {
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

    if (!reducedMotion || drag.active || bakeQueue.length > 0) {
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

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (drag.active && e.pointerId !== drag.pointerId) return;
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
    try { orbitEl.setPointerCapture(e.pointerId); } catch (err) {}
    startAnimation();
  }

  function onPointerMove(e) {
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

    // 指数滑动平均速度，消除手指抬起瞬间的速度毛刺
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
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    var wasMoved = drag.moved;
    var elapsedSinceMove = performance.now() - drag.lastMoveTime;
    drag.active = false;
    drag.pointerId = null;
    orbitEl.classList.remove('is-dragging');
    try { orbitEl.releasePointerCapture(e.pointerId); } catch (err) {}

    // 如果手指停顿超过 80ms 才松开，清零惯性，避免误滑出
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

  function onKeyDown(e) {
    var handled = true;
    if (e.key === 'ArrowLeft') state.yaw -= 0.18;
    else if (e.key === 'ArrowRight') state.yaw += 0.18;
    else if (e.key === 'ArrowUp') state.pitch = Math.min(1.25, state.pitch + 0.14);
    else if (e.key === 'ArrowDown') state.pitch = Math.max(-1.25, state.pitch - 0.14);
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
  orbitEl.addEventListener('keydown', onKeyDown);

  orbitTeardown = function () {
    disposed = true;
    memoryVisit.yaw = state.yaw;
    memoryVisit.pitch = state.pitch;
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
    orbitEl.removeEventListener('keydown', onKeyDown);
    orbitEl.classList.remove('is-dragging');
    orbitEl.classList.remove('is-hovering-photo');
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

/* ---------- 照片与文字详情 ---------- */
var openMemory = function () {};
var modalInitialized = false;
var modalStories = [];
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
  var image = document.getElementById('detail-image');
  var thumbs = document.getElementById('detail-thumbs');
  var prevBtn = document.getElementById('detail-prev');
  var nextBtn = document.getElementById('detail-next');
  var originalBtn = document.getElementById('detail-original');
  var photoCount = document.getElementById('detail-photo-count');
  var date = document.getElementById('detail-date');
  var title = document.getElementById('detail-title');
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
  var perspectiveLogin = document.getElementById('perspective-login');
  var perspectiveLoginButton = document.getElementById('perspective-login-button');
  var editMemoryButton = document.getElementById('detail-edit-memory');
  var perspectiveRows = {};
  var perspectiveLoadId = 0;
  var background = document.querySelectorAll('body > header, body > main, body > .egg-footer');

  function defaultPerspective(author) {
    var story = stories[currentStory];
    return author === (story.event.author || '大大布') ? story.event.text : '';
  }
  function perspectiveBody(author) {
    return Object.prototype.hasOwnProperty.call(perspectiveRows, author) ? perspectiveRows[author] : defaultPerspective(author);
  }
  function renderPerspectives() {
    var role = window.storySync && window.storySync.getRole();
    ['大大布', '小小二'].forEach(function (author) {
      var body = role ? perspectiveBody(author) : '';
      perspectiveDisplays[author].textContent = role ? body || '还没有写下这一段回忆。' : '';
      perspectiveDisplays[author].hidden = !role || (role === author && !body);
      perspectiveForms[author].hidden = role !== author || Boolean(body);
      if (perspectiveForms[author].hidden) perspectiveTexts[author].value = '';
      document.getElementById(author === '大大布' ? 'big-perspective-label' : 'little-perspective-label').hidden = !role || (role === author && !body);
      document.getElementById(author === '大大布' ? 'big-perspective-block' : 'little-perspective-block').hidden = !role;
    });
    if (role) editMemoryButton.textContent = perspectiveBody(role) ? '修改回忆 / 添加照片' : '保存回忆 / 添加照片';
    perspectiveLogin.hidden = Boolean(role);
  }
  async function loadPerspectives() {
    var folder = stories[currentStory].event.folder;
    var requestId = ++perspectiveLoadId;
    perspectiveRows = {};
    renderPerspectives();
    if (!window.storySync || !window.storySync.getRole()) return;
    try {
      var rows = await window.storySync.load(folder);
      if (requestId !== perspectiveLoadId || folder !== stories[currentStory].event.folder) return;
      rows.forEach(function (row) { perspectiveRows[row.author] = row.body; });
      var legacyDraft = '';
      if (!Object.prototype.hasOwnProperty.call(perspectiveRows, '小小二')) {
        try {
          var legacyLittle = localStorage.getItem('story-perspective:' + folder);
          if (legacyLittle && window.storySync.getRole() === '小小二') {
            legacyDraft = legacyLittle;
          }
        } catch (e) {}
      }
      renderPerspectives();
      if (legacyDraft && !perspectiveForms['小小二'].hidden) {
        perspectiveTexts['小小二'].value = legacyDraft;
        perspectiveStatuses['小小二'].textContent = '已带入旧记录，点“保存回忆 / 添加照片”即可迁移。';
      }
    } catch (err) {
      var role = window.storySync.getRole();
      if (role) perspectiveStatuses[role].textContent = '同步暂不可用，请确认数据库脚本已运行。';
    }
  }
  ['大大布', '小小二'].forEach(function (author) {
    perspectiveForms[author].addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!window.storySync || window.storySync.getRole() !== author) return;
      var folder = stories[currentStory].event.folder;
      var body = perspectiveTexts[author].value.trim();
      if (!body) { perspectiveStatuses[author].textContent = '请先写下回忆。'; return; }
      perspectiveStatuses[author].textContent = '正在同步…';
      try {
        await window.storySync.save(folder, body);
        perspectiveRows[author] = body;
        perspectiveStatuses[author].textContent = '';
        renderPerspectives();
      } catch (err) {
        perspectiveStatuses[author].textContent = '同步失败，请稍后重试。';
      }
    });
    perspectiveTexts[author].addEventListener('input', function () {
      perspectiveStatuses[author].textContent = '尚未同步';
    });
  });
  editMemoryButton.addEventListener('click', function () {
    var role = window.storySync.getRole();
    if (!role) return;
    if (!perspectiveBody(role) && perspectiveTexts[role].value.trim()) perspectiveForms[role].requestSubmit();
    else if (window.storyGalleryEditor) window.storyGalleryEditor.editStory();
  });
  perspectiveLoginButton.addEventListener('click', function () { window.storySync.openAuth(); });
  window.storySync.onAuthChange(function () { renderPerspectives(); loadPerspectives(); });
  window.addEventListener('story-gallery-text-change', renderPerspectives);
  window.storySync.onPerspectiveChange(function (payload) {
    if (payload.new && payload.new.folder === stories[currentStory].event.folder) loadPerspectives();
  });

  function preloadPhoto(photo) {
    if (!photo) return;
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

  function preloadPreview(photo) {
    preloadPhoto(photo);
  }

  function loadPhoto(photo, instantThumb, fullSrc) {
    var requestId = ++photoRequestId;
    var story = stories[currentStory];

    image.alt = story.event.title + '，第' + (currentPhoto + 1) + '张照片';
    if (photo.w && photo.h) { image.width = photo.w; image.height = photo.h; }
    else { image.removeAttribute('width'); image.removeAttribute('height'); }

    originalBtn.hidden = false;

    // 如果没有独立大图，直接以缩略图呈现
    if (!fullSrc || fullSrc === instantThumb) {
      image.src = instantThumb;
      image.classList.remove('is-loading');
      originalBtn.textContent = '已显示原图';
      originalBtn.disabled = true;
      return;
    }

    // 若大图已在浏览器内存/预载缓存中，直接展示高清
    if (previewRequests[fullSrc] && previewRequests[fullSrc].complete && previewRequests[fullSrc].naturalWidth) {
      image.src = fullSrc;
      image.classList.remove('is-loading');
      originalBtn.textContent = '已显示大图';
      originalBtn.disabled = true;
      return;
    }

    // 渐进式呈现：先以极速缩略图作为即时底图（0ms 白屏等待），后台静默替换为全屏超清原图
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
      image.src = fullSrc;
      image.classList.remove('is-loading');
      originalBtn.textContent = '已显示大图';
      originalBtn.disabled = true;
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
  }

  function buildThumbs(story) {
    thumbs.innerHTML = '';
    story.photos.forEach(function (photo, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'detail-thumb';
      button.setAttribute('aria-label', '查看第' + (index + 1) + '张照片');
      button.style.backgroundImage = 'url("' + (photo.thumb || photo.src).replace(/"/g, '%22') + '")';
      button.style.backgroundSize = 'cover';
      button.style.backgroundPosition = 'center';
      button.addEventListener('click', function () { showPhoto(index); });
      thumbs.appendChild(button);
    });
  }

  openMemory = function (storyIndex, photoIndex, source) {
    if (!window.storySync || !window.storySync.getRole()) {
      if (window.storySync && window.storySync.openAuth) window.storySync.openAuth();
      return;
    }
    currentStory = storyIndex;
    if (source) returnFocus = source;
    var story = stories[storyIndex];
    activeFolder = story ? story.event.folder : null;
    if (window.storyGalleryEditor) window.storyGalleryEditor.openStory(story);
    date.textContent = story.event.date;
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
    var photo = stories[currentStory].photos[currentPhoto];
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
    } else if (photo.src) {
      window.open(photo.src, '_blank');
    }
  });

  modal.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeModal(); return; }
    var editing = e.target.tagName === 'TEXTAREA';
    if (!editing && e.key === 'ArrowLeft') { e.preventDefault(); showPhoto(currentPhoto - 1); return; }
    if (!editing && e.key === 'ArrowRight') { e.preventDefault(); showPhoto(currentPhoto + 1); return; }
    if (e.key !== 'Tab') return;
    var focusable = Array.prototype.filter.call(modal.querySelectorAll('button:not([disabled]), textarea'), function (el) { return el.getClientRects().length; });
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
  if (document.documentElement.classList.contains('orbit-reduced-fx')) return;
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
