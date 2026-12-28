/**
 * 统一缓存管理器（内存 LRU + 可选 uniStorage 持久化）
 * 
 * 功能：
 * - namespace 级别的 get/set/delete/clear
 * - getOrFetch 支持 SWR (stale-while-revalidate)
 * - 内存 LRU 淘汰策略
 * - 可选持久化到 uniStorage
 * 
 * 使用示例：
 * ```js
 * import cacheManager from '@/cache';
 * const ns = cacheManager.namespace('avatars', { persistent: true, maxItems: 2048 });
 * ns.set('user123', { url: '...' }, { ttlMs: 24 * 60 * 60 * 1000 });
 * const data = ns.get('user123');
 * ```
 */

const DEFAULT_MAX_ITEMS = 800;

function now() { return Date.now(); }

function hasUniStorage() {
  try {
    return typeof uni !== 'undefined' && typeof uni.getStorageSync === 'function' && typeof uni.setStorageSync === 'function';
  } catch (_) { return false; }
}

function tryLocalStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (_) { return null; }
}

class NamespaceHandle {
  constructor(name, opts) {
    this.name = name;
    this.maxItems = (opts && opts.maxItems) || DEFAULT_MAX_ITEMS;
    this.persistent = !!(opts && opts.persistent);
    this.mem = new Map();
    this._pending = new Map();
    this._versions = new Map();
    this._useUni = hasUniStorage();
    this._ls = this._useUni ? null : tryLocalStorage();
    this.stats = { hits: 0, misses: 0, evictions: 0, gets: 0, sets: 0 };
  }

  _k(key) { return `__cm__:${this.name}:${key}`; }
  _idxKey() { return `__cm__:${this.name}:__keys__`; }

  // 只为需要跨页面交接的读者保留版本。自然过期/内存淘汰不撤销已读取的快照，
  // 显式写入或失效则更换版本；token 不写入持久化缓存。
  getVersion(key) {
    if (!this._versions.has(key)) this._versions.set(key, {});
    return this._versions.get(key);
  }

  _listPersistKeys() {
    if (!this.persistent) return [];
    try {
      if (this._useUni) {
        const raw = uni.getStorageSync(this._idxKey());
        return raw ? JSON.parse(raw) : [];
      } else if (this._ls) {
        const raw = this._ls.getItem(this._idxKey());
        return raw ? JSON.parse(raw) : [];
      }
    } catch (_) {}
    return [];
  }

  keys() {
    const memKeys = Array.from(this.mem.keys());
    const idxKeys = this._listPersistKeys();
    const set = new Set(memKeys.concat(idxKeys, Array.from(this._pending.keys()), Array.from(this._versions.keys())));
    return Array.from(set);
  }

  _readPersist(key) {
    if (!this.persistent) return null;
    try {
      if (this._useUni) {
        const raw = uni.getStorageSync(this._k(key));
        return raw ? JSON.parse(raw) : null;
      } else if (this._ls) {
        const raw = this._ls.getItem(this._k(key));
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {}
    return null;
  }

  _writePersist(key, rec) {
    if (!this.persistent) return;
    try {
      const raw = JSON.stringify(rec);
      if (this._useUni) {
        uni.setStorageSync(this._k(key), raw);
        const idxRaw = uni.getStorageSync(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        if (!idx.includes(key)) {
          idx.push(key);
          uni.setStorageSync(this._idxKey(), JSON.stringify(idx));
        }
      } else if (this._ls) {
        this._ls.setItem(this._k(key), raw);
        const idxRaw = this._ls.getItem(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        if (!idx.includes(key)) {
          idx.push(key);
          this._ls.setItem(this._idxKey(), JSON.stringify(idx));
        }
      }
    } catch (_) {}
  }

  _removePersist(key) {
    if (!this.persistent) return;
    try {
      if (this._useUni) {
        uni.removeStorageSync(this._k(key));
        const idxRaw = uni.getStorageSync(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        const n = idx.filter(k => k !== key);
        if (n.length !== idx.length) uni.setStorageSync(this._idxKey(), JSON.stringify(n));
      } else if (this._ls) {
        this._ls.removeItem(this._k(key));
        const idxRaw = this._ls.getItem(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        const n = idx.filter(k => k !== key);
        if (n.length !== idx.length) this._ls.setItem(this._idxKey(), JSON.stringify(n));
      }
    } catch (_) {}
  }

  _trimLRU() {
    if (this.mem.size <= this.maxItems) return;
    const arr = Array.from(this.mem.entries());
    arr.sort((a, b) => (a[1].la || 0) - (b[1].la || 0));
    const need = this.mem.size - this.maxItems;
    for (let i = 0; i < need; i++) {
      const k = arr[i] && arr[i][0];
      if (k) { this.mem.delete(k); this.stats.evictions++; }
    }
  }

  // 历史列表里存在误写为永久有效的分页。按需淘汰当前键，首屏不遍历存储。
  _readRecord(key, requireTtl) {
    let rec = this.mem.get(key);
    if (!rec && this.persistent) {
      rec = this._readPersist(key);
      if (rec) this.mem.set(key, rec);
    }
    if (requireTtl && rec?.e === 0) {
      this.delete(key);
      return null;
    }
    return rec;
  }

  get(key, { requireTtl = false } = {}) {
    const nowTs = now();
    this.stats.gets++;
    const rec = this._readRecord(key, requireTtl);
    if (!rec) { this.stats.misses++; return undefined; }
    if (typeof rec.e === 'number' && rec.e > 0 && rec.e <= nowTs) {
      this.mem.delete(key);
      this._removePersist(key);
      this.stats.misses++;
      return undefined;
    }
    rec.la = nowTs;
    this.stats.hits++;
    return rec.v;
  }

  set(key, val, opts) {
    // 显式写入（如已读/点赞操作）优先于尚未返回的旧请求。
    this._pending.delete(key);
    this._versions.delete(key);
    const ttlMs = (opts && opts.ttlMs) || 0;
    const nowTs = now();
    const expireAt = ttlMs > 0 ? nowTs + ttlMs : 0;
    const rec = { v: val, e: expireAt, la: nowTs };
    this.mem.set(key, rec);
    this._trimLRU();
    this._writePersist(key, rec);
    this.stats.sets++;
  }

  update(key, updater) {
    try {
      const nowTs = now();
      let rec = this.mem.get(key);
      if (!rec && this.persistent) {
        rec = this._readPersist(key);
        if (rec) this.mem.set(key, rec);
      }
      if (!rec) return false;
      
      // 检查缓存是否已过期（除非永不过期）
      if (rec.e > 0 && rec.e <= nowTs) {
        this.mem.delete(key);
        this._removePersist(key);
        return false;
      }
      
      const cur = rec.v;
      const next = typeof updater === 'function' ? updater(cur) : cur;
      if (next !== undefined) {
        this._pending.delete(key);
        this._versions.delete(key);
        // 注意：这里传递的ttlMs应该是绝对值，不是相对值
        // 但update方法的语义应该是保持原有过期设置
        if (rec.e === 0) {
          // 永不过期的缓存，直接更新数据但不改变过期设置
          const newRec = { v: next, e: 0, la: nowTs };
          this.mem.set(key, newRec);
          this._writePersist(key, newRec);
        } else {
          // 有过期时间的缓存，使用绝对过期时间
          const newRec = { v: next, e: rec.e, la: nowTs };
          this.mem.set(key, newRec);
          this._writePersist(key, newRec);
        }
        return true;
      }
      return false;
    } catch (_) { return false; }
  }

  delete(key) {
    this._pending.delete(key);
    this._versions.delete(key);
    this.mem.delete(key);
    this._removePersist(key);
  }

  // 清除所有永不过期的缓存（用于修复旧的错误缓存）
  clearInfiniteCache() {
    let clearedCount = 0;
    // 清理内存缓存
    const keys = new Set(this.mem.keys());
    try {
      this._listPersistKeys().forEach((key) => keys.add(key));
    } catch (_) {}

    for (const key of keys) {
      const rec = this.mem.get(key) || this._readPersist(key);
      if (rec && rec.e === 0) {
        console.log(`🧹 [Cache-Cleanup] 清除永不过期缓存 - key: ${key.substring(0, 50)}...`);
        this.delete(key);
        clearedCount++;
      }
    }
    console.log(`✨ [Cache-Cleanup] 已清除 ${clearedCount} 个永不过期缓存`);
    return clearedCount;
  }

  clear() {
    this._pending.clear();
    this._versions.clear();
    this.mem.clear();
    if (!this.persistent) return;
    try {
      if (this._useUni) {
        const idxRaw = uni.getStorageSync(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        idx.forEach(k => uni.removeStorageSync(this._k(k)));
        uni.removeStorageSync(this._idxKey());
      } else if (this._ls) {
        const idxRaw = this._ls.getItem(this._idxKey());
        const idx = idxRaw ? JSON.parse(idxRaw) : [];
        idx.forEach(k => this._ls.removeItem(this._k(k)));
        this._ls.removeItem(this._idxKey());
      }
    } catch (_) {}
  }

  _load(key, loader, ttlMs, onBackgroundUpdate) {
    let task = this._pending.get(key);
    if (!task) {
      task = { callbacks: new Set(), promise: null };
      this._pending.set(key, task);
      task.promise = Promise.resolve().then(loader).then((val) => {
        // 失效、账号切换或手动更新之后，旧响应不得写回缓存或通知页面。
        if (this._pending.get(key) === task) {
          this.set(key, val, { ttlMs });
          task.callbacks.forEach((callback) => {
            try { Promise.resolve(callback(val)).catch(() => {}); } catch (_) {}
          });
        }
        return val;
      }).finally(() => {
        if (this._pending.get(key) === task) this._pending.delete(key);
      });
    }
    if (typeof onBackgroundUpdate === 'function') task.callbacks.add(onBackgroundUpdate);
    return task.promise;
  }

  async getOrFetch(key, loader, opts) {
    const ttlMs = (opts && opts.ttlMs) || 0;
    const swrMs = (opts && opts.swrMs) || 0;
    const onBackgroundUpdate = opts && opts.onBackgroundUpdate;

    const nowTs = now();
    const rec = this._readRecord(key, opts?.requireTtl);
    const isFresh = rec && (rec.e === 0 || rec.e > nowTs);
    const isStale = rec && rec.e > 0 && rec.e <= nowTs;
    const isInSWRWindow = isStale && swrMs > 0 && nowTs - rec.e <= swrMs;

    if (opts?.onSource) {
      opts.onSource(isFresh ? 'cache' : isInSWRWindow ? 'stale' : this._pending.has(key) ? 'pending' : 'network');
    }
    if (isFresh) {
      rec.la = nowTs;
      return rec.v;
    }

    if (isInSWRWindow) {
      rec.la = nowTs;
      // SWR: 先返回旧数据，后台更新
      this._load(key, loader, ttlMs, onBackgroundUpdate).catch(() => {});
      return rec.v;
    }

    return this._load(key, loader, ttlMs);
  }
}

class CacheManager {
  constructor() { 
    this._nss = new Map(); 
    this._debug = false; 
  }

  namespace(name, opts) {
    if (!this._nss.has(name)) {
      this._nss.set(name, new NamespaceHandle(name, opts || {}));
    }
    return this._nss.get(name);
  }

  setDebug(enabled) { 
    this._debug = !!enabled; 
  }

  getStats() {
    const out = {};
    this._nss.forEach((ns, name) => {
      out[name] = { 
        ...ns.stats, 
        size: ns.mem.size, 
        persistent: ns.persistent, 
        maxItems: ns.maxItems 
      };
    });
    return out;
  }

  keys(name) { 
    const ns = this.namespace(name); 
    return ns && ns.keys ? ns.keys() : []; 
  }

  update(name, key, updater) { 
    const ns = this.namespace(name); 
    return ns && ns.update ? ns.update(key, updater) : false; 
  }

  // 同时处理本次运行尚未打开的持久缓存，不提前注册句柄覆盖模块自己的容量配置。
  clearMatchingNamespaces(matches) {
    const names = new Set(this._nss.keys());
    try {
      const keys = hasUniStorage() ? uni.getStorageInfoSync().keys : Object.keys(tryLocalStorage() || {});
      for (const key of keys) {
        const match = /^__cm__:(.+):__keys__$/.exec(key);
        if (match) names.add(match[1]);
      }
    } catch (_) {}
    for (const name of names) {
      if (!matches(name)) continue;
      const ns = this._nss.get(name) || new NamespaceHandle(name, { persistent: true });
      ns.clear();
    }
  }

  // 清除所有命名空间
  clearAll() {
    this._nss.forEach((ns) => ns.clear());
    // 模块会长期持有 namespace 句柄。保留注册表，避免新旧句柄分裂，
    // 导致后续清理遗漏旧模块的数据和进行中的请求。
  }
}

const singleton = new CacheManager();
export { singleton as cacheManager };
export default singleton;
