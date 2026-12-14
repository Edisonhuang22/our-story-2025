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
  var bodyInput = document.getElementById('gallery-editor-body');
  var filesInput = document.getElementById('gallery-editor-files');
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
  var manageActions = document.getElementById('gallery-manage-actions');
  var removePhotoButton = document.getElementById('detail-remove-photo');
  var removeMemoryButton = document.getElementById('detail-delete-memory');
  var purgeMemoryButton = document.getElementById('detail-purge-memory');
  var dangerGroup = document.getElementById('gallery-editor-danger-group');
  var activeStory = null;
  var activePhoto = null;
  var editingStory = null;
  var activeDraftId = null;
  var partiallyCreatedFolder = null;
  var originalBody = '';
  var queuedPhotos = [];
  var busy = false;

  // ---------- 本地草稿存储（IndexedDB 存文字+照片，不可用时降级到 localStorage 仅存文字） ----------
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
      // 如果之前在降级存储里有过同 id 草稿，清掉避免旧数据干扰
      var fb = readFallbackDrafts().filter(function (d) { return d && d.id !== draft.id; });
      if (fb.length !== readFallbackDrafts().length) writeFallbackDrafts(fb);
      return { photosSaved: true };
    } catch (e) {
      var textOnly = {
        id: draft.id,
        editingFolder: draft.editingFolder || null,
        date: draft.date || '',
        title: draft.title || '',
        body: draft.body || '',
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
    addButton.textContent = drafts.length ? '添加回忆 ＋（' + drafts.length + ' 个草稿）' : '添加回忆 ＋';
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
  function renderQueuedPhotos() {
    previews.replaceChildren();
    previews.hidden = !queuedPhotos.length;
    var invalidCount = queuedPhotos.filter(function (item) { return item.reason; }).length;
    fileStatus.textContent = invalidCount ? invalidCount + ' 张照片无法上传。请点红色卡片右上角的 × 移除。' : '';
    queuedPhotos.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'gallery-editor-preview' + (item.reason ? ' is-invalid' : '');
      var image;
      if (item.url) {
        image = document.createElement('img');
        image.src = item.url;
        image.alt = '';
      } else {
        image = document.createElement('div');
        image.className = 'gallery-editor-preview-empty';
        image.textContent = '无法预览';
      }
      var name = document.createElement('span');
      name.textContent = item.file.name + ' · ' + (Math.ceil(item.file.size / 1048576 * 100) / 100).toFixed(2) + ' MB';
      name.title = item.file.name;
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', '移除待上传照片 ' + item.file.name);
      remove.addEventListener('click', function () {
        if (busy) return;
        queuedPhotos.splice(queuedPhotos.indexOf(item), 1);
        if (item.url) URL.revokeObjectURL(item.url);
        renderQueuedPhotos();
      });
      card.append(image, name);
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
  // 保存/删除后不再整页刷新：重拉数据再重绘，滚动位置、弹窗、正在看的照片都不会丢。
  // app.js 挂出 window.storyRefreshGallery；万一没挂上（老页面缓存），退回整页刷新。
  async function refreshAfterChange() {
    if (typeof window.storyRefreshGallery === 'function') {
      try {
        await window.storyRefreshGallery();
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
        (entry.hidden || !liveStories.some(function (story) { return story.event.folder === entry.folder; }));
    });
    hiddenEntries.hidden = !rows.length;
    if (!rows.length) return;
    var heading = document.createElement('p');
    heading.textContent = '已移出或待补照片的回忆';
    hiddenEntries.appendChild(heading);
    rows.forEach(function (entry) {
      var item = document.createElement('div');
      item.className = 'gallery-hidden-item';

      var info = document.createElement('span');
      info.className = 'gallery-hidden-info';
      var stateText = entry.hidden ? '已移出' : '待补照片';
      info.textContent = (entry.memory_date || entry.folder) + ' · ' + entry.title + ' (' + stateText + ')';
      info.title = info.textContent;
      item.appendChild(info);

      var actions = document.createElement('div');
      actions.className = 'gallery-hidden-actions';

      if (entry.hidden) {
        actions.appendChild(makeRestoreButton(
          '恢复',
          function () {
            return sync.saveGalleryEntry({
              folder: entry.folder,
              title: entry.title,
              body: entry.body,
              hidden: false,
              author: entry.author,
              memory_date: entry.memory_date
            });
          }
        ));
      } else {
        var button = document.createElement('button');
        button.className = 'gallery-restore';
        button.type = 'button';
        button.textContent = '补传照片';
        button.addEventListener('click', function () {
          openEditor({ event: { folder: entry.folder, title: entry.title, text: entry.body, author: entry.author, memoryDate: entry.memory_date }, photos: [] });
        });
        actions.appendChild(button);
      }

      var purgeButton = document.createElement('button');
      purgeButton.className = 'gallery-purge';
      purgeButton.type = 'button';
      purgeButton.textContent = '彻底删除';
      purgeButton.addEventListener('click', async function () {
        if (busy) return;
        if (!confirm('确定彻底删除回忆【' + entry.title + '】吗？\n所有照片和文字将被永久删除，不可恢复。')) return;
        busy = true;
        purgeButton.disabled = true;
        status.textContent = '正在彻底删除…';
        try {
          await sync.purgeGalleryMemory(entry.folder);
          liveGallery.entries = liveGallery.entries.filter(function (e) { return e.folder !== entry.folder; });
          liveGallery.photos = liveGallery.photos.filter(function (p) { return p.folder !== entry.folder; });
          showHiddenEntries();
          status.textContent = '已彻底删除回忆【' + entry.title + '】';
          busy = false;
        } catch (error) {
          fail(error);
          purgeButton.disabled = false;
          busy = false;
        }
      });
      actions.appendChild(purgeButton);

      item.appendChild(actions);
      hiddenEntries.appendChild(item);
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
              author: matchedEntry.author,
              memoryDate: matchedEntry.memory_date
            },
            photos: []
          };
        }
      }
      if (matchedStory) {
        editingStory = matchedStory;
        originalBody = matchedStory.event.text || '';
        title.textContent = '编辑回忆';
        fileHint.textContent = '可一次选择多张，上传前会自动压缩；支持 JPG、PNG、WebP，单张最大 10 MB。';
        hiddenEntries.hidden = true;
        hiddenPhotos.hidden = false;
        showHiddenPhotos(matchedStory.event.folder);
      }
    }
    activeDraftId = draft.id;
    partiallyCreatedFolder = null;
    if (draft.date) dateInput.value = draft.date;
    nameInput.value = draft.title || '';
    bodyInput.value = draft.body || '';
    clearQueuedPhotos();
    var restoredPhotos = Array.isArray(draft.photos) ? draft.photos : [];
    restoredPhotos.forEach(function (photo) {
      if (!photo || !photo.blob) return;
      var file = fileFromStoredPhoto(photo);
      var supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
      queuedPhotos.push({
        file: file,
        url: supported ? URL.createObjectURL(file) : '',
        reason: !supported ? '格式不支持' : file.size > 10485760 ? '超过 10 MB' : ''
      });
    });
    renderQueuedPhotos();
    status.textContent = restoredPhotos.length
      ? '已恢复本地草稿（含 ' + restoredPhotos.length + ' 张照片），可直接点“保存并同步”。'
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
      if (photoCount) label += '（' + photoCount + ' 张照片）';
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
    activeDraftId = null;
    partiallyCreatedFolder = null;
    setBusyState(false);
    form.reset();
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
    title.textContent = story ? '编辑回忆' : '添加回忆';
    dateInput.disabled = false;
    dateInput.value = story ? story.event.memoryDate || dateFromFolder(story.event.folder) : new Date().toLocaleDateString('sv-SE');
    nameInput.value = story ? story.event.title : '';
    bodyInput.closest('label').hidden = false;
    // 这里编辑的是"这段回忆"的正文（story_gallery_entries.body），也就是卡片和时间线上显示的那段话。
    // 以前这个框读写的是"我记得的"（memory_perspectives），于是改完卡片纹丝不动——
    // 同一个字段两个写入口，正是 P3-8 说的问题。现在编辑器只写正文，
    // "我记得的"只在那条回忆的详情弹窗里写，各管各的。
    originalBody = story ? (story.event.text || '') : '';
    bodyInput.value = originalBody;
    fileHint.textContent = story
      ? '可一次选择多张，上传前会自动压缩；支持 JPG、PNG、WebP，单张最大 10 MB。'
      : '新回忆至少添加一张照片。上传前会自动压缩；支持 JPG、PNG、WebP，单张最大 10 MB。';
    hiddenEntries.hidden = Boolean(story);
    hiddenPhotos.hidden = !story;
    if (story) showHiddenPhotos(story.event.folder);
    else showHiddenEntries();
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
          var file = validPhotos[i].file;
          var blob = await cloneFileToBlob(file);
          storedPhotos.push({ name: file.name, type: file.type, size: file.size, blob: blob });
        }
        var targetFolder = editingStory ? editingStory.event.folder : partiallyCreatedFolder;
        var draftId = activeDraftId || currentDraftId();
        var draft = {
          id: draftId,
          editingFolder: targetFolder || null,
          date: dateInput.value,
          title: nameInput.value.trim(),
          body: bodyInput.value,
          photos: storedPhotos,
          updatedAt: Date.now()
        };
        var saved = await putLocalDraft(draft);
        activeDraftId = draftId;
        await renderLocalDrafts();
        await refreshAddButtonBadge();
        if (!saved.photosSaved && storedPhotos.length) {
          status.textContent = '已暂存文字到本地（当前浏览器不支持离线缓存照片，照片请稍后重选）。';
        } else {
          var photoNote = storedPhotos.length ? '（含 ' + storedPhotos.length + ' 张照片）' : '';
          var skipNote = skippedCount ? '；已忽略 ' + skippedCount + ' 张无法上传的照片' : '';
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
      var supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
      queuedPhotos.push({
        file: file,
        url: supported ? URL.createObjectURL(file) : '',
        reason: !supported ? '格式不支持' : file.size > 10485760 ? '超过 10 MB' : ''
      });
    });
    filesInput.value = '';
    renderQueuedPhotos();
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy || !sync.getRole() || (editingStory && !canEditStory(editingStory))) return;
    if (queuedPhotos.some(function (item) { return item.reason; })) {
      status.textContent = '请先移除标红的照片，再保存。';
      return;
    }
    var files = queuedPhotos.map(function (item) { return item.file; });
    if (!editingStory && !files.length) { status.textContent = '请先选择至少一张照片。'; return; }
    var folder = editingStory ? editingStory.event.folder : folderFromDate(dateInput.value);
    if (!editingStory && liveGallery.entries.some(function (entry) { return entry.folder === folder; })) {
      status.textContent = '这一天已有回忆。请打开对应回忆编辑，或先恢复已移出的回忆。';
      return;
    }
    var entry = { folder: folder, memory_date: dateInput.value, title: nameInput.value.trim(), body: bodyInput.value.trim(), hidden: false,
      author: editingStory ? (editingStory.event.author || '大大布') : sync.getRole() };
    if (!entry.title) { status.textContent = '请填写标题。'; return; }
    setBusyState(true);
    var uploaded = 0;
    try {
      status.textContent = '正在保存回忆…';
      if (!editingStory || files.length || entry.title !== editingStory.event.title ||
          entry.body !== originalBody ||
          entry.memory_date !== (editingStory.event.memoryDate || dateFromFolder(folder))) {
        await sync.saveGalleryEntry(entry);
      }
      for (var i = 0; i < files.length; i++) {
        status.textContent = '正在上传第 ' + (i + 1) + ' / ' + files.length + ' 张照片…';
        await sync.uploadGalleryPhoto(folder, files[i]);
        var uploadedItem = queuedPhotos.find(function (item) { return item.file === files[i]; });
        if (uploadedItem) {
          queuedPhotos.splice(queuedPhotos.indexOf(uploadedItem), 1);
          if (uploadedItem.url) URL.revokeObjectURL(uploadedItem.url);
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
      if (!editingStory && uploaded === 0) {
        try { await sync.deleteGalleryEntry(folder); } catch (cleanupError) {}
      } else if (!editingStory && uploaded > 0) {
        partiallyCreatedFolder = folder;
      }
      fail(error);
      if (uploaded) status.textContent += '；已有 ' + uploaded + ' 张上传成功，其余可点“暂存到本地”或刷新后补传。';
      setBusyState(false);
    }
  });

  removePhotoButton.addEventListener('click', async function () {
    if (!canEditStory(activeStory) || !activePhoto || busy) return;
    var story = activeStory;
    var photo = activePhoto;
    if (story.photos.length === 1) { alert('这是最后一张照片。请先添加新照片，或移除整段回忆。'); return; }
    if (!confirm('确定移除这张照片？')) return;
    busy = true;
    removePhotoButton.disabled = true;
    try {
      if (photo.staticSrc) await sync.setStaticGalleryPhotoHidden(story.event.folder, photo.staticSrc, true);
      else await sync.deleteGalleryPhoto({ id: photo.uploadId, storage_path: photo.storagePath, thumb_path: photo.thumbPath });
      await refreshAfterChange();
      busy = false;
      removePhotoButton.disabled = false;
    } catch (error) {
      alert('照片移除失败：' + errorText(error));
      busy = false;
      removePhotoButton.disabled = false;
    }
  });

  removeMemoryButton.addEventListener('click', async function () {
    if (!canEditStory(activeStory) || busy) return;
    if (!confirm('确定将整段回忆移出展示？之后可以从“添加回忆”里恢复。')) return;
    busy = true;
    removeMemoryButton.disabled = true;
    try {
      await sync.saveGalleryEntry({
        folder: activeStory.event.folder,
        title: activeStory.event.title,
        body: activeStory.event.text,
        author: activeStory.event.author || '大大布',
        hidden: true
      });
      if (dialog.open) dialog.close();
      if (window.closeMemoryModal) window.closeMemoryModal();
      await refreshAfterChange();
      busy = false;
      removeMemoryButton.disabled = false;
    } catch (error) {
      alert('回忆移除失败：' + errorText(error));
      busy = false;
      removeMemoryButton.disabled = false;
    }
  });

  if (purgeMemoryButton) {
    purgeMemoryButton.addEventListener('click', async function () {
      if (!canEditStory(activeStory) || busy) return;
      var story = activeStory;
      if (!confirm('确定彻底删除回忆【' + story.event.title + '】吗？\n该回忆包含的所有照片和文字都将被永久删除，不可恢复。')) return;
      busy = true;
      purgeMemoryButton.disabled = true;
      removeMemoryButton.disabled = true;
      status.textContent = '正在彻底删除回忆…';
      try {
        await sync.purgeGalleryMemory(story.event.folder);
        // 回忆已经没了，先把详情弹窗和编辑弹窗关掉再刷新，避免界面挂着已删除的数据
        if (window.closeMemoryModal) window.closeMemoryModal();
        if (dialog.open) dialog.close();
        await refreshAfterChange();
        busy = false;
        purgeMemoryButton.disabled = false;
        removeMemoryButton.disabled = false;
        status.textContent = '';
      } catch (error) {
        alert('彻底删除失败：' + errorText(error));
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
