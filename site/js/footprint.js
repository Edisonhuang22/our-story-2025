'use strict';

/* ---------- 我们的足迹地图（第三浏览视图 + 编辑器双通道城市选点器） ---------- */
(function initStoryFootprint() {
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // 归一化坐标 [x, y] 严格校准自 site/img/gate/china-map.svg (1000×850, inset 2% / 96%) 与 gate.js 会合坐标
  var PRESET_CITIES = [
    // 江西全境及代表性目的地
    { label: '江西 · 南昌', shortName: '南昌', aliases: ['南昌', '江西南昌'], x: 0.758, y: 0.692 },
    { label: '江西 · 新余', shortName: '新余', aliases: ['新余', '江西新余'], x: 0.736, y: 0.718 },
    { label: '江西 · 景德镇', shortName: '景德镇', aliases: ['景德镇', '江西景德镇'], x: 0.782, y: 0.676 },
    { label: '江西 · 九江', shortName: '九江', aliases: ['九江', '江西九江', '庐山'], x: 0.756, y: 0.668 },
    { label: '江西 · 上饶', shortName: '上饶', aliases: ['上饶', '江西上饶', '婺源', '三清山'], x: 0.792, y: 0.696 },
    { label: '江西 · 鹰潭', shortName: '鹰潭', aliases: ['鹰潭', '江西鹰潭', '龙虎山'], x: 0.778, y: 0.704 },
    { label: '江西 · 抚州', shortName: '抚州', aliases: ['抚州', '江西抚州'], x: 0.770, y: 0.719 },
    { label: '江西 · 宜春', shortName: '宜春', aliases: ['宜春', '江西宜春', '明月山'], x: 0.728, y: 0.708 },
    { label: '江西 · 萍乡', shortName: '萍乡', aliases: ['萍乡', '江西萍乡', '武功山'], x: 0.716, y: 0.722 },
    { label: '江西 · 吉安', shortName: '吉安', aliases: ['吉安', '江西吉安', '井冈山'], x: 0.742, y: 0.742 },
    { label: '江西 · 赣州', shortName: '赣州', aliases: ['赣州', '江西赣州'], x: 0.748, y: 0.778 },

    // 云南与福建（双人出发省份与周边）
    { label: '云南 · 昆明', shortName: '昆明', aliases: ['昆明', '云南昆明'], x: 0.493, y: 0.791 },
    { label: '云南 · 大理', shortName: '大理', aliases: ['大理', '云南大理', '洱海'], x: 0.452, y: 0.778 },
    { label: '云南 · 丽江', shortName: '丽江', aliases: ['丽江', '云南丽江'], x: 0.458, y: 0.752 },
    { label: '云南 · 香格里拉', shortName: '香格里拉', aliases: ['香格里拉', '迪庆'], x: 0.448, y: 0.732 },
    { label: '云南 · 西双版纳', shortName: '西双版纳', aliases: ['西双版纳', '景洪', '版纳'], x: 0.465, y: 0.858 },
    { label: '云南 · 曲靖', shortName: '曲靖', aliases: ['曲靖'], x: 0.512, y: 0.788 },
    { label: '云南 · 玉溪', shortName: '玉溪', aliases: ['玉溪', '抚仙湖'], x: 0.488, y: 0.810 },
    { label: '福建 · 福州', shortName: '福州', aliases: ['福州', '福建福州', '平潭'], x: 0.835, y: 0.770 },
    { label: '福建 · 厦门', shortName: '厦门', aliases: ['厦门', '福建厦门', '鼓浪屿'], x: 0.816, y: 0.808 },
    { label: '福建 · 泉州', shortName: '泉州', aliases: ['泉州', '福建泉州'], x: 0.826, y: 0.796 },
    { label: '福建 · 漳州', shortName: '漳州', aliases: ['漳州', '福建漳州', '东山岛'], x: 0.808, y: 0.812 },
    { label: '福建 · 莆田', shortName: '莆田', aliases: ['莆田', '福建莆田'], x: 0.833, y: 0.784 },
    { label: '福建 · 武夷山', shortName: '武夷山', aliases: ['武夷山', '南平'], x: 0.802, y: 0.732 },
    { label: '福建 · 宁德', shortName: '宁德', aliases: ['宁德', '霞浦'], x: 0.840, y: 0.752 },
    { label: '福建 · 龙岩', shortName: '龙岩', aliases: ['龙岩'], x: 0.796, y: 0.795 },

    // 直辖市、各省会与热门旅行城市
    { label: '北京', shortName: '北京', aliases: ['北京'], x: 0.732, y: 0.392 },
    { label: '天津', shortName: '天津', aliases: ['天津'], x: 0.746, y: 0.408 },
    { label: '上海', shortName: '上海', aliases: ['上海'], x: 0.842, y: 0.598 },
    { label: '重庆', shortName: '重庆', aliases: ['重庆'], x: 0.592, y: 0.688 },
    { label: '广东 · 广州', shortName: '广州', aliases: ['广州', '广东广州'], x: 0.724, y: 0.832 },
    { label: '广东 · 深圳', shortName: '深圳', aliases: ['深圳', '广东深圳'], x: 0.736, y: 0.842 },
    { label: '广东 · 珠海', shortName: '珠海', aliases: ['珠海', '广东珠海'], x: 0.722, y: 0.848 },
    { label: '广东 · 汕头', shortName: '汕头', aliases: ['汕头', '潮州', '潮汕', '南澳岛'], x: 0.785, y: 0.830 },
    { label: '香港', shortName: '香港', aliases: ['香港'], x: 0.738, y: 0.846 },
    { label: '澳门', shortName: '澳门', aliases: ['澳门'], x: 0.725, y: 0.852 },
    { label: '浙江 · 杭州', shortName: '杭州', aliases: ['杭州', '浙江杭州', '西湖'], x: 0.822, y: 0.622 },
    { label: '浙江 · 宁波', shortName: '宁波', aliases: ['宁波'], x: 0.846, y: 0.632 },
    { label: '浙江 · 温州', shortName: '温州', aliases: ['温州'], x: 0.836, y: 0.678 },
    { label: '浙江 · 舟山', shortName: '舟山', aliases: ['舟山', '东极岛'], x: 0.856, y: 0.625 },
    { label: '江苏 · 南京', shortName: '南京', aliases: ['南京', '江苏南京'], x: 0.802, y: 0.582 },
    { label: '江苏 · 苏州', shortName: '苏州', aliases: ['苏州', '江苏苏州'], x: 0.832, y: 0.598 },
    { label: '江苏 · 无锡', shortName: '无锡', aliases: ['无锡'], x: 0.825, y: 0.592 },
    { label: '江苏 · 扬州', shortName: '扬州', aliases: ['扬州'], x: 0.808, y: 0.572 },
    { label: '安徽 · 合肥', shortName: '合肥', aliases: ['合肥'], x: 0.774, y: 0.588 },
    { label: '安徽 · 黄山', shortName: '黄山', aliases: ['黄山', '宏村'], x: 0.792, y: 0.652 },
    { label: '湖北 · 武汉', shortName: '武汉', aliases: ['武汉', '湖北武汉'], x: 0.728, y: 0.622 },
    { label: '湖南 · 长沙', shortName: '长沙', aliases: ['长沙', '湖南长沙'], x: 0.702, y: 0.702 },
    { label: '湖南 · 张家界', shortName: '张家界', aliases: ['张家界', '凤凰古城'], x: 0.658, y: 0.676 },
    { label: '四川 · 成都', shortName: '成都', aliases: ['成都', '四川成都'], x: 0.528, y: 0.662 },
    { label: '四川 · 九寨沟', shortName: '九寨沟', aliases: ['九寨沟', '阿坝'], x: 0.525, y: 0.608 },
    { label: '贵州 · 贵阳', shortName: '贵阳', aliases: ['贵阳', '贵州贵阳'], x: 0.585, y: 0.758 },
    { label: '广西 · 桂林', shortName: '桂林', aliases: ['桂林', '阳朔'], x: 0.668, y: 0.785 },
    { label: '广西 · 南宁', shortName: '南宁', aliases: ['南宁'], x: 0.630, y: 0.840 },
    { label: '广西 · 北海', shortName: '北海', aliases: ['北海', '涠洲岛'], x: 0.638, y: 0.872 },
    { label: '海南 · 海口', shortName: '海口', aliases: ['海口'], x: 0.664, y: 0.916 },
    { label: '海南 · 三亚', shortName: '三亚', aliases: ['三亚', '万宁'], x: 0.654, y: 0.942 },
    { label: '陕西 · 西安', shortName: '西安', aliases: ['西安', '陕西西安'], x: 0.624, y: 0.548 },
    { label: '河南 · 郑州', shortName: '郑州', aliases: ['郑州'], x: 0.706, y: 0.522 },
    { label: '河南 · 洛阳', shortName: '洛阳', aliases: ['洛阳', '开封'], x: 0.686, y: 0.524 },
    { label: '山东 · 济南', shortName: '济南', aliases: ['济南'], x: 0.754, y: 0.472 },
    { label: '山东 · 青岛', shortName: '青岛', aliases: ['青岛'], x: 0.798, y: 0.482 },
    { label: '山东 · 威海', shortName: '威海', aliases: ['威海', '烟台'], x: 0.822, y: 0.456 },
    { label: '河北 · 石家庄', shortName: '石家庄', aliases: ['石家庄'], x: 0.712, y: 0.440 },
    { label: '河北 · 秦皇岛', shortName: '秦皇岛', aliases: ['秦皇岛', '阿那亚', '北戴河'], x: 0.772, y: 0.384 },
    { label: '山西 · 太原', shortName: '太原', aliases: ['太原', '大同'], x: 0.684, y: 0.455 },
    { label: '辽宁 · 沈阳', shortName: '沈阳', aliases: ['沈阳'], x: 0.822, y: 0.335 },
    { label: '辽宁 · 大连', shortName: '大连', aliases: ['大连'], x: 0.808, y: 0.402 },
    { label: '吉林 · 长春', shortName: '长春', aliases: ['长春', '长白山', '延吉'], x: 0.855, y: 0.278 },
    { label: '黑龙江 · 哈尔滨', shortName: '哈尔滨', aliases: ['哈尔滨'], x: 0.855, y: 0.215 },
    { label: '内蒙古 · 呼和浩特', shortName: '呼和浩特', aliases: ['呼和浩特', '呼伦贝尔'], x: 0.666, y: 0.388 },
    { label: '甘肃 · 兰州', shortName: '兰州', aliases: ['兰州'], x: 0.545, y: 0.512 },
    { label: '甘肃 · 敦煌', shortName: '敦煌', aliases: ['敦煌', '张掖'], x: 0.405, y: 0.405 },
    { label: '青海 · 西宁', shortName: '西宁', aliases: ['西宁', '青海湖'], x: 0.512, y: 0.498 },
    { label: '宁夏 · 银川', shortName: '银川', aliases: ['银川'], x: 0.585, y: 0.448 },
    { label: '新疆 · 乌鲁木齐', shortName: '乌鲁木齐', aliases: ['乌鲁木齐', '阿勒泰', '喀纳斯'], x: 0.285, y: 0.295 },
    { label: '新疆 · 伊犁', shortName: '伊犁', aliases: ['伊犁', '赛里木湖'], x: 0.215, y: 0.292 },
    { label: '西藏 · 拉萨', shortName: '拉萨', aliases: ['拉萨', '林芝'], x: 0.312, y: 0.655 },
    { label: '台湾 · 台北', shortName: '台北', aliases: ['台北'], x: 0.868, y: 0.782 }
  ];

  function normalizeToken(raw) {
    return String(raw || '')
      .trim()
      .replace(/[·・\-—/,\s]+/g, '')
      .replace(/(特别行政区|维吾尔自治区|回族自治区|壮族自治区|自治区|省|市|地区|自治州|县|区)$/g, '');
  }

  function extractShortCityName(placeName) {
    var raw = String(placeName || '').trim();
    if (!raw) return '足迹点';
    var parts = raw.split(/[·・/\s-]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : raw;
  }

  function matchCity(inputText) {
    var raw = String(inputText || '').trim();
    if (!raw) return null;
    var fullClean = normalizeToken(raw);
    var tailClean = normalizeToken(extractShortCityName(raw));
    if (!fullClean && !tailClean) return null;

    for (var i = 0; i < PRESET_CITIES.length; i++) {
      var city = PRESET_CITIES[i];
      if (normalizeToken(city.label) === fullClean || normalizeToken(city.shortName) === tailClean || normalizeToken(city.shortName) === fullClean) {
        return { label: city.label, shortName: city.shortName, x: city.x, y: city.y };
      }
      for (var a = 0; a < city.aliases.length; a++) {
        var al = normalizeToken(city.aliases[a]);
        if (al === fullClean || al === tailClean) {
          return { label: city.label, shortName: city.shortName, x: city.x, y: city.y };
        }
      }
    }
    return null;
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== '') el.textContent = text;
    return el;
  }

  function buildUnifiedMemoryCard(story, storyIndex, onOpenMemory) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'memory-card';
    button.dataset.storyIndex = String(storyIndex);
    button.setAttribute('aria-label', story.event.date + '，' + story.event.title + '，查看回忆');

    var photo = story.photos[0];
    var mediaWrap = makeEl('span', 'memory-card-media');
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
      mediaWrap.appendChild(makeEl('span', 'memory-card-video-badge', '▶ 动态'));
    }
    button.appendChild(mediaWrap);

    var copy = makeEl('span', 'memory-card-copy');
    var dateText = story.event.placeName ? (story.event.date + ' · 📍 ' + extractShortCityName(story.event.placeName)) : story.event.date;
    copy.appendChild(makeEl('span', 'memory-card-date', dateText));
    copy.appendChild(makeEl('strong', '', story.event.title));

    var role = window.storySync && window.storySync.getRole();
    var excerpt = typeof window.buildStoryCardExcerpt === 'function'
      ? window.buildStoryCardExcerpt(story, role)
      : (story.event.text || '');
    copy.appendChild(makeEl('span', 'memory-card-excerpt', excerpt));

    var meta = makeEl('span', 'memory-card-meta');
    var videoCount = story.photos.filter(function (p) { return p.mediaType === 'video'; }).length;
    var photoOnlyCount = story.photos.length - videoCount;
    var countLabel = videoCount
      ? (photoOnlyCount ? photoOnlyCount + ' 张照片 · ' + videoCount + ' 段视频' : videoCount + ' 段短视频')
      : (story.photos.length + ' 张照片');
    meta.appendChild(makeEl('span', '', countLabel));
    meta.appendChild(makeEl('span', '', '打开回忆 ↗'));
    copy.appendChild(meta);
    button.appendChild(copy);
    button.addEventListener('click', function () {
      if (typeof onOpenMemory === 'function') onOpenMemory(storyIndex, button);
    });
    return button;
  }

  /* ---------- 主视图：我们的足迹地图渲染与缩放拖拽 ---------- */
  var mapState = {
    selectedKey: '',
    zoom: 1,
    panX: 0,
    panY: 0,
    bound: false
  };

  function applyMapTransform() {
    var canvasStage = document.getElementById('footprint-stage');
    var zoomReset = document.getElementById('footprint-zoom-reset');
    if (!canvasStage) return;
    if (mapState.zoom <= 1.01) {
      mapState.zoom = 1;
      mapState.panX = 0;
      mapState.panY = 0;
    }
    var maxPan = (mapState.zoom - 1) * 220;
    mapState.panX = Math.max(-maxPan, Math.min(maxPan, mapState.panX));
    mapState.panY = Math.max(-maxPan, Math.min(maxPan, mapState.panY));
    canvasStage.style.transform = 'translate3d(' + mapState.panX.toFixed(1) + 'px,' + mapState.panY.toFixed(1) + 'px,0) scale(' + mapState.zoom.toFixed(3) + ')';
    if (zoomReset) zoomReset.textContent = Math.round(mapState.zoom * 100) + '%';
  }

  function bindViewportInteractionsOnce() {
    if (mapState.bound) return;
    var viewport = document.getElementById('footprint-viewport');
    var zIn = document.getElementById('footprint-zoom-in');
    var zOut = document.getElementById('footprint-zoom-out');
    var zReset = document.getElementById('footprint-zoom-reset');
    if (!viewport) return;
    mapState.bound = true;

    function setZoom(next) {
      mapState.zoom = Math.max(1, Math.min(2.4, next));
      applyMapTransform();
    }

    if (zIn) zIn.addEventListener('click', function () { setZoom(mapState.zoom + 0.25); });
    if (zOut) zOut.addEventListener('click', function () { setZoom(mapState.zoom - 0.25); });
    if (zReset) zReset.addEventListener('click', function () { mapState.zoom = 1; mapState.panX = 0; mapState.panY = 0; applyMapTransform(); });

    var drag = null;
    viewport.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.footprint-pin, .footprint-zoom-controls') || mapState.zoom <= 1.01) return;
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: mapState.panX, oy: mapState.panY };
      try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
    });
    viewport.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      mapState.panX = drag.ox + (e.clientX - drag.sx);
      mapState.panY = drag.oy + (e.clientY - drag.sy);
      applyMapTransform();
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      try { viewport.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(mapState.zoom + (e.deltaY < 0 ? 0.18 : -0.18));
    }, { passive: false });
  }

  function renderFootprintView(stories, options) {
    var opts = options || {};
    var panel = document.getElementById('footprint-panel');
    var routesSvg = document.getElementById('footprint-routes-svg');
    var pinsBox = document.getElementById('footprint-pins');
    var summaryEl = document.getElementById('footprint-summary');
    var unlocatedBtn = document.getElementById('footprint-unlocated-btn');
    var drawerTitle = document.getElementById('footprint-drawer-title');
    var drawerSub = document.getElementById('footprint-drawer-sub');
    var cityList = document.getElementById('footprint-city-list');
    if (!panel || !routesSvg || !pinsBox || !cityList) return;

    bindViewportInteractionsOnce();
    routesSvg.replaceChildren();
    pinsBox.replaceChildren();
    cityList.replaceChildren();

    var clusters = [];
    var clusterByKey = Object.create(null);
    var chronologicalStops = [];
    var unlocated = [];

    (stories || []).forEach(function (story, storyIndex) {
      var ev = story.event || {};
      var mx = typeof ev.mapX === 'number' ? ev.mapX : null;
      var my = typeof ev.mapY === 'number' ? ev.mapY : null;
      var place = String(ev.placeName || '').trim();

      if ((mx === null || my === null) && place) {
        var matched = matchCity(place);
        if (matched) {
          mx = matched.x;
          my = matched.y;
          if (!place) place = matched.label;
        }
      }

      if (mx === null || my === null) {
        unlocated.push({ story: story, storyIndex: storyIndex });
        return;
      }

      var shortName = extractShortCityName(place);
      var normKey = place ? normalizeToken(shortName) : '';
      var targetCluster = normKey ? clusterByKey[normKey] : null;

      if (!targetCluster) {
        for (var ci = 0; ci < clusters.length; ci++) {
          if (Math.hypot(clusters[ci].x - mx, clusters[ci].y - my) < 0.015) {
            targetCluster = clusters[ci];
            break;
          }
        }
      }

      if (!targetCluster) {
        var cKey = normKey || ('pt_' + clusters.length);
        targetCluster = {
          key: cKey,
          label: place || '足迹点',
          shortName: shortName,
          x: mx,
          y: my,
          items: []
        };
        clusters.push(targetCluster);
        if (normKey) clusterByKey[normKey] = targetCluster;
      }
      targetCluster.items.push({ story: story, storyIndex: storyIndex });
      chronologicalStops.push(targetCluster);
    });

    var locatedTotal = chronologicalStops.length;
    if (summaryEl) {
      summaryEl.textContent = clusters.length
        ? ('已点亮 ' + clusters.length + ' 座城市 · 串起 ' + locatedTotal + ' 段奔赴足迹')
        : '还没有标记过足迹城市，打开任意一段回忆点击“编辑回忆”即可点亮第一座城市';
    }

    if (unlocatedBtn) {
      unlocatedBtn.hidden = !unlocated.length;
      if (unlocated.length) {
        unlocatedBtn.textContent = '还有 ' + unlocated.length + ' 段回忆未标地点';
      }
    }

    // 默认选中：保持上次选中的有效城市，否则选中最新点亮的城市（无定位回忆时显示未标地点列表）
    var validSelection = mapState.selectedKey === '__unlocated__'
      ? Boolean(unlocated.length)
      : clusters.some(function (c) { return c.key === mapState.selectedKey; });

    if (!validSelection) {
      if (chronologicalStops.length) {
        mapState.selectedKey = chronologicalStops[chronologicalStops.length - 1].key;
      } else if (unlocated.length) {
        mapState.selectedKey = '__unlocated__';
      } else {
        mapState.selectedKey = '';
      }
    }

    // 绘制跨城市时间奔赴弧线（SVG viewBox 1000×850）
    var arcElements = [];
    var seenArcPairs = Object.create(null);
    for (var s = 0; s < chronologicalStops.length - 1; s++) {
      var fromC = chronologicalStops[s];
      var toC = chronologicalStops[s + 1];
      if (fromC.key === toC.key) continue;
      var pairKey = fromC.key < toC.key ? (fromC.key + '::' + toC.key) : (toC.key + '::' + fromC.key);
      if (seenArcPairs[pairKey]) continue;
      seenArcPairs[pairKey] = true;

      var x1 = fromC.x * 1000;
      var y1 = fromC.y * 850;
      var x2 = toC.x * 1000;
      var y2 = toC.y * 850;
      var dx = x2 - x1;
      var dy = y2 - y1;
      var dist = Math.hypot(dx, dy) || 1;
      var bulge = Math.min(78, Math.max(18, dist * 0.22));
      var nx = -dy / dist;
      var ny = dx / dist;
      // 控制弧线统一朝上方拱起，视觉更轻盈
      if (ny > 0) { nx = -nx; ny = -ny; }
      var cx = (x1 + x2) * 0.5 + nx * bulge;
      var cy = (y1 + y2) * 0.5 + ny * bulge;

      var pathEl = document.createElementNS(SVG_NS, 'path');
      pathEl.setAttribute('class', 'footprint-arc');
      pathEl.setAttribute('d', 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1));
      routesSvg.appendChild(pathEl);
      arcElements.push({ el: pathEl, a: fromC.key, b: toC.key });
    }

    var pinButtons = [];
    clusters.forEach(function (cluster) {
      var tier = cluster.items.length >= 5 ? 'tier-3' : (cluster.items.length >= 2 ? 'tier-2' : 'tier-1');
      var pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'footprint-pin ' + tier;
      pin.style.left = (cluster.x * 100).toFixed(3) + '%';
      pin.style.top = (cluster.y * 100).toFixed(3) + '%';
      pin.setAttribute('aria-label', cluster.label + '，共 ' + cluster.items.length + ' 段回忆');

      var dot = makeEl('span', 'footprint-pin-dot');
      var tag = makeEl('span', 'footprint-pin-tag');
      tag.appendChild(makeEl('span', '', cluster.shortName));
      tag.appendChild(makeEl('em', '', String(cluster.items.length)));
      pin.append(dot, tag);

      pin.addEventListener('click', function () {
        mapState.selectedKey = cluster.key;
        syncDrawerAndHighlights();
      });
      pinsBox.appendChild(pin);
      pinButtons.push({ key: cluster.key, el: pin, cluster: cluster });
    });

    if (unlocatedBtn) {
      unlocatedBtn.onclick = function () {
        mapState.selectedKey = '__unlocated__';
        syncDrawerAndHighlights();
      };
    }

    function syncDrawerAndHighlights() {
      pinButtons.forEach(function (item) {
        var active = item.key === mapState.selectedKey;
        item.el.classList.toggle('is-active', active);
        item.el.setAttribute('aria-pressed', String(active));
      });
      arcElements.forEach(function (arc) {
        var hit = arc.a === mapState.selectedKey || arc.b === mapState.selectedKey;
        arc.el.setAttribute('class', hit ? 'footprint-arc is-active' : 'footprint-arc');
      });
      if (unlocatedBtn) {
        unlocatedBtn.classList.toggle('is-active', mapState.selectedKey === '__unlocated__');
      }

      cityList.replaceChildren();

      if (mapState.selectedKey === '__unlocated__') {
        if (drawerTitle) drawerTitle.textContent = '待标记地点的回忆';
        if (drawerSub) drawerSub.textContent = '点开任意一段回忆 → 点底部“编辑回忆”即可补上城市坐标';
        unlocated.forEach(function (item) {
          cityList.appendChild(buildUnifiedMemoryCard(item.story, item.storyIndex, opts.onOpenMemory));
        });
        return;
      }

      var activeCluster = clusters.find(function (c) { return c.key === mapState.selectedKey; });
      if (!activeCluster) {
        if (drawerTitle) drawerTitle.textContent = '我们的足迹故事';
        if (drawerSub) drawerSub.textContent = '点亮地图上的城市后，这里会展开你们在当地留下的全部回忆。';
        cityList.appendChild(makeEl('p', 'timeline-empty', '暂时还没有带坐标的足迹回忆，去编辑一段回忆试试吧。'));
        return;
      }

      if (drawerTitle) drawerTitle.textContent = '📍 ' + activeCluster.label;
      if (drawerSub) drawerSub.textContent = '在这里留下了 ' + activeCluster.items.length + ' 段共同回忆';
      activeCluster.items.slice().reverse().forEach(function (item) {
        cityList.appendChild(buildUnifiedMemoryCard(item.story, item.storyIndex, opts.onOpenMemory));
      });
    }

    syncDrawerAndHighlights();
    applyMapTransform();
  }

  /* ---------- 编辑器：内置城市秒配 + 折叠迷你地图手点拾取器 ---------- */
  var pickerInstance = null;

  function createEditorLocationPicker() {
    if (pickerInstance) return pickerInstance;

    var placeInput = document.getElementById('gallery-editor-place');
    var datalist = document.getElementById('gallery-place-datalist');
    var statusEl = document.getElementById('gallery-place-status');
    var toggleBtn = document.getElementById('gallery-map-picker-toggle');
    var clearBtn = document.getElementById('gallery-place-clear');
    var miniBox = document.getElementById('gallery-mini-map-box');
    var miniStage = document.getElementById('gallery-mini-map-stage');
    var miniPin = document.getElementById('gallery-mini-map-pin');

    if (!placeInput) {
      return {
        setValue: function () {},
        getValue: function () { return { placeName: '', mapX: null, mapY: null }; }
      };
    }

    if (datalist && !datalist.childElementCount) {
      PRESET_CITIES.forEach(function (city) {
        var opt = document.createElement('option');
        opt.value = city.label;
        datalist.appendChild(opt);
      });
    }

    var state = {
      mapX: null,
      mapY: null,
      manualPinned: false
    };

    function refreshPickerUi(note) {
      var text = placeInput.value.trim();
      var hasCoords = typeof state.mapX === 'number' && typeof state.mapY === 'number';
      if (miniPin) {
        miniPin.hidden = !hasCoords;
        if (hasCoords) {
          miniPin.style.left = (state.mapX * 100).toFixed(2) + '%';
          miniPin.style.top = (state.mapY * 100).toFixed(2) + '%';
        }
      }
      if (clearBtn) {
        clearBtn.hidden = !text && !hasCoords;
      }
      if (statusEl) {
        if (note) {
          statusEl.textContent = note;
        } else if (hasCoords) {
          statusEl.textContent = state.manualPinned
            ? '✓ 已在地图手动落点'
            : ('✓ 已定位到地图（' + (text || '足迹点') + '）');
        } else if (text) {
          statusEl.textContent = '未命中预设城市，点右侧“地图选点”在地图上点一下即可定位';
        } else {
          statusEl.textContent = '选填：输入城市名自动定位，或展开小地图手点落位';
        }
      }
    }

    placeInput.addEventListener('input', function () {
      var val = placeInput.value.trim();
      if (!val) {
        state.mapX = null;
        state.mapY = null;
        state.manualPinned = false;
        refreshPickerUi();
        return;
      }
      var matched = matchCity(val);
      if (matched) {
        state.mapX = matched.x;
        state.mapY = matched.y;
        state.manualPinned = false;
        refreshPickerUi('✓ 已定位到地图（' + matched.label + '）');
      } else if (!state.manualPinned) {
        state.mapX = null;
        state.mapY = null;
        refreshPickerUi();
      } else {
        refreshPickerUi();
      }
    });

    if (toggleBtn && miniBox) {
      toggleBtn.addEventListener('click', function () {
        var nextOpen = miniBox.hidden;
        miniBox.hidden = !nextOpen;
        toggleBtn.setAttribute('aria-expanded', String(nextOpen));
        toggleBtn.textContent = nextOpen ? '收起地图 ▴' : '🗺️ 地图选点';
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        placeInput.value = '';
        state.mapX = null;
        state.mapY = null;
        state.manualPinned = false;
        refreshPickerUi();
      });
    }

    if (miniStage) {
      miniStage.addEventListener('click', function (e) {
        var rect = miniStage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
        var ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height));
        state.mapX = Number(nx.toFixed(4));
        state.mapY = Number(ny.toFixed(4));
        state.manualPinned = true;
        if (!placeInput.value.trim()) {
          placeInput.value = '专属足迹点';
        }
        refreshPickerUi('✓ 已在地图手动落点');
      });
    }

    pickerInstance = {
      setValue: function (placeName, mapX, mapY) {
        placeInput.value = placeName || '';
        var hasSaved = typeof mapX === 'number' && typeof mapY === 'number';
        if (hasSaved) {
          state.mapX = mapX;
          state.mapY = mapY;
          var preset = matchCity(placeName || '');
          state.manualPinned = !preset || Math.hypot(preset.x - mapX, preset.y - mapY) > 0.01;
        } else if (placeName) {
          var hit = matchCity(placeName);
          state.mapX = hit ? hit.x : null;
          state.mapY = hit ? hit.y : null;
          state.manualPinned = false;
        } else {
          state.mapX = null;
          state.mapY = null;
          state.manualPinned = false;
        }
        if (miniBox && toggleBtn) {
          miniBox.hidden = true;
          toggleBtn.setAttribute('aria-expanded', 'false');
          toggleBtn.textContent = '🗺️ 地图选点';
        }
        refreshPickerUi();
      },
      getValue: function () {
        var text = placeInput.value.trim().slice(0, 40);
        var hasCoords = typeof state.mapX === 'number' && typeof state.mapY === 'number';
        if (!text && !hasCoords) {
          return { placeName: '', mapX: null, mapY: null };
        }
        if (text && !hasCoords) {
          var hit = matchCity(text);
          if (hit) {
            return { placeName: text, mapX: hit.x, mapY: hit.y };
          }
          return { placeName: text, mapX: null, mapY: null };
        }
        return {
          placeName: text || '专属足迹点',
          mapX: state.mapX,
          mapY: state.mapY
        };
      }
    };

    return pickerInstance;
  }

  function clearFootprintView() {
    var routesSvg = document.getElementById('footprint-routes-svg');
    var pinsBox = document.getElementById('footprint-pins');
    var cityList = document.getElementById('footprint-city-list');
    var unlocatedBtn = document.getElementById('footprint-unlocated-btn');
    if (routesSvg) routesSvg.replaceChildren();
    if (pinsBox) pinsBox.replaceChildren();
    if (cityList) cityList.replaceChildren();
    if (unlocatedBtn) unlocatedBtn.hidden = true;
    mapState.selectedKey = '';
    mapState.zoom = 1;
    mapState.panX = 0;
    mapState.panY = 0;
    applyMapTransform();
  }

  window.addEventListener('story-clear-sensitive-cache', clearFootprintView);

  window.storyFootprint = {
    cities: PRESET_CITIES,
    matchCity: matchCity,
    renderFootprintView: renderFootprintView,
    clearFootprintView: clearFootprintView,
    createEditorLocationPicker: createEditorLocationPicker
  };
})();
