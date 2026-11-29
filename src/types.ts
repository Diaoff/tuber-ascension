import type { EnemyDef, WeaponDef } from "./config";

export type Phase = "title" | "wave" | "insight" | "shop" | "dead" | "win";

/** 悟道词条：每渡一劫免费四选一 */
export interface InsightDef {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  weight: number;
  desc: string;
  effect: Record<string, number>;
  /** 主属性键：同批去重、连选衰减、断供都按它算（多键独特牌也有） */
  attr?: string;
}

export interface Player {
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  iframes: number;
  hurt: number;
  /** 太极纹的护体：受伤时按比例攒下的临时护盾，shieldT 归零就散 */
  shield?: number;
  shieldT?: number;
  faceX: number;
  faceY: number;
  moveX: number;
  moveY: number;
}

/** 劫主专用状态（普通妖物为 undefined） */
export interface BossTele {
  x: number;
  y: number;
  r: number;
  /** 剩余预警时间 */
  t: number;
  max: number;
  /** 落地种类：spike 骨刺 / thunder 雷柱 / blood 血雨 */
  kind: string;
}

/** 劫主留下的区域伤害：毒痕 / 血雨 / 雷暴环 */
export interface BossHazard {
  x: number;
  y: number;
  r: number;
  life: number;
  max: number;
  /** 每秒伤害，按 0.3 秒一跳结算 */
  dps: number;
  kind: "poison" | "blood" | "spike" | "storm";
  tick: number;
  /** 雷暴环的扩散速度（px/s），普通圈忽略 */
  speed?: number;
}

export interface BossCtrl {
  cd: number;
  /** 地面预警（可多个：骨刺 1 点 / 雷柱 4 点 / 血雨 8 点） */
  teles: BossTele[] | null;
  pattern: string;
  raged: boolean;
  armored: boolean;
  /** 出场演出计时 */
  intro: number;
  /** 出场后经过的秒数（保证三个阶段一定被看到，不会因 DPS 过高被跳过） */
  age: number;
  castCount: number;
  /** 遁地中：不索敌、不渲染、不贴身 */
  buried?: boolean;
  /** 遁地剩余时间 */
  burrow?: number;
  /** 遁地出土地点（钻下去那一刻记下玩家位置） */
  emergeAt?: { x: number; y: number } | null;
  /** 吸血通道 */
  drain?: { t: number; r: number; tick: number } | null;
  /** 最近放的招式：HUD 血条下方显示招名，t 走完自动消失 */
  cast?: { name: string; t: number } | null;
  /** 已触发过的一次性阶段（split / clones / storm） */
  marks?: string[];
  /** 突进入侵计时：劫主不再永久悬停在 95~130px，每隔几秒冲上来贴一次身 */
  lungeClock?: number;
}

export interface EnemyEntity {
  boss?: BossCtrl;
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
  /** 行为冷却（远程射击 / 召唤 / 俯冲节奏） */
  actCd: number;
  /** 蓄力或引信剩余；>0 表示处于预警态且停住不动 */
  windup: number;
  /** 俯冲剩余时间 */
  dashT: number;
  /** 蓄力时锁定的方向 */
  dirX: number;
  dirY: number;
  /** 分裂体代数，1 表示已是小体、不再分 */
  gen?: number;
  /** 精英妖物：每 N 波一次的强制节点，高血量高收益，必掉宝箱 */
  elite?: boolean;
  /** 定身/眩晕剩余秒数，>0 时不移动不出手 */
  stunT?: number;
  /** 持续真伤：每秒伤害与剩余秒数 */
  dotDps?: number;
  dotT?: number;
  /** DOT 跳伤计时，避免每帧都蹦数字 */
  dotTick?: number;
}

/**
 * 地上的掉落物。
 * - mat：材料（打怪掉的绿点），一份同时给经验与金币
 * - gold：只给金币的来源（劫主那些「赏银」），不给经验
 * - fruit：灵果，回血
 * - crate：精英宝箱，拾取时回血并给一件高阶货（照 Brotato 的 Legendary Crate）
 */
export interface Loot {
  kind: "mat" | "gold" | "fruit" | "crate";
  /** 一旦进入吸引半径就永不解锁，玩家跑远也追 */
  lured: boolean;
  /** 剩余寿命（秒）：归零就碎掉，过期前会闪烁 */
  life?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  /** 材料带经验份数（gold / fruit 没有）：拾取时 value 进金币、xp 进修为 */
  xp?: number;
  /** 从袋子里释放出来的聚合份，画得大一圈 */
  bulk?: boolean;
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
  /** 斩光配色：按法宝五行取，缺省用白色 */
  color?: string;
  /** 线宽系数：重剑粗、快剑细 */
  weight?: number;
  /** 光束宽度（有值时画成直线光束，而不是弯曲斩光；落日弓专用） */
  beamWidth?: number;
  /** 扇形扫击弧度（有值时按以 x1,y1 为圆心、x2,y2 定半径的弧绘制） */
  arc?: number;
  /** 品阶 1~5：越高斩光越粗、末端多一枚符纹 */
  tier?: number;
}

/** 延迟结算的一击（三才剑的三段） */
export interface PendingHit {
  t: number;
  enemy: EnemyEntity;
  dmg: number;
  element: string;
  crit: boolean;
  tier?: number;
}

/** 剑阵（诛仙剑）：一个落点，按间隔结算多段伤害 */
export interface SwordArray {
  x: number;
  y: number;
  radius: number;
  ticks: number;
  done: number;
  interval: number;
  timer: number;
  dmg: number;
  element: string;
  life: number;
  maxLife: number;
  /** 弹幕配色：鬼火（默认）/ 毒针 / 血煞 / 雷 */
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

/** 灵纹：法宝上的一条随机词条，靠坊市洗练开出或重掷 */
export interface WeaponAffix {
  id: string;
  name: string;
  /** 直接合并进 stats 的属性键 */
  stat: string;
  value: number;
  /** 已被洗练的次数，决定下一次的价格 */
  rolls: number;
}

export interface WeaponInstance {
  def: WeaponDef;
  cd: number;
  /** 合璧匹配用：原始法宝 id 与原名，升阶不改这两个字段 */
  baseId: string;
  baseName: string;
  tier: number;
  /** 灵纹，未洗练过的法宝没有 */
  affix?: WeaponAffix;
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
  /** 伤害属性，用于劫主骨甲的「火可破」判定 */
  element: string;
  color: string;
  /** 星斗弹幕用：画成发光星点而不是箭矢 */
  star?: boolean;
  /** 雷珠：命中后跳向附近敌人 */
  chain?: { targets: number; falloff: number };
  /** 梵钟：命中的敌人定身（秒） */
  stun?: number;
  /** 镇魂符：落地后范围内定身 + 持续真伤 */
  root?: { duration: number; dotDps: number };
  /** 追魂弩：飞行途中持续朝这个目标转向 */
  home?: EnemyEntity;
  /** 环形音波用 */
  radius: number;
  growth: number;
  /** 抛物线弹头用 */
  tx: number;
  ty: number;
  speed: number;
}

/** 敌方弹幕（鬼火 / 毒针 / 血煞） */
export interface BossShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  damage: number;
  life: number;
  maxLife: number;
  /** 弹幕配色：默认鬼火 */
  tone?: "ghost" | "poison" | "blood" | "thunder";
  /** 追踪弹：会缓慢转向玩家 */
  homing?: boolean;
  /** 追踪转向速度（rad/s），默认 0.9 */
  turn?: number;
}

export interface Minion {
  /** 由第几件法宝召出（多把招魂幡各算各的存活上限，且站位错开） */
  owner?: number;
  /** 站位槽：绕玩家一圈的固定角度，避免多只鬼仆叠成一个 */
  slot?: number;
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

/** 万剑符：落点等待落剑 */
export interface RainDrop {
  x: number;
  y: number;
  delay: number;
  r: number;
  damage: number;
  element: string;
  tier: number;
  crit: boolean;
}

/** 阵眼：落地后固定不动，按间隔朝射程内最近的敌人开火（阵盘 / 九宫阵） */
export interface Turret {
  /** 原始法宝 id，用来判断「场上同款阵眼」数量 */
  id: string;
  x: number;
  y: number;
  r: number;
  /** 距下一次开火 */
  cd: number;
  interval: number;
  damage: number;
  range: number;
  life: number;
  maxLife: number;
  element: string;
  tier: number;
  critBonus: number;
  /** 绘制用的旋转相位 */
  rot: number;
  /** 开火闪烁 0~1 */
  flash: number;
}

/** 周天星斗阵：持续 duration 秒、每 interval 秒从视野边缘撒 count 颗星 */
export interface StarBarrage {
  t: number;
  duration: number;
  interval: number;
  count: number;
  damage: number;
  element: string;
  tier: number;
  critBonus: number;
  cd: number;
}

export type ShopKind = "weapon" | "pill" | "material" | "daoMark" | "accessory";

/** 链接属性：每 per 点 of，给 stat 加 value（"每 10 点气血上限 +1 护甲" 这种） */
export interface ItemLinkedRule {
  stat: string;
  of: "maxHp" | "level" | "weapons" | "slots" | string;
  per: number;
  value: number;
}

/** 需要写回调、塞不进属性表的道具效果 */
export interface ItemSpecial {
  type: string;
  [k: string]: number | string;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ShopKind;
  tier: number;
  price: number;
  consume?: boolean;
  effect?: Record<string, number>;
  linked?: ItemLinkedRule;
  special?: ItemSpecial;
  curse?: number;
  /** 每局限购件数（0/缺省 = 不限），如渡劫护符 1 */
  limit?: number;
  desc: string;
}

/** 已购的永久道具：买定离手，不可移除 */
export interface HeldItem {
  def: ItemDef;
}

/** 业障：黑市货折价卖，代价是一条永久的负词条 */
export interface CurseDeal {
  id: string;
  name: string;
  desc: string;
  effect: Record<string, number>;
}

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
  /** 黑市货：划掉的原价 */
  listPrice?: number;
  /** 黑市货带的业障，买下即永久生效 */
  curse?: CurseDeal;
  /** 永久道具（道纹 / 配饰）：买下后进背包，属性与回调长期生效 */
  item?: ItemDef;
}

export interface ShopState {
  slots: (ShopGood | null)[];
  locked: boolean[];
  rerollCost: number;
  /** 已装法宝区当前选中的那一件（-1 为无）；点两次同一边才炼化 */
  sellSelect: number;
}
