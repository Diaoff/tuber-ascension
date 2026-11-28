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
