import { cloudCall } from './cloudCall.js';
import { getCloudFunctionMethod, getCurrentPlatform } from './platformDetector.js';
import { readFileAsBase64 } from './fileReader.js';

function getTcbInstance(context) {
  if (context && context.$tcb && typeof context.$tcb.uploadFile === 'function') {
    return context.$tcb;
  }
  if (typeof getApp === 'function') {
    const app = getApp();
    if (app && app.$tcb && typeof app.$tcb.uploadFile === 'function') {
      return app.$tcb;
    }
  }
  if (typeof uni !== 'undefined' && uni.$tcb && typeof uni.$tcb.uploadFile === 'function') {
    return uni.$tcb;
  }
  return null;
}

function shouldRetry(error, retryCount, maxRetries) {
  if (retryCount >= maxRetries) return false;
  const message = (error && (error.errMsg || error.message)) || '';
  return message.includes('request:fail') || message.includes('timeout') || message.includes('network');
}

async function uploadViaCloudFunction({
  cloudPath,
  filePath,
  context,
  pageTag = 'upload',
  requireAuth = true,
  retryCount = 0,
  maxRetries = 2
}) {
  try {
    const base64 = await readFileAsBase64(filePath);
    if (!base64) {
      throw new Error('文件读取失败');
    }

    const res = await cloudCall(
      'upload',
      { cloudPath, fileContent: base64 },
      { pageTag, context, requireAuth }
    );
    const result = (res && res.result) || {};
    if (!result.success || !result.fileID) {
      throw new Error(result.error || result.message || '上传失败');
    }
    return {
      fileID: result.fileID,
      cloudPath: result.cloudPath || cloudPath
    };
  } catch (error) {
    if (shouldRetry(error, retryCount, maxRetries)) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (retryCount + 1)));
      return uploadViaCloudFunction({
        cloudPath,
        filePath,
        context,
        pageTag,
        requireAuth,
        retryCount: retryCount + 1,
        maxRetries
      });
    }
    throw error;
  }
}

async function uploadWithTcb(instance, cloudPath, filePath, onUploadProgress) {
  if (getCurrentPlatform() === 'h5' && typeof fetch === 'function') {
    const response = await fetch(filePath);
    if (response.ok === false) throw new Error('文件读取失败');
    // CloudBase 的 Web 适配器从 filePath 取 Blob，再作为 PUT 请求体发送。
    const res = await instance.uploadFile({ cloudPath, filePath: await response.blob(), onUploadProgress });
    return { fileID: res.fileID || res.fileId };
  }
  // App 的上传适配器基于 uni.uploadFile（multipart/form-data），须向云存储申请 POST 上传参数。
  const res = await instance.uploadFile({ cloudPath, filePath, method: 'post', onUploadProgress });
  return { fileID: res.fileID || res.fileId };
}

function uploadWithWx(cloudPath, filePath, onUploadProgress) {
  if (!onUploadProgress) return wx.cloud.uploadFile({ cloudPath, filePath });
  // 传入回调以获得 UploadTask，同时兼容只返回 Promise 的运行环境。
  return new Promise((resolve, reject) => {
    const task = wx.cloud.uploadFile({ cloudPath, filePath, success: resolve, fail: reject });
    if (typeof task?.then === 'function') task.then(resolve, reject);
    try { task?.onProgressUpdate?.(onUploadProgress); } catch (_) { /* 监听失败不影响已有上传 */ }
  });
}

async function uploadWithNative({
  cloudPath,
  filePath,
  context,
  onUploadProgress
}) {
  const method = getCloudFunctionMethod();
  if (method === 'tcb') {
    const instance = getTcbInstance(context);
    if (!instance) {
      throw new Error('TCB实例不可用');
    }
    return uploadWithTcb(instance, cloudPath, filePath, onUploadProgress);
  }

  if (method === 'wx-cloud') {
    if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.uploadFile !== 'function') {
      throw new Error('微信云开发不可用');
    }
    const res = await uploadWithWx(cloudPath, filePath, onUploadProgress);
    return { fileID: res.fileID };
  }

  throw new Error('不支持的上传方式');
}

async function uploadFileCompat({
  cloudPath,
  filePath,
  context,
  pageTag = 'upload',
  requireAuth = true,
  maxRetries = 2,
  onProgress
}) {
  if (!cloudPath) {
    throw new Error('cloudPath不能为空');
  }
  if (!filePath) {
    throw new Error('filePath不能为空');
  }

  let last = -1;
  function report(percent) {
    if (percent <= last || typeof onProgress !== 'function') return;
    last = percent;
    try { onProgress(percent); } catch (_) { /* 页面回调异常不能触发二次上传 */ }
  }
  // 字节发完后仍须等待云端确认。切换到云函数兜底时忽略原任务迟到的进度。
  const onUploadProgress = typeof onProgress === 'function' ? event => {
    const loaded = event?.loaded ?? event?.totalBytesSent;
    const total = event?.total ?? event?.totalBytesExpectedToSend;
    const value = total > 0 && Number.isFinite(loaded) ? loaded * 100 / total : event?.progress;
    if (Number.isFinite(value) && value >= 0) report(Math.min(99, Math.floor(value)));
  } : undefined;

  try {
    const nativeResult = await uploadWithNative({ cloudPath, filePath, context, onUploadProgress });
    if (!nativeResult.fileID) {
      throw new Error('上传成功但未返回fileID');
    }
    report(100);
    return {
      fileID: nativeResult.fileID,
      cloudPath
    };
  } catch (error) {
    last = 99;
    const result = await uploadViaCloudFunction({
      cloudPath,
      filePath,
      context,
      pageTag,
      requireAuth,
      maxRetries
    });
    report(100);
    return result;
  }
}

const uploadCompat = {
  uploadFileCompat,
  uploadViaCloudFunction
};

export {
  uploadFileCompat,
  uploadViaCloudFunction
};

export default uploadCompat;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = uploadCompat;
  module.exports.default = uploadCompat;
}
