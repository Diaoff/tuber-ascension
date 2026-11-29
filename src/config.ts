import balanceJson from "./data/balance.json";
import weaponsJson from "./data/weapons.json";
import enemiesJson from "./data/enemies.json";
import wavesJson from "./data/waves.json";
import charactersJson from "./data/characters.json";
import itemsJson from "./data/items.json";
import type { InsightDef } from "./types";
import insightsJson from "./data/insights.json";
import realmsJson from "./data/realms.json";

export interface WeaponSpecial {
  type: string;
  [k: string]: any;
}

export interface WeaponDef {
  id: string;
  name: string;
  tier: number;
  class: string;
  slots: number;
  tags: string[];
  damage: number;
  cooldown: number;
  range: number;
  critBonus: number;
  element: string;
  price: number;
  special: WeaponSpecial;
  desc: string;
}

/** 劫主招式：一条就是一次施法，`slot` 是「每 n 招里的第 k 招」 */
export interface BossMove {
  pattern: "barrage" | "summon" | "pillar" | "hazard" | "burrow" | "drain" | "rain" | "stormRing" | "homing";
  /** HUD 上显示的招名（「毒痕」「吸血」）；不写就按 pattern 用默认名 */
  label?: string;
  /** "k/n"：castCount % n === k 时才可能命中 */
  slot?: string;
  rageOnly?: boolean;
  /** 血量低于此才可用（含） */
  pctBelow?: number;
  /** 血量高于此才可用（不含） */
  pctAbove?: number;
  /** 需要哪些 marks 才能解锁 */
  marks?: string[];
  cd?: number;
  cdRaged?: number;
  count?: number;
  countRaged?: number;
  tone?: "ghost" | "poison" | "blood" | "thunder";
  radius?: number;
  life?: number;
  dps?: number;
  telegraph?: number;
  enemyId?: string;
  kind?: "poison" | "blood" | "spike" | "storm";
  time?: number;
  dmgMul?: number;
  healMul?: number;
  speed?: number;
  turn?: number;
}

/** 一次性阶段：掉到 pct 以下时触发，带可选的召唤 */
export interface BossFrag {
  id: string;
  count: number;
  hpRatio: number;
  spreadMin?: number;
  spreadMax?: number;
}
export interface BossStageDef {
  pct: number;
  mark: string;
  frag?: BossFrag;
  text?: string;
  color?: string;
  shake?: number;
}
export interface BossArmorDef {
  pctBelow?: number;
  ageAbove?: number;
  dmgTakenMul?: number;
  brokenBy?: string;
}
export interface BossRageDef {
  pctBelow?: number;
  ageAbove?: number;
  onGate?: boolean;
}
export interface BossDrainDef {
  radius?: number;
  time?: number;
  gap?: number;
  dmgMul?: number;
  healMul?: number;
}
export interface BossBurrowDef {
  telegraph?: number;
  dmgMul?: number;
  radius?: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  tags: string[];
  hpMul: number;
  speedMul: number;
  damage: number;
  radius: number;
  behavior: string;
  minWave: number;
  type?: string;
  weakness?: string[];
  moves?: BossMove[];
  stages?: BossStageDef[];
  armor?: BossArmorDef;
  rage?: BossRageDef;
  drain?: BossDrainDef;
  burrow?: BossBurrowDef;
  [k: string]: any;
}

export interface WaveDef {
  wave: number;
  duration: number;
  spawnBudget: number;
  interval: number;
  pool: Record<string, number>;
  boss: string | null;
  continuous?: boolean;
  note?: string;
}

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  /** 解锁条件：default 或 daoguo:<道行> */
  unlock?: string;
  slots: number;
  stats: Record<string, number>;
  locks: Record<string, number>;
  multipliers: Record<string, number>;
  rules: string[];
  startWeapon: string | null;
  desc: string;
  playstyle: string;
}

export const BALANCE = balanceJson as any;
export const WEAPONS: WeaponDef[] = weaponsJson.weapons as unknown as WeaponDef[];
export const ENEMIES: EnemyDef[] = enemiesJson.enemies as unknown as EnemyDef[];
export const WAVES: WaveDef[] = wavesJson.waves as unknown as WaveDef[];
export const CHARACTERS: CharacterDef[] = charactersJson.characters as unknown as CharacterDef[];
export const ITEMS = (itemsJson as any).items as any[];
export const INSIGHTS = (insightsJson as any).insights as InsightDef[];

export interface RealmDef {
  id: string;
  name: string;
  fromWave: number;
  effect: Record<string, number>;
  desc: string;
}

export const REALMS: RealmDef[] = (realmsJson as any).realms as RealmDef[];

/** 第 n 劫属于第几层境界（0 起） */
export function realmIndexForWave(n: number): number {
  let idx = 0;
  for (let i = 0; i < REALMS.length; i++) {
    if (n >= REALMS[i].fromWave) idx = i;
  }
  return idx;
}

/**
 * 换货 / 重投的整型价格曲线：照 Brotato 的波数公式。
 * 首价 1→23、每次递增 1→8，全是整数，玩家能口算「再摇一次值不值」。
 * 坊市换货与悟道重投共用同一套，保证两处口径一致（Brotato 的 05-商店与稀有度 表）。
 */
export function rerollStepForWave(wave: number): number {
  return Math.max(1, Math.floor(0.4 * wave));
}
export function rerollFirstForWave(wave: number): number {
  return Math.floor(0.75 * wave) + rerollStepForWave(wave);
}

export const CHARACTER = CHARACTERS.find((c) => c.id === "tulingzi")!;

/** 道体解锁门槛；null 表示开局即可选 */
export function charUnlockCost(def: CharacterDef): number | null {
  const u = def.unlock;
  if (!u || u === "default") return null;
  const m = /^daoguo:(\d+)$/.exec(u);
  return m ? Number(m[1]) : null;
}

export function isCharUnlocked(def: CharacterDef, daohen: number): boolean {
  const cost = charUnlockCost(def);
  return cost === null || daohen >= cost;
}

/** 解析 rules 里的 only_class:sword 这类限制，返回允许的 class 列表；无限制返回 null */
export function parseRuleClasses(rules: string[] | undefined): string[] | null {
  if (!rules) return null;
  const out: string[] = [];
  for (const r of rules) {
    if (r.startsWith("only_class:")) {
      for (const c of r.slice("only_class:".length).split(",")) {
        const t = c.trim();
        if (t) out.push(t);
      }
    }
  }
  return out.length ? out : null;
}

export type { InsightDef };
export function weaponById(id: string): WeaponDef {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) throw new Error(`未知法宝：${id}`);
  return w;
}

export function enemyById(id: string): EnemyDef {
  const e = ENEMIES.find((x) => x.id === id);
  if (!e) throw new Error(`未知敌人：${id}`);
  return e;
}

export function waveByNum(n: number): WaveDef {
  const w = WAVES.find((x) => x.wave === n);
  if (!w) throw new Error(`未知波次：${n}`);
  return w;
}

/** M0 只做前 5 波 */
export const M0_WAVES = WAVES.filter((w) => w.wave <= 5);

/**
 * M0 可玩性收敛系数。
 * 数据表里 speedMul 是"相对玩家移速"，直接套用会让狸猫妖（1.25）比玩家还快，
 * 在这里整体打折，实测后再决定是否回写到数据表。
 */
export const ENEMY_SPEED_SCALE = 0.62;

export interface DifficultyDef {
  /** 0..5，越大越狠 */
  id: number;
  name: string;
  /** 敌人气血倍率 */
  enemyHp: number;
  /** 每劫生成预算倍率（数量） */
  density: number;
  /** 敌人伤害倍率 */
  dmg: number;
  /** 劫主气血额外倍率（叠在 enemyHp 之上） */
  bossHp: number;
  /** 道行结算倍率 */
  reward: number;
  /** 一句话说明，标题界面用 */
  desc: string;
}

/**
 * 劫数（难度分级）。0 是基线＝数据表原值，往上逐档加压。
 * 加压只动"敌人侧"三件事（血、量、伤）与劫主血量，玩家侧一个数都不改，
 * 这样任何道体/法宝组合在同一档下横向可比。
 */
export const DIFFICULTIES: DifficultyDef[] = [
  { id: 0, name: "凡劫", enemyHp: 1.0, density: 1.0, dmg: 1.0, bossHp: 1.0, reward: 1.0, desc: "原本的天劫" },
  { id: 1, name: "小劫", enemyHp: 1.18, density: 1.12, dmg: 1.1, bossHp: 1.2, reward: 1.2, desc: "妖气略重" },
  { id: 2, name: "中劫", enemyHp: 1.4, density: 1.24, dmg: 1.2, bossHp: 1.45, reward: 1.45, desc: "群妖压境" },
  { id: 3, name: "大劫", enemyHp: 1.68, density: 1.38, dmg: 1.32, bossHp: 1.75, reward: 1.75, desc: "劫云压顶" },
  { id: 4, name: "天劫", enemyHp: 2.0, density: 1.55, dmg: 1.45, bossHp: 2.1, reward: 2.1, desc: "九霄雷落" },
  { id: 5, name: "无间劫", enemyHp: 2.4, density: 1.75, dmg: 1.6, bossHp: 2.5, reward: 2.6, desc: "不死不休" },
];

export function diffByLevel(n: number): DifficultyDef {
  return DIFFICULTIES[Math.max(0, Math.min(DIFFICULTIES.length - 1, Math.floor(n)))]!;
}
