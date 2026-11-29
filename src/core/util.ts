export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

import ROT_RNG from "rot-js/lib/rng.js";

// 全局随机源换成 rot.js 的 Alea 种子随机（不是 Math.random）：
// 同一颗种子跑两次逐值一致，无头仿真、平衡对比、复现 bug 全靠这个。
// 想换算法时仍可用 setRng 覆盖，旧接口保留。
ROT_RNG.setSeed((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);

let RNG: () => number = () => ROT_RNG.getUniform();

/** 替换随机源（传 Math.random 即恢复默认） */
export function setRng(fn: () => number): void {
  RNG = fn;
}

/** 固定种子：之后所有 rand / randInt / pickWeighted / randomDir 都由它决定 */
export function setSeed(seed: number): number {
  ROT_RNG.setSeed(seed >>> 0);
  RNG = () => ROT_RNG.getUniform();
  return ROT_RNG.getSeed();
}

/** 当前种子，写进结算面板或拼成复现用链接 */
export function getSeed(): number {
  return ROT_RNG.getSeed();
}

export const rand = (lo = 0, hi = 1): number => lo + RNG() * (hi - lo);

/** 原始 [0,1) 抽样，供需要自己算下标/概率分支的调用方使用（商店、洗练、诅咒池） */
export const next = (): number => RNG();

export const randInt = (lo: number, hi: number): number =>
  Math.floor(lo + RNG() * (hi - lo + 1));

export const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.hypot(ax - bx, ay - by);

export const dist2 = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);

/** 按权重抽取一个 key。pool 必须非空且权重为正。 */
export function pickWeighted(pool: Record<string, number>): string {
  let total = 0;
  for (const k in pool) total += pool[k];
  // 走统一随机源，否则注入种子后抽取结果仍不可复现
  let r = RNG() * total;
  for (const k in pool) {
    r -= pool[k];
    if (r <= 0) return k;
  }
  return Object.keys(pool)[0];
}

/** 两个整数之间的随机归一化方向。 */
export function randomDir(): { x: number; y: number } {
  const a = RNG() * TAU;
  return { x: Math.cos(a), y: Math.sin(a) };
}
