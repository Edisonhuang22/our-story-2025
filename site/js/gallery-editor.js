'use strict';

// 登录态每次变化（登录、退出、token 刷新）都会调用 initGalleryEditor。
// 监听器只能绑一次，否则一次保存会触发多遍写入；数据引用则允许每次刷新。
var editorReady = false;
var liveStories = [];
var liveGallery = { entries: [], photos: [] };

window.initGalleryEditor = function (stories, gallery) {
  var sync = window.storySync;
  liveStories = stories || liveStories;
  liveGallery = gallery || liveGallery;
  if (editorReady) return;
  editorReady = true;

  var addButton = document.getElementById('gallery-add');
  var dialog = document.getElementById('gallery-editor');
  var form = document.getElementById('gallery-editor-form');
  var title = document.getElementById('gallery-editor-title');
  var dateInput = document.getElementById('gallery-editor-date');
  var nameInput = document.getElementById('gallery-editor-name');
  var bodyLabel = document.getElementById('gallery-editor-body-label');
  var bodyInput = document.getElementById('gallery-editor-body');
  var blindRow = document.getElementById('gallery-editor-blind-row');
  var blindInput = document.getElementById('gallery-editor-blind');
  var existingPhotosBox = document.getElementById('gallery-existing-photos');
  var filesInput = document.getElementById('gallery-editor-files');
  var keepOriginalInput = document.getElementById('gallery-keep-original');
  var fileHint = document.getElementById('gallery-editor-file-hint');
  var fileStatus = document.getElementById('gallery-editor-file-status');
  var previews = document.getElementById('gallery-editor-previews');
  var status = document.getElementById('gallery-editor-status');
  var submitButton = document.getElementById('gallery-editor-submit');
  var saveDraftButton = document.getElementById('gallery-editor-save-draft');
  var localDraftsBox = document.getElementById('gallery-local-drafts');
  var closeButton = document.getElementById('gallery-editor-close');
  var hiddenPhotos = document.getElementById('gallery-hidden-photos');
  var hiddenEntries = document.getElementById('gallery-hidden-entries');
  var recycleBinBox = document.getElementById('gallery-recycle-bin');
  var manageActions = document.getElementById('gallery-manage-actions');
  var removePhotoButton = document.getElementById('detail-remove-photo');
  var removeMemoryButton = document.getElementById('detail-delete-memory');
  var purgeMemoryButton = document.getElementById('detail-purge-memory');
  var dangerGroup = document.getElementById('gallery-editor-danger-group');
  var locationPicker = (window.storyFootprint && typeof window.storyFootprint.createEditorLocationPicker === 'function')
    ? window.storyFootprint.createEditorLocationPicker()
    : null;

  var activeStory = null;
  var activePhoto = null;
  var editingStory = null;
  var editingUpdatedAt = null;
  var conflictConfirmed = false;
  var activeDraftId = null;
  var partiallyCreatedFolder = null;
  var originalBody = '';
  var originalBlindBox = false;
  var queuedPhotos = [];
  var editablePhotos = [];
  var photosOrderDirty = false;
  var busy = false;

  // ---------- 本地草稿存储 ----------
  var DRAFT_DB_NAME = 'story-gallery-drafts';
  var DRAFT_STORE = 'drafts';
  var DRAFT_FALLBACK_KEY = 'story-gallery-drafts-text-v1';
  var draftDbPromise = null;

  function openDraftDb() {
    if (!window.indexedDB) return Promise.reject(new Error('no indexedDB'));
    if (!draftDbPromise) {
      draftDbPromise = new Promise(function (resolve, reject) {
        try {
          var req = indexedDB.open(DRAFT_DB_NAME, 1);
          req.onupgradeneeded = function () {
            var db = req.result;
            if (!db.objectStoreNames.contains(DRAFT_STORE)) {
              db.createObjectStore(DRAFT_STORE, { keyPath: 'id' });
            }
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { draftDbPromise = null; reject(req.error || new Error('indexedDB open failed')); };
        } catch (err) {
          draftDbPromise = null;
          reject(err);
        }
      });
    }
    return draftDbPromise;
  }

  function readFallbackDrafts() {
    try {
      var parsed = JSON.parse(localStorage.getItem(DRAFT_FALLBACK_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function writeFallbackDrafts(list) {
    try { localStorage.setItem(DRAFT_FALLBACK_KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }

  async function listLocalDrafts() {
    var fallback = readFallbackDrafts();
    try {
      var db = await openDraftDb();
      var rows = await new Promise(function (resolve, reject) {
        var tx = db.transaction(DRAFT_STORE, 'readonly');
        var req = tx.objectStore(DRAFT_STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
      var byId = {};
      fallback.forEach(function (d) { if (d && d.id) byId[d.id] = d; });
      rows.forEach(function (d) { if (d && d.id) byId[d.id] = d; });
      return Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    } catch (e) {
      return fallback.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    }
  }

  async function putLocalDraft(draft) {
    try {
      var db = await openDraftDb();
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(DRAFT_STORE, 'readwrite');
        tx.objectStore(DRAFT_STORE).put(draft);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('indexedDB put failed')); };
      });
      var fb = readFallbackDrafts().filter(function (d) { return d && d.id !== draft.id; });
      if (fb.length !== readFallbackDrafts().length) writeFallbackDrafts(fb);
      return { photosSaved: true };
    } catch (e) {
      var textOnly = {
        id: draft.id,
        editingFolder: draft.editingFolder || null,
        date: draft.date || '',
        title: draft.title || '',
        placeName: draft.placeName || '',
        mapX: typeof draft.mapX === 'number' ? draft.mapX : null,
        mapY: typeof draft.mapY === 'number' ? draft.mapY : null,
        body: draft.body || '',
        blindBox: typeof draft.blindBox === 'boolean' ? draft.blindBox : undefined,
        photos: [],
        updatedAt: draft.updatedAt || Date.now()
      };
      var list = readFallbackDrafts().filter(function (d) { return d && d.id !== draft.id; });
      list.unshift(textOnly);
      if (!writeFallbackDrafts(list)) throw new Error('浏览器存储空间不足，无法暂存到本地');
      return { photosSaved: false };
    }
  }

  async function deleteLocalDraft(id) {
    if (!id) return;
    var fb = readFallbackDrafts();
    var nextFb = fb.filter(function (d) { return d && d.id !== id; });
    if (nextFb.length !== fb.length) writeFallbackDrafts(nextFb);
    try {
      var db = await openDraftDb();
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(DRAFT_STORE, 'readwrite');
        tx.objectStore(DRAFT_STORE).delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    } catch (e) {}
  }

  async function cloneFileToBlob(file) {
    if (typeof file.arrayBuffer === 'function') {
      var buffer = await file.arrayBuffer();
      return new Blob([buffer], { type: file.type || 'image/jpeg' });
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Blob([reader.result], { type: file.type || 'image/jpeg' })); };
      reader.onerror = function () { reject(reader.error || new Error('read photo failed')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function fileFromStoredPhoto(photo) {
    var blob = photo.blob;
    var name = photo.name || 'photo.jpg';
    var type = photo.type || (blob && blob.type) || 'image/jpeg';
    if (typeof File === 'function') {
      try { return new File([blob], name, { type: type }); } catch (e) {}
    }
    blob.name = name;
    return blob;
  }

  function currentDraftId() {
    var targetFolder = editingStory ? editingStory.event.folder : partiallyCreatedFolder;
    if (targetFolder) return 'edit:' + targetFolder;
    return 'new:' + (dateInput.value || 'undated');
  }

  async function refreshAddButtonBadge() {
    var drafts = await listLocalDrafts();
    var trashedCount = (liveGallery.entries || []).filter(function (e) { return Boolean(e.deleted_at); }).length;
    var notes = [];
    if (drafts.length) notes.push(drafts.length + ' 草稿');
    if (trashedCount) notes.push(trashedCount + ' 回收站');
    addButton.textContent = notes.length ? '添加回忆 ＋（' + notes.join(' · ') + '）' : '添加回忆 ＋';
  }

  function setBusyState(isBusy) {
    busy = isBusy;
    submitButton.disabled = isBusy;
    if (saveDraftButton) saveDraftButton.disabled = isBusy;
    closeButton.disabled = isBusy;
    filesInput.disabled = isBusy;
  }

  function folderFromDate(value) {
    var parts = value.split('-');
    return parts[0] + '.' + Number(parts[1]) + '.' + Number(parts[2]);
  }
  function dateFromFolder(folder) {
    var parts = folder.split('.');
    return parts[0] + '-' + parts[1].padStart(2, '0') + '-' + parts[2].padStart(2, '0');
  }
  function errorText(error) {
    return typeof sync.formatError === 'function'
      ? sync.formatError(error)
      : ((error && error.message) || String(error));
  }
  function fail(error) {
    status.textContent = '保存失败：' + errorText(error);
  }
  function canEditStory(story) {
    return story && Boolean(sync.getRole());
  }

  function perspectivesForFolder(folder) {
    var map = {};
    (liveGallery.perspectives || []).forEach(function (row) {
      if (row && row.folder === folder && row.author) {
        map[row.author] = row.body || '';
      }
    });
    return map;
  }

  function perspectiveMetaForFolder(folder) {
    var map = {};
    (liveGallery.perspectives || []).forEach(function (row) {
      if (row && row.folder === folder && row.author) {
        map[row.author] = {
          blindBox: Boolean(row.blind_box),
          partnerStamp: row.partner_stamp || null,
          updatedAt: row.updated_at || null
        };
      }
    });
    return map;
  }

  function getCurrentUserPerspective(story) {
    var role = sync.getRole();
    if (!story || !story.event || !role) return '';
    var pMap = story.event.perspectives || perspectivesForFolder(story.event.folder);
    if (pMap && Object.prototype.hasOwnProperty.call(pMap, role)) {
      return pMap[role] || '';
    }
    var creator = story.event.author || '大大布';
    if (role === creator && (story.event.text || '').trim()) {
      return (story.event.text || '').trim();
    }
    return '';
  }

  function updateBodyFieldCopy(isEditing) {
    var role = sync.getRole();
    if (bodyLabel) {
      bodyLabel.textContent = role ? (role + '记得的') : '我记得的';
    }
    if (bodyInput) {
      bodyInput.placeholder = isEditing
        ? ('写下' + (role || '你') + '记得的这一天（不会覆盖对方的内容）')
        : ('写下这一天，保存后将直接归为「' + (role || '我') + '记得的」');
    }
  }

  function checkMediaFile(file) {
    var isSup = typeof sync.isSupportedGalleryMedia === 'function'
      ? sync.isSupportedGalleryMedia(file)
      : ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    var isVid = typeof sync.isVideoFile === 'function' && sync.isVideoFile(file);
    var isHeic = typeof sync.isHeicFile === 'function' && sync.isHeicFile(file);
    var maxBytes = isVid ? 20 * 1024 * 1024 : 25 * 1024 * 1024;
    var reason = !isSup ? '格式不支持' : (file.size > maxBytes ? ('超过 ' + (isVid ? '20' : '25') + ' MB') : '');
    return { supported: isSup, isVideo: isVid, isHeic: isHeic, reason: reason };
  }

  // ---------- 已有照片管理（排序、一键设封面、单图批注） ----------
  function initEditablePhotos(story) {
    editablePhotos = [];
    photosOrderDirty = false;
    if (!story || !story.photos || !story.photos.length) {
      if (existingPhotosBox) {
        existingPhotosBox.replaceChildren();
        existingPhotosBox.hidden = true;
      }
      return;
    }
    editablePhotos = story.photos.map(function (p) {
      return {
        id: p.uploadId,
        thumb: p.thumb || p.src,
        mediaType: p.mediaType || 'image',
        caption: p.caption || '',
        originalCaption: p.caption || ''
      };
    });
    renderEditablePhotos();
  }

  function renderEditablePhotos() {
    if (!existingPhotosBox) return;
    existingPhotosBox.replaceChildren();
    existingPhotosBox.hidden = !editablePhotos.length;
    if (!editablePhotos.length) return;

    var heading = document.createElement('p');
    heading.className = 'gallery-existing-heading';
    heading.textContent = '已有影像排序与批注（第 1 张作为卡片与照片球封面，可拖拽或点击按钮调序）';
    existingPhotosBox.appendChild(heading);

    var listEl = document.createElement('div');
    listEl.className = 'gallery-existing-list';

    var dragFromIndex = -1;

    editablePhotos.forEach(function (item, idx) {
      var row = document.createElement('div');
      row.className = 'gallery-existing-item' + (idx === 0 ? ' is-cover' : '');
      row.draggable = editablePhotos.length > 1;

      row.addEventListener('dragstart', function (e) {
        dragFromIndex = idx;
        row.classList.add('is-dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', function () {
        row.classList.remove('is-dragging');
      });
      row.addEventListener('dragover', function (e) {
        e.preventDefault();
      });
      row.addEventListener('drop', function (e) {
        e.preventDefault();
        if (dragFromIndex < 0 || dragFromIndex === idx) return;
        var moved = editablePhotos.splice(dragFromIndex, 1)[0];
        editablePhotos.splice(idx, 0, moved);
        dragFromIndex = -1;
        photosOrderDirty = true;
        renderEditablePhotos();
      });

      var thumbWrap = document.createElement('div');
      thumbWrap.className = 'gallery-existing-thumb';
      var img = document.createElement('img');
      img.src = item.thumb;
      img.alt = '第 ' + (idx + 1) + ' 张';
      img.loading = 'lazy';
      thumbWrap.appendChild(img);
      if (idx === 0) {
        var badge = document.createElement('span');
        badge.className = 'gallery-cover-badge';
        badge.textContent = '封面';
        thumbWrap.appendChild(badge);
      } else if (item.mediaType === 'video') {
        var vBadge = document.createElement('span');
        vBadge.className = 'gallery-cover-badge';
        vBadge.textContent = '▶';
        thumbWrap.appendChild(vBadge);
      }

      var bodyWrap = document.createElement('div');
      bodyWrap.className = 'gallery-existing-controls';

      var capInput = document.createElement('input');
      capInput.type = 'text';
      capInput.maxLength = 300;
      capInput.placeholder = '给这张加一句批注（可选）';
      capInput.value = item.caption;
      capInput.addEventListener('input', function () {
        item.caption = capInput.value;
      });

      var btnRow = document.createElement('div');
      btnRow.className = 'gallery-existing-btns';

      if (idx > 0) {
        var coverBtn = document.createElement('button');
        coverBtn.type = 'button';
        coverBtn.className = 'gallery-mini-btn';
        coverBtn.textContent = '设为封面';
        coverBtn.addEventListener('click', function () {
          var picked = editablePhotos.splice(idx, 1)[0];
          editablePhotos.unshift(picked);
          photosOrderDirty = true;
          renderEditablePhotos();
        });
        btnRow.appendChild(coverBtn);

        var upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'gallery-mini-btn';
        upBtn.textContent = '← 前移';
        upBtn.addEventListener('click', function () {
          var tmp = editablePhotos[idx - 1];
          editablePhotos[idx - 1] = editablePhotos[idx];
          editablePhotos[idx] = tmp;
          photosOrderDirty = true;
          renderEditablePhotos();
        });
        btnRow.appendChild(upBtn);
      }

      if (idx < editablePhotos.length - 1) {
        var downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'gallery-mini-btn';
        downBtn.textContent = '后移 →';
        downBtn.addEventListener('click', function () {
          var tmp = editablePhotos[idx + 1];
          editablePhotos[idx + 1] = editablePhotos[idx];
          editablePhotos[idx] = tmp;
          photosOrderDirty = true;
          renderEditablePhotos();
        });
        btnRow.appendChild(downBtn);
      }

      bodyWrap.append(capInput, btnRow);
      row.append(thumbWrap, bodyWrap);
      listEl.appendChild(row);
    });

    existingPhotosBox.appendChild(listEl);
  }

  function renderQueuedPhotos() {
    previews.replaceChildren();
    previews.hidden = !queuedPhotos.length;
    var invalidCount = queuedPhotos.filter(function (item) { return item.reason; }).length;
    fileStatus.textContent = invalidCount ? invalidCount + ' 个文件无法上传。请点红色卡片右上角的 × 移除。' : '';
    queuedPhotos.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'gallery-editor-preview' + (item.reason ? ' is-invalid' : '');
      var mediaEl;
      if (item.url && item.isVideo) {
        mediaEl = document.createElement('video');
        mediaEl.src = item.url;
        mediaEl.muted = true;
        mediaEl.playsInline = true;
        mediaEl.preload = 'metadata';
      } else if (item.url && !item.isHeic) {
        mediaEl = document.createElement('img');
        mediaEl.src = item.url;
        mediaEl.alt = '';
      } else {
        mediaEl = document.createElement('div');
        mediaEl.className = 'gallery-editor-preview-empty';
        mediaEl.textContent = item.isHeic ? 'HEIC 照片' : (item.isVideo ? '短视频' : '无法预览');
      }
      var name = document.createElement('span');
      name.textContent = item.file.name + ' · ' + (Math.ceil(item.file.size / 1048576 * 100) / 100).toFixed(2) + ' MB';
      name.title = item.file.name;

      var capInput = document.createElement('input');
      capInput.type = 'text';
      capInput.className = 'gallery-preview-caption';
      capInput.maxLength = 300;
      capInput.placeholder = '照片批注（可选）';
      capInput.value = item.caption || '';
      capInput.addEventListener('input', function () {
        item.caption = capInput.value;
      });

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', '移除待上传文件 ' + item.file.name);
      remove.addEventListener('click', function () {
        if (busy) return;
        queuedPhotos.splice(queuedPhotos.indexOf(item), 1);
        if (item.url) URL.revokeObjectURL(item.url);
        renderQueuedPhotos();
      });
      card.append(mediaEl, name);
      if (!item.reason) card.appendChild(capInput);
      if (item.reason) {
        var reason = document.createElement('strong');
        reason.textContent = item.reason;
        card.appendChild(reason);
      }
      card.appendChild(remove);
      previews.appendChild(card);
    });
  }

  function clearQueuedPhotos() {
    queuedPhotos.forEach(function (item) { if (item.url) URL.revokeObjectURL(item.url); });
    queuedPhotos = [];
    filesInput.value = '';
    renderQueuedPhotos();
  }

  function updateButtons() {
    var canEdit = canEditStory(activeStory);
    manageActions.hidden = !canEdit;
    removePhotoButton.hidden = !canEdit || !activePhoto;
    if (!sync.getRole()) { dialog.close(); form.reset(); }
  }

  async function refreshAfterChange() {
    if (typeof window.storyRefreshGallery === 'function') {
      try {
        await window.storyRefreshGallery();
        await refreshAddButtonBadge();
        return;
      } catch (error) {
        console.warn('局部刷新失败，退回整页刷新：', error);
      }
    }
    location.reload();
  }

  function makeRestoreButton(label, callback) {
    var button = document.createElement('button');
    button.className = 'gallery-restore';
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', async function () {
      if (busy) return;
      busy = true;
      button.disabled = true;
      status.textContent = '正在恢复…';
      try {
        await callback();
        await refreshAfterChange();
        showHiddenEntries();
        showRecycleBin();
        busy = false;
        button.disabled = false;
        status.textContent = '恢复成功';
      } catch (error) {
        fail(error);
        button.disabled = false;
        busy = false;
      }
    });
    return button;
  }

  function showHiddenPhotos(folder) {
    hiddenPhotos.replaceChildren();
    var rows = liveGallery.photos.filter(function (photo) { return photo.folder === folder && photo.static_src && photo.hidden; });
    hiddenPhotos.hidden = !rows.length;
    if (!rows.length) return;
    var heading = document.createElement('p');
    heading.textContent = '已移出的原有照片';
    hiddenPhotos.appendChild(heading);
    rows.forEach(function (photo) {
      hiddenPhotos.appendChild(makeRestoreButton(
        '恢复 ' + photo.static_src.split('/').slice(-2).join('/'),
        function () { return sync.setStaticGalleryPhotoHidden(folder, photo.static_src, false); }
      ));
    });
  }

  function showHiddenEntries() {
    hiddenEntries.replaceChildren();
    var rows = liveGallery.entries.filter(function (entry) {
      return Boolean(sync.getRole()) &&
        !entry.deleted_at &&
        (entry.hidden || !liveStories.some(function (story) { return story.event.folder === entry.folder; }));
    });
    hiddenEntries.hidden = !rows.length;
    if (!rows.length) return;
    var heading = document.createElement('p');
    heading.textContent = '暂时隐藏或待补照片的回忆';
    hiddenEntries.appendChild(heading);
    rows.forEach(function (entry) {
      var item = document.createElement('div');
      item.className = 'gallery-hidden-item';

      var info = document.createElement('span');
      info.className = 'gallery-hidden-info';
      var stateText = entry.hidden ? '已隐藏' : '待补照片';
      info.textContent = (entry.memory_date || entry.folder) + ' · ' + entry.title + ' (' + stateText + ')';
      info.title = info.textContent;
      item.appendChild(info);

      var actions = document.createElement('div');
      actions.className = 'gallery-hidden-actions';

      if (entry.hidden) {
        actions.appendChild(makeRestoreButton('恢复展示', function () {
          return sync.restoreGalleryMemory(entry.folder);
        }));
      } else {
        var button = document.createElement('button');
        button.className = 'gallery-restore';
        button.type = 'button';
        button.textContent = '补传照片';
        button.addEventListener('click', function () {
          openEditor({
            event: {
              folder: entry.folder,
              title: entry.title,
              text: entry.body,
              perspectives: perspectivesForFolder(entry.folder),
              perspectiveMeta: perspectiveMetaForFolder(entry.folder),
              author: entry.author,
              memoryDate: entry.memory_date,
              placeName: entry.place_name || '',
              mapX: typeof entry.map_x === 'number' ? entry.map_x : null,
              mapY: typeof entry.map_y === 'number' ? entry.map_y : null,
              updatedAt: entry.updated_at
            },
            photos: []
          });
        });
        actions.appendChild(button);
      }

      var softDelBtn = document.createElement('button');
      softDelBtn.className = 'gallery-purge';
      softDelBtn.type = 'button';
      softDelBtn.textContent = '移入回收站';
      softDelBtn.addEventListener('click', async function () {
        if (busy) return;
        busy = true;
        softDelBtn.disabled = true;
        try {
          await sync.softDeleteGalleryMemory(entry.folder);
          await refreshAfterChange();
          showHiddenEntries();
          showRecycleBin();
          status.textContent = '已将【' + entry.title + '】移入 30 天回收站。';
        } catch (err) {
          fail(err);
        } finally {
          softDelBtn.disabled = false;
          busy = false;
        }
      });
      actions.appendChild(softDelBtn);

      item.appendChild(actions);
      hiddenEntries.appendChild(item);
    });
  }

  // ---------- 30 天软删除回收站（防止冲动或手滑永久丢失珍贵照片） ----------
  function showRecycleBin() {
    if (!recycleBinBox) return;
    recycleBinBox.replaceChildren();
    var trashed = (liveGallery.entries || []).filter(function (entry) {
      return Boolean(sync.getRole()) && Boolean(entry.deleted_at);
    });
    recycleBinBox.hidden = !trashed.length || Boolean(editingStory);
    if (recycleBinBox.hidden) return;

    var heading = document.createElement('p');
    heading.textContent = '🗑️ 回收站（移入后保留 30 天，可随时一键恢复）';
    recycleBinBox.appendChild(heading);

    var now = Date.now();
    trashed.forEach(function (entry) {
      var delTime = Date.parse(entry.deleted_at) || now;
      var daysLeft = Math.max(0, 30 - Math.floor((now - delTime) / 86400000));

      var item = document.createElement('div');
      item.className = 'gallery-hidden-item';

      var info = document.createElement('span');
      info.className = 'gallery-hidden-info';
      info.textContent = (entry.memory_date || entry.folder) + ' · ' + entry.title + '（剩余 ' + daysLeft + ' 天）';
      info.title = info.textContent;
      item.appendChild(info);

      var actions = document.createElement('div');
      actions.className = 'gallery-hidden-actions';

      actions.appendChild(makeRestoreButton('恢复回忆', function () {
        return sync.restoreGalleryMemory(entry.folder);
      }));

      var hardPurgeBtn = document.createElement('button');
      hardPurgeBtn.className = 'gallery-purge';
      hardPurgeBtn.type = 'button';
      hardPurgeBtn.textContent = '永久抹除';
      hardPurgeBtn.addEventListener('click', async function () {
        if (busy) return;
        if (!confirm('⚠️ 确定永久抹除回忆【' + entry.title + '】吗？\n此操作将物理删除云端存储的所有照片与文字，彻底无法找回！')) return;
        busy = true;
        hardPurgeBtn.disabled = true;
        status.textContent = '正在永久删除…';
        try {
          await sync.purgeGalleryMemory(entry.folder);
          await refreshAfterChange();
          showRecycleBin();
          status.textContent = '已永久删除回忆【' + entry.title + '】。';
        } catch (error) {
          fail(error);
        } finally {
          hardPurgeBtn.disabled = false;
          busy = false;
        }
      });
      actions.appendChild(hardPurgeBtn);

      item.appendChild(actions);
      recycleBinBox.appendChild(item);
    });
  }

  function applyDraftToEditor(draft) {
    if (draft.editingFolder && (!editingStory || editingStory.event.folder !== draft.editingFolder)) {
      var matchedStory = liveStories.find(function (s) { return s.event.folder === draft.editingFolder; });
      if (!matchedStory) {
        var matchedEntry = liveGallery.entries.find(function (e) { return e.folder === draft.editingFolder; });
        if (matchedEntry) {
          matchedStory = {
            event: {
              folder: matchedEntry.folder,
              title: matchedEntry.title,
              text: matchedEntry.body,
              perspectives: perspectivesForFolder(matchedEntry.folder),
              perspectiveMeta: perspectiveMetaForFolder(matchedEntry.folder),
              author: matchedEntry.author,
              memoryDate: matchedEntry.memory_date,
              placeName: matchedEntry.place_name || '',
              mapX: typeof matchedEntry.map_x === 'number' ? matchedEntry.map_x : null,
              mapY: typeof matchedEntry.map_y === 'number' ? matchedEntry.map_y : null,
              updatedAt: matchedEntry.updated_at
            },
            photos: []
          };
        }
      }
      if (matchedStory) {
        editingStory = matchedStory;
        editingUpdatedAt = matchedStory.event.updatedAt || null;
        conflictConfirmed = false;
        originalBody = getCurrentUserPerspective(matchedStory);
        var draftRole = sync.getRole();
        var draftMeta = matchedStory.event.perspectiveMeta || {};
        originalBlindBox = Boolean(originalBody && draftMeta[draftRole] && draftMeta[draftRole].blindBox);
        title.textContent = '编辑回忆与管理照片';
        updateBodyFieldCopy(true);
        hiddenEntries.hidden = true;
        if (recycleBinBox) recycleBinBox.hidden = true;
        hiddenPhotos.hidden = false;
        showHiddenPhotos(matchedStory.event.folder);
        initEditablePhotos(matchedStory);
      }
    }
    activeDraftId = draft.id;
    partiallyCreatedFolder = null;
    if (draft.date) dateInput.value = draft.date;
    nameInput.value = draft.title || '';
    if (locationPicker) {
      locationPicker.setValue(draft.placeName || '', draft.mapX, draft.mapY);
    }
    bodyInput.value = draft.body || '';
    if (blindInput && typeof draft.blindBox === 'boolean' && (!blindRow || !blindRow.hidden)) {
      blindInput.checked = draft.blindBox;
    }
    clearQueuedPhotos();
    var restoredPhotos = Array.isArray(draft.photos) ? draft.photos : [];
    restoredPhotos.forEach(function (photo) {
      if (!photo || !photo.blob) return;
      var file = fileFromStoredPhoto(photo);
      var chk = checkMediaFile(file);
      queuedPhotos.push({
        file: file,
        isVideo: chk.isVideo,
        isHeic: chk.isHeic,
        caption: photo.caption || '',
        url: chk.supported ? URL.createObjectURL(file) : '',
        reason: chk.reason
      });
    });
    renderQueuedPhotos();
    status.textContent = restoredPhotos.length
      ? '已恢复本地草稿（含 ' + restoredPhotos.length + ' 个文件），可直接点“保存并同步”。'
      : '已恢复本地草稿，可直接点“保存并同步”。';
  }

  async function renderLocalDrafts() {
    if (!localDraftsBox) return;
    var drafts = await listLocalDrafts();
    var visible = editingStory
      ? drafts.filter(function (d) { return d.editingFolder === editingStory.event.folder; })
      : drafts;
    localDraftsBox.replaceChildren();
    localDraftsBox.hidden = !visible.length;
    if (!visible.length) return;
    var heading = document.createElement('p');
    heading.textContent = editingStory ? '这条回忆有暂存在本地的草稿' : '本地暂存的草稿（仅保存在当前浏览器）';
    localDraftsBox.appendChild(heading);
    visible.forEach(function (draft) {
      var item = document.createElement('div');
      item.className = 'gallery-hidden-item';

      var photoCount = Array.isArray(draft.photos) ? draft.photos.length : 0;
      var info = document.createElement('span');
      info.className = 'gallery-hidden-info';
      var label = (draft.date || '未设日期') + ' · ' + (draft.title || '未命名草稿');
      if (photoCount) label += '（' + photoCount + ' 个文件）';
      if (draft.editingFolder && !editingStory) label += ' · 编辑中';
      info.textContent = label;
      info.title = label;
      item.appendChild(info);

      var actions = document.createElement('div');
      actions.className = 'gallery-hidden-actions';

      var resumeBtn = document.createElement('button');
      resumeBtn.className = 'gallery-restore';
      resumeBtn.type = 'button';
      resumeBtn.textContent = '继续编辑';
      resumeBtn.addEventListener('click', function () {
        if (busy) return;
        applyDraftToEditor(draft);
      });
      actions.appendChild(resumeBtn);

      var delBtn = document.createElement('button');
      delBtn.className = 'gallery-purge';
      delBtn.type = 'button';
      delBtn.textContent = '删除';
      delBtn.addEventListener('click', async function () {
        if (busy) return;
        await deleteLocalDraft(draft.id);
        if (activeDraftId === draft.id) activeDraftId = null;
        await renderLocalDrafts();
        await refreshAddButtonBadge();
        status.textContent = '已删除本地草稿。';
      });
      actions.appendChild(delBtn);

      item.appendChild(actions);
      localDraftsBox.appendChild(item);
    });
  }

  function openEditor(story) {
    if (!sync.getRole()) { sync.openAuth(); return; }
    if (story && !canEditStory(story)) return;
    editingStory = story || null;
    editingUpdatedAt = story ? (story.event.updatedAt || null) : null;
    conflictConfirmed = false;
    activeDraftId = null;
    partiallyCreatedFolder = null;
    setBusyState(false);
    form.reset();
    if (keepOriginalInput) keepOriginalInput.checked = false;
    clearQueuedPhotos();
    status.textContent = '';

    var isEditingActive = Boolean(story && story === activeStory);
    removeMemoryButton.hidden = !isEditingActive;
    removeMemoryButton.disabled = false;
    if (purgeMemoryButton) {
      purgeMemoryButton.hidden = !isEditingActive;
      purgeMemoryButton.disabled = false;
    }
    if (dangerGroup) {
      dangerGroup.hidden = !isEditingActive;
    }

    title.textContent = story ? '编辑回忆与管理照片' : '添加回忆';
    dateInput.disabled = false;
    dateInput.value = story ? story.event.memoryDate || dateFromFolder(story.event.folder) : new Date().toLocaleDateString('sv-SE');
    nameInput.value = story ? story.event.title : '';
    if (locationPicker) {
      locationPicker.setValue(
        story ? (story.event.placeName || '') : '',
        story ? story.event.mapX : null,
        story ? story.event.mapY : null
      );
    }
    bodyInput.closest('label').hidden = false;
    updateBodyFieldCopy(Boolean(story));
    originalBody = story ? getCurrentUserPerspective(story) : '';
    bodyInput.value = originalBody;
    originalBlindBox = false;
    if (blindRow && blindInput) {
      var curRole = sync.getRole();
      var partnerRole = curRole === '大大布' ? '小小二' : '大大布';
      var pMapForStory = story ? (story.event.perspectives || perspectivesForFolder(story.event.folder)) : {};
      var partnerHasText = (story && typeof window.getEffectiveAuthorPerspective === 'function')
        ? Boolean(window.getEffectiveAuthorPerspective(story, partnerRole))
        : Boolean(pMapForStory && String(pMapForStory[partnerRole] || '').trim());
      blindRow.hidden = partnerHasText;
      if (partnerHasText) {
        blindInput.checked = false;
      } else if (story) {
        var metaMap = story.event.perspectiveMeta || perspectiveMetaForFolder(story.event.folder);
        originalBlindBox = originalBody ? Boolean(metaMap[curRole] && metaMap[curRole].blindBox) : false;
        blindInput.checked = originalBody ? originalBlindBox : true;
      } else {
        blindInput.checked = true;
      }
    }

    fileHint.textContent = story
      ? '支持多选 JPG / PNG / WebP / HEIC 照片（自动高清压缩）与 15 秒内 MP4 / WebM 短视频。'
      : '新回忆至少添加一张照片或短视频；支持 JPG / PNG / WebP / HEIC 与 15 秒内 MP4 / WebM。';

    initEditablePhotos(story);
    hiddenEntries.hidden = Boolean(story);
    if (recycleBinBox) recycleBinBox.hidden = Boolean(story);
    hiddenPhotos.hidden = !story;
    if (story) {
      showHiddenPhotos(story.event.folder);
    } else {
      showHiddenEntries();
      showRecycleBin();
    }
    renderLocalDrafts();
    if (!dialog.open) dialog.showModal();
    nameInput.focus();
  }

  addButton.hidden = false;
  refreshAddButtonBadge();
  addButton.addEventListener('click', function () { openEditor(null); });
  closeButton.addEventListener('click', function () { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', function (event) { if (busy) event.preventDefault(); });
  dialog.addEventListener('click', function (event) { if (event.target === dialog && !busy) dialog.close(); });
  dialog.addEventListener('close', clearQueuedPhotos);
  sync.onAuthChange(updateButtons);

  if (saveDraftButton) {
    saveDraftButton.addEventListener('click', async function () {
      if (busy) return;
      var validPhotos = queuedPhotos.filter(function (item) { return !item.reason; });
      var skippedCount = queuedPhotos.length - validPhotos.length;
      if (!nameInput.value.trim() && !bodyInput.value.trim() && !validPhotos.length) {
        status.textContent = '还没有可暂存的内容。';
        return;
      }
      setBusyState(true);
      status.textContent = '正在暂存到本地…';
      try {
        var storedPhotos = [];
        for (var i = 0; i < validPhotos.length; i++) {
          var item = validPhotos[i];
          var file = item.file;
          var blob = await cloneFileToBlob(file);
          storedPhotos.push({ name: file.name, type: file.type, size: file.size, caption: item.caption || '', blob: blob });
        }
        var targetFolder = editingStory ? editingStory.event.folder : partiallyCreatedFolder;
        var draftId = activeDraftId || currentDraftId();
        var draftLoc = locationPicker ? locationPicker.getValue() : { placeName: '', mapX: null, mapY: null };
        var draft = {
          id: draftId,
          editingFolder: targetFolder || null,
          date: dateInput.value,
          title: nameInput.value.trim(),
          placeName: draftLoc.placeName,
          mapX: draftLoc.mapX,
          mapY: draftLoc.mapY,
          body: bodyInput.value,
          blindBox: Boolean(blindRow && !blindRow.hidden && blindInput && blindInput.checked),
          photos: storedPhotos,
          updatedAt: Date.now()
        };
        var saved = await putLocalDraft(draft);
        activeDraftId = draftId;
        await renderLocalDrafts();
        await refreshAddButtonBadge();
        if (!saved.photosSaved && storedPhotos.length) {
          status.textContent = '已暂存文字到本地（当前环境不支持离线缓存文件，照片请稍后重选）。';
        } else {
          var photoNote = storedPhotos.length ? '（含 ' + storedPhotos.length + ' 个文件）' : '';
          var skipNote = skippedCount ? '；已忽略 ' + skippedCount + ' 个无效文件' : '';
          status.textContent = '已暂存到本地' + photoNote + '，下次打开可继续编辑并同步' + skipNote + '。';
        }
      } catch (error) {
        status.textContent = '本地暂存失败：' + errorText(error);
      } finally {
        setBusyState(false);
      }
    });
  }

  filesInput.addEventListener('change', function () {
    if (busy) return;
    Array.from(filesInput.files).forEach(function (file) {
      var chk = checkMediaFile(file);
      queuedPhotos.push({
        file: file,
        isVideo: chk.isVideo,
        isHeic: chk.isHeic,
        caption: '',
        url: chk.supported ? URL.createObjectURL(file) : '',
        reason: chk.reason
      });
    });
    filesInput.value = '';
    renderQueuedPhotos();
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy || !sync.getRole() || (editingStory && !canEditStory(editingStory))) return;
    if (queuedPhotos.some(function (item) { return item.reason; })) {
      status.textContent = '请先移除标红的文件，再保存。';
      return;
    }
    var queueSnapshot = queuedPhotos.slice();
    if (!editingStory && !queueSnapshot.length) {
      status.textContent = '请先选择至少一张照片或短视频。';
      return;
    }
    var folder = editingStory ? editingStory.event.folder : folderFromDate(dateInput.value);
    if (!editingStory && liveGallery.entries.some(function (entry) { return entry.folder === folder; })) {
      var existingEntry = liveGallery.entries.find(function (e) { return e.folder === folder; });
      status.textContent = existingEntry && existingEntry.deleted_at
        ? '这一天的回忆正在下方“回收站”里，请先点击恢复或永久抹除后再建。'
        : '这一天已有回忆。请打开对应回忆编辑，或先恢复已隐藏的回忆。';
      return;
    }
    var myRole = sync.getRole();
    var myPerspectiveText = bodyInput.value.trim();
    var perspectiveChanged = myPerspectiveText !== (originalBody || '').trim();
    var existingPerspectives = editingStory
      ? (editingStory.event.perspectives || perspectivesForFolder(folder))
      : {};
    var hadLegacySelfBody = Boolean(
      editingStory &&
      myRole === (editingStory.event.author || '大大布') &&
      (editingStory.event.text || '').trim() &&
      !Object.prototype.hasOwnProperty.call(existingPerspectives, myRole)
    );
    var nextEntryBody = editingStory
      ? ((hadLegacySelfBody && perspectiveChanged) ? '' : (editingStory.event.text || ''))
      : '';
    var locValue = locationPicker ? locationPicker.getValue() : { placeName: '', mapX: null, mapY: null };
    var entry = {
      folder: folder,
      memory_date: dateInput.value,
      title: nameInput.value.trim(),
      body: nextEntryBody,
      place_name: locValue.placeName,
      map_x: locValue.mapX,
      map_y: locValue.mapY,
      hidden: false,
      deleted_at: null,
      author: editingStory ? (editingStory.event.author || '大大布') : myRole
    };
    if (!entry.title) { status.textContent = '请填写标题。'; return; }

    setBusyState(true);
    var uploaded = 0;
    var savedPerspective = false;
    var keepOrig = Boolean(keepOriginalInput && keepOriginalInput.checked);
    try {
      status.textContent = '正在保存回忆…';
      var placeChanged = editingStory && (
        entry.place_name !== (editingStory.event.placeName || '') ||
        entry.map_x !== (typeof editingStory.event.mapX === 'number' ? editingStory.event.mapX : null) ||
        entry.map_y !== (typeof editingStory.event.mapY === 'number' ? editingStory.event.mapY : null)
      );
      var entryChanged = !editingStory || queueSnapshot.length ||
        entry.title !== editingStory.event.title ||
        entry.body !== (editingStory.event.text || '') ||
        Boolean(placeChanged) ||
        entry.memory_date !== (editingStory.event.memoryDate || dateFromFolder(folder));

      if (entryChanged) {
        await sync.saveGalleryEntry(entry, {
          expectedUpdatedAt: editingStory ? editingUpdatedAt : null,
          forceOverwrite: conflictConfirmed
        });
        conflictConfirmed = false;
      }

      var editorBlind = Boolean(myPerspectiveText && blindRow && !blindRow.hidden && blindInput && blindInput.checked);
      var blindChanged = Boolean(editingStory && myPerspectiveText && blindRow && !blindRow.hidden && editorBlind !== originalBlindBox);
      if ((!editingStory && myPerspectiveText) || (editingStory && (perspectiveChanged || blindChanged))) {
        status.textContent = '正在保存' + myRole + '记得的内容…';
        await sync.save(folder, myPerspectiveText, { blindBox: editorBlind });
        savedPerspective = true;
      }

      // 保存已有照片的新顺序与批注修改
      if (editingStory && editablePhotos.length) {
        if (photosOrderDirty && typeof sync.reorderGalleryPhotos === 'function') {
          status.textContent = '正在更新封面与照片顺序…';
          await sync.reorderGalleryPhotos(editablePhotos.map(function (p) { return p.id; }));
        }
        var captionChanges = editablePhotos.filter(function (p) { return p.id && p.caption.trim() !== (p.originalCaption || '').trim(); });
        for (var c = 0; c < captionChanges.length; c++) {
          status.textContent = '正在保存照片批注…';
          await sync.updateGalleryPhotoMeta(captionChanges[c].id, { caption: captionChanges[c].caption });
          captionChanges[c].originalCaption = captionChanges[c].caption;
        }
      }

      var baseOrder = editablePhotos.length * 10;
      for (var i = 0; i < queueSnapshot.length; i++) {
        var qItem = queueSnapshot[i];
        status.textContent = '正在处理并上传第 ' + (i + 1) + ' / ' + queueSnapshot.length + ' 个文件…';
        await sync.uploadGalleryPhoto(folder, qItem.file, {
          sortOrder: baseOrder + i * 10,
          caption: qItem.caption || '',
          keepOriginal: keepOrig
        });
        var idxInQueue = queuedPhotos.indexOf(qItem);
        if (idxInQueue !== -1) {
          queuedPhotos.splice(idxInQueue, 1);
          if (qItem.url) URL.revokeObjectURL(qItem.url);
          renderQueuedPhotos();
        }
        uploaded++;
      }

      var draftToClean = activeDraftId;
      var currentKey = currentDraftId();
      await deleteLocalDraft(draftToClean);
      if (currentKey !== draftToClean) await deleteLocalDraft(currentKey);
      activeDraftId = null;
      partiallyCreatedFolder = null;
      await refreshAddButtonBadge();
      status.textContent = '保存成功，正在刷新…';
      await refreshAfterChange();
      setBusyState(false);
      form.reset();
      clearQueuedPhotos();
      status.textContent = '';
      if (dialog.open) dialog.close();
    } catch (error) {
      if (error && error.code === 'CONFLICT') {
        conflictConfirmed = true;
        status.textContent = '⚠️ ' + error.message;
        setBusyState(false);
        return;
      }
      if (!editingStory && uploaded === 0) {
        if (savedPerspective) {
          try { await sync.save(folder, ''); } catch (cleanupErr) {}
        }
        try { await sync.deleteGalleryEntry(folder); } catch (cleanupError) {}
      } else if (!editingStory && uploaded > 0) {
        partiallyCreatedFolder = folder;
      }
      fail(error);
      if (uploaded) status.textContent += '；已有 ' + uploaded + ' 个文件上传成功，其余可点“暂存到本地”或稍后补传。';
      setBusyState(false);
    }
  });

  removePhotoButton.addEventListener('click', async function () {
    if (!canEditStory(activeStory) || !activePhoto || busy) return;
    var story = activeStory;
    var photo = activePhoto;
    if (story.photos.length === 1) { alert('这是最后一张影像。请先添加新照片，或将整段回忆移入回收站。'); return; }
    if (!confirm('确定移除这张照片/视频？')) return;
    busy = true;
    removePhotoButton.disabled = true;
    try {
      if (photo.staticSrc) await sync.setStaticGalleryPhotoHidden(story.event.folder, photo.staticSrc, true);
      else await sync.deleteGalleryPhoto({ id: photo.uploadId, storage_path: photo.storagePath, thumb_path: photo.thumbPath, orig_path: photo.origPath });
      await refreshAfterChange();
      busy = false;
      removePhotoButton.disabled = false;
    } catch (error) {
      alert('移除失败：' + errorText(error));
      busy = false;
      removePhotoButton.disabled = false;
    }
  });

  removeMemoryButton.addEventListener('click', async function () {
    if (!canEditStory(activeStory) || busy) return;
    if (!confirm('确定将整段回忆暂时隐藏？之后可以从“添加回忆”底部随时恢复展示。')) return;
    busy = true;
    removeMemoryButton.disabled = true;
    try {
      await sync.saveGalleryEntry({
        folder: activeStory.event.folder,
        title: activeStory.event.title,
        body: activeStory.event.text,
        author: activeStory.event.author || '大大布',
        memory_date: activeStory.event.memoryDate || dateFromFolder(activeStory.event.folder),
        place_name: activeStory.event.placeName || '',
        map_x: activeStory.event.mapX,
        map_y: activeStory.event.mapY,
        hidden: true
      });
      if (dialog.open) dialog.close();
      if (window.closeMemoryModal) window.closeMemoryModal();
      await refreshAfterChange();
      busy = false;
      removeMemoryButton.disabled = false;
    } catch (error) {
      alert('隐藏失败：' + errorText(error));
      busy = false;
      removeMemoryButton.disabled = false;
    }
  });

  if (purgeMemoryButton) {
    purgeMemoryButton.addEventListener('click', async function () {
      if (!canEditStory(activeStory) || busy) return;
      var story = activeStory;
      if (!confirm('确定将回忆【' + story.event.title + '】移入回收站吗？\n移入后在回收站保留 30 天，期间可随时一键无损恢复。')) return;
      busy = true;
      purgeMemoryButton.disabled = true;
      removeMemoryButton.disabled = true;
      status.textContent = '正在移入回收站…';
      try {
        await sync.softDeleteGalleryMemory(story.event.folder);
        if (window.closeMemoryModal) window.closeMemoryModal();
        if (dialog.open) dialog.close();
        await refreshAfterChange();
        busy = false;
        purgeMemoryButton.disabled = false;
        removeMemoryButton.disabled = false;
        status.textContent = '';
      } catch (error) {
        alert('移入回收站失败：' + errorText(error));
        busy = false;
        purgeMemoryButton.disabled = false;
        removeMemoryButton.disabled = false;
        status.textContent = '';
      }
    });
  }

  window.storyGalleryEditor = {
    editStory: function () { openEditor(activeStory); },
    openStory: function (story) { activeStory = story; activePhoto = story.photos[0]; updateButtons(); },
    showPhoto: function (photo) { activePhoto = photo; updateButtons(); }
  };
};
