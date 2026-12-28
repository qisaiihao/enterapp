const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { deferred, drain } = require('./test-splash-startup.cjs');
process.env.NODE_ENV = 'production';
const { createRenderer, h, nextTick } = require('vue');

const root = path.join(__dirname, '..');
const storage = new Map();
let stack = [];
let instance;
let navigations = 0;
let intercepted = 0;
let saveRequests = 0;
let workingDraftWrites = 0;
let finishSave;
let failSave;
let savedDraft;
let previewInstance;
const previewApps = [];
const keyboardListeners = new Set();
const plus = { os: { name: 'iOS' } };
const lifecycleEvents = [];
const navigationEvents = [];
const callbackErrors = [];
const postRequests = [];
function requestPost(data, editingPostId = '') {
  const request = deferred();
  postRequests.push({ ...request, data, editingPostId });
  return request.promise;
}
const copy = value => JSON.parse(JSON.stringify(value));
const draftKeys = ['publish_working_draft_v1', 'publish_draft', 'editing_draft', 'preview_post'];
const uni = {
  showModal() { throw new Error('Expected the page overlay host'); },
  showActionSheet() {}, showLoading() {}, hideLoading() {}, showToast() {},
  pageScrollTo() {},
  onKeyboardHeightChange: listener => keyboardListeners.add(listener),
  offKeyboardHeightChange: listener => keyboardListeners.delete(listener),
  getStorageSync: key => storage.get(key),
  // Real uni-app storage serializes the value rather than retaining Vue proxies.
  setStorageSync(key, value) {
    if (key === 'publish_working_draft_v1') workingDraftWrites += 1;
    storage.set(key, copy(value));
  },
  removeStorageSync: key => storage.delete(key),
  navigateBack(options = {}) {
    // App/H5 call onBackPress synchronously, including navigation from modal callbacks.
    // Like uni-app, an intercepted navigateBack still reports success.
    if (stack.at(-1)?.route === 'pages-publish/add/add' && backPress('navigateBack')) intercepted += 1;
    else {
      navigations += 1;
      navigationEvents.push({ type: 'navigateBack', delta: options.delta || 1 });
      exitPages(options.delta || 1);
      if (stack.at(-1)?.route === 'pages-publish/add/add') page.onShow.call(stack.at(-1).$vm);
    }
    options.success?.({ errMsg: 'navigateBack:ok' });
  },
  navigateTo(options) {
    assert.equal(options.url, '/pages-publish/preview/preview');
    hideEditor();
    const app = renderer.createApp({
      data: preview.data, computed: preview.computed, methods: preview.methods,
      render: () => null
    });
    previewInstance = app.mount({});
    previewApps.push(app);
    stack.push({ route: 'pages-publish/preview/preview', $vm: previewInstance });
    preview.onLoad.call(previewInstance);
    options.success?.({ eventChannel: { emit() {} } });
  },
  switchTab(options) {
    navigations += 1;
    navigationEvents.push({ type: 'switchTab', url: options.url });
    exitPages(stack.length - 1);
  },
  redirectTo(options) {
    navigations += 1;
    navigationEvents.push({ type: 'redirectTo', url: options.url });
    exitPages(1);
    stack.push({ route: options.url });
  }
};
const globals = {
  uni, plus, getCurrentPages: () => stack, getApp: () => ({ globalData: { openid: 'test-user' } }),
  setTimeout, clearTimeout,
  console: { log() {}, warn() {}, error: (...args) => callbackErrors.push(args) }
};

function namedModule(file, bindings = {}) {
  let source = fs.readFileSync(path.join(root, file), 'utf8');
  const nodes = parse(source, { sourceType: 'module' }).program.body;
  const names = nodes
    .filter(node => node.type === 'ExportNamedDeclaration')
    .flatMap(node => node.declaration.id ? [node.declaration.id.name]
      : node.declaration.declarations.map(item => item.id.name));
  for (const node of nodes.filter(node => node.type === 'ImportDeclaration').reverse()) {
    source = source.slice(0, node.start) + source.slice(node.end);
  }
  const context = { ...globals, ...bindings, module: { exports: {} } };
  vm.runInNewContext(source.replace(/^export /gm, '') +
    `\nmodule.exports = { ${names.join(',')} };`, context, { filename: file });
  return context.module.exports;
}

const overlays = namedModule('utils/appOverlay.js');
const typography = namedModule('utils/poemTypography.js');
const pure = namedModule('pages-publish/add/addPure.js', typography);
const publishDraft = namedModule('utils/publishDraft.js');
function component(file) {
  let source = fs.readFileSync(path.join(root, file), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const imports = parse(source, { sourceType: 'module' }).program.body
    .filter(node => node.type === 'ImportDeclaration');
  const bindings = {};
  for (const node of imports) {
    for (const specifier of node.specifiers) {
      bindings[specifier.local.name] = () => {};
    }
  }
  for (const node of imports.reverse()) source = source.slice(0, node.start) + source.slice(node.end);
  const context = {
    ...globals, ...bindings, ...pure, ...overlays, ...publishDraft, ...typography,
    discussionBuildGroups: pure.buildDiscussionSentenceGroups,
    colorPalettes: [], poemLines: [], tagCategories: [], module: { exports: {} },
    attachPoemDisplayFields: post => post,
    getRecentActivities: () => Promise.resolve({ activities: [] }),
    getActiveAccountId: () => 'test-user',
    contentAudit: data => requestPost(data),
    updatePostContent: (id, { data }) => requestPost(data, id),
    getMountainPoems: async () => [{ author: '已知作者' }],
    checkDuplicatePoemApi: async () => ({ isDuplicate: true, duplicateCount: 1 }),
    saveDraftApi(data) {
      saveRequests += 1;
      savedDraft = copy(data);
      return new Promise((resolve, reject) => { finishSave = resolve; failSave = reject; });
    }
  };
  vm.runInNewContext(source.replace('export default', 'module.exports ='), context, { filename: file });
  return context.module.exports;
}

const page = component('pages-publish/add/add.vue');
const preview = component('pages-publish/preview/preview.vue');
const dialog = { ...component('components/overlay/AppDialog.vue'), render: () => null };
const host = {
  ...component('components/app-overlay-host/app-overlay-host.vue'),
  render() {
    if (!this.request) return null;
    return h(dialog, {
      key: this.requestId, visible: true,
      showCancel: this.request.options.showCancel !== false,
      onCancel: this.cancel, onConfirm: this.confirm
    });
  }
};
const renderer = createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode() {}, nextSibling() {}
});
function backPress(from, editor = stack.at(-1)?.$vm || instance) {
  const event = { from };
  overlays.appOverlayPageMixin.onBackPress.call(editor, event);
  return page.onBackPress.call(editor, event);
}
function hideEditor(editor = instance) {
  lifecycleEvents.push({ phase: 'hide', isPublished: editor.isPublished });
  overlays.appOverlayPageMixin.onHide.call(editor);
  page.onHide.call(editor);
}
function exitPages(count) {
  while (count-- > 0 && stack.length > 1) {
    const entry = stack.at(-1);
    if (entry.route === 'pages-publish/add/add') {
      hideEditor(entry.$vm);
      lifecycleEvents.push({ phase: 'unload', isPublished: entry.$vm.isPublished });
      overlays.appOverlayPageMixin.onUnload.call(entry.$vm);
      page.onUnload.call(entry.$vm);
    }
    stack.pop();
  }
}
function mount(state = {}, { preserveStorage = false } = {}) {
  if (!preserveStorage) {
    navigations = intercepted = saveRequests = workingDraftWrites = 0;
    callbackErrors.length = 0;
    postRequests.length = 0;
    lifecycleEvents.length = 0;
    navigationEvents.length = 0;
    savedDraft = null;
    storage.clear();
  }
  const app = renderer.createApp({
    data: page.data, computed: page.computed,
    methods: {
      ...page.methods,
      setData(data) { Object.assign(this.$data, data); },
      checkCanPublish() {}
    },
    render() { return h(host, { ref: 'overlayHost' }); }
  });
  instance = app.mount({});
  Object.assign(instance.$data, state);
  stack = [{ route: 'pages/index/index' }, { route: 'pages-publish/add/add', $vm: instance }];
  overlays.appOverlayPageMixin.onLoad.call(instance);
  // The minimal renderer has no uni-app page metadata at mount time.
  const overlayHost = instance.$refs.overlayHost;
  overlayHost.releaseHost();
  overlayHost.overlayOwner = instance;
  overlayHost.releaseHost = overlays.registerOverlayHost(instance, request => {
    overlayHost.activeRequest = request;
    overlayHost.request = request ? { kind: request.kind, options: request.options } : null;
    overlayHost.requestId += 1;
  });
  return { app, overlayHost };
}

async function settle() {
  for (let i = 0; i < 8; i += 1) await nextTick();
}
function editableState(editor) {
  return copy(Object.fromEntries([
    'content', 'title', 'author', 'customTag', 'imageList', 'selectedTags', 'blocks',
    'seriesBlocks', 'highlightLines', 'highlightSentence', 'highlightSelectedLineIndices'
  ].map(key => [key, editor[key]])));
}
function assertEditorEmpty(label, editor = instance) {
  assert.equal(editor.hasContent(), false, `${label}: no unfinished content`);
  for (const field of ['content', 'title', 'author', 'customTag', 'highlightSentence']) {
    assert.equal(editor[field], '', `${label}: ${field} input cleared`);
  }
  for (const field of ['imageList', 'selectedTags', 'highlightLines', 'highlightSelectedLineIndices']) {
    assert.equal(editor[field].length, 0, `${label}: ${field} cleared`);
  }
  assert.equal(editor.blocks.some(block => !!block.text?.trim()), false, `${label}: discussion inputs cleared`);
  assert.equal(editor.seriesBlocks.some(block => !!(block.content?.trim() || block.subtitle?.trim())), false,
    `${label}: series inputs cleared`);
  assert.equal(editor.workingDraftSaveTimer, null, `${label}: pending autosave canceled`);
}
function assertDraftsCleared(label) {
  for (const key of draftKeys) assert.equal(storage.has(key), false, `${label}: ${key} stays cleared`);
}
function closeApps(app) {
  for (const previewApp of previewApps.splice(0)) previewApp.unmount();
  if (app) app.unmount();
}
function assertReopensEmpty(app, label, loadOptions = {}) {
  closeApps(app);
  const reopened = mount({}, { preserveStorage: true });
  assert.equal(instance.loadDraft(loadOptions), false, `${label}: reopening cannot restore previous input`);
  assert.equal(instance.loadEditingDraft(), false, `${label}: no stale editing draft`);
  assertEditorEmpty(`${label}: reopened editor`);
  reopened.app.unmount();
}
function richState(overrides = {}) {
  return {
    content: '上次输入的正文', title: '上次标题', author: '上次作者', customTag: '待添加标签',
    imageList: [{ previewUrl: '/tmp/previous-image.png', tempFilePath: '/tmp/previous-image.png' }],
    selectedTags: ['旧标签'], blocks: [{ type: 'content', text: '讨论正文' }, { type: 'quote', text: '引用诗句' }],
    seriesBlocks: [{ id: 'old-series', subtitle: '第一首', content: '第一首诗', highlightSentence: '第一首诗', highlightLines: ['第一首诗'] }],
    highlightLines: ['上次高光'], highlightSentence: '上次高光', highlightSelectedLineIndices: [0],
    ...overrides
  };
}

async function checkExit(label, trigger, action, state = { content: '未完成的诗歌' }) {
  const { app, overlayHost } = mount(state);
  instance.saveWorkingDraft();
  instance.scheduleWorkingDraftSave();
  trigger();
  await nextTick();
  assert.equal(overlayHost.request.options.title, '保存草稿', `${label}: draft prompt`);
  if (action === 'back') {
    assert.equal(backPress('backbutton'), true, 'physical back handles the draft dialog once');
  } else {
    // Emit from the real dialog before Vue has unmounted its back-key listener.
    overlayHost.$.subTree.component.proxy.answer(action);
  }
  if (action === 'confirm') {
    assert.equal(saveRequests, 1);
    assert.equal(navigations, 0, 'wait for the draft to finish saving');
    finishSave({});
  }
  await settle();
  assert.equal(navigations, 1, `${label}: returns to the previous page once`);
  assert.equal(intercepted, 0, `${label}: completed dialog cannot swallow navigateBack`);
  assert.equal(stack.at(-1).route, 'pages/index/index');
  assert.equal(overlayHost.request, null, `${label}: no repeated draft prompt`);
  if (action !== 'confirm') {
    assert.equal(saveRequests, 0);
  }
  assertEditorEmpty(label);
  assertDraftsCleared(label);
  assert.deepEqual(callbackErrors, []);
  assertReopensEmpty(app, label);
}

async function checkPublished(label, state, { fromPreview = true, redirectToPostDetail = false, previewTitle } = {}) {
  const { app } = mount(state);
  assert.equal(instance.saveWorkingDraft(), true, `${label}: initial draft exists`);
  storage.set('publish_draft', copy(instance.buildWorkingDraftData()));
  storage.set('editing_draft', copy(instance.buildWorkingDraftData()));
  instance.scheduleWorkingDraftSave();
  if (fromPreview) {
    instance.goToPreview();
    assert.equal(stack.at(-1).route, 'pages-publish/preview/preview');
    assert.equal(previewInstance.getAddPageVm(), instance, `${label}: real editor found from page stack`);
    const previewSession = instance.draftSessionId;
    const previewRevision = instance.draftRevision;
    if (previewTitle !== undefined) {
      previewInstance.onTitleInput({ detail: { value: previewTitle } });
      assert.equal(instance.title, previewTitle, `${label}: preview title input updates the editor`);
    }
    let submittedData;
    previewInstance.executePublish = data => { submittedData = copy(data); };
    previewInstance.goToPublish();
    assert.ok(submittedData, `${label}: publish action reaches execution without a cloud request`);
    assert.equal(previewInstance._submittedDraftSessionId, instance.draftSessionId,
      `${label}: submit captures the current draft session`);
    assert.equal(typeof previewInstance._submittedDraftRevision, 'number', `${label}: submission captures a numeric revision`);
    assert.equal(previewInstance._submittedDraftRevision, instance.draftRevision,
      `${label}: submit captures the current draft revision`);
    if (previewTitle !== undefined) {
      assert.equal(instance.draftSessionId, previewSession, `${label}: changed title keeps the editing session`);
      assert.ok(instance.draftRevision > previewRevision, `${label}: changed title advances the submitted revision`);
      assert.equal(submittedData.title, previewTitle, `${label}: submitted payload contains the changed title`);
      assert.equal(previewInstance.post.editData.draftSessionId, previewSession,
        `${label}: original preview snapshot keeps the same session`);
      assert.equal(previewInstance.post.editData.draftRevision, previewRevision,
        `${label}: submission captures a newer revision than the original preview snapshot`);
    }
    // The preview navigation hides add once while editing. Only inspect the
    // lifecycle calls made after the successful publication below.
    lifecycleEvents.length = 0;
    instance.scheduleWorkingDraftSave();
    previewInstance.publishSuccess({ _id: 'published-post', redirectToPostDetail });
    if (redirectToPostDetail) {
      assert.equal(navigationEvents[0].type, 'redirectTo');
      // redirectTo removes preview first; leaving the detail later unloads add.
      uni.switchTab({ url: '/pages/index/index' });
    }
  } else {
    storage.set('preview_post', { content: state.content });
    instance.publishSuccess({ _id: 'published-post' });
  }
  await settle();
  assert.equal(instance.isPublished, true, `${label}: editor knows publication succeeded`);
  assert.deepEqual(lifecycleEvents.map(event => event.phase), ['hide', 'unload'], `${label}: navigation runs both lifecycles`);
  assert.equal(lifecycleEvents.every(event => event.isPublished), true, `${label}: publish flag precedes page lifecycle`);
  assertEditorEmpty(label);
  assertDraftsCleared(label);
  assert.equal(intercepted, 0, `${label}: publication does not reopen the save dialog`);
  if (state.isActivityMode && state.fromAdminActivity) {
    assert.deepEqual(navigationEvents[0], { type: 'navigateBack', delta: 2 }, `${label}: returns to activity administration`);
  } else if (fromPreview && !redirectToPostDetail) {
    assert.deepEqual(navigationEvents[0], { type: 'switchTab', url: '/pages/index/index' });
  }
  assert.deepEqual(callbackErrors, []);
  assertReopensEmpty(app, label, { isActivityMode: !!state.isActivityMode, activityId: state.activityId || '' });
}

async function checkForegroundPublish({ image = false, edit = false, duplicate = false } = {}) {
  const editingPostId = edit ? 'existing-post' : '';
  const { app } = mount(richState({
    publishMode: duplicate ? 'poem' : 'normal', isOriginal: false,
    isEditMode: edit, editingPostId,
    imageList: image ? [{ compressedPath: 'preview.jpg' }] : []
  }));
  instance.goToPreview();
  const uploads = [], failures = [];
  let modal;
  const release = overlays.registerOverlayHost(previewInstance, request => { modal = request; });
  previewInstance.uploadFile = () => {
    const upload = deferred();
    uploads.push(upload);
    return upload.promise;
  };
  previewInstance.publishFail = error => failures.push(error.message);
  const tap = async () => { previewInstance.goToPublish(); await drain(); };
  await tap();
  if (duplicate) {
    assert.equal(modal?.options.title, '发现重复诗歌');
    overlays.answerOverlay(previewInstance, modal, 'cancel');
    await drain();
    assert.equal(postRequests.length, 0, 'cancelling the duplicate prompt does not submit');
    await tap();
    assert.equal(modal?.options.title, '发现重复诗歌');
    overlays.answerOverlay(previewInstance, modal, 'confirm');
    await drain();
  }
  if (image) {
    await tap();
    assert.equal(uploads.length, 1, 'tapping during upload starts no second upload');
    assert.equal(postRequests.length, 0);
    uploads[0].reject(new Error('upload offline'));
    await drain();
    assert.deepEqual(failures, ['upload offline']);
    await tap();
    assert.equal(uploads.length, 2, 'failed upload can be retried');
    uploads[1].resolve({ fileID: 'cloud://preview' });
    await drain();
  }
  assert.equal(postRequests.length, 1);
  assert.equal(postRequests[0].editingPostId, editingPostId);
  if (image) assert.equal(postRequests[0].data.fileIDs[0], 'cloud://preview');
  await tap();
  assert.equal(postRequests.length, 1, 'tapping while awaiting create or edit does not resubmit');
  assert.equal(uploads.length, image ? 2 : 0, 'no repeat upload during database write');
  previewInstance.publishAnonymously();
  assert.equal(modal, null, 'in-flight submit cannot open another confirmation dialog');
  if (!image && !duplicate) {
    postRequests[0].reject(new Error('write offline'));
    await drain();
    assert.deepEqual(failures, ['write offline']);
    await tap();
    assert.equal(postRequests.length, 2, 'failed database write can be retried');
  }
  postRequests.at(-1).resolve({ success: true, postId: 'created-post' });
  await drain();
  assert.equal(navigations, 1, 'successful foreground submit navigates once');
  release();
  closeApps(app);
}

async function checkLatePublication(label, { unloadEditor = false, startNewDraft = false } = {}) {
  const { app } = mount(richState());
  const sourceEditor = instance;
  const sourceSession = sourceEditor.draftSessionId;
  assert.equal(typeof sourceSession, 'string', `${label}: editor has a draft session`);
  assert.ok(sourceSession, `${label}: draft session is nonempty`);
  sourceEditor.saveWorkingDraft();
  storage.set('publish_draft', copy(sourceEditor.buildWorkingDraftData()));
  storage.set('editing_draft', copy(sourceEditor.buildWorkingDraftData()));
  sourceEditor.goToPreview();
  assert.equal(storage.get('publish_working_draft_v1').draftSessionId, sourceSession,
    `${label}: autosave identifies the source session`);
  assert.equal(storage.get('preview_post').editData.draftSessionId, sourceSession,
    `${label}: preview snapshot identifies the source session`);
  const pendingPreview = previewInstance;
  // The request keeps its original callback while navigation changes the stack.
  const finishPublish = () => pendingPreview.publishSuccess({ _id: 'late-published-post' });
  pendingPreview.goBack();
  await settle();
  assert.equal(stack.at(-1).$vm, sourceEditor, `${label}: return reaches the source editor`);
  assert.equal(sourceEditor.isPublished, false, `${label}: request has not completed yet`);

  if (unloadEditor) {
    uni.switchTab({ url: '/pages/index/index' });
    assert.equal(stack.some(entry => entry.$vm === sourceEditor), false, `${label}: source editor left the stack`);
    assert.equal(storage.has('publish_working_draft_v1'), true, `${label}: unload retains pending content`);
    app.unmount();
  }

  let newApp;
  let newEditor;
  let expectedNewState;
  if (startNewDraft) {
    assert.equal(unloadEditor, true, `${label}: a new editor follows the old editor's unload`);
    ({ app: newApp } = mount(richState({ content: '新的未发布正文', title: '新草稿标题' }), { preserveStorage: true }));
    newEditor = instance;
    assert.notEqual(newEditor.draftSessionId, sourceSession, `${label}: reopened editor receives a new session`);
    newEditor.saveWorkingDraft();
    const newDraft = copy(newEditor.buildWorkingDraftData());
    storage.set('publish_draft', copy(newDraft));
    storage.set('editing_draft', copy(newDraft));
    storage.set('preview_post', { content: newDraft.content, editData: copy(newDraft) });
    newEditor.scheduleWorkingDraftSave();
    expectedNewState = editableState(newEditor);
  }

  finishPublish();
  await settle();
  assert.equal(pendingPreview.getAddPageVm(), sourceEditor, `${label}: success retains the original editor`);
  assert.equal(sourceEditor.isPublished, true, `${label}: original editor receives publication result`);
  assertEditorEmpty(`${label}: original editor`, sourceEditor);
  assert.equal(intercepted, 0, `${label}: completed publication does not reopen the draft dialog`);
  assert.deepEqual(callbackErrors, []);

  if (newEditor) {
    assert.equal(newEditor.isPublished, false, `${label}: new editor remains unpublished`);
    assert.deepEqual(editableState(newEditor), expectedNewState, `${label}: new inputs remain intact`);
    for (const key of draftKeys) {
      const draft = storage.get(key);
      const data = key === 'preview_post' ? draft?.editData : draft;
      assert.equal(data?.draftSessionId, newEditor.draftSessionId, `${label}: ${key} belongs to the new session`);
      assert.equal(data?.draftRevision, newEditor.draftRevision, `${label}: ${key} retains the new revision`);
      assert.equal(data?.content, expectedNewState.content, `${label}: ${key} retains the new content`);
    }
    closeApps(newApp);
    const reopened = mount({}, { preserveStorage: true });
    assert.equal(instance.loadDraft(), true, `${label}: new draft remains recoverable`);
    assert.deepEqual(editableState(instance), expectedNewState, `${label}: recovery restores the new draft`);
    reopened.app.unmount();
  } else {
    assertDraftsCleared(label);
    assertReopensEmpty(unloadEditor ? null : app, label);
  }
}

async function checkLatePublicationAfterSourceEdit() {
  const label = 'old publish response preserves later edits in the same editor';
  const { app } = mount(richState());
  const sourceEditor = instance;
  sourceEditor.saveWorkingDraft();
  sourceEditor.goToPreview();
  const pendingPreview = previewInstance;
  const submittedSession = pendingPreview.post.editData.draftSessionId;
  const submittedRevision = pendingPreview.post.editData.draftRevision;
  pendingPreview.goBack();
  sourceEditor.onContentInput({ detail: { value: '返回后继续写的新正文', cursor: 10 } });
  assert.equal(sourceEditor.saveWorkingDraft(), true, `${label}: later edits are saved`);
  const newSession = sourceEditor.draftSessionId;
  const newRevision = sourceEditor.draftRevision;
  const expected = editableState(sourceEditor);
  assert.equal(newSession, submittedSession, `${label}: content changes keep the editing session`);
  assert.ok(newRevision > submittedRevision, `${label}: content changes advance the draft revision`);

  pendingPreview.publishSuccess({ _id: 'late-published-post' });
  await settle();
  assert.equal(sourceEditor.isPublished, false, `${label}: later edits remain unpublished`);
  assert.deepEqual(editableState(sourceEditor), expected, `${label}: later inputs remain intact`);
  assert.equal(storage.get('publish_working_draft_v1')?.draftSessionId, newSession,
    `${label}: saved draft keeps the editing session`);
  assert.equal(storage.get('publish_working_draft_v1')?.draftRevision, newRevision,
    `${label}: saved draft keeps the later revision`);
  assert.equal(storage.get('publish_working_draft_v1')?.content, expected.content,
    `${label}: saved draft keeps the later content`);
  assert.equal(sourceEditor.saveWorkingDraft(), true, `${label}: later edits can still autosave`);
  assert.equal(intercepted, 0, `${label}: late response does not open a draft dialog`);
  assert.deepEqual(callbackErrors, []);

  closeApps(app);
  const reopened = mount({}, { preserveStorage: true });
  assert.equal(instance.loadDraft(), true, `${label}: later edits remain recoverable`);
  assert.equal(instance.draftRevision, newRevision, `${label}: recovery retains the later revision`);
  assert.deepEqual(editableState(instance), expected, `${label}: recovery restores the later inputs`);
  reopened.app.unmount();
}

async function checkLatePublicationAfterDraftRestore() {
  const label = 'late publish response clears an unchanged restored draft';
  const { app } = mount(richState());
  const sourceEditor = instance;
  sourceEditor.saveWorkingDraft();
  const expected = editableState(sourceEditor);
  sourceEditor.goToPreview();
  const pendingPreview = previewInstance;
  const submittedSession = pendingPreview.post.editData.draftSessionId;
  const submittedRevision = pendingPreview.post.editData.draftRevision;
  pendingPreview.goBack();
  uni.switchTab({ url: '/pages/index/index' });
  app.unmount();

  const restored = mount({}, { preserveStorage: true });
  const restoredEditor = instance;
  assert.equal(restoredEditor.loadDraft(), true, `${label}: reopened editor restores pending content`);
  assert.equal(restoredEditor.draftSessionId, submittedSession, `${label}: unchanged recovery keeps the submitted version`);
  assert.equal(restoredEditor.draftRevision, submittedRevision, `${label}: unchanged recovery keeps the submitted revision`);
  assert.deepEqual(editableState(restoredEditor), expected, `${label}: reopened editor contains the pending post`);
  restoredEditor.scheduleWorkingDraftSave();

  pendingPreview.publishSuccess({ _id: 'late-published-post' });
  await settle();
  assert.equal(sourceEditor.isPublished, true, `${label}: original editor receives publication result`);
  assert.equal(restoredEditor.isPublished, true, `${label}: restored copy receives publication result`);
  assertEditorEmpty(`${label}: original editor`, sourceEditor);
  assertEditorEmpty(`${label}: restored editor`, restoredEditor);
  assertDraftsCleared(label);
  assert.equal(intercepted, 0, `${label}: publication does not reopen a draft dialog`);
  assert.deepEqual(callbackErrors, []);
  assertReopensEmpty(restored.app, label);
}

async function checkPreviewReturn(label, state, { manualSave = false } = {}) {
  const { app } = mount(state);
  const expected = editableState(instance);
  instance.goToPreview();
  assert.equal(instance.isPublished, false, `${label}: entering preview does not publish`);
  assert.equal(storage.has('publish_working_draft_v1'), true, `${label}: preview keeps recovery draft`);
  if (manualSave) {
    const writesBefore = workingDraftWrites;
    const buildSnapshot = instance.buildWorkingDraftData;
    let builds = 0;
    instance.buildWorkingDraftData = () => { builds += 1; return buildSnapshot(); };
    previewInstance.saveDraft();
    assert.equal(saveRequests, 1, `${label}: preview delegates cloud save to editor`);
    previewInstance.saveDraft();
    assert.equal(saveRequests, 1, `${label}: rapid taps delegate one cloud save to editor`);
    assert.equal(workingDraftWrites - writesBefore, 1, `${label}: one local recovery write`);
    assert.equal(builds, 1, `${label}: revision tracking reuses the local snapshot`);
    assert.equal(savedDraft.content, expected.content, `${label}: actual input sent to cloud`);
    finishSave({});
    await settle();
    assert.equal(storage.has('publish_working_draft_v1'), false, `${label}: cloud save clears local snapshot`);
    assert.deepEqual(editableState(instance), expected, `${label}: manual save retains inputs for continued editing`);
  }
  previewInstance.goBack();
  await settle();
  assert.equal(stack.at(-1).$vm, instance, `${label}: back returns to original editor`);
  assert.deepEqual(editableState(instance), expected, `${label}: preview return preserves form`);
  assert.equal(instance.isPublished, false);
  assert.equal(instance.saveWorkingDraft(), true, `${label}: continued editing can still autosave`);
  hideEditor();
  page.onUnload.call(instance);
  closeApps(app);
  const reopened = mount({}, { preserveStorage: true });
  assert.equal(instance.loadDraft(), true, `${label}: unfinished content remains recoverable`);
  assert.deepEqual(editableState(instance), expected, `${label}: recovery restores inputs`);
  assert.deepEqual(callbackErrors, []);
  reopened.app.unmount();
}

async function checkPreviewSaveRetry(withEditor) {
  const { app } = mount(richState());
  instance.goToPreview();
  if (!withEditor) previewInstance.getAddPageVm = () => null;
  previewInstance.saveDraft();
  previewInstance.saveDraft();
  assert.equal(saveRequests, 1, 'rapid taps share a single cloud save');
  failSave(new Error('offline'));
  await settle();
  assert.equal(callbackErrors.length, 1, 'only one failed save is reported');
  assert.equal(storage.has('publish_working_draft_v1'), true, 'failure keeps recovery data');
  const oldRevision = instance.draftRevision;
  previewInstance.onTitleInput({ detail: { value: '重试时的标题' } });
  previewInstance.saveDraft();
  assert.equal(saveRequests, 2, 'user can retry after failure');
  assert.equal(savedDraft.title, '重试时的标题');
  if (withEditor) {
    const local = storage.get('publish_working_draft_v1');
    assert.equal(local.draftRevision, oldRevision + 1, 'snapshot contains the new revision');
    assert.equal(local.draftRevision, instance.draftRevision);
    previewInstance.onTitleInput({ detail: { value: '保存期间继续修改' } });
    instance.flushWorkingDraft();
  }
  finishSave({});
  await settle();
  if (withEditor) {
    assert.equal(storage.get('publish_working_draft_v1')?.title, '保存期间继续修改',
      'older cloud response leaves newer local changes intact');
  }
  previewInstance.saveDraft();
  assert.equal(saveRequests, 3, 'a completed save does not block a later manual save');
  if (withEditor) previewInstance.onTitleInput({ detail: { value: '等待自动保存的新标题' } });
  finishSave({});
  await settle();
  if (withEditor) {
    assert.ok(instance.workingDraftSaveTimer, 'older cloud response keeps a pending autosave');
    instance.flushWorkingDraft();
    assert.equal(storage.get('publish_working_draft_v1')?.title, '等待自动保存的新标题');
  }
  assert.equal(callbackErrors.length, 1);
  closeApps(app);
}

async function checkFailedSaveExit() {
  const label = 'failed exit save';
  const { app, overlayHost } = mount(richState());
  const expected = editableState(instance);
  instance.goBack();
  await nextTick();
  overlayHost.$.subTree.component.proxy.answer('confirm');
  assert.equal(saveRequests, 1);
  assert.equal(navigations, 0, `${label}: waits for cloud response`);
  failSave(new Error('offline'));
  await settle();
  assert.equal(navigations, 1);
  assert.deepEqual(editableState(instance), expected, `${label}: failed cloud save retains inputs`);
  assert.equal(storage.has('publish_working_draft_v1'), true, `${label}: hide/unload retain recovery draft`);
  assert.equal(callbackErrors.length, 1, `${label}: reports expected network failure`);
  assert.match(String(callbackErrors[0][0]), /保存草稿失败/);
  closeApps(app);
  const reopened = mount({}, { preserveStorage: true });
  assert.equal(instance.loadDraft(), true, `${label}: reopening restores failed save`);
  assert.deepEqual(editableState(instance), expected);
  reopened.app.unmount();
}

function checkKeyboardFooter() {
  const source = fs.readFileSync(path.join(root, 'pages-publish/add/add.vue'), 'utf8');
  assert.match(source, /<view v-show="!isKeyboardVisible" class="compose-actions compose-actions--editor">/);

  const { app } = mount();
  const otherListener = () => {};
  const changeHeight = height => keyboardListeners.forEach(listener => listener({ height }));
  uni.onKeyboardHeightChange(otherListener);

  page.onShow.call(instance);
  assert.equal(keyboardListeners.size, 1, 'iOS keeps its existing keyboard layout');
  plus.os.name = 'Android';
  page.onShow.call(instance);
  page.onShow.call(instance);
  assert.equal(keyboardListeners.size, 2, 'Android registers one listener for the shown page');
  assert.equal(instance.isKeyboardVisible, false, 'footer is visible at rest');
  changeHeight(280);
  assert.equal(instance.isKeyboardVisible, true, 'keyboard hides the footer');
  changeHeight(340);
  assert.equal(instance.isKeyboardVisible, true, 'switching keyboard panels keeps the footer hidden');
  changeHeight(0);
  assert.equal(instance.isKeyboardVisible, false, 'closing the keyboard restores the footer');

  changeHeight(280);
  hideEditor();
  assert.deepEqual([...keyboardListeners], [otherListener], 'hiding the page removes only its listener');
  assert.equal(instance.isKeyboardVisible, false, 'hiding the page clears keyboard state');
  page.onShow.call(instance);
  changeHeight(280);
  assert.equal(instance.isKeyboardVisible, true, 'returning to the page resumes listening');
  page.onUnload.call(instance);
  assert.deepEqual([...keyboardListeners], [otherListener], 'unloading also removes the page listener');
  assert.equal(instance.isKeyboardVisible, false);
  uni.offKeyboardHeightChange(otherListener);
  plus.os.name = 'iOS';
  app.unmount();
}

async function main() {
  overlays.installAppOverlays();
  checkKeyboardFooter();
  await checkExit('toolbar discard', () => instance.goBack(), 'cancel');
  await checkExit('toolbar save', () => instance.goBack(), 'confirm');
  await checkExit('native back then discard', () => assert.equal(backPress('backbutton'), true), 'cancel');
  await checkExit('native back twice', () => assert.equal(backPress('backbutton'), true), 'back');
  await checkExit('discard rich normal form', () => instance.goBack(), 'cancel', richState());
  await checkExit('discard discussion form', () => instance.goBack(), 'cancel', richState({ publishMode: 'discussion', isDiscussion: true }));
  await checkExit('discard series form', () => instance.goBack(), 'cancel', richState({ publishMode: 'poem', isSeries: true }));
  await checkExit('save rich form and exit', () => instance.goBack(), 'confirm', richState());
  await checkFailedSaveExit();

  for (const [label, state] of [
    ['normal', richState()],
    ['poem', richState({ publishMode: 'poem' })],
    ['discussion', richState({ publishMode: 'discussion', isDiscussion: true })],
    ['series', richState({ publishMode: 'poem', isSeries: true })],
    ['edit', richState({ isEditMode: true, editingPostId: 'existing-post' })],
    ['activity', richState({ isActivityMode: true, activityId: 'activity-1', fromAdminActivity: true })]
  ]) {
    await checkPublished(`preview publish ${label}`, state);
  }
  await checkPublished('preview publish then detail redirect', richState(), { redirectToPostDetail: true });
  await checkPublished('preview title changed before publish', richState(), { previewTitle: '预览页修改后的标题' });
  await checkPublished('direct publish', richState(), { fromPreview: false });
  await checkPublished('direct edit publish', richState({ isEditMode: true, editingPostId: 'existing-post' }), { fromPreview: false });
  await checkForegroundPublish();
  await checkForegroundPublish({ edit: true, image: true });
  await checkForegroundPublish({ edit: true, duplicate: true });
  await checkLatePublication('publish response after preview return');
  await checkLatePublication('publish response after editor unload', { unloadEditor: true });
  await checkLatePublication('old publish response preserves new draft', { unloadEditor: true, startNewDraft: true });
  await checkLatePublicationAfterSourceEdit();
  await checkLatePublicationAfterDraftRestore();
  await checkPreviewReturn('preview return', richState());
  await checkPreviewReturn('discussion preview return', richState({ publishMode: 'discussion', isDiscussion: true }));
  await checkPreviewReturn('series preview return', richState({ publishMode: 'poem', isSeries: true }));
  await checkPreviewReturn('manual preview draft save', richState(), { manualSave: true });
  await checkPreviewSaveRetry(true);
  await checkPreviewSaveRetry(false);

  const { app, overlayHost } = mount();
  instance.goBack();
  assert.equal(navigations, 1, 'empty editor returns immediately');
  assert.equal(overlayHost.request, null, 'empty editor does not prompt');
  app.unmount();
  console.log('[test-publish-back] PASS: Android keyboard footer, toolbar/native back, discard, cloud save deduplication and retry, direct/preview publication, late publication after navigation, new draft isolation, all compose modes and draft recovery');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
