// 超时后拒绝本次等待；原异步任务的迟到结果不会重新结算。
export function withTimeout(promise, timeoutMs, message = '请求超时') {
  if (!(timeoutMs > 0)) return Promise.resolve(promise);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error(message);
      error.code = 'TIMEOUT';
      reject(error);
    }, timeoutMs);
    Promise.resolve(promise).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// 限制缓存加载器本身的等待时间，包括认证和小程序端未回调的情况。
// 只有复用了开屏短预算的前台请求需要自动补试一次。
const FEED_TIMEOUT_MS = 8000;
export async function withFeedTimeout(promise, timeoutMs) {
  const budget = timeoutMs > 0 ? timeoutMs : FEED_TIMEOUT_MS;
  try {
    return await withTimeout(promise, budget);
  } catch (error) {
    if (error?.code === 'TIMEOUT' && budget < FEED_TIMEOUT_MS) error.preloadTimeout = true;
    throw error;
  }
}
