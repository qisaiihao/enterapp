'use strict';

// 这两个入口的云函数上限是 3 秒。超时终止前记录仍在等待的操作，不打印请求参数。
module.exports = async function watchRead(operation, request) {
  const start = Date.now();
  const timer = setTimeout(() => {
    console.warn('[slow-read]', operation, Date.now() - start);
  }, 1500);
  try {
    return await request;
  } finally {
    clearTimeout(timer);
  }
};
