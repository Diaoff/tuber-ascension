/**
 * 跨平台存储适配层（P3 抖音端适配，M26）。
 *
 * 运行环境优先级：
 * 1. 抖音小游戏 `tt.*` 同步存储（`typeof tt !== "undefined"` 命中即用）；
 * 2. 浏览器 `localStorage`（现 Web 版行为不变）；
 * 3. 内存副本（node 仿真 / 无痕环境，进程内有效）。
 *
 * 业务代码（meta.ts 等）只调本层的 get/set/remove，不直接碰 localStorage 或 tt，
 * 以后接偏好设置、图鉴缓存等其它持久化键时走同一入口。
 */

type SyncStorage = {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
};

declare const tt: any;

const memory = new Map<string, string>();

function ttStorage(): SyncStorage | null {
  try {
    if (typeof tt !== "undefined" && tt && typeof tt.getStorageSync === "function") {
      return {
        get: (key) => {
          const v = tt.getStorageSync(key);
          return typeof v === "string" ? v : v == null ? null : String(v);
        },
        set: (key, value) => tt.setStorageSync(key, value),
        remove: (key) => tt.removeStorageSync(key),
      };
    }
  } catch {
    /* 不在抖音容器里 */
  }
  return null;
}

function webStorage(): SyncStorage | null {
  try {
    if (typeof localStorage !== "undefined" && !!localStorage) {
      return {
        get: (key) => localStorage.getItem(key),
        set: (key, value) => localStorage.setItem(key, value),
        remove: (key) => localStorage.removeItem(key),
      };
    }
  } catch {
    /* 隐私模式等，退内存 */
  }
  return null;
}

/** 当前生效的后端（每次调用现取，方便测试里切换环境） */
function backend(): SyncStorage | null {
  return ttStorage() ?? webStorage();
}

export function storageGet(key: string): string | null {
  const b = backend();
  if (b) {
    try {
      return b.get(key);
    } catch {
      return null;
    }
  }
  return memory.get(key) ?? null;
}

export function storageSet(key: string, value: string): void {
  const b = backend();
  if (b) {
    try {
      b.set(key, value);
      return;
    } catch {
      /* 存不进就算了：调用方语义是「尽力持久化」 */
    }
  }
  memory.set(key, value);
}

export function storageRemove(key: string): void {
  const b = backend();
  if (b) {
    try {
      b.remove(key);
    } catch {
      /* ignore */
    }
  }
  memory.delete(key);
}
