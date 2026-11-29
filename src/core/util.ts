export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

// 全局随机源。默认 Math.random；无头仿真用 setRng 注入可复现的种子随机，
// 否则同一份数值跑两次结果能差十几个波次，平衡就没法对比。
let RNG: () => number = Math.random;

/** 替换随机源（传 Math.random 即恢复默认） */
export function setRng(fn: () => number): void {
  RNG = fn;
}

export const rand = (lo = 0, hi = 1): number => lo + RNG() * (hi - lo);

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
  let r = Math.random() * total;
  for (const k in pool) {
    r -= pool[k];
    if (r <= 0) return k;
  }
  return Object.keys(pool)[0];
}

/** 两个整数之间的随机归一化方向。 */
export function randomDir(): { x: number; y: number } {
  const a = Math.random() * TAU;
  return { x: Math.cos(a), y: Math.sin(a) };
}
