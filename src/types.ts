import type { EnemyDef, WeaponDef } from "./config";

export type Phase = "wave" | "shop" | "dead" | "win";

export interface Player {
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  iframes: number;
  hurt: number;
  faceX: number;
  faceY: number;
  moveX: number;
  moveY: number;
}

export interface EnemyEntity {
  def: EnemyDef;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  tags: string[];
  flash: number;
  kx: number;
  ky: number;
  wobble: number;
  spawnT: number;
}

export interface Loot {
  kind: "stone" | "fruit";
  /** 一旦进入吸引半径就永不解锁，玩家跑远也追 */
  lured: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  spin: number;
}

export interface Slash {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  crit: boolean;
}

export interface Floater {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface WeaponInstance {
  def: WeaponDef;
  cd: number;
  /** 合璧匹配用：原始法宝 id 与原名，升阶不改这两个字段 */
  baseId: string;
  baseName: string;
  tier: number;
}

export type ProjectileKind = "bullet" | "shell" | "ring";

export interface Projectile {
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  damage: number;
  crit: boolean;
  /** 剩余可穿透次数，命中后递减，小于 0 时移除 */
  pierce: number;
  life: number;
  maxLife: number;
  hit: Set<EnemyEntity>;
  explodeRadius: number;
  color: string;
  /** 环形音波用 */
  radius: number;
  growth: number;
  /** 抛物线弹头用 */
  tx: number;
  ty: number;
  speed: number;
}

export interface Minion {
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  atk: number;
  cd: number;
  life: number;
  wobble: number;
  flash: number;
}

export type ShopKind = "weapon" | "pill" | "material" | "daoMark" | "accessory";

export interface ShopGood {
  kind: ShopKind;
  id: string;
  name: string;
  tier: number;
  price: number;
  desc: string;
  weapon?: WeaponDef;
  effect?: Record<string, number>;
  consume?: boolean;
  slots?: number;
}

export interface ShopState {
  slots: (ShopGood | null)[];
  locked: boolean[];
  rerollCost: number;
}
