const assert = require('node:assert/strict');
const { registerStorage } = require('@cloudbase/storage');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

const options = { cloudPath: 'post_images/test.jpg', filePath: 'test.jpg', maxRetries: 0 };
const fileID = 'cloud://test/post_images/test.jpg';

function uploader(platform, globals = {}) {
  return load('utils/upload-compat.js', {
    getCurrentPlatform: () => platform,
    getCloudFunctionMethod: () => platform === 'mp-weixin' ? 'wx-cloud' : 'tcb',
    readFileAsBase64: async () => 'test',
    cloudCall: () => { throw new Error('Unexpected fallback'); },
    ...globals
  }).uploadFileCompat;
}

async function cloudbase(platform) {
  const progress = [], response = deferred();
  const blob = new Blob(['poem']);
  let transfer;
  // 使用项目安装的 CloudBase 存储模块校验实际 SDK 字段，仅替换底层传输。
  const instance = { request: {
    send: async () => ({ data: { fileId: fileID } }),
    upload: args => { transfer = args; return response.promise; }
  } };
  registerStorage({ registerComponent: ({ entity }) => Object.assign(instance, entity) });
  const upload = uploader(platform, {
    getApp: () => ({ $tcb: instance }),
    fetch: async () => ({ ok: true, blob: async () => blob })
  });
  const pending = upload({ ...options, onProgress: value => progress.push(value) });
  await drain();
  assert.equal(transfer.file, platform === 'h5' ? blob : options.filePath);
  assert.equal(transfer.method, platform === 'h5' ? 'put' : 'post');
  const report = transfer.onUploadProgress;
  report({ loaded: 0, total: 0 });
  report({ loaded: 1, total: 4 });
  report({ loaded: 20, total: 100 });
  report({ loaded: 1, total: 4 });
  report({ loaded: 4, total: 4 });
  assert.deepEqual(progress, [25, 99], '传完字节仍须等待服务端确认');
  response.resolve({ statusCode: 201 });
  assert.equal((await pending).fileID, fileID);
  report({ loaded: 3, total: 4 });
  assert.deepEqual(progress, [25, 99, 100]);
}

async function wechat() {
  const progress = [];
  let report, finish;
  const upload = uploader('mp-weixin', { wx: { cloud: {
    uploadFile({ success }) {
      finish = success;
      return { onProgressUpdate(callback) { report = callback; } };
    }
  } } });
  const pending = upload({ ...options, onProgress: value => progress.push(value) });
  report({ progress: 12 });
  report({ totalBytesSent: 300, totalBytesExpectedToSend: 400 });
  assert.deepEqual(progress, [12, 75]);
  finish({ fileID });
  assert.equal((await pending).fileID, fileID);
  assert.deepEqual(progress, [12, 75, 100]);
  const promiseOnly = uploader('mp-weixin', { wx: { cloud: { uploadFile: async () => ({ fileID }) } } });
  assert.equal((await promiseOnly(options)).fileID, fileID);
  assert.equal((await promiseOnly({ ...options, onProgress() { throw new Error('page closed'); } })).fileID, fileID);
}

async function fallback(succeeds) {
  const progress = [], confirmation = deferred();
  let report;
  const upload = uploader('app', {
    uni: { $tcb: { uploadFile({ onUploadProgress }) {
      report = onUploadProgress;
      report({ loaded: 1, total: 5 });
      throw new Error('native failed');
    } } },
    cloudCall: () => confirmation.promise
  });
  const pending = upload({ ...options, onProgress: value => progress.push(value) });
  await drain();
  report({ loaded: 5, total: 5 });
  assert.deepEqual(progress, [20], '兜底上传期间忽略旧任务进度');
  confirmation.resolve({ result: { success: succeeds, fileID: succeeds ? fileID : '' } });
  if (succeeds) assert.equal((await pending).fileID, fileID);
  else await assert.rejects(pending, /上传失败/);
  assert.deepEqual(progress, succeeds ? [20, 100] : [20]);
}

Promise.all([cloudbase('app'), cloudbase('h5'), wechat(), fallback(true), fallback(false)])
  .then(() => console.log('PASS App、H5、微信文件上传进度、回包确认与兜底隔离'))
  .catch(error => { console.error(error); process.exitCode = 1; });
