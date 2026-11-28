/**
 * 元进度（转世重修）：跨局保留的"道行"与转世天赋。
 *
 * 存档落在 localStorage；在无 localStorage 的环境（node 仿真）里自动退化为内存副本，
 * 所以 `tools/sim.mjs` 跑的是"从未转世"的裸道体，不会因为历史存档影响平衡结论。
 */

export interface MetaState {
  /** 跨局累计的道行，转世天赋的货币 */
  daohen: number;
  /** 归一局数 / 通关数 / 最远劫数 */
  runs: number;
  wins: number;
  best: number;
  /** 已买的天赋等级，id → lv */
  talents: Record<string, number>;
  /** 打过的最高劫数（0..5） */
  maxDiff: number;
}

const KEY = "lingshu.meta.v1";

function blank(): MetaState {
  return { daohen: 0, runs: 0, wins: 0, best: 0, talents: {}, maxDiff: 0 };
}

let fallback = blank();

function hasStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && !!localStorage;
  } catch {
    return false;
  }
}

export function loadMeta(): MetaState {
  if (!hasStorage()) {
    return { ...fallback, talents: { ...fallback.talents } };
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const p = JSON.parse(raw) as Partial<MetaState>;
    return {
      daohen: Math.max(0, Math.floor(p.daohen ?? 0)),
      runs: Math.max(0, Math.floor(p.runs ?? 0)),
      wins: Math.max(0, Math.floor(p.wins ?? 0)),
      best: Math.max(0, Math.floor(p.best ?? 0)),
      talents: { ...(p.talents ?? {}) },
      maxDiff: Math.max(0, Math.min(5, Math.floor(p.maxDiff ?? 0))),
    };
  } catch {
    return blank();
  }
}

export function saveMeta(m: MetaState): void {
  fallback = { ...m, talents: { ...m.talents } };
  if (!hasStorage()) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(fallback));
  } catch {
    /* 存不进就算了：本局照常跑，只是下次不记得 */
  }
}

export function clearMeta(): void {
  fallback = blank();
  if (!hasStorage()) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export interface TalentDef {
  id: string;
  name: string;
  desc: string;
  max: number;
  /** 首级价格；第 n 级价格 = base × (n + 1) */
  base: number;
}

/** 四项转世天赋。都是"每局开局就生效"的长期加成，不碰局内数值曲线 */
export const TALENTS: TalentDef[] = [
  { id: "cuiti", name: "淬体", desc: "气血上限 +10 / 级", max: 5, base: 50 },
  { id: "juling", name: "聚灵", desc: "灵窍 +1", max: 1, base: 300 },
  { id: "qicai", name: "起财", desc: "开局灵石 +20 / 级", max: 4, base: 40 },
  { id: "tiangong", name: "天工", desc: "洗练价 -12% / 级", max: 3, base: 120 },
];

export function talentDef(id: string): TalentDef | undefined {
  return TALENTS.find((t) => t.id === id);
}

export function talentLevel(m: MetaState, id: string): number {
  return Math.max(0, Math.floor(m.talents[id] ?? 0));
}

/** 下一级的价格；已满级返回 0 */
export function talentCost(m: MetaState, id: string): number {
  const def = talentDef(id);
  if (!def) return 0;
  const lv = talentLevel(m, id);
  if (lv >= def.max) return 0;
  return def.base * (lv + 1);
}

export function buyTalent(m: MetaState, id: string): boolean {
  const def = talentDef(id);
  if (!def) return false;
  const lv = talentLevel(m, id);
  if (lv >= def.max) return false;
  const cost = def.base * (lv + 1);
  if (m.daohen < cost) return false;
  m.daohen -= cost;
  m.talents[id] = lv + 1;
  return true;
}

/** 一局结算的道行：击杀 + 劫数 × 10 + 通关 300 */
export function runReward(kills: number, wave: number, win: boolean): number {
  return Math.floor(kills + wave * 10 + (win ? 300 : 0));
}
