// 兼容原 API 入口，与 cache/index.js 共用一套事件处理逻辑。
import { setupCacheEventBridges } from '../cache/events.js';

export { setupCacheEventBridges };
export default { setupCacheEventBridges };
