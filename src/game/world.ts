import {
  BALANCE,
  CHARACTER,
  CHARACTERS,
  ENEMY_SPEED_SCALE,
  INSIGHTS,
  ITEMS,
  REALMS,
  realmIndexForWave,
  rerollFirstForWave,
  rerollStepForWave,
  enemyById,
  charUnlockCost,
  diffByLevel,
  isCharUnlocked,
  parseRuleClasses,
  waveByNum,
  weaponById,
} from "../config";
import type { BossMove, CharacterDef, EnemyDef, InsightDef, WaveDef, WeaponDef } from "../config";
import { clamp, dist, pickWeighted, rand, randInt } from "../core/util";

/** 随机源开关转出去给无头仿真用（tools/sim.mjs 按 SIM_SEED 注入种子随机） */
export { setRng, setSeed, getSeed } from "../core/util";
import { EventBus } from "./events";
import { availableWeapons, createShop, fillShop, shopSlotCount } from "./shop";
import {
  MetaState,
  TALENTS,
  buyTalent as buyMetaTalent,
  loadMeta,
  markSeen,
  runReward,
  saveMeta,
  talentLevel,
} from "./meta";
import type {
  HeldItem,
  ItemDef,
  ItemLinkedRule,
  BossHazard,
  BossShot,
  BossTele,
  CurseDeal,
  EnemyEntity,
  Floater,
  Loot,
  Minion,
  Phase,
  Player,
  Projectile,
  RainDrop,
  ShopGood,
  PendingHit,
  ShopState,
  Slash,
  StarBarrage,
  SwordArray,
  Turret,
  WeaponAffix,
  WeaponInstance,
} from "../types";

/** 视野尺寸：canvas 逻辑分辨率，相机只会显示这一块 */
/** 逻辑视口：横屏时宽度会跟着窗口延伸（见 main.ts 的 resize），高度不超 1000 */
export let VIEW_W = 1280;
export let VIEW_H = 720;

/** 由 main.ts 在 resize 时调用：只改视野大小，不改画布像素 */
export function setViewSize(w: number, h: number): void {
  VIEW_W = w;
  VIEW_H = h;
}
/** 世界尺寸：比视野大一号，相机跟随玩家，远处也还有地方可跑 */
export const WORLD_W = 2400;
export const WORLD_H = 1350;
/** 一局打多少劫。M1 做 8 波验手感，M3 放长到 20 波走完整五层境界 */
/** 招式默认名：JSON 里写 label 就用 label，没写就按 pattern 兜一个 */
const PATTERN_NAME: Record<string, string> = {
  barrage: "弹幕",
  summon: "召来",
  pillar: "地刺",
  hazard: "毒痕",
  burrow: "遁地",
  drain: "吸取",
  rain: "血雨",
  stormRing: "雷环",
  homing: "追珠",
};

export const LAST_WAVE = 20;

/** 五行配色：斩光与弹体共用，让不同法宝的攻击一眼能分 */
const ELEMENT_COLOR: Record<string, string> = {
  wood: "#8fe0a0",
  water: "#6ec8ff",
  metal: "#f2f3ff",
  fire: "#ffab6b",
  earth: "#e8c37d",
  thunder: "#ffe08a",
};

function elementColor(element: string | undefined, fallback = "#ffffff"): string {
  return (element && ELEMENT_COLOR[element]) || fallback;
}

/** 两角之差，归一到 -π~π，用来判断目标是否落在扇形内 */
function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 灵石/灵果的吸引半径与速度区间。半径收在贴身一圈：不主动走过去就吃不到 */
const LURE_R = 110;
/** 灵石在场上的寿命（秒），过期就碎掉，逼玩家回头拿 */
const LOOT_LIFE = 14;
const LURE_MIN = 380;
const LURE_MAX = 1200;
/** 悟道同属性连选：每选过一次，该属性所有档位权重 -20%（乘 1/(1+0.2n)） */
const INSIGHT_ATTR_DECAY = 0.2;
/** 悟道同属性断供线：一条属性点满这么多条后不再出现在选项里 */
const INSIGHT_ATTR_CAP = 6;
/** 悟道单条词条的重读上限：同一篇功法最多选这么多遍 */
const INSIGHT_REPEAT_CAP = 2;

export type BuyResult = "ok" | "poor" | "slots" | "empty";

/**
 * 灵纹池：法宝的随机词条。只有掷出灵纹（或重掷）才生效，数值随法宝品阶放大。
 * base 是"t1 时的基准值"，实际 = base × tier × 0.8~1.2，所以道品的灵纹才有分量。
 */
const AFFIX_POOL: { id: string; name: string; stat: string; base: number }[] = [
  { id: "shuwei", name: "术威", stat: "damagePct", base: 4 },
  { id: "jifeng", name: "疾风", stat: "attackSpeed", base: 3 },
  { id: "lingxi", name: "灵犀", stat: "crit", base: 2 },
  { id: "cailing", name: "采灵", stat: "harvesting", base: 6 },
  { id: "tipo", name: "体魄", stat: "maxHpPct", base: 5 },
  { id: "nuoyi", name: "挪移", stat: "speedPct", base: 4 },
];

/** 一件法宝最多洗几次（含首次开纹）。洗满了就"灵纹已定"，防止无限投灵石 */
export const REFORGE_MAX = 5;

/** 这三条灵纹按百分数显示，其余按点数 */
const PCT_AFFIX = new Set(["damagePct", "maxHpPct", "speedPct"]);

export function formatAffix(a: WeaponAffix): string {
  const v = PCT_AFFIX.has(a.stat) ? `${a.value}%` : `${a.value}`;
  return `灵纹「${a.name}」 +${v}`;
}

/** 灵纹强度折算：不同词条之间不好直接比数值，按"相对基准的倍数"比较 */
function affixWeight(a: WeaponAffix | undefined): number {
  if (!a) return 0;
  const base = AFFIX_POOL.find((p) => p.id === a.id)?.base ?? 1;
  return a.value / base;
}

/** 品阶表：合璧产物命名与上限 */
const TIER_SUFFIX: Record<number, string> = {
  1: "凡品",
  2: "灵品",
  3: "宝品",
  4: "仙品",
  5: "道品",
};
export const MERGE_MAX_TIER = 5;

/**
 * 升到下一级需要的修为：照 Brotato 的 (L+3)² 曲线，换算到 0 基等级就是 (level+4)²。
 * 16 / 25 / 36 / 49 … 到 20 级累计约 4300 份材料。
 */
export function xpNeeded(level: number): number {
  const k = level + (BALANCE.level?.xpOffset ?? 4);
  return k * k;
}

/** 劫主出场延迟（秒）：先清一波小妖再压上来 */
const BOSS_INTRO_DELAY = 8;
/** 劫主锁波：倒计时走完后仍有这么多秒可斩首，期满遁走（balance.bossGate.limit，缺省 60） */
const BOSS_GATE_LIMIT = (): number => (BALANCE as any).bossGate?.limit ?? 60;
/** 劫主突进节奏：每 7.2 秒贴一次身，持续 1.8 秒。原来它永久停在 95~130px，
 *  玩家站着不动就能和它对射半小时——这就是「白骨道人被站撸」。 */
const LUNGE_CYCLE = 7.2;
const LUNGE_TIME = 1.8;
/** 突进期的速度：取「玩家速度 × 1.12」，保证追得上又不会瞬移贴脸。
 *  不能写成劫主自身速度的倍数——蜈蚣 speedMul 0.8，乘 2.4 就是 1.92 倍玩家速度，谁也跑不掉。 */
const LUNGE_RUSH = 1.12;
/** 突进撞上来的伤害倍率：站桩不动被劫主冲撞，比主动贴打更疼 */
const LUNGE_HIT = 1.2;
/** 现身头几秒先不突进，给玩家一段「先削血再躲」的缓冲（劫主斩首窗共 60 秒）。
 *  不能给太久：成型玩家 4~5 秒就能把白骨打死，宽限 6 秒等于整场都不突进，又变回站撸。 */
const LUNGE_GRACE = 3.5;
/** 撞完把自己弹开的距离：让贴身变成节奏，而不是贴脸持续磨血 */
const LUNGE_KNOCK = 46;
/** 阵眼（阵盘/八卦阵/九宫阵/蚩尤旗）与召唤物（招魂幡/万魂幡）都属「静态件」：
 *  伤害取自法宝面板、不随波次变，又不会像玩家那样买装滚雪球，中后期必然掉队。
 *  所以给它们一条与敌人血量同阶的成长线，参数放在 balance.json 的 staticGear，方便一起调。
 *  取 0.06 / 0.07：比血量成长 0.115 慢，差额由 engineering、攻速、多枚叠加补回来。 */
const turretWaveGain = (): number => BALANCE.staticGear?.turretWaveGain ?? 0.06;
const summonWaveGain = (): number => BALANCE.staticGear?.summonWaveGain ?? 0.07;

export interface Burst {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  color: string;
}

export class World {
  phase: Phase = "wave";
  wave = 1;
  timeLeft = 0;
  elapsed = 0;
  material = 0;
  /** 修为：只由材料给（一份材料同时给经验与金币），升级只扣它 */
  xp = 0;
  level = 0;
  xpNext = 8;
  /** 攒着还没领的悟道次数：渡劫一次 +1，每升一级再 +1 */
  pendingPicks = 0;
  /** 上一波没捡完的材料袋子：下一波开场原地释放，经验金币都留着 */
  bag: { xp: number; gold: number; count: number } = { xp: 0, gold: 0, count: 0 };
  /** 采灵复利：每渡一劫 ×1.05，波末发放份数 = floor(采灵 × reapMul) */
  reapMul = 1;
  /** 本局靠采灵分到的材料总份数（结算用） */
  reapTotal = 0;
  /** 升级累计的气血上限（每级 +1，独立于 blood % 放大，重算属性时不会被抹掉） */
  levelHp = 0;
  /** 本轮悟道的重投次数（每渡一劫清零，价格按 Brotato 的波数与次数公式涨） */
  insightRerolls = 0;
  insightRerollWave = 0;
  /** 事件总线：道具的 special 与道体特性挂在这里，不再往主循环塞 if */
  bus = new EventBus();
  /** 已购的永久道具（道纹 / 配饰），买定离手 */
  heldItems: HeldItem[] = [];
  /** 链接属性规则表：每 per 点 of 给 stat 加 value */
  linkedRules: ItemLinkedRule[] = [];
  /** 非属性类的道具开关（materialDropPct / revive 等），按 key 累加 */
  itemFlags: Record<string, number> = {};
  /** 噬灵冷却：每次命中最多 0.1 秒回一次，避免高攻速把回血刷成无敌 */
  lsCd = 0;
  /** 击杀回血（噬纹）的内部冷却：防剑阵一波清场时几十次触发叠成一条命 */
  killHealCd = 0;
  /** 幻纹的遁影：闪避成功留在原地的一道残影，附近妖物会先扑它 */
  decoy: { x: number; y: number; t: number } | null = null;
  /** 命中计数（雷纹这类「每 N 次」的道具要用） */
  hitCount = 0;
  lastReward = 0;
  kills = 0;
  totalDamage = 0;
  /** 本局斩掉的劫主（def.name），结算界面按劫序勾 */
  bossSlain: string[] = [];
  /** 本局选过的悟道（按顺序），结算界面复盘 */
  insightPicks: string[] = [];
  /** 悟道按「属性键」累计选过几次：同一条属性越点越难再出现，防止单一属性堆满 */
  insightAttrs: Record<string, number> = {};
  /** 悟道单条词条已选次数：同一篇功法最多读两遍，杜绝「一路只抽同一张」 */
  insightRepeats: Record<string, number> = {};

  player!: Player;
  stats!: Record<string, number>;
  /** 当前道体 */
  characterId = "tulingzi";
  private charDef: CharacterDef = CHARACTER;
  /** 法宝类目限制（only_class:sword），null 为不限 */
  allowedClasses: string[] | null = null;
  /** 悟道三选一候选 */
  insightOptions: InsightDef[] = [];
  private regenAcc = 0;
  /** 紫霄「暴击引雷」递归闸 */
  private linking = false;
  bonuses: Record<string, number> = {};

  weapons: WeaponInstance[] = [];
  /** 手持武器挥动：与 weapons 同下标，t 从 1 衰减，aim 为本次出手方向 */
  weaponAnim: { aim: number; t: number }[] = [];
  /** 已背的业障（黑市货换来的），还愿时按"后进先出"清掉 */
  debts: CurseDeal[] = [];
  /** 已还愿次数：每还一条，下一条更贵 */
  redeemed = 0;
  /** 转世存档（跨局）：道行与天赋 */
  meta: MetaState = loadMeta();
  /** 本局是否已结算道行 */
  private settled = false;
  /** 上一局得到的道行，供结算界面显示 */
  lastGain = 0;
  enemies: EnemyEntity[] = [];
  loots: Loot[] = [];
  slashes: Slash[] = [];
  floaters: Floater[] = [];
  projectiles: Projectile[] = [];
  minions: Minion[] = [];
  bursts: Burst[] = [];
  bossShots: BossShot[] = [];
  /** 劫主留下的区域伤害（毒痕 / 血雨 / 雷暴环） */
  hazards: BossHazard[] = [];
  /** 三才剑等待结算的后两段 */
  pending: PendingHit[] = [];

  /** 相机左上角世界坐标：只影响渲染与指针换算 */
  cam = { x: 0, y: 0 };
  /** 诛仙剑落下的剑阵 */
  arrays: SwordArray[] = [];
  /** 阵盘 / 九宫阵落下的阵眼 */
  turrets: Turret[] = [];
  /** 周天星斗阵的进行中弹幕 */
  barrages: StarBarrage[] = [];
  /** 万剑符待落下的剑 */
  rains: RainDrop[] = [];

  shop: ShopState = createShop();
  shopTip = "";
  shopTipTimer = 0;
  /** 标题界面的提示（买转世天赋时用） */
  titleTip = "";
  titleTipTimer = 0;

  /** 劫数（难度等级 0..5），标题界面选，开局后不变 */
  difficulty = 0;
  private waveCfg: WaveDef | null = null;
  /** 本劫生成预算（已按难度密度放大） */
  private waveBudget = 0;
  private spawned = 0;
  private spawnTimer = 0;
  /** 本劫的强制精英是否已出场（每 N 波一次，占一个生成预算） */
  private eliteSpawned = false;
  private hitStop = 0;
  private bossTimer = 0;
  private bossSpawned = false;
  /** 劫主锁波：倒计时已尽、劫主仍在时的剩余斩首时间 */
  gateLeft = 0;
  /** 本劫是否进过锁波（用于只提示一次） */
  gateStarted = false;
  /** 本劫劫主是否遁走（遁走只给三成劫赏） */
  bossEscaped = false;
  /** 已发放到第几层境界（0 起，-1 为尚未发放） */
  private realmApplied = -1;

  /** 金刚拳一类：连续命中堆叠的攻速（比例，0~cap），断档 0.7 秒清零 */
  private rampSpeed = 0;
  private rampTimer = 0;
  shake = 0;

  constructor() {
    this.charDef = CHARACTER;
    this.allowedClasses = parseRuleClasses(CHARACTER.rules);
    this.reset(false);
  }

  /** 选定道体并开一局 */
  /** 当前难度档 */
  diff() {
    return diffByLevel(this.difficulty);
  }

  /**
   * 难度引入曲线：第 1 劫就吃该档 30% 的压力，第 10 劫起吃满。
   * 旧版 (wave-1)/12 让第 1 劫恒为基线——六档在开局完全同数据（实测站桩半血过劫、
   * 玩家感知「难度没用」），现在开局就有档位差，又不会一上来就 2.4 倍血池劝退。
   */
  private diffRamp(): number {
    return clamp(0.3 + (0.7 * (this.wave - 1)) / 9, 0, 1);
  }

  private diffHpMul(): number {
    return 1 + (this.diff().enemyHp - 1) * this.diffRamp();
  }

  private diffDmgMul(): number {
    return 1 + (this.diff().dmg - 1) * this.diffRamp();
  }

  private diffDensity(): number {
    return 1 + (this.diff().density - 1) * this.diffRamp();
  }

  /** 劫主额外血量：同一根爬坡线，第 5 劫只吃半档 */
  private diffBossMul(): number {
    return 1 + (this.diff().bossHp - 1) * this.diffRamp();
  }

  /** 精英节点配置（照 Brotato 的精英设计：每 N 波一次强制精英，可控的高收益节点） */
  private eliteCfg(): {
    everyNWaves: number;
    startWave: number;
    earlyWave: number;
    earlyHpMul: number;
    hpMul: number;
    dmgMul: number;
    radiusMul: number;
    crateHeal: number;
    crateItemTier: number;
  } {
    const e = BALANCE.elite ?? {};
    return {
      everyNWaves: e.everyNWaves ?? 3,
      startWave: e.startWave ?? 3,
      earlyWave: e.earlyWave ?? 12,
      earlyHpMul: e.earlyHpMul ?? 0.75,
      hpMul: e.hpMul ?? 2.5,
      dmgMul: e.dmgMul ?? 1.5,
      radiusMul: e.radiusMul ?? 1.3,
      crateHeal: e.crateHeal ?? 100,
      crateItemTier: e.crateItemTier ?? 4,
    };
  }

  /** 本劫是否为强制精英波：从第 startWave 起每 N 波一次 */
  private isEliteWave(): boolean {
    const e = this.eliteCfg();
    if (this.wave < e.startWave) return false;
    return (this.wave - e.startWave) % e.everyNWaves === 0;
  }

  /** 标题界面切换劫数：只在未开局时改，改了立刻存档 */
  setDifficulty(n: number): boolean {
    if (this.phase !== "title") return false;
    const clamped = Math.max(0, Math.min(5, Math.floor(n)));
    if (clamped === this.difficulty) return false;
    this.difficulty = clamped;
    const d = this.diff();
    this.titleTip = `劫数 · ${d.name}　敌人 ${Math.round(d.enemyHp * 100)}% 血 / ${Math.round(d.density * 100)}% 量 / 道行 ×${d.reward}`;
    this.titleTipTimer = 2.6;
    return true;
  }

  startRun(id: string): boolean {
    const def = CHARACTERS.find((c) => c.id === id) ?? CHARACTER;
    // 道行解锁：未达门槛不许入道
    if (!isCharUnlocked(def, this.meta.daohen)) {
      this.titleTip = `道行不足 · ${def.name} 需 ${charUnlockCost(def) ?? 0}`;
      this.titleTipTimer = 2.4;
      return false;
    }
    this.charDef = def;
    this.characterId = def.id;
    this.noteCodex("chars", def.id);
    if (def.startWeapon) this.noteCodex("weapons", def.startWeapon);
    this.allowedClasses = parseRuleClasses(def.rules);
    this.reset(true);
    return true;
  }

  reset(start = false): void {
    this.phase = "wave";
    this.wave = 0;
    this.timeLeft = 0;
    this.elapsed = 0;
    // 开局灵石：阵师（诸葛）自带一笔布阵资材，否则买不起第一件阵法
    this.material = start ? (this.charDef.multipliers?.startMaterial ?? 0) : 0;
    this.kills = 0;
    this.totalDamage = 0;
    this.xp = 0;
    this.level = 0;
    this.levelHp = 0;
    this.xpNext = xpNeeded(0);
    this.pendingPicks = 0;
    this.bag = { xp: 0, gold: 0, count: 0 };
    this.reapMul = 1;
    this.reapTotal = 0;
    this.heldItems = [];
    this.linkedRules = [];
    this.itemFlags = {};
    this.lsCd = 0;
    this.killHealCd = 0;
    this.hitCount = 0;
    this.bus.clear();
    this.bossSlain = [];
    this.insightPicks = [];
    this.insightAttrs = {};
    this.insightRepeats = {};
    this.bonuses = {};
    this.debts = [];
    this.redeemed = 0;
    this.settled = false;
    this.enemies = [];
    this.loots = [];
    this.slashes = [];
    this.floaters = [];
    this.projectiles = [];
    this.minions = [];
    this.bursts = [];
    this.bossShots = [];
    this.hazards = [];
    this.pending = [];
    this.arrays = [];
    this.turrets = [];
    this.decoy = null;
    this.barrages = [];
    this.rains = [];
    this.weapons = [];
    this.weaponAnim = [];
    this.spawned = 0;
    this.spawnTimer = 0;
    this.hitStop = 0;
    this.shake = 0;
    this.realmApplied = -1;
    this.rampSpeed = 0;
    this.rampTimer = 0;
    this.shop = createShop();

    this.player = {
      x: WORLD_W / 2,
      y: WORLD_H / 2,
      r: 16,
      hp: 100,
      maxHp: 100,
      speed: 260,
      iframes: 0,
      hurt: 0,
      faceX: 1,
      faceY: 0,
      moveX: 0,
      moveY: 0,
    };
    this.recomputeStats();
    this.player.hp = this.stats.maxHp;
    this.snapCamera();

    const startId = this.charDef.startWeapon;
    if (start && startId) {
      this.weapons.push(this.makeWeapon(weaponById(startId), 0.25));
    }

    if (start) {
      // 转世天赋「起财」：开局手头就有点灵石
      this.material += 20 * talentLevel(this.meta, "qicai");
      this.startWave(1);
    } else {
      // 未选道体：停在选角界面，不开始波次
      this.phase = "title";
      this.timeLeft = 0;
    }
  }

  // ---------------------------------------------------------------- 属性

  private recomputeStats(): void {
    const prevMax = this.player ? this.player.maxHp : 0;
    const base: Record<string, number> = { ...(BALANCE.player as Record<string, number>) };
    base.maxHpPct = 0;
    base.speedPct = 0;
    base.shopSlots = BALANCE.shop.slotsBase;

    for (const [k, v] of Object.entries(this.bonuses)) {
      base[k] = (base[k] ?? 0) + v;
    }
    for (const [k, v] of Object.entries(this.charDef.stats)) {
      base[k] = (base[k] ?? 0) + v;
    }
    for (const inst of this.weapons) {
      const a = inst.affix;
      if (!a) continue;
      base[a.stat] = (base[a.stat] ?? 0) + a.value;
    }
    // 武器类别套装：同名类别凑够 2/3/4/5/6 把，阶梯加成累加
    const classCount = this.weaponClassCount();
    for (const [cls, n] of Object.entries(classCount)) {
      const set = (BALANCE.classSets as Record<string, { tiers: { count: number; stats: Record<string, number> }[] }> | undefined)?.[cls];
      if (!set) continue;
      for (const t of set.tiers) {
        if (n < t.count) continue;
        for (const [k, v] of Object.entries(t.stats)) base[k] = (base[k] ?? 0) + v;
      }
    }
    for (const [k, v] of Object.entries(this.charDef.locks)) {
      base[k] = v;
    }

    // 转世天赋「淬体」：直接加气血（吃得到气血%的放大）
    base.maxHp += 10 * talentLevel(this.meta, "cuiti");
    base.maxHp = base.maxHp * (1 + base.maxHpPct / 100);
    // 升级加的气血上限固定生效，不吃 % 放大
    base.maxHp += this.levelHp;
    base.speed = base.speed * (1 + base.speedPct / 100);
    // 灵窍：道体基础窍数 + 加成（开窍诀、空纹）
    const baseSlots = BALANCE.player.slots ?? 6;
    base.slots = clamp(
      (this.charDef.slots ?? baseSlots) + (base.slots - baseSlots) + talentLevel(this.meta, "juling"),
      1,
      12,
    );

    // 链接属性：每 per 点 of，给 stat 加 value。依赖的 of 都已在上面算好，
    // 所以放在最后一步（读的时候照 Brotato 的做法动态算，不预存死值）
    for (const rule of this.linkedRules) {
      const of =
        rule.of === "level"
          ? this.level
          : rule.of === "weapons"
            ? this.weapons.length
            : rule.of === "slots"
              ? base.slots
              : (base[rule.of] ?? 0);
      const add = Math.floor((of ?? 0) / Math.max(1, rule.per)) * rule.value;
      if (add !== 0) base[rule.stat] = (base[rule.stat] ?? 0) + add;
    }

    this.stats = base;

    if (this.player) {
      this.player.maxHp = base.maxHp;
      const diff = base.maxHp - prevMax;
      if (diff > 0) this.player.hp += diff;
      this.player.hp = Math.min(this.player.hp, base.maxHp);
      this.player.speed = base.speed;
    }
  }

  /** 已装法宝按类别计数（套装判定用） */
  weaponClassCount(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const w of this.weapons) {
      const cls = (w.def as { class?: string }).class;
      if (!cls) continue;
      out[cls] = (out[cls] ?? 0) + 1;
    }
    return out;
  }

  /** 某类别当前吃到的套装档位（0 = 还没凑够 2 把）与下一档还差几把 */
  classSetInfo(cls: string): { name: string; count: number; tier: number; max: number; next: number } {
    const set = (BALANCE.classSets as Record<string, { name: string; tiers: { count: number }[] }> | undefined)?.[cls];
    const count = this.weaponClassCount()[cls] ?? 0;
    if (!set) return { name: "", count, tier: 0, max: 6, next: 0 };
    let tier = 0;
    for (const t of set.tiers) if (count >= t.count) tier = t.count;
    const nextTier = set.tiers.find((t) => count < t.count);
    return {
      name: set.name,
      count,
      tier,
      max: set.tiers[set.tiers.length - 1].count,
      next: nextTier ? nextTier.count : 0,
    };
  }

  /**
   * 永久道具：买定离手。
   * 属性键进 bonuses，链接规则进 linkedRules，其余开关（materialDropPct / shopGuaranteeTier…）
   * 进 itemFlags，需要回调的走事件总线。
   */
  applyItem(def: ItemDef): void {
    this.heldItems.push({ def });
    this.noteCodex("items", def.id);
    const statKeys = new Set<string>([
      ...Object.keys(BALANCE.player as Record<string, number>),
      "maxHpPct",
      "speedPct",
      "rangePct",
      "shopSlots",
      "slots",
    ]);
    const stats: Record<string, number> = {};
    for (const [k, v] of Object.entries(def.effect ?? {})) {
      if (statKeys.has(k)) stats[k] = v;
      else this.itemFlags[k] = (this.itemFlags[k] ?? 0) + v;
    }
    if (Object.keys(stats).length) this.applyEffect(stats);
    if (def.linked) {
      this.linkedRules.push(def.linked);
      this.recomputeStats();
    }
    // 道具自带业障：一条 2% 气血上限，可按「还愿」赎掉
    const curses = def.curse ?? 0;
    if (curses > 0) {
      const deal: CurseDeal = {
        id: `${def.id}_curse`,
        name: `${def.name}业障`,
        desc: `气血上限 -${curses * 2}%`,
        effect: { maxHpPct: -curses * 2 },
      };
      this.debts.push(deal);
      this.applyEffect(deal.effect);
    }
    this.registerItemSpecial(def);
    this.bus.emit("buy", { kind: def.category, def });
  }

  /** 需要写回调的道具：挂到总线上，换局时由 bus.clear() 一并摘掉 */
  private registerItemSpecial(def: ItemDef): void {
    const sp = def.special;
    if (!sp) return;
    const tag = `item:${def.id}`;
    if (sp.type === "healOnKill") {
      const pct = (sp.pct as number) ?? 3;
      this.bus.on(
        "kill",
        () => {
          if (this.killHealCd > 0) return;
          this.killHealCd = 0.5;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + (this.player.maxHp * pct) / 100);
        },
        tag,
      );
    } else if (sp.type === "nthHitThunder") {
      const every = Math.max(1, (sp.every as number) ?? 4);
      const pct = (sp.pct as number) ?? 60;
      this.bus.on(
        "hit",
        (p: { enemy: EnemyEntity; dmg: number }) => {
          this.hitCount += 1;
          if (this.hitCount % every !== 0) return;
          if (p.enemy && p.enemy.hp > 0) this.thunderLink(p.enemy, p.dmg * (pct / 100));
        },
        tag,
      );
    }
  }

  private applyEffect(effect: Record<string, number>): void {
    for (const [k, v] of Object.entries(effect)) {
      this.bonuses[k] = (this.bonuses[k] ?? 0) + v;
    }
    this.recomputeStats();
  }

  // ------------------------------------------------------- 道体特性（rules / multipliers）

  /** 读 multipliers 里的倍率，缺省 1 */
  private charMult(key: string): number {
    return this.charDef.multipliers?.[key] ?? 1;
  }

  private hasRule(name: string): boolean {
    return (this.charDef.rules ?? []).includes(name);
  }

  /** 读「名字:数字」形式的规则，缺省取 dflt */
  private ruleNum(name: string, dflt: number): number {
    for (const r of this.charDef.rules ?? []) {
      if (r.startsWith(name + ":")) {
        const n = Number(r.slice(name.length + 1));
        return Number.isFinite(n) ? n : dflt;
      }
    }
    return dflt;
  }

  /** 暴击倍率：基线 × critDamage 倍率（白狐 2.5） */
  private critMultiplier(): number {
    return BALANCE.formulas.damage.critMultiplier * this.charMult("critDamage");
  }

  /** 紫霄：暴击时引一道雷打到最近的另一只妖（不递归） */
  private thunderLink(e: EnemyEntity, dmg: number): void {
    if (this.linking) return;
    this.linking = true;
    let best: EnemyEntity | null = null;
    let bestD = 240 * 240;
    for (const other of this.enemies) {
      if (other.hp <= 0 || other === e) continue;
      const d = (other.x - e.x) ** 2 + (other.y - e.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = other;
      }
    }
    if (best) {
      this.slashes.push({
        x1: e.x,
        y1: e.y,
        x2: best.x,
        y2: best.y,
        life: 0.16,
        maxLife: 0.16,
        crit: false,
        color: "#bcd8ff",
        weight: 1.1,
      });
      this.applyHit(best, dmg * 0.6, false, "metal");
    }
    this.linking = false;
  }

  /** 无序：每劫开局赌一把——空窍够就白得一件法宝，否则 +8 点属性 */
  private grantRandomPerWave(): void {
    if (!this.hasRule("random_per_wave")) return;
    const free = this.slotLimit - this.usedSlots;
    if (free > 0 && rand() < 0.5) {
      const pool = availableWeapons(this.allowedClasses, this.wave);
      if (pool.length) {
        const def = weaponById(pool[randInt(0, pool.length - 1)]);
        this.weapons.push(this.makeWeapon(def, 0.3));
        this.floaters.push({
          x: this.player.x,
          y: this.player.y - 40,
          text: `散修 · 拾得 ${def.name}`,
          vy: -26,
          size: 14,
          life: 1.4,
          maxLife: 1.4,
          color: "#ffe08a",
        });
        return;
      }
    }
    const keys = ["damagePct", "crit", "maxHpPct", "speedPct", "attackSpeed", "harvesting"];
    const key = keys[randInt(0, keys.length - 1)];
    this.applyEffect({ [key]: 8 });
    this.floaters.push({
      x: this.player.x,
      y: this.player.y - 40,
      text: `散修 · 顿悟 ${key} +8`,
      vy: -26,
      size: 14,
      life: 1.4,
      maxLife: 1.4,
      color: "#9fe0c1",
    });
  }

  // ---------------------------------------------------------------- 合璧

  private makeWeapon(def: WeaponDef, cd = 0.3): WeaponInstance {
    return { def, cd, baseId: def.id, baseName: def.name, tier: def.tier };
  }

  /** 自动合璧：同名同阶两件 → 上一阶。可能连锁（两件灵品再合宝品）。 */
  /** 能否与已装里的同款同阶合成（品阶未到上限、且另有同款同阶） */
  canMergeAt(index: number): boolean {
    const a = this.weapons[index];
    if (!a || !a.baseId || a.tier >= MERGE_MAX_TIER) return false;
    return this.weapons.some((b, j) => j !== index && b.baseId === a.baseId && b.tier === a.tier);
  }

  /**
   * 主动合璧：把第 index 件与同款同阶的另一件合成，能连锁就一直合到不能合为止。
   * 战场里不开放，只在坊市（整理装备的地方）给一次点击。
   */
  mergeAt(index: number): boolean {
    if (this.phase !== "shop") return false;
    if (!this.canMergeAt(index)) {
      this.setTip("手里没有第二件同款同阶法宝");
      return false;
    }
    let i = index;
    let times = 0;
    let lastName = "";
    let guard = 0;
    while (guard++ < 16) {
      const a = this.weapons[i];
      if (!a || !a.baseId || a.tier >= MERGE_MAX_TIER) break;
      const j = this.weapons.findIndex(
        (b, k) => k !== i && b.baseId === a.baseId && b.tier === a.tier,
      );
      if (j < 0) break;
      const next = this.mergeTwo(a, this.weapons[j]);
      this.weapons[i] = next;
      this.weapons.splice(j, 1);
      if (j < i) i -= 1;
      lastName = next.def.name;
      times += 1;
    }
    if (!times) return false;
    this.recomputeStats();
    this.shop.sellSelect = -1;
    this.setTip(`合璧！${lastName}${times > 1 ? ` · 连合 ${times} 次` : ""}`);
    return true;
  }

  /** 整包合璧：把能合的全都合掉（调试 / 老存档整理用，游戏流程不再自动调用） */
  mergeAll(): string[] {
    const merged: string[] = [];
    let guard = 0;
    while (guard++ < 16) {
      let hit = false;
      for (let i = 0; i < this.weapons.length && !hit; i++) {
        for (let j = i + 1; j < this.weapons.length; j++) {
          const a = this.weapons[i];
          const b = this.weapons[j];
          if (!a.baseId || !b.baseId) continue;
          if (a.baseId !== b.baseId || a.tier !== b.tier) continue;
          if (a.tier >= MERGE_MAX_TIER) continue;
          const next = this.mergeTwo(a, b);
          this.weapons[i] = next;
          this.weapons.splice(j, 1);
          merged.push(next.def.name);
          hit = true;
          break;
        }
      }
      if (!hit) break;
    }
    // 合璧会换掉带灵纹的那件，属性要跟着重算
    if (merged.length) this.recomputeStats();
    return merged;
  }

  private mergeTwo(a: WeaponInstance, b: WeaponInstance): WeaponInstance {
    const tier = a.tier + 1;
    const def: WeaponDef = {
      ...a.def,
      name: `${a.baseName}·${TIER_SUFFIX[tier] ?? "道品"}`,
      tier,
      damage: Math.round(a.def.damage * 2.2),
      cooldown: +(a.def.cooldown * 0.92).toFixed(2),
      range: Math.round(a.def.range * 1.08),
      price: Math.round(a.def.price * 2.4),
    };
    // 合璧保留两件里更强的那条灵纹，但数值不随品阶重算（品阶涨、灵纹相对变淡）
    const affix =
      affixWeight(a.affix) >= affixWeight(b.affix) ? a.affix : b.affix;
    return {
      def,
      cd: Math.min(a.cd, b.cd, 0.3),
      baseId: a.baseId,
      baseName: a.baseName,
      tier,
      affix: affix ? { ...affix } : undefined,
    };
  }

  get usedSlots(): number {
    return this.weapons.reduce((sum, w) => sum + w.def.slots, 0);
  }

  get slotLimit(): number {
    return this.stats.slots ?? 6;
  }

  // ---------------------------------------------------------------- 波次

  /** 当前境界 */
  get realm() {
    return REALMS[realmIndexForWave(Math.max(1, this.wave))] ?? REALMS[0];
  }

  startWave(n: number): void {
    const cfg = waveByNum(n);
    this.wave = n;
    this.phase = "wave";
    this.bus.emit("waveStart", { wave: n });

    // 破境：进新的一层境界时给一次固定增益，横幅提示
    const ri = realmIndexForWave(n);
    if (ri > this.realmApplied) {
      this.realmApplied = ri;
      const realm = REALMS[ri];
      if (realm && Object.keys(realm.effect).length) this.applyEffect(realm.effect);
      if (n > 1 && realm) {
        this.shake = Math.max(this.shake, 12);
        this.bursts.push({
          x: this.player.x,
          y: this.player.y,
          r: 220,
          life: 0.95,
          maxLife: 0.95,
          color: "rgba(226,192,105,0.55)",
        });
        this.floaters.push({
          x: this.player.x,
          y: this.player.y - 90,
          vy: -20,
          text: `破境 · ${realm.name}`,
          color: "#f0d08a",
          life: 2.6,
          maxLife: 2.6,
          size: 36,
        });
        this.setTip(`破境 · ${realm.name}　${realm.desc}`);
      }
    }
    this.waveCfg = cfg;
    // 难度：密度只放大"这一劫打多少只"，不改生成节奏与波次时长
    this.waveBudget = Math.ceil(cfg.spawnBudget * this.diffDensity());
    this.timeLeft = cfg.duration;
    this.spawned = 0;
    this.eliteSpawned = false;
    this.spawnTimer = 0.55;
    this.enemies = [];
    this.projectiles = [];
    this.minions = [];
    this.turrets = [];
    this.barrages = [];
    this.rains = [];
    this.bossShots = [];
    this.hazards = [];
    this.bossTimer = cfg.boss ? BOSS_INTRO_DELAY : 0;
    this.bossSpawned = false;
    this.gateLeft = 0;
    this.gateStarted = false;
    this.bossEscaped = false;
    // 阵纹：每劫开局自身脚边先落一枚虚阵（不占窍、不吃 mirrors）
    const perWave = this.itemFlags.autoTurretPerWave ?? 0;
    for (let i = 0; i < perWave; i++) {
      const at = this.enemies[0];
      const target = at ?? ({ x: this.player.x + 80, y: this.player.y } as EnemyEntity);
      this.placeTurret(this.itemTurretDef(), target);
    }

    // 紫霄：每劫开局自损气血（保底 1 点，不会自己把自己劈死）
    const selfDmg = this.ruleNum("self_damage_per_wave", 0);
    if (selfDmg > 0 && n > 1) {
      const loss = Math.min(this.player.hp - 1, this.player.hp * selfDmg);
      if (loss > 0) {
        this.player.hp -= loss;
        this.floaters.push({
          x: this.player.x,
          y: this.player.y - 46,
          text: `引雷反噬 -${Math.round(loss)}`,
          vy: -26,
          size: 14,
          life: 1.2,
          maxLife: 1.2,
          color: "#b9a6ff",
        });
      }
    }

    // 无序：每劫开局赌一把
    this.grantRandomPerWave();

    // 上一劫没捡完的材料，在开局这一刻围着玩家落出来（经验金币都在，不用你再掏钱）
    this.releaseBag();
  }

  private endWave(): void {
    this.timeLeft = 0;
    this.bus.emit("waveEnd", { wave: this.wave });
    this.enemies = [];
    this.projectiles = [];
    // 没捡完的材料打包进袋子：下一波开场再落出来，经验金币全留着，不会单方面变成钱
    for (const l of this.loots) {
      if (l.kind === "fruit") {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + l.value);
      } else {
        this.bag.gold += l.value;
        this.bag.xp += l.xp ?? 0;
        this.bag.count += 1;
      }
    }
    this.loots = [];
    if (this.bag.count > 0) {
      this.setTip(`袋中 ${this.bag.count} 份材料 · 下一劫开场落出来`);
    }

    // 劫赏：每渡一劫得一笔灵石，保证坊市有得买；劫主遁走则只给三成
    this.lastReward = this.bossEscaped ? Math.ceil((3 + this.wave) / 3) : 3 + this.wave;
    this.material += this.lastReward;

    // 采灵：唯一的复利。波末按当前采灵值分材料，分完自己涨 5%，滚雪球
    const reap = this.reapNow();
    if (reap > 0) {
      this.material += reap;
      this.gainXp(reap);
      this.reapTotal += reap;
      this.floaters.push({
        x: this.player.x,
        y: this.player.y - 92,
        vy: -20,
        text: `采灵 +${reap}`,
        color: "#9fe0a8",
        life: 1.8,
        maxLife: 1.8,
        size: 20,
      });
    }
    const cfgLoot = BALANCE.loot ?? {};
    this.reapMul = Math.min(cfgLoot.reapMulMax ?? 4, this.reapMul * (cfgLoot.reapGrowth ?? 1.05));
    if (this.bossEscaped) {
      this.shake = Math.max(this.shake, 14);
      this.floaters.push({
        x: this.player.x,
        y: this.player.y - 74,
        vy: -22,
        text: `劫主遁走 · 劫赏只得 ${this.lastReward}`,
        color: "#c9776a",
        life: 2.4,
        maxLife: 2.4,
        size: 28,
      });
    }

    if (this.wave >= LAST_WAVE) {
      // 最后一劫的劫主遁走 = 功亏一篑，不算通关
      this.phase = this.bossEscaped ? "dead" : "win";
      this.settleRun();
      return;
    }
    // 渡劫本身给一次悟道；升级攒下的次数也在这一起领
    this.pendingPicks += 1;
    this.openInsight();
  }

  /** 悟道词条过滤：远程/召唤类只发给能用到它们的道体 */
  private insightAllowed(def: InsightDef): boolean {
    if (!this.allowedClasses) return true;
    const hasRanged = this.allowedClasses.some((c) => c === "ranged" || c === "talisman");
    const hasArray = this.allowedClasses.includes("array");
    if (!hasRanged && "ranged" in def.effect) return false;
    if (!hasArray && "engineering" in def.effect) return false;
    return true;
  }

  /**
   * 悟道词条的「属性键」。
   * 一条词条不论几档、几个键，都归到它的主属性上（多键取第一个），
   * 这样同批四张不撞属性、连点同一属性要付衰减代价，独特词条也不会绕过这道墙。
   */
  private insightAttrKey(def: InsightDef): string {
    if (def.attr) return def.attr;
    const keys = Object.keys(def.effect ?? {});
    return keys[0] ?? `id:${def.id}`;
  }

  private rollInsights(): void {
    const pool = new Map<string, InsightDef>(
      INSIGHTS.filter((i) => this.insightAllowed(i)).map((i) => [i.id, i]),
    );
    this.insightOptions = [];
    // 四选一（Brotato 的升级面板同样是四个选项）
    const lucky = 1 + (this.stats.luck ?? 0) / 100;
    const tierMul = (tier: number): number => {
      // 等级越高，妙悟/顿悟越容易冒头
      if (tier >= 3) return Math.max(0.6, 0.4 + 0.10 * this.level) * lucky;
      if (tier === 2) return (1 + 0.05 * this.level) * lucky;
      return 1;
    };
    // 稀有度保底：Lv5 起至少一张妙悟，Lv12 起至少一张顿悟
    const minTier = this.insightFloorTier();
    const takenAttrs = new Set<string>();
    const attrs = this.insightAttrs ?? (this.insightAttrs = {});
    const repeats = this.insightRepeats ?? (this.insightRepeats = {});

    /** 按筛选条件算权重：同属性点得越多，权重越低（一次 -20%，点满即断供） */
    const buildWeights = (filter: (def: InsightDef) => boolean): Record<string, number> => {
      const w: Record<string, number> = {};
      for (const [id, def] of pool) {
        if (!filter(def)) continue;
        const picked = attrs[this.insightAttrKey(def)] ?? 0;
        w[id] = (def.weight * tierMul(def.tier)) / (1 + INSIGHT_ATTR_DECAY * picked);
      }
      return w;
    };

    for (let n = 0; n < 4 && pool.size > 0; n++) {
      const tierOk = (def: InsightDef): boolean => (n === 0 && minTier > 1 ? def.tier >= minTier : true);
      // 同一批四张不许撞属性；某属性点满 INSIGHT_ATTR_CAP 次后直接断供
      const freshOk = (def: InsightDef): boolean => {
        const attr = this.insightAttrKey(def);
        if (takenAttrs.has(attr)) return false;
        if ((repeats[def.id] ?? 0) >= INSIGHT_REPEAT_CAP) return false;
        return (attrs[attr] ?? 0) < INSIGHT_ATTR_CAP;
      };
      let weights = buildWeights((d) => tierOk(d) && freshOk(d));
      if (Object.keys(weights).length === 0) weights = buildWeights(tierOk);
      if (Object.keys(weights).length === 0) weights = buildWeights(freshOk);
      if (Object.keys(weights).length === 0) weights = buildWeights(() => true);
      if (Object.keys(weights).length === 0) break;
      const pickedId = pickWeighted(weights);
      const def = pool.get(pickedId)!;
      takenAttrs.add(this.insightAttrKey(def));
      this.insightOptions.push(def);
      pool.delete(pickedId);
    }
    // 图鉴：抽到就算「遇见」，四张一起录
    for (const o of this.insightOptions) this.noteCodex("insights", o.id);
  }

  /** 本轮悟道的最低档位（稀有度保底） */
  insightFloorTier(): number {
    if (this.level >= 12) return 3;
    if (this.level >= 5) return 2;
    return 1;
  }

  /** 悟道重投价：照商店换货同一套整型曲线（Brotato 的波数公式，玩家能口算） */
  insightRerollCost(): number {
    if (this.insightRerollWave !== this.wave) {
      this.insightRerollWave = this.wave;
      this.insightRerolls = 0;
    }
    return rerollFirstForWave(this.wave) + this.insightRerolls * rerollStepForWave(this.wave);
  }

  /** 花灵石换一批悟道选项（不消耗攒下的次数） */
  rerollInsights(): boolean {
    if (this.phase !== "insight") return false;
    const cost = this.insightRerollCost();
    if (this.material < cost) {
      this.setTip(`灵石不足 · 换一批要 ${cost}`);
      return false;
    }
    this.material -= cost;
    this.insightRerolls += 1;
    this.rollInsights();
    this.setTip("再观天机");
    return true;
  }

  /** 选一条悟道，随后进坊市 */
  chooseInsight(index: number): boolean {
    if (this.phase !== "insight") return false;
    const def = this.insightOptions[index];
    if (!def) return false;

    this.applyEffect(def.effect);
    const attr = this.insightAttrKey(def);
    this.insightAttrs[attr] = (this.insightAttrs[attr] ?? 0) + 1;
    this.insightRepeats[def.id] = (this.insightRepeats[def.id] ?? 0) + 1;
    this.insightPicks.push(def.name);
    this.insightOptions = [];
    this.setTip(`悟道 · ${def.name}`);
    // 手里还攒着次数（升级 / 渡劫）就继续领，领完才进货
    this.openInsight();
    return true;
  }

  /** 还有攒着的悟道就再发一轮选项，否则进坊市 */
  private openInsight(): void {
    if (this.pendingPicks > 0) {
      this.pendingPicks -= 1;
      this.rollInsights();
      this.phase = "insight";
      return;
    }
    this.enterShop();
  }

  /** 进坊市：铺货、清选中、换货价回到起始 */
  private enterShop(): void {
    fillShop(this.shop, shopSlotCount(this.stats), {
      // 前两劫一定要有一件法宝：否则开局坊市可能四格全是丹药，第一劫无从构建
      guaranteeWeapon: this.wave <= 2,
      classes: this.allowedClasses,
      wave: this.wave,
      luck: this.stats.luck ?? 0,
      bossWave: !!waveByNum(this.wave)?.boss,
      noWeapon: this.hasRule("no_shop_weapon"),
      biasClass: this.hasRule("array_bias") ? "array" : undefined,
      guaranteeTier: this.itemFlags.shopGuaranteeTier ?? 0,
      material: this.material,
      heldItemIds: this.heldItems.map((h) => h.def.id),
    });
    this.shop.sellSelect = -1;
    this.shop.rerollCost = rerollFirstForWave(this.wave);
    this.bus.emit("shopRefresh", { wave: this.wave });
    this.phase = "shop";
  }

  continueFromShop(): void {
    if (this.phase !== "shop") return;
    this.startWave(this.wave + 1);
  }

  // ---------------------------------------------------------------- 坊市

  buy(index: number): BuyResult {
    if (this.phase !== "shop") return "empty";
    let mergedName = "";
    const good: ShopGood | null = this.shop.slots[index] ?? null;
    if (!good) return "empty";
    if (this.material < good.price) {
      this.setTip("灵石不足");
      return "poor";
    }
    if (good.kind === "weapon") {
      if (this.allowedClasses && good.weapon && !this.allowedClasses.includes(good.weapon.class)) {
        this.setTip(`${this.charDef.name}道体不合此宝`);
        return "empty";
      }
      const need = good.slots ?? 1;
      // 手里已有同款同阶时，买进来就能当场合璧（两件并一件，窍反而变少），
      // 所以这种买法不吃窍位——否则满窍时连「买来合」的机会都没有
      const dupeIdx =
        good.weapon && good.tier < MERGE_MAX_TIER
          ? this.weapons.findIndex(
              (it) => it.baseId === good.id && it.tier === good.tier,
            )
          : -1;
      const realNeed = dupeIdx >= 0 ? 0 : need;
      if (this.usedSlots + realNeed > this.slotLimit) {
        const free = this.slotLimit - this.usedSlots;
        this.setTip(
          free <= 0
            ? "灵窍已满 · 先炼化或合璧"
            : `灵窍不足 · 需 ${need} 窍，余 ${free}`,
        );
        return "slots";
      }
      if (good.weapon) {
        this.weapons.push(this.makeWeapon(good.weapon, 0.3));
        this.noteCodex("weapons", good.id);
        // 同款同阶：当场并成下一品，省掉「买了还得再点一次」的一步
        if (dupeIdx >= 0) {
          const idx = this.weapons.length - 1;
          if (this.mergeAt(idx)) {
            mergedName = this.weapons[this.weapons.length - 1]?.def.name ?? "";
          }
        }
      }
    } else if (good.item) {
      // 限额道具（如渡劫护符 limit 1）：买定离手但每局限买 N 件，
      // 否则大额出口会退化成「叠护符 = 免伤」，把平衡抬穿（M26 实测 8/8 全胜）
      const cap = good.item.limit ?? 0;
      if (cap > 0 && this.heldItems.filter((h) => h.def.id === good.item!.id).length >= cap) {
        this.setTip(`${good.name}至多持有 ${cap} 件`);
        return "empty";
      }
      // 道纹 / 配饰：买定离手。属性、链接规则、回调一次性挂上
      this.applyItem(good.item);
    } else if (good.effect) {
      // 药老：丹药收益 ×1.5（只乘丹药，不乘灵材）
      const pm = good.kind === "pill" ? this.charMult("pillEffect") : 1;
      const eff =
        pm === 1
          ? good.effect
          : Object.fromEntries(
              Object.entries(good.effect).map(([k, v]) => [k, (v as number) * pm]),
            );
      this.applyEffect(eff);
    }
    this.material -= good.price;
    this.shop.slots[index] = null;
    this.shop.locked[index] = false;

    // 黑市货：先把业障记上，再结算法宝本身
    if (good.curse) {
      this.debts.push(good.curse);
      this.applyEffect(good.curse.effect);
    }

    this.shop.sellSelect = -1;
    const curseNote = good.curse ? `（受业障 · ${good.curse.name}）` : "";
    // 同款同阶已经在上面当场合璧；这里只处理「手里原本就有一对、还没合」的提示
    const canPair = good.kind === "weapon" && !!good.id
      && good.tier < MERGE_MAX_TIER
      && this.weapons.some((it) => it.baseId === good.id && it.tier === good.tier);
    this.setTip(
      mergedName
        ? `已购得 ${good.name}${curseNote} · 合璧成 ${mergedName}`
        : canPair
          ? `已购得 ${good.name}${curseNote} · 可在已装法宝里合璧`
          : `已购得 ${good.name}${curseNote}`,
    );
    return "ok";
  }

  reroll(): boolean {
    if (this.phase !== "shop") return false;
    const cost = this.shop.rerollCost;
    if (this.material < cost) {
      this.setTip("灵石不足");
      return false;
    }
    this.material -= cost;
    this.shop.rerollCost = cost + rerollStepForWave(this.wave);
    fillShop(this.shop, shopSlotCount(this.stats), {
      classes: this.allowedClasses,
      wave: this.wave,
      luck: this.stats.luck ?? 0,
      bossWave: !!waveByNum(this.wave)?.boss,
      guaranteeWeapon: this.wave <= 2,
      noWeapon: this.hasRule("no_shop_weapon"),
      biasClass: this.hasRule("array_bias") ? "array" : undefined,
      guaranteeTier: this.itemFlags.shopGuaranteeTier ?? 0,
      material: this.material,
      heldItemIds: this.heldItems.map((h) => h.def.id),
    });
    this.shop.sellSelect = -1;
    return true;
  }

  toggleLock(index: number): void {
    if (this.phase !== "shop") return;
    if (!this.shop.slots[index]) return;
    const lockedCount = this.shop.locked.filter(Boolean).length;
    if (!this.shop.locked[index] && lockedCount >= BALANCE.shop.lockMax) {
      this.setTip("最多压两件");
      return;
    }
    this.shop.locked[index] = !this.shop.locked[index];
  }

  // ---------------------------------------------------------------- 炼化（卖法宝）

  /** 回收价：法宝当前价 × 回收比例。合璧后的 price 已按品阶放大，所以高阶法宝卖得回本 */
  sellPrice(inst: WeaponInstance): number {
    return Math.max(1, Math.round(inst.def.price * BALANCE.economy.sellRatio));
  }

  /** 点已装法宝：第一次选中，再点同一件才真卖，避免误触卖掉合璧的高阶法宝 */
  /** 点一次只选中，具体动作交给卡片里的「炼化 / 洗练」两个按钮 */
  selectSell(index: number): void {
    if (this.phase !== "shop") return;
    const inst = this.weapons[index];
    if (!inst) return;
    if (this.shop.sellSelect === index) {
      this.shop.sellSelect = -1;
      this.setTip("已取消选择");
      return;
    }
    this.shop.sellSelect = index;
    this.setTip(
      `${inst.def.name} · ${inst.affix ? formatAffix(inst.affix) : "未开灵纹"} · 炼化 ${this.sellPrice(inst)} · 洗练 ${this.reforgeCost(index)}`,
    );
  }

  /** 洗练价：品阶越高越贵，同一件洗得越多越贵；洗满返回 0（不可再洗） */
  reforgeCost(index: number): number {
    const inst = this.weapons[index];
    if (!inst) return 0;
    const rolls = inst.affix?.rolls ?? 0;
    if (rolls >= REFORGE_MAX) return 0;
    // 越洗越贵，而且贵得明显：第 k 次约是首价的 (1 + k^1.6) 倍
    const disc = Math.pow(0.88, talentLevel(this.meta, "tiangong"));
    return Math.max(
      1,
      Math.ceil((5 + inst.tier * 4) * (1 + Math.pow(rolls, 1.6)) * disc),
    );
  }

  /** 洗练：第一次是"开纹"，之后重掷整条灵纹（词条随机、数值随机，可能变废） */
  reforgeWeapon(index: number): boolean {
    if (this.phase !== "shop") return false;
    const inst = this.weapons[index];
    if (!inst) return false;
    const cost = this.reforgeCost(index);
    if (cost <= 0) {
      this.setTip(`${inst.def.name} · 灵纹已定，洗满了`);
      return false;
    }
    if (this.material < cost) {
      this.setTip(`灵石不足，洗练需 ${cost}`);
      return false;
    }
    const first = !inst.affix;
    this.material -= cost;
    const rolls = (inst.affix?.rolls ?? 0) + 1;
    const pick = AFFIX_POOL[randInt(0, AFFIX_POOL.length - 1)];
    const value = Math.round(pick.base * inst.tier * (0.8 + rand() * 0.4) * 2) / 2;
    inst.affix = { id: pick.id, name: pick.name, stat: pick.stat, value, rolls };
    this.recomputeStats();
    this.setTip(
      `${inst.def.name} · ${first ? "开纹" : "重掷"} ${pick.name} +${value}，再洗 ${this.reforgeCost(index)}`,
    );
    return true;
  }

  sellWeapon(index: number): boolean {
    if (this.phase !== "shop") return false;
    const inst = this.weapons[index];
    if (!inst) return false;
    const price = this.sellPrice(inst);
    this.weapons.splice(index, 1);
    this.material += price;
    this.shop.sellSelect = -1;
    this.recomputeStats();
    this.setTip(`炼化 ${inst.def.name}，得 ${price} 灵石`);
    return true;
  }

  /** 一局结束：结算道行。死亡与通关都会走到这里，只算一次 */
  private settleRun(): void {
    if (this.settled) return;
    this.settled = true;
    const base = runReward(this.kills, this.wave, this.phase === "win");
    const gain = Math.floor(base * this.diff().reward);
    this.lastGain = gain;
    this.meta.daohen += gain;
    this.meta.runs += 1;
    if (this.phase === "win") this.meta.wins += 1;
    this.meta.best = Math.max(this.meta.best, this.wave);
    this.meta.maxDiff = Math.max(this.meta.maxDiff ?? 0, this.difficulty);
    saveMeta(this.meta);
  }

  /** 标题界面买转世天赋 */
  buyTalent(id: string): boolean {
    const def = TALENTS.find((t) => t.id === id);
    const name = def ? def.name : id;
    if (!buyMetaTalent(this.meta, id)) {
      this.titleTip = def && talentLevel(this.meta, id) >= def.max ? `${name} 已满` : `道行不足`;
      this.titleTipTimer = 2.4;
      return false;
    }
    saveMeta(this.meta);
    if (this.player) this.recomputeStats();
    this.titleTip = `转世 · ${name} ${talentLevel(this.meta, id)} 级`;
    this.titleTipTimer = 2.4;
    return true;
  }

  /**
   * 还愿价：(base + perRedeemed × 已还条数) × (1 + waveScale × (波次-1))。
   * 原来固定 90 起，w16 单波净收约 550 灵石——赎一条还不到五分之一的收入，
   * 黑市就退化成「打七折买货、顺手交点手续费」，业障不再是账。价格跟收入一起抬，
   * 才让「现在拿还是以后还」重新变成一个要算的选择。参数在 balance.economy.redeem。
   */
  redeemCost(): number {
    if (!this.debts.length) return 0;
    const r = BALANCE.economy?.redeem ?? {};
    const base = (r.base ?? 90) + (r.perRedeemed ?? 60) * this.redeemed;
    const scale = 1 + (r.waveScale ?? 0.12) * Math.max(0, this.wave - 1);
    return Math.round(base * scale);
  }

  /** 还愿：按后进先出赎掉一条业障，属性对冲回去 */
  redeemDebt(): boolean {
    if (this.phase !== "shop") return false;
    const d = this.debts[this.debts.length - 1];
    if (!d) return false;
    const cost = this.redeemCost();
    if (this.material < cost) {
      this.setTip(`灵石不足，还愿需 ${cost}`);
      return false;
    }
    this.material -= cost;
    for (const [k, v] of Object.entries(d.effect)) {
      this.bonuses[k] = (this.bonuses[k] ?? 0) - v;
    }
    this.debts.pop();
    this.redeemed += 1;
    this.recomputeStats();
    this.setTip(`还愿 · 送了 ${d.name}，花 ${cost} 灵石`);
    return true;
  }

  /** 图鉴见闻：新记一条就顺手存盘（存档很小，不值得攒批） */
  private noteCodex(kind: "weapons" | "items" | "enemies" | "insights" | "chars", id: string): void {
    if (markSeen(this.meta, kind, id)) saveMeta(this.meta);
  }

  private setTip(text: string): void {
    this.shopTip = text;
    this.shopTipTimer = 1.8;
  }

  // ---------------------------------------------------------------- 主循环

  update(dt: number, dir: { x: number; y: number }): void {
    this.elapsed += dt;
    this.updateFx(dt);
    if (this.shopTipTimer > 0) this.shopTipTimer -= dt;
    if (this.titleTipTimer > 0) this.titleTipTimer -= dt;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }
    this.shake = Math.max(0, this.shake - dt * 40);
    this.updateCamera(dt);

    if (this.phase !== "wave") return;

    const p = this.player;
    p.iframes = Math.max(0, p.iframes - dt);
    if (this.decoy) {
      this.decoy.t -= dt;
      if (this.decoy.t <= 0) this.decoy = null;
    }
    if (p.shieldT && p.shieldT > 0) {
      p.shieldT -= dt;
      if (p.shieldT <= 0) p.shield = 0;
    }
    p.hurt = Math.max(0, p.hurt - dt);
    this.lsCd = Math.max(0, this.lsCd - dt);

    const regen = this.stats.regen ?? 0;
    if (regen > 0) {
      this.regenAcc += dt;
      while (this.regenAcc >= 1) {
        this.regenAcc -= 1;
        p.hp = Math.min(p.maxHp, p.hp + regen);
      }
    }

    if (dir.x !== 0 || dir.y !== 0) {
      p.moveX = dir.x;
      p.moveY = dir.y;
      p.faceX = dir.x;
      p.faceY = dir.y;
      p.x += dir.x * p.speed * dt;
      p.y += dir.y * p.speed * dt;
    }
    // 边界夹取放在移动块外：任何原因被推出世界都会被拉回来
    p.x = clamp(p.x, p.r + 6, WORLD_W - p.r - 6);
    p.y = clamp(p.y, p.r + 6, WORLD_H - p.r - 6);

    if (this.timeLeft > 0) this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      // 劫主锁波：倒计时走完而劫主还站着，不许过劫，改限时斩首；期满则遁走
      const bossAlive = this.bossSpawned && this.enemies.some((e) => e.boss && e.hp > 0);
      if (bossAlive) {
        if (!this.gateStarted) {
          this.gateStarted = true;
          this.gateLeft = BOSS_GATE_LIMIT();
          this.shake = Math.max(this.shake, 8);
          this.floaters.push({
            x: this.player.x,
            y: this.player.y - 74,
            vy: -18,
            text: `劫主未除 · 限 ${this.gateLeft} 秒斩首`,
            color: "#f0a58a",
            life: 2.2,
            maxLife: 2.2,
            size: 26,
          });
        }
        this.gateLeft -= dt;
        if (this.gateLeft <= 0) {
          this.gateLeft = 0;
          this.bossEscaped = true;
          this.endWave();
          return;
        }
      } else {
        this.endWave();
        return;
      }
    }

    this.updateSpawn(dt);

    // 攻速堆叠断档就回落，逼玩家持续贴身打
    if (this.rampSpeed > 0) {
      this.rampTimer -= dt;
      if (this.rampTimer <= 0) {
        this.rampSpeed = 0;
      }
    }

    if (this.bossTimer > 0) {
      this.bossTimer -= dt;
      if (this.bossTimer <= 0 && !this.bossSpawned && this.waveCfg?.boss) {
        this.spawnBoss(this.waveCfg.boss);
      }
    }

    this.weapons.forEach((inst, i) => this.updateWeapon(inst, dt, i));
    for (const a of this.weaponAnim) if (a) a.t = Math.max(0, a.t - dt * 4.2);
    this.updateTurrets(dt);
    this.updateBarrages(dt);
    this.updateRains(dt);
    for (const e of this.enemies) this.updateEnemy(e, dt);
    this.updateProjectiles(dt);
    this.updateBossShots(dt);
    this.updateHazards(dt);
    this.updateMinions(dt);
    this.updateLoot(dt);

    this.enemies = this.enemies.filter((e) => e.hp > 0);
  }

  /** 相机直接贴到玩家（切波/重开时不想要滑动感） */
  private snapCamera(): void {
    this.cam.x = clamp(this.player.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    this.cam.y = clamp(this.player.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
  }

  /** 相机跟随：留一点延迟，走位时画面才不会钉死在角色身上 */
  private updateCamera(dt: number): void {
    const tx = clamp(this.player.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    const ty = clamp(this.player.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
    const k = Math.min(1, dt * 9);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
  }

  private updateSpawn(dt: number): void {
    const cfg = this.waveCfg;
    if (!cfg) return;
    // 锁波开始后不再补兵：最后一程是斩首，不是继续清场
    if (this.timeLeft <= 0) return;
    if (this.spawned >= this.waveBudget) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;

    const perBatch = Math.max(
      1,
      Math.ceil((this.waveBudget * cfg.interval) / cfg.duration),
    );
    const n = Math.min(perBatch, this.waveBudget - this.spawned);
    for (let i = 0; i < n; i++) this.spawnOne(cfg);
    // 劫主在场时压稀杂兵：劫主是主菜，杂兵只做干扰。
    // 原来第 20 劫整场 48 只陪跑，玩家 DPS 全被杂兵吸走，90 秒打不动雷劫化身。
    const bossAlive = this.enemies.some((e) => e.boss);
    this.spawnTimer =
      cfg.interval * (bossAlive ? (this.wave >= LAST_WAVE ? 2.0 : 1.6) : 1);
  }

  /** 环生成位置：优先在视野矩形之外（屏幕外走两步再进来），
   *  玩家贴边时退化成一圈 430+ 的远点，最后兜底朝世界中心。 */
  private ringSpawnPos(): { x: number; y: number } {
    const p = this.player;
    const px = p.x;
    const py = p.y;
    let x = 0;
    let y = 0;
    let found = false;
    const inView = (tx: number, ty: number) =>
      Math.abs(tx - px) < VIEW_W / 2 + 20 && Math.abs(ty - py) < VIEW_H / 2 + 20;
    const valid = (tx: number, ty: number) =>
      tx > 40 && tx < WORLD_W - 40 && ty > 40 && ty < WORLD_H - 40;

    for (let i = 0; i < 14 && !found; i++) {
      const ang = rand(0, Math.PI * 2);
      const d = rand(470, 780);
      const tx = px + Math.cos(ang) * d;
      const ty = py + Math.sin(ang) * d;
      if (!valid(tx, ty) || inView(tx, ty)) continue;
      x = tx;
      y = ty;
      found = true;
    }
    // 贴边时再放宽：只要离玩家够远，允许在视野内生成
    for (let i = 0; i < 14 && !found; i++) {
      const ang = rand(0, Math.PI * 2);
      const d = rand(430, 780);
      const tx = px + Math.cos(ang) * d;
      const ty = py + Math.sin(ang) * d;
      if (!valid(tx, ty)) continue;
      x = tx;
      y = ty;
      found = true;
    }
    if (!found) {
      const ax = WORLD_W / 2 - px;
      const ay = WORLD_H / 2 - py;
      const al = Math.hypot(ax, ay) || 1;
      const d = Math.min(520, al);
      x = clamp(px + (ax / al) * d, 40, WORLD_W - 40);
      y = clamp(py + (ay / al) * d, 40, WORLD_H - 40);
    }
    return { x, y };
  }

  private spawnOne(cfg: WaveDef): void {
    // 精英节点：每 N 波一次的强制精英，占一个生成预算，作为「可控的高风险高收益节点」
    if (!this.eliteSpawned && this.isEliteWave()) {
      this.eliteSpawned = true;
      const eliteId = pickWeighted(cfg.pool);
      const pos = this.ringSpawnPos();
      this.spawnAt(eliteId, pos.x, pos.y, 0, 1, true);
      this.spawned += 1;
      return;
    }

    const id = pickWeighted(cfg.pool);
    const pos = this.ringSpawnPos();
    this.spawnAt(id, pos.x, pos.y);
    this.spawned += 1;
  }

  /** 在指定坐标生成一只敌人。gen=1 表示分裂出的小体，hpScale 压低血量与体型，elite=精英节点。 */
  private spawnAt(id: string, x: number, y: number, gen = 0, hpScale = 1, elite = false): void {
    const def = enemyById(id);
    this.noteCodex("enemies", id);
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const dmgGrow = Math.pow(1 + (BALANCE.enemy.dmgGrowthPerWave ?? 0), this.wave - 1);
    const e = elite ? this.eliteCfg() : null;
    // 精英早出生（12 劫及以前）只给 75% 血，避免早期精英堵死路线（照 Brotato）
    const earlyMul = e && this.wave < e.earlyWave ? e.earlyHpMul : 1;
    const hp =
      BALANCE.enemy.hpBase * def.hpMul * grow * hpScale * this.diffHpMul() *
      (e ? e.hpMul * earlyMul : 1);

    this.enemies.push({
      def,
      x,
      y,
      r: def.radius * (hpScale < 1 ? 0.72 : 1) * (e ? e.radiusMul : 1),
      hp,
      maxHp: hp,
      speed: this.player.speed * def.speedMul * ENEMY_SPEED_SCALE,
      damage: Math.max(
        1,
        Math.round(
          def.damage * (hpScale < 1 ? 0.7 : 1) * this.diffDmgMul() * dmgGrow *
          (BALANCE.enemy.dmgBaseMul ?? 1) *
            (e ? e.dmgMul : 1),
        ),
      ),
      tags: def.tags,
      flash: 0,
      kx: 0,
      ky: 0,
      wobble: rand(0, Math.PI * 2),
      spawnT: hpScale < 1 ? 0.18 : 0,
      actCd: rand(0.4, 1.4),
      windup: 0,
      dashT: 0,
      dirX: 0,
      dirY: 0,
      gen,
      elite,
    });
  }

  // ---------------------------------------------------------------- 法宝

  private updateWeapon(inst: WeaponInstance, dt: number, idx = 0): void {
    inst.cd -= dt;
    if (inst.cd > 0) return;

    const def = inst.def;
    const range = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    const target = this.nearestEnemy(range);
    if (!target) return;

    inst.cd = def.cooldown / (1 + (this.stats.attackSpeed ?? 0) / 100 + this.rampSpeed);

    // 手持动作：记录这件法宝朝哪个方向出手，绘制层据此摆手
    const aim = Math.atan2(target.y - this.player.y, target.x - this.player.x);
    this.weaponAnim[idx] = { aim, t: 1 };

    // 诛仙剑是蓄力剑阵，出手间隔取蓄力时间与冷却的较大者
    if (def.special?.type === "burstArray") {
      inst.cd = Math.max(def.special.chargeTime ?? 2, def.cooldown) / (1 + (this.stats.attackSpeed ?? 0) / 100);
      this.castSwordArray(def, target);
      return;
    }

    // 落日弓：蓄力一息，射出一道贯穿长廊
    if (def.special?.type === "chargeShot") {
      inst.cd =
        Math.max(Number(def.special.chargeTime ?? 1.2), def.cooldown) /
        (1 + (this.stats.attackSpeed ?? 0) / 100);
      this.fireBeam(def, target, range);
      return;
    }

    switch (def.class) {
      case "sword":
        this.swordStrike(def, target);
        break;
      case "blade":
        this.meleeStrike(def, target, true);
        break;
      case "talisman":
        if (def.special?.type === "chain") this.shootBullet(def, target);
        else if (def.special?.type === "rain") this.castRain(def, target);
        else this.castShell(def, target);
        break;
      case "ranged":
        this.shootBullet(def, target);
        break;
      case "sound":
        this.ringWave(def, target);
        break;
      case "special":
        if (def.special?.type === "reflect") this.reflectShot(def, target);
        else if (def.special?.type === "suction") this.suckEnemies(def, target);
        else this.shootBullet(def, target);
        break;
      case "array":
        if (def.special?.type === "turret") this.placeTurret(def, target);
        else if (def.special?.type === "screenBarrage") this.castBarrage(def);
        else this.summonMinion(def, idx);
        break;
      default:
        this.shootBullet(def, target);
    }
  }

  private rollCrit(def: WeaponDef): boolean {
    const chance = (this.stats.crit ?? 0) + def.critBonus;
    return rand() * 100 < chance;
  }

  private meleeStrike(def: WeaponDef, target: EnemyEntity, aoe: boolean): void {
    const crit = this.rollCrit(def);
    const px = this.player.x;
    const py = this.player.y;
    const sp = def.special;
    const range = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    const ang = Math.atan2(target.y - py, target.x - px);

    // 贴身加价：近战要站进怪堆才划算，站远了反而打折
    const d0 = dist(px, py, target.x, target.y);
    const closeMul = d0 <= 60 ? 1.25 : d0 <= 110 ? 1.1 : 0.85;
    let dmg = this.rollDamage(def, target, crit) * closeMul;

    // 横扫（狐尾鞭）：不认单个目标，整个扇形内全员吃伤害，暴击另乘倍率
    if (sp?.type === "sweep") {
      if (crit) dmg *= sp.critDamageMultiplier ?? 1;
      const arc = sp.arc ?? 2.0;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (dist(px, py, e.x, e.y) > range + e.r) continue;
        if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), ang)) > arc / 2) continue;
        this.applyHit(e, dmg, crit, def.element);
        this.onMeleeHit(def);
      }
      this.sweepFx(px, py, ang, arc, range, def, crit);
      this.shake = Math.max(this.shake, crit ? 7 : 3);
      this.hitStop = 0.03;
      return;
    }

    this.applyHit(target, dmg, crit, def.element);
    this.onMeleeHit(def);

    this.slashes.push({
      x1: px,
      y1: py,
      x2: target.x,
      y2: target.y,
      life: 0.14,
      maxLife: 0.14,
      crit,
      color: elementColor(def.element),
      weight: Math.max(0.85, Math.min(2.1, 0.7 + dmg / 20)),
      tier: def.tier,
    });
    this.shake = Math.max(this.shake, crit ? 6 : 2);
    this.hitStop = 0.026;

    // 击退（石锁）：把目标一圈整体往外推，同时画一记短扇环
    if (sp?.type === "knockback") {
      const radius = sp.radius ?? 70;
      const force = sp.force ?? 1;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (dist(e.x, e.y, target.x, target.y) > radius + e.r) continue;
        const ex = e.x - px;
        const ey = e.y - py;
        const l = Math.hypot(ex, ey) || 1;
        const push = 230 * force;
        e.kx += (ex / l) * push;
        e.ky += (ey / l) * push;
      }
      this.sweepFx(px, py, ang, 1.7, radius, def, crit);
    }

    // 钝器/杵：近战就该是抡一片。以玩家为心、朝目标方向铺扇形，
    // 主目标全额，扇内其余 80%（不再围着单只怪画 70 半径的小圈）。
    if (aoe) {
      const fanArc = sp?.arc ?? 1.35;
      let extra = 0;
      for (const e of this.enemies) {
        if (e === target || e.hp <= 0) continue;
        if (dist(px, py, e.x, e.y) > range + e.r) continue;
        if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), ang)) > fanArc / 2) continue;
        this.applyHit(e, dmg * 0.8, false, def.element);
        extra++;
      }
      if (extra > 0) {
        this.sweepFx(px, py, ang, fanArc, range, def, false);
        this.bursts.push({
          x: target.x,
          y: target.y,
          r: 54,
          life: 0.2,
          maxLife: 0.2,
          color: "rgba(255,240,210,0.5)",
        });
      }
    }
  }

  /** 近战命中后的法宝特效：击中回血 / 攻速堆叠 */
  private onMeleeHit(def: WeaponDef): void {
    const sp = def.special;
    if (sp?.type === "healOnHit") {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + (sp.value ?? 1));
    }
    if (sp?.type === "rampingAttackSpeed") {
      this.rampSpeed = Math.min(sp.cap ?? 0.6, this.rampSpeed + (sp.perHit ?? 0.02));
      this.rampTimer = 0.7;
    }
  }

  /** 扇形扫击的视觉：以玩家为心、朝目标方向铺一段弧 */
  private sweepFx(
    px: number,
    py: number,
    ang: number,
    arc: number,
    radius: number,
    def: WeaponDef,
    crit: boolean,
  ): void {
    this.slashes.push({
      x1: px,
      y1: py,
      x2: px + Math.cos(ang) * radius,
      y2: py + Math.sin(ang) * radius,
      life: 0.2,
      maxLife: 0.2,
      crit,
      color: elementColor(def.element),
      weight: 1.35,
      arc,
      tier: def.tier,
    });
  }

  /** 剑类出手：普通剑单劈、青霜剑暴击贯穿、三才剑三段 */
  private swordStrike(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special;
    const px = this.player.x;
    const py = this.player.y;
    const baseAng = Math.atan2(target.y - py, target.x - px);

    if (sp?.type === "multiHit") {
      const count = sp.count ?? 3;
      const falloff = sp.falloff ?? 0.85;
      let dmg = this.rollDamage(def, target, this.rollCrit(def));
      this.dealSwordHit(target, dmg, false, def.element, baseAng, def.tier);
      for (let i = 1; i < count; i++) {
        dmg *= falloff;
        this.pending.push({
          t: 0.07 * i,
          enemy: target,
          dmg,
          element: def.element,
          crit: false,
          tier: def.tier,
        });
      }
      // 视觉：三段各错一点角度，否则三道光叠成一条、看不出「三才」
      const spread = sp.spread ?? 0.35;
      for (let i = 0; i < count; i++) {
        const a = baseAng + (i - 1) * spread * 0.55;
        const reach = Math.hypot(target.x - px, target.y - py) + 26;
        this.slashes.push({
          x1: px - Math.cos(a) * 8,
          y1: py - Math.sin(a) * 8,
          x2: px + Math.cos(a) * reach,
          y2: py + Math.sin(a) * reach,
          life: 0.12 + i * 0.05,
          maxLife: 0.12 + i * 0.05,
          crit: false,
          color: elementColor(def.element),
          weight: 0.9,
          tier: def.tier,
        });
      }
      this.hitStop = 0.026;
      return;
    }

    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    this.dealSwordHit(target, dmg, crit, def.element, baseAng, def.tier);

    // 剑类也吃「命中触发」类特效：疾风剑越斩越快
    this.onMeleeHit(def);

    // 挥砍打全体：朝目标方向铺一道扇形，扇内所有敌人一起结算，副目标 80%
    const fanArc = sp?.arc ?? 1.05;
    const reach = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    let fanHits = 0;
    for (const e of this.enemies) {
      if (e === target || e.hp <= 0) continue;
      if (dist(px, py, e.x, e.y) > reach + e.r) continue;
      if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), baseAng)) > fanArc / 2) continue;
      const dd = dist(px, py, e.x, e.y);
      const cm = dd <= 60 ? 1.25 : dd <= 110 ? 1.1 : 0.85;
      this.applyHit(e, this.rollDamage(def, e, false) * cm * 0.8, false, def.element);
      fanHits++;
    }
    if (fanHits > 0) this.sweepFx(px, py, baseAng, fanArc, reach, def, crit);

    // 贯通类在扇形之上再加一道走廊：太虚固定两只 70%，青霜暴击两只 60%
    if (sp?.type === "cleave") {
      this.cleaveAlong(def, target, dmg, sp.width ?? 52, sp.count ?? 2, sp.ratio ?? 0.7);
    } else if (sp?.type === "pierceOnCrit" && crit) {
      this.cleaveAlong(def, target, dmg, 46, sp.count ?? 2, sp.ratio ?? 0.6);
    }
  }

  /**
   * 顺剑势贯通：主目标之外，沿「玩家→目标」这条宽度 width 的走廊，
   * 由近到远结算 count 个敌人，每个吃 dmg × ratio（不暴击、不吃暴击倍率）。
   * 返回打到的最远点，供斩光画一条长线。
   */
  private cleaveAlong(
    def: WeaponDef,
    target: EnemyEntity,
    dmg: number,
    width: number,
    count: number,
    ratio: number,
  ): void {
    const px = this.player.x;
    const py = this.player.y;
    const dx = target.x - px;
    const dy = target.y - py;
    const l = Math.hypot(dx, dy) || 1;
    const hits: { e: EnemyEntity; along: number }[] = [];
    for (const e of this.enemies) {
      if (e === target || e.hp <= 0) continue;
      const ex = e.x - px;
      const ey = e.y - py;
      const along = (ex * dx + ey * dy) / l;
      const perp = Math.abs(ex * dy - ey * dx) / l;
      if (along > 0 && perp < width + e.r * 0.5) hits.push({ e, along });
    }
    hits.sort((a, b) => a.along - b.along);
    const n = Math.min(count, hits.length);
    if (n === 0) return;

    let tipX = target.x;
    let tipY = target.y;
    for (let i = 0; i < n; i++) {
      const h = hits[i];
      this.applyHit(h.e, dmg * ratio, false, def.element);
      tipX = h.e.x;
      tipY = h.e.y;
    }
    this.slashes.push({
      x1: px,
      y1: py,
      x2: tipX,
      y2: tipY,
      life: 0.18,
      maxLife: 0.18,
      crit: false,
      color: elementColor(def.element),
      weight: 1.4 + Math.min(0.6, n * 0.2),
      tier: def.tier,
    });
    this.bursts.push({
      x: target.x,
      y: target.y,
      r: 36,
      life: 0.2,
      maxLife: 0.2,
      color: "rgba(170,225,255,0.55)",
    });
  }

  /** 打出一记剑光并结算伤害 */
  private dealSwordHit(
    target: EnemyEntity,
    dmg: number,
    crit: boolean,
    element: string,
    ang: number,
    tier = 1,
  ): void {
    this.applyHit(target, dmg, crit, element);
    const len = 30;
    this.slashes.push({
      x1: this.player.x - Math.cos(ang) * 8,
      y1: this.player.y - Math.sin(ang) * 8,
      x2: target.x + Math.cos(ang) * len,
      y2: target.y + Math.sin(ang) * len,
      life: 0.14,
      maxLife: 0.14,
      crit,
      color: elementColor(element),
      weight: Math.max(0.7, Math.min(2.2, 0.62 + dmg / 24)),
      tier,
    });
    this.shake = Math.max(this.shake, crit ? 6 : 2);
  }

  /** 诛仙剑：在目标头顶落下一座剑阵，四段齐落 */
  private castSwordArray(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special;
    const radius = sp?.radius ?? 320;
    const ticks = sp?.ticks ?? 4;
    const interval = 0.22;
    const life = ticks * interval + 0.5;

    this.arrays.push({
      x: target.x,
      y: target.y,
      radius,
      ticks,
      done: 0,
      interval,
      timer: 0.16,
      dmg: this.rollDamage(def, target, false) * (sp?.damageRatio ?? 0.7),
      element: def.element,
      life,
      maxLife: life,
    });
    this.shake = Math.max(this.shake, 5);
    this.setTip("诛仙剑 · 阵起");
  }

  private castShell(def: WeaponDef, target: EnemyEntity): void {
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    const dx = target.x - this.player.x;
    const dy = target.y - this.player.y;
    const l = Math.hypot(dx, dy) || 1;
    const speed = 520;

    this.projectiles.push({
      kind: "shell",
      x: this.player.x,
      y: this.player.y,
      vx: (dx / l) * speed,
      vy: (dy / l) * speed,
      r: 9,
      damage: dmg,
      crit,
      pierce: 0,
      life: 2,
      maxLife: 2,
      hit: new Set<EnemyEntity>(),
      explodeRadius: def.special?.type === "root" ? 96 : (def.special?.radius ?? 60),
      root:
        def.special?.type === "root"
          ? {
              duration: Number(def.special.duration ?? 1.5),
              dotDps: Number(def.special.dotDps ?? 6),
            }
          : undefined,
      element: def.element,
      color: "#ff8a4b",
      radius: 0,
      growth: 0,
      tx: target.x,
      ty: target.y,
      speed,
    });
  }

  private shootBullet(def: WeaponDef, target: EnemyEntity): void {
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    const dx = target.x - this.player.x;
    const dy = target.y - this.player.y;
    const l = Math.hypot(dx, dy) || 1;
    const speed = 720;
    const count = def.special?.count ?? 1;
    const chain =
      def.special?.type === "chain"
        ? {
            targets: Number(def.special.targets ?? 2),
            falloff: Number(def.special.falloff ?? 0.7),
          }
        : undefined;
    const home = def.special?.type === "homing" ? target : undefined;

    this.projectiles.push({
      kind: "bullet",
      x: this.player.x,
      y: this.player.y,
      vx: (dx / l) * speed,
      vy: (dy / l) * speed,
      r: 5,
      damage: dmg,
      crit,
      pierce: Math.max(0, count - 1),
      life: 0.9,
      maxLife: 0.9,
      hit: new Set<EnemyEntity>(),
      explodeRadius: 0,
      element: def.element,
      color: elementColor(def.element, "#dff3ff"),
      chain,
      home,
      radius: 0,
      growth: 0,
      tx: target.x,
      ty: target.y,
      speed,
    });
  }

  private ringWave(def: WeaponDef, target: EnemyEntity): void {
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    const radius = def.special?.radius ?? 70;

    this.projectiles.push({
      kind: "ring",
      x: this.player.x,
      y: this.player.y,
      vx: 0,
      vy: 0,
      r: 0,
      damage: dmg,
      crit,
      pierce: 0,
      life: 0.34,
      maxLife: 0.34,
      hit: new Set<EnemyEntity>(),
      explodeRadius: 0,
      stun: def.special?.type === "stun" ? Number(def.special.duration ?? 0.8) : undefined,
      element: def.element,
      color: "rgba(168,230,207,0.85)",
      radius: 18,
      growth: radius * 2.6,
      tx: 0,
      ty: 0,
      speed: 0,
    });
  }

  /** 照妖镜：把射程内最近的一发敌方弹原路打回去，伤害 × returnRatio */
  private reflectShot(def: WeaponDef, target: EnemyEntity): void {
    const ratio = Number(def.special?.returnRatio ?? 1.5);
    const radius = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    let idx = -1;
    let bestD = radius;
    for (let i = 0; i < this.bossShots.length; i++) {
      const s = this.bossShots[i];
      const d = dist(this.player.x, this.player.y, s.x, s.y);
      if (d < bestD) {
        bestD = d;
        idx = i;
      }
    }
    if (idx < 0) {
      // 附近没弹可弹，就打一发普通弹，不至于干站着
      this.shootBullet(def, target);
      return;
    }

    const s = this.bossShots[idx];
    this.bossShots.splice(idx, 1);
    const ang = Math.atan2(target.y - s.y, target.x - s.x);
    const speed = 640;
    const crit = this.rollCrit(def);

    this.projectiles.push({
      kind: "bullet",
      x: s.x,
      y: s.y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      r: 5,
      damage: s.damage * ratio,
      crit,
      pierce: 0,
      life: 1.2,
      maxLife: 1.2,
      hit: new Set<EnemyEntity>(),
      explodeRadius: 0,
      element: def.element,
      color: "#e6f0ff",
      home: target,
      radius: 0,
      growth: 0,
      tx: target.x,
      ty: target.y,
      speed,
    });
    this.bursts.push({
      x: s.x,
      y: s.y,
      r: 26,
      life: 0.22,
      maxLife: 0.22,
      color: "rgba(230,240,255,0.6)",
    });
    this.shake = Math.max(this.shake, 3);
  }

  /** 吸妖葫芦：把半径内的妖物往身上拽，顺手抓一把；在场时灵石面值加成 */
  private suckEnemies(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special;
    const radius = Number(sp?.radius ?? 90);
    const pull = Number(sp?.pullForce ?? 0.6);
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    const px = this.player.x;
    const py = this.player.y;
    let pulled = 0;

    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(e.x, e.y, px, py);
      if (d > radius + e.r) continue;
      const nx = (px - e.x) / (d || 1);
      const ny = (py - e.y) / (d || 1);
      e.x += nx * pull * 36;
      e.y += ny * pull * 36;
      this.applyHit(e, dmg, crit, def.element);
      pulled += 1;
    }

    if (pulled > 0) {
      this.bursts.push({
        x: px,
        y: py,
        r: radius,
        life: 0.24,
        maxLife: 0.24,
        color: "rgba(150,120,220,0.35)",
      });
    }
  }

  /** 吸妖葫芦在场时灵石面值加成（每件累加） */
  private get suctionBonus(): number {
    let b = 0;
    for (const w of this.weapons) {
      if (w.def.special?.type === "suction") b += Number(w.def.special.harvestBonus ?? 0.15);
    }
    return b;
  }

  /** 落日弓：一道宽度 width 的直线光束，走廊内全员吃伤害并被打退 */
  private fireBeam(def: WeaponDef, target: EnemyEntity, range: number): void {
    const sp = def.special;
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);
    const width = Number(sp?.width ?? 90);
    const kb = Number(sp?.knockback ?? 1.5);
    const px = this.player.x;
    const py = this.player.y;
    const ang = Math.atan2(target.y - py, target.x - px);
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    let reach = 0;

    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const ex = e.x - px;
      const ey = e.y - py;
      const along = ex * ux + ey * uy;
      if (along < 0 || along > range) continue;
      const perp = Math.abs(ex * uy - ey * ux);
      if (perp > width / 2 + e.r) continue;
      this.applyHit(e, dmg, crit, def.element);
      e.kx += ux * kb * 160;
      e.ky += uy * kb * 160;
      reach = Math.max(reach, along + e.r);
    }

    this.slashes.push({
      x1: px,
      y1: py,
      x2: px + ux * Math.max(reach, 60),
      y2: py + uy * Math.max(reach, 60),
      life: 0.2,
      maxLife: 0.2,
      crit,
      color: elementColor(def.element, "#ffe08a"),
      weight: 2.6,
      tier: def.tier,
      beamWidth: width,
    });
    this.bursts.push({
      x: px + ux * Math.max(reach, 60),
      y: py + uy * Math.max(reach, 60),
      r: 26,
      life: 0.22,
      maxLife: 0.22,
      color: "rgba(255,232,170,0.55)",
    });
    this.hitStop = Math.max(this.hitStop, 0.05);
    this.shake = Math.max(this.shake, 8);
  }

  /** 雷珠：命中后跳向附近敌人，每跳一次伤害打折 */
  private chainFrom(p: Projectile, from: EnemyEntity): void {
    const sp = p.chain;
    if (!sp) return;
    let cur = from;
    let dmg = p.damage * sp.falloff;
    const visited = new Set<EnemyEntity>([from]);
    for (let i = 0; i < sp.targets; i++) {
      let next: EnemyEntity | null = null;
      let bestD = 240 * 240;
      for (const e of this.enemies) {
        if (e.hp <= 0 || visited.has(e)) continue;
        const d = dist(e.x, e.y, cur.x, cur.y);
        if (d < bestD) {
          bestD = d;
          next = e;
        }
      }
      if (!next) break;
      visited.add(next);
      this.applyHit(next, dmg, p.crit, p.element);
      this.slashes.push({
        x1: cur.x,
        y1: cur.y,
        x2: next.x,
        y2: next.y,
        life: 0.12,
        maxLife: 0.12,
        crit: false,
        color: elementColor(p.element, "#ffe08a"),
        weight: 1.1,
        tier: 2,
      });
      cur = next;
      dmg *= sp.falloff;
    }
  }

  /** 镇魂符：范围内定身 + 持续真伤 */
  private rootArea(
    x: number,
    y: number,
    radius: number,
    root: { duration: number; dotDps: number },
  ): void {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      if (dist(e.x, e.y, x, y) < radius + e.r) {
        e.stunT = Math.max(e.stunT ?? 0, root.duration);
        e.dotDps = Math.max(e.dotDps ?? 0, root.dotDps);
        e.dotT = Math.max(e.dotT ?? 0, root.duration);
        // 首个跳伤在一个节拍之后，别在落符那一帧就蹦
        if ((e.dotTick ?? 0) <= 0) e.dotTick = 0.3;
      }
    }
    this.bursts.push({
      x,
      y,
      r: radius,
      life: 0.3,
      maxLife: 0.3,
      color: "rgba(150,190,255,0.45)",
    });
  }

  /** 万剑符：目标头顶铺一片落点，按 interval 一把把落下 */
  private castRain(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special ?? {};
    const count = Number(sp.count ?? 6);
    const radius = Number(sp.radius ?? 160);
    const interval = Number(sp.interval ?? 0.12);
    const crit = this.rollCrit(def);
    const dmg = this.rollDamage(def, target, crit);

    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const rr = Math.sqrt(rand()) * radius;
      this.rains.push({
        x: clamp(target.x + Math.cos(a) * rr, 10, WORLD_W - 10),
        y: clamp(target.y + Math.sin(a) * rr, 10, WORLD_H - 10),
        delay: i * interval,
        r: 42,
        damage: dmg,
        element: def.element,
        tier: def.tier,
        crit,
      });
    }
    this.shake = Math.max(this.shake, 2);
  }

  private updateRains(dt: number): void {
    for (const r of this.rains) {
      r.delay -= dt;
      if (r.delay > 0) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (dist(e.x, e.y, r.x, r.y) < r.r + e.r) this.applyHit(e, r.damage, r.crit, r.element);
      }
      this.slashes.push({
        x1: r.x,
        y1: r.y - 150,
        x2: r.x,
        y2: r.y,
        life: 0.14,
        maxLife: 0.14,
        crit: r.crit,
        color: elementColor(r.element, "#f2f3ff"),
        weight: 1.6,
        tier: r.tier,
      });
      this.bursts.push({
        x: r.x,
        y: r.y,
        r: r.r * 0.7,
        life: 0.2,
        maxLife: 0.2,
        color: "rgba(220,230,255,0.4)",
      });
    }
    this.rains = this.rains.filter((r) => r.delay > 0);
  }

  // ---------------------------------------------------------------- 阵法

  /** 阵纹送的虚阵：一枚 8 秒、0.9 秒一炮，强度由 turretPowerPct 放大 */
  private itemTurretDef(): WeaponDef {
    const power = 1 + (this.itemFlags.turretPowerPct ?? 0) / 100;
    return {
      id: "item_void_turret",
      name: "虚阵",
      tier: 3,
      class: "array",
      slots: 0,
      tags: [],
      damage: 16 * power,
      cooldown: 1,
      range: 200,
      critBonus: 0,
      element: "metal",
      price: 0,
      special: { type: "array", mirrors: 1, interval: 0.9, duration: 8 },
      desc: "阵纹自生的虚阵",
    };
  }

  /** 放置阵眼（阵盘 / 九宫阵）：同款最多 mirrors 枚，满员就空转 */
  private placeTurret(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special ?? {};
    const mirrors = Math.max(1, Number(sp.mirrors ?? 1));
    const alive = this.turrets.filter((t) => t.id === def.id).length;
    // 阵师（带 max_turrets 规则）单款不限，只受全场上限管；其余道体受 mirrors 管
    const totalCap = this.ruleNum("max_turrets", 0);
    const perWeapon = totalCap > 0 ? Infinity : mirrors;
    if (alive >= perWeapon) return;
    if (totalCap > 0 && this.turrets.length >= totalCap) return;

    const eng = this.stats.engineering ?? 0;
    const haste = this.stats.attackSpeed ?? 0;
    // 阵眼不靠手，但吃攻速：攻速按武器同口径缩短开火间隔，阵道每 250 点再缩一段
    const interval = Number(sp.interval ?? 0.6) / (1 + haste / 100) / (1 + eng / 250);
    // 阵师规则 array_mastery：阵眼更强也更久（威力和留存共用同一个倍率）
    const mastery = this.ruleNum("array_mastery", 1);
    const duration = Number(sp.duration ?? 6) * (1 + eng / 400) * mastery;
    const link = Number(sp.linkRangeBonus ?? 0);
    const baseRange = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    // 九宫阵：一次成阵的几枚互为犄角，射程 +25%（最多叠两枚的加成）
    const range = baseRange * (1 + link * Math.min(2, mirrors - 1));
    // 只作用于阵眼，不影响玩家手上的法宝
    // 阵眼是「静态件」：伤害直接取法宝面板 damage，不会像玩家那样买装滚雪球，
    // 所以自带一条与敌人血量同阶的成长线（balance.staticGear.turretWaveGain），否则到 w10 之后必然掉队
    const dmg =
      def.damage *
      this.pctMul(this.stats.damagePct) *
      (1 + eng / 100) *
      mastery *
      (1 + turretWaveGain() * Math.max(0, this.wave - 1));

    // 阵师单款不再受 mirrors 限制，但一次仍只落一枚，靠三次五息慢慢铺满
    const roomTotal = totalCap > 0 ? totalCap - this.turrets.length : mirrors;
    const toPlace = Math.max(1, Math.min(mirrors - alive, roomTotal));
    const ang0 = Math.atan2(target.y - this.player.y, target.x - this.player.x);
    const ring = mirrors > 1 ? 78 : 0;

    for (let i = 0; i < toPlace; i++) {
      const a = ang0 + (i / mirrors) * Math.PI * 2;
      const px = clamp(target.x + Math.cos(a) * ring, 14, WORLD_W - 14);
      const py = clamp(target.y + Math.sin(a) * ring, 14, WORLD_H - 14);
      this.turrets.push({
        id: def.id,
        x: px,
        y: py,
        r: 16,
        cd: interval * 0.4,
        interval,
        damage: dmg,
        range,
        life: duration,
        maxLife: duration,
        element: def.element,
        tier: def.tier,
        critBonus: def.critBonus,
        rot: rand(0, Math.PI * 2),
        flash: 0,
      });
      this.bursts.push({
        x: px,
        y: py,
        r: 30,
        life: 0.3,
        maxLife: 0.3,
        color: "rgba(232,195,125,0.5)",
      });
    }
    this.shake = Math.max(this.shake, 2);
  }

  private updateTurrets(dt: number): void {
    for (const t of this.turrets) {
      t.life -= dt;
      t.flash = Math.max(0, t.flash - dt * 4);
      if (t.life <= 0) continue;
      t.cd -= dt;
      if (t.cd > 0) continue;
      const target = this.nearestEnemyFrom(t.x, t.y, t.range);
      if (!target) {
        // 没目标就快速重试，不白白吃掉一个 interval
        t.cd = 0.15;
        continue;
      }
      t.cd = t.interval;
      t.flash = 1;
      this.turretShot(t, target);
    }
    this.turrets = this.turrets.filter((t) => t.life > 0);
  }

  private turretShot(t: Turret, target: EnemyEntity): void {
    const ang = Math.atan2(target.y - t.y, target.x - t.x);
    const speed = 520;
    const crit = rand() * 100 < (this.stats.crit ?? 0) + t.critBonus;
    const dmg = t.damage * (crit ? this.critMultiplier() : 1);
    this.projectiles.push({
      kind: "bullet",
      x: t.x,
      y: t.y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      r: 4,
      damage: dmg,
      crit,
      pierce: 0,
      life: Math.min(1.1, t.range / speed + 0.25),
      maxLife: 1.1,
      hit: new Set<EnemyEntity>(),
      explodeRadius: 0,
      element: t.element,
      color: elementColor(t.element, "#e8c37d"),
      radius: 0,
      growth: 0,
      tx: target.x,
      ty: target.y,
      speed,
    });
  }

  /** 周天星斗阵：开一次，持续数秒的全屏星斗弹幕 */
  private castBarrage(def: WeaponDef): void {
    const sp = def.special ?? {};
    const dmg =
      def.damage *
      this.pctMul(this.stats.damagePct) *
      (1 + (this.stats.engineering ?? 0) / 100) *
      this.ruleNum("array_mastery", 1);
    this.barrages.push({
      t: 0,
      duration: Number(sp.duration ?? 5),
      interval: Number(sp.interval ?? 0.16),
      count: Number(sp.count ?? 8),
      damage: dmg,
      element: def.element && def.element !== "none" ? def.element : "thunder",
      tier: def.tier,
      critBonus: def.critBonus,
      cd: 0,
    });
    this.shake = Math.max(this.shake, 5);
  }

  private updateBarrages(dt: number): void {
    for (const b of this.barrages) {
      b.t += dt;
      b.cd -= dt;
      if (b.cd <= 0 && b.t <= b.duration) {
        b.cd = b.interval;
        this.spawnStars(b);
      }
    }
    this.barrages = this.barrages.filter((b) => b.t <= b.duration + 0.3);
  }

  /** 星斗从视野四边落进来，朝视野内的随机点飞 */
  private spawnStars(b: StarBarrage): void {
    const camL = this.cam.x;
    const camT = this.cam.y;
    const speed = 560;
    for (let i = 0; i < b.count; i++) {
      const side = rand();
      let x: number;
      let y: number;
      if (side < 0.45) {
        x = camL + rand(-20, VIEW_W + 20);
        y = camT - 14;
      } else if (side < 0.7) {
        x = camL - 14;
        y = camT + rand(0, VIEW_H);
      } else if (side < 0.95) {
        x = camL + VIEW_W + 14;
        y = camT + rand(0, VIEW_H);
      } else {
        x = camL + rand(0, VIEW_W);
        y = camT + VIEW_H + 14;
      }
      const tx = camL + rand(60, VIEW_W - 60);
      const ty = camT + rand(60, VIEW_H - 60);
      const ang = Math.atan2(ty - y, tx - x);
      const crit = rand() * 100 < (this.stats.crit ?? 0) + b.critBonus;
      this.projectiles.push({
        kind: "bullet",
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        r: 5,
        damage: b.damage * (crit ? this.critMultiplier() : 1),
        crit,
        pierce: 0,
        life: 1.2,
        maxLife: 1.2,
        hit: new Set<EnemyEntity>(),
        explodeRadius: 0,
        element: b.element,
        color: "#ffe08a",
        star: true,
        radius: 0,
        growth: 0,
        tx,
        ty,
        speed,
      });
    }
  }

  private summonMinion(def: WeaponDef, owner = 0): void {
    const maxAlive = def.special?.maxAlive ?? 1;
    // 上限按「这一件法宝自己」算：两把招魂幡各招一只，而不是第二把抢不到名额
    if (this.minions.filter((m) => (m.owner ?? 0) === owner).length >= maxAlive) return;
    const inherit = def.special?.inherit ?? 0.3;
    // 召唤物同理：静态 atk 跟不上敌人血量成长，按波次补一条成长线
    const atk =
      (6 + 20 * inherit) *
      (1 + (this.stats.engineering ?? 0) / 100) *
      (1 + summonWaveGain() * Math.max(0, this.wave - 1));

    const born = this.minions.filter((m) => (m.owner ?? 0) === owner).length;
    const slot = owner * 1.9 + born * 1.15 - 0.6;
    this.minions.push({
      owner,
      slot,
      x: this.player.x + Math.cos(slot) * 62,
      y: this.player.y + 18 + Math.sin(slot) * 62,
      r: 12,
      hp: 999,
      maxHp: 999,
      atk,
      cd: 0.4,
      life: 999,
      wobble: rand(0, Math.PI * 2),
      flash: 0,
    });
    this.bursts.push({
      x: this.player.x,
      y: this.player.y + 40,
      r: 40,
      life: 0.4,
      maxLife: 0.4,
      color: "rgba(140,120,200,0.45)",
    });
  }

  private nearestEnemy(range: number): EnemyEntity | null {
    return this.nearestEnemyFrom(this.player.x, this.player.y, range);
  }

  /** 从任意点找射程内最近的敌人（阵眼用） */
  nearestEnemyFrom(x: number, y: number, range: number): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestD = range * range;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      if (e.boss?.buried) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /** 百分比属性乘区：100% 以内线性，超出部分半速，防止术威堆到天上后伤害指数爆炸 */
  private pctMul(v: number | undefined): number {
    const x = Math.max(0, v ?? 0);
    const soft = BALANCE.formulas.damage.pctSoftCap ?? 100;
    if (x <= soft) return 1 + x / 100;
    return 1 + soft / 100 + (x - soft) / 200;
  }

  private rollDamage(def: WeaponDef, enemy: EnemyEntity, crit: boolean): number {
    let dmg = def.damage;
    dmg *= this.pctMul(this.stats.damagePct);
    if (def.tags.includes("melee")) dmg *= this.pctMul(this.stats.melee);
    if (def.tags.includes("ranged")) dmg *= this.pctMul(this.stats.ranged);
    if (def.tags.includes("element")) dmg *= this.pctMul(this.stats.elemental);

    const sp = def.special;
    if (sp && sp.type === "bonusVsTag" && enemy.tags.includes(sp.tag)) {
      dmg *= 1 + sp.value;
    }
    if (crit) dmg *= this.critMultiplier();
    // 诸葛：自己手里能用的法宝只有六成威力（阵眼不吃这条，布阵的人不亲自砸）
    dmg *= this.charMult("ownWeaponDamage");
    return dmg;
  }

  // ---------------------------------------------------------------- 投射物

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      p.life -= dt;

      if (p.kind === "ring") {
        p.radius += p.growth * dt;
        for (const e of this.enemies) {
          if (e.hp <= 0 || p.hit.has(e)) continue;
          if (dist(p.x, p.y, e.x, e.y) < p.radius + e.r) {
            this.applyHit(e, p.damage, p.crit, p.element);
            if (p.stun) e.stunT = Math.max(e.stunT ?? 0, p.stun);
            p.hit.add(e);
          }
        }
        continue;
      }

      // 追魂弩：飞行中持续朝目标转向，转不过来就擦边过去
      if (p.home && p.home.hp > 0) {
        const want = Math.atan2(p.home.y - p.y, p.home.x - p.x);
        const cur = Math.atan2(p.vy, p.vx);
        let diff = want - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = 7 * dt;
        const na = cur + clamp(diff, -maxTurn, maxTurn);
        p.vx = Math.cos(na) * p.speed;
        p.vy = Math.sin(na) * p.speed;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -60 || p.y > WORLD_H + 60) {
        p.life = 0;
        continue;
      }

      if (p.kind === "shell" && dist(p.x, p.y, p.tx, p.ty) < 16) {
        this.explodeAt(p.x, p.y, p.explodeRadius, p.damage, p.crit, p.hit, p.element);
        if (p.root) this.rootArea(p.x, p.y, p.explodeRadius, p.root);
        p.life = 0;
        continue;
      }

      for (const e of this.enemies) {
        if (e.hp <= 0 || p.hit.has(e)) continue;
        if (dist(p.x, p.y, e.x, e.y) < p.r + e.r) {
          this.applyHit(e, p.damage, p.crit, p.element);
          p.hit.add(e);

          if (p.chain) this.chainFrom(p, e);
          if (p.explodeRadius > 0) {
            this.explodeAt(p.x, p.y, p.explodeRadius, p.damage, p.crit, p.hit, p.element);
            if (p.root) this.rootArea(p.x, p.y, p.explodeRadius, p.root);
            p.life = 0;
            break;
          }
          p.pierce -= 1;
          if (p.pierce < 0) {
            p.life = 0;
            break;
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  private explodeAt(
    x: number,
    y: number,
    radius: number,
    damage: number,
    crit: boolean,
    already: Set<EnemyEntity>,
    element = "",
  ): void {
    for (const e of this.enemies) {
      if (e.hp <= 0 || already.has(e)) continue;
      if (dist(e.x, e.y, x, y) < radius + e.r) {
        this.applyHit(e, damage * 0.8, crit, element);
        already.add(e);
      }
    }
    this.bursts.push({
      x,
      y,
      r: radius,
      life: 0.22,
      maxLife: 0.22,
      color: "rgba(255,160,90,0.55)",
    });
    this.shake = Math.max(this.shake, 5);
  }

  // ---------------------------------------------------------------- 召唤物

  private updateMinions(dt: number): void {
    for (const m of this.minions) {
      m.wobble += dt * 6;
      m.flash = Math.max(0, m.flash - dt);

      // 每只鬼仆有自己的站位槽，绕玩家散开；否则两把幡招出的鬼仆会重叠成一只
      const slot = m.slot ?? 0;
      const tx = this.player.x + Math.cos(slot) * 62;
      const ty = this.player.y + 18 + Math.sin(slot) * 62;
      const dx = tx - m.x;
      const dy = ty - m.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 6) {
        const sp = Math.min(240, d * 8);
        m.x += (dx / d) * sp * dt;
        m.y += (dy / d) * sp * dt;
      }

      m.cd -= dt;
      if (m.cd > 0) continue;

      let target: EnemyEntity | null = null;
      let bd = 280 * 280;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        const d2 = (e.x - m.x) ** 2 + (e.y - m.y) ** 2;
        if (d2 < bd) {
          bd = d2;
          target = e;
        }
      }
      if (!target) continue;

      m.cd = 0.7;
      const l = Math.sqrt(bd) || 1;
      this.projectiles.push({
        kind: "bullet",
        x: m.x,
        y: m.y - 6,
        vx: ((target.x - m.x) / l) * 460,
        vy: ((target.y - m.y) / l) * 460,
        r: 4,
        damage: m.atk,
        crit: false,
        pierce: 0,
        life: 0.8,
        maxLife: 0.8,
        hit: new Set<EnemyEntity>(),
        explodeRadius: 0,
        element: "spirit",
        color: "rgba(170,150,230,0.9)",
        radius: 0,
        growth: 0,
        tx: target.x,
        ty: target.y,
        speed: 460,
      });
    }
  }

  // ---------------------------------------------------------------- 命中

  /** quiet=true 时不当场冒飘字，交给调用方汇总（剑阵一次打几十只是同帧刷百条字） */
  private applyHit(
    e: EnemyEntity,
    dmg: number,
    crit: boolean,
    element = "",
    quiet = false,
  ): number {
    // 镇纹：还在被上一击推着飞的妖物，多吃一份伤害
    const knockDmg = this.itemFlags.knockedDamageBonusPct ?? 0;
    if (knockDmg > 0 && Math.hypot(e.kx, e.ky) > 40) dmg *= 1 + knockDmg / 100;
    // 骨甲：非火属性伤害减半（数据表 brokenBy: fire）
    if (e.boss?.armored) {
      const ar = e.def.armor ?? {};
      if (element !== (ar.brokenBy ?? "fire")) dmg *= ar.dmgTakenMul ?? 0.5;
    }
    // 弱点：打对属性 ×1.5（白骨 fire / 蜈蚣 thunder / 血魔 water）
    if (element && (e.def.weakness ?? []).includes(element)) dmg *= 1.5;

    e.hp -= dmg;
    e.flash = 0.15;
    this.totalDamage += dmg;

    // 噬灵：每次命中判一次，0.25 秒内不重复（Brotato 的 lifesteal 冷却），按表封顶
    const lsMult = this.charMult("lifesteal");
    const lsCap = BALANCE.caps.lifesteal;
    const ls = Math.min(lsCap * lsMult, ((this.stats.lifesteal ?? 0) / 100) * lsMult);
    if (ls > 0 && this.lsCd <= 0) {
      // 单次噬灵最多回 2% 上限 + 0.25 秒冷却：近战一刀打全体，若按目标各回一次会直接满血站桩
      const heal = Math.min(dmg * ls, this.player.maxHp * 0.02);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
      this.lsCd = 0.25;
    }

    const dx = e.x - this.player.x;
    const dy = e.y - this.player.y;
    const l = Math.hypot(dx, dy) || 1;
    const kbBonus = this.itemFlags.knockbackBonusPct ?? 0;
    let kb = (e.boss ? 22 : 150 * (18 / (e.r + 10))) * this.charMult("knockback");
    if (kbBonus > 0) kb *= 1 + kbBonus / 100;
    e.kx += (dx / l) * kb;
    e.ky += (dy / l) * kb;

    if (!quiet) {
      this.floaters.push({
        x: e.x + rand(-6, 6),
        y: e.y - e.r - 4,
        vy: -34,
        text: String(Math.round(dmg)),
        color: crit ? "#ffd76a" : "#ffffff",
        life: 0.72,
        maxLife: 0.72,
        size: crit ? 22 : 16,
      });
      // 同屏字太多会糊成一片，也拖绘制：只留最近 64 条
      if (this.floaters.length > 64) this.floaters.splice(0, this.floaters.length - 64);
    }

    // 紫霄：暴击即引雷，打到最近另一只（伤害六成，不递归）
    if (crit && this.hasRule("chain_thunder_on_crit")) this.thunderLink(e, dmg);

    // 命中回调：雷纹这类「每 N 次命中落一道」的道具挂在这里
    this.bus.emit("hit", { enemy: e, dmg, crit, element });

    if (e.hp <= 0) this.killEnemy(e);
    return dmg;
  }

  private killEnemy(e: EnemyEntity): void {
    this.kills += 1;
    // 击杀回调：噬纹回血、贪纹多掉一份材料都挂在这里
    this.bus.emit("kill", { enemy: e });

    // 蜈蚣被劈开会断成两截，各带 45% 血量，断出来的不再分裂
    if (e.def.behavior === "splitter" && !e.gen) {
      for (let i = 0; i < 2; i++) {
        this.spawnAt(e.def.id, e.x + rand(-26, 26), e.y + rand(-26, 26), 1, 0.45);
      }
    }

    if (e.boss) {
      this.bossSlain.push(e.def.name ?? e.def.id);
      this.shake = Math.max(this.shake, 22);
      this.bursts.push({
        x: e.x,
        y: e.y,
        r: 220,
        life: 0.8,
        maxLife: 0.8,
        color: "rgba(226,192,105,0.7)",
      });
      this.floaters.push({
        x: e.x,
        y: e.y - 24,
        vy: -20,
        text: "劫主伏诛",
        color: "#e8c877",
        life: 2.2,
        maxLife: 2.2,
        size: 30,
      });
    }

    // 灵果：低概率掉落，拾取回血（Brotato 式回血口子）。概率与回复量都读表：
    // 之前 30% × 12 气血，20 劫下来等于白送十来条命，治疗压力全被抹平了
    const hf = BALANCE.drop.healFruit;
    // 缺的血越多，掉得越勤：满血时一颗都不掉（地上不会铺满果子），残血时才有救济
    const missing = hf.missingHpScaling ? 1 - this.player.hp / this.player.maxHp : 1;
    const fruitChance = ((hf.chance + (this.stats.luck ?? 0) * hf.luckPerPoint) * Math.min(1, missing * 1.6));
    if (rand() < fruitChance) {
      this.loots.push({
        kind: "fruit",
        lured: false,
        x: e.x,
        y: e.y,
        vx: 0,
        vy: 0,
        value: clamp(Math.round(this.player.maxHp * hf.pctOfMaxHp), hf.min, hf.max),
        spin: 0,
        life: LOOT_LIFE,
      });
    }

    // 材料面值随劫数走：20 波长局里后期一件玄品要 90+，面值还停在 1 就永远买不起
    const gem = Math.max(1, Math.round((1 + Math.floor((this.wave - 1) / 4)) * (1 + this.suctionBonus)));
    const drops = e.boss ? 10 : e.def.radius >= 22 ? 2 : 1;
    // 劫主是「只给钱」的那一类：10 份里 4 份纯赏银，其余是能给修为的材料
    const goldOnly = e.boss ? 4 : 0;
    for (let i = 0; i < drops; i++) {
      const kind: Loot["kind"] = i >= drops - goldOnly ? "gold" : "mat";
      this.pushLoot(kind, e.x + rand(-6, 6), e.y + rand(-6, 6), gem, kind === "mat" ? gem : 0);
    }

    // 精英必掉宝箱（照 Brotato 的 Legendary Crate）：拾取回血 + 一件高阶货
    if (e.elite) {
      const ecfg = this.eliteCfg();
      this.loots.push({
        kind: "crate",
        lured: false,
        x: e.x,
        y: e.y,
        vx: 0,
        vy: 0,
        value: ecfg.crateHeal,
        spin: 0,
        // 宝箱不过期：与灵果一样，是玩家该拿的奖励，不该被时间抹掉
        life: undefined,
      });
    }
  }

  // ---------------------------------------------------------------- 劫主

  private spawnBoss(id: string): void {
    const def = enemyById(id);
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const hp = BALANCE.enemy.hpBase * def.hpMul * grow * this.diffHpMul() * this.diffBossMul();

    const bx = clamp(this.player.x, 260, WORLD_W - 260);
    const by = clamp(this.player.y - 300, 200, WORLD_H - 200);

    this.bossSpawned = true;
    this.enemies.push({
      def,
      x: bx,
      y: by,
      r: def.radius,
      hp,
      maxHp: hp,
      speed: this.player.speed * def.speedMul * ENEMY_SPEED_SCALE,
      damage: Math.max(1, Math.round(def.damage * this.diffDmgMul())),
      tags: def.tags,
      flash: 0,
      kx: 0,
      ky: 0,
      wobble: 0,
      spawnT: 0.3,
      actCd: 0,
      windup: 0,
      dashT: 0,
      dirX: 0,
      dirY: 0,
      boss: {
        cd: 2.4,
        teles: null,
        pattern: "summon",
        raged: false,
        armored: false,
        intro: 1.4,
        age: 0,
        castCount: 0,
      },
    });

    this.shake = Math.max(this.shake, 16);
    this.bursts.push({
      x: bx,
      y: by,
      r: 190,
      life: 0.65,
      maxLife: 0.65,
      color: "rgba(226,192,105,0.65)",
    });
    this.floaters.push({
      x: bx,
      y: by + 90,
      vy: -26,
      text: `劫主降临 · ${def.name}`,
      color: "#e8c877",
      life: 2.4,
      maxLife: 2.4,
      size: 32,
    });
  }

  /** 劫主通用：出场、压迫、接触伤害、预警落地，然后按 id 分派招式 */
  private updateBoss(e: EnemyEntity, dt: number): void {
    const b = e.boss!;
    const id = e.def.id;
    e.flash = Math.max(0, e.flash - dt);
    e.wobble += dt * 2;
    b.intro = Math.max(0, b.intro - dt);

    const p = this.player;

    // 遁地：不露头、不吃索敌、不贴身，计时到点从玩家脚下钻出来
    if (b.buried) {
      b.burrow = Math.max(0, (b.burrow ?? 0) - dt);
      if ((b.burrow ?? 0) <= 0) this.bossEmerge(e);
      return;
    }

    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;

    if (b.intro <= 0) b.age += dt;
    if (b.cast) {
      b.cast.t -= dt;
      if (b.cast.t <= 0) b.cast = null;
    }
    const pct = e.hp / e.maxHp;
    // 骨甲只有白骨道人有；其余劫主的压迫感靠招式给，不靠减伤
    // 骨甲与狂暴只看数据：谁配了 armor / rage，谁才有这两态。
    // 共用红色狂暴旗会让四个劫主在几秒后长得一样，所以「有没有」由 JSON 决定。
    const ar = e.def.armor;
    const rg = e.def.rage;
    b.armored = !!ar && (pct <= (ar.pctBelow ?? 0.5) || b.age >= (ar.ageAbove ?? 3));
    b.raged =
      !!rg &&
      (pct <= (rg.pctBelow ?? 0.35) ||
        b.age >= (rg.ageAbove ?? 9) ||
        (!!rg.onGate && this.gateStarted && this.timeLeft <= 0));

    // 吸血通道与预警期内站桩，不追不推
    // 劫主不再永久悬停在 95~130px —— 那样它会和站着不动的玩家对射，两边都不动。
    // 改为周期性突进：每 LUNGE_CYCLE 秒贴一次身，持续 LUNGE_TIME 秒，逼玩家挪窝。
    // 现身先给 LUNGE_GRACE 秒的输出窗口，之后才进入「每 7.2 秒突进一次」的节奏
    b.lungeClock = b.intro <= 0 ? (b.lungeClock ?? -LUNGE_GRACE) + dt : -LUNGE_GRACE;
    const lunging = b.intro <= 0 && b.lungeClock > 0 && b.lungeClock % LUNGE_CYCLE < LUNGE_TIME;
    if (b.intro <= 0 && !b.drain && !(b.teles && b.teles.length)) {
      // 突进期要贴到「能咬到」的距离（e.r + p.r 是接触判定线），不是停在判定线外
      const hold = lunging ? e.r + p.r - 6 : 112;
      const near = lunging ? hold : hold + 8;
      const speed = lunging ? Math.max(e.speed, p.speed * LUNGE_RUSH) : e.speed;
      if (d > near) {
        e.x += (dx / d) * speed * dt;
        e.y += (dy / d) * speed * dt;
      } else if (!lunging && d < 95) {
        e.x -= (dx / d) * e.speed * 0.6 * dt;
        e.y -= (dy / d) * e.speed * 0.6 * dt;
      }
    }
    e.x = clamp(e.x, e.r, WORLD_W - e.r);
    e.y = clamp(e.y, e.r, WORLD_H - e.r);

    // 接触伤害：突进期撞上来的是「劫主一击」，比玩家自己贴上去挨的狠
    if (d < e.r + p.r && p.iframes <= 0 && !b.drain) {
      this.damagePlayer(e.damage * (lunging ? LUNGE_HIT : 1));
      // 撞完自己被弹开一段：否则它会贴着玩家每 0.6 秒磨一次，近战玩家连打三下就死
      e.x += ((e.x - p.x) / d) * LUNGE_KNOCK;
      e.y += ((e.y - p.y) / d) * LUNGE_KNOCK;
    }

    // 掉血触发的一次性阶段：分裂 / 分身 / 雷暴解锁
    if (b.intro <= 0) this.bossStage(e, pct);

    // 多点预警落地（骨刺 1 点 / 雷柱 4 点 / 血雨 8 点）
    if (b.teles && b.teles.length) {
      for (const t of b.teles) t.t -= dt;
      const done = b.teles.filter((t) => t.t <= 0);
      if (done.length) {
        for (const t of done) this.bossGroundHit(e, t);
        b.teles = b.teles.filter((t) => t.t > 0);
        if (!b.teles.length) b.cd = 1.2;
      }
      return;
    }

    // 吸血通道：每 0.55 秒一跳，人还在半径内就既掉血又给他回血；被定身打断
    if (b.drain) {
      if (e.stunT && e.stunT > 0) {
        b.drain = null;
        b.cd = 2.6;
        this.floaters.push({
          x: e.x,
          y: e.y - e.r - 10,
          vy: -26,
          text: "吸血被打断",
          color: "#f0a58a",
          life: 1.3,
          maxLife: 1.3,
          size: 20,
        });
      } else {
        b.drain.t -= dt;
        b.drain.tick -= dt;
        if (b.drain.tick <= 0) {
          const dc = e.def.drain ?? {};
          b.drain.tick = dc.gap ?? 0.55;
          this.slashes.push({
            x1: e.x,
            y1: e.y,
            x2: p.x,
            y2: p.y,
            life: 0.18,
            maxLife: 0.18,
            crit: false,
            color: "rgba(226,96,90,0.85)",
            weight: 3,
          });
          if (d < b.drain.r && p.iframes <= 0) {
            const dc = e.def.drain ?? {};
            this.damagePlayer(e.damage * (dc.dmgMul ?? 0.5));
            e.hp = Math.min(e.maxHp, e.hp + e.damage * (dc.healMul ?? 0.3));
          }
        }
        if (b.drain.t <= 0) {
          b.drain = null;
          b.cd = 2.6;
        }
      }
      return;
    }

    if (b.intro > 0) return;

    b.cd -= dt;
    if (b.cd > 0) return;
    this.bossCast(e, pct);
  }

  /** 招式全由 enemies.json 的 moves 决定：先命中「可用」条件的那一条，再按 pattern 执行 */
  private bossCast(e: EnemyEntity, pct: number): void {
    const b = e.boss!;
    b.castCount += 1;
    const marks = b.marks ?? [];
    const raged = b.raged;
    const move = this.pickBossMove(e, pct, marks, raged);
    if (!move) {
      b.cd = 1.2;
      return;
    }
    b.cd = (raged && move.cdRaged !== undefined ? move.cdRaged : move.cd) ?? 2.5;
    this.runBossMove(e, move, raged);
  }

  private pickBossMove(
    e: EnemyEntity,
    pct: number,
    marks: string[],
    raged: boolean,
  ): BossMove | null {
    for (const m of e.def.moves ?? []) {
      if (m.rageOnly && !raged) continue;
      if (m.pctAbove !== undefined && pct <= m.pctAbove) continue;
      if (m.pctBelow !== undefined && pct > m.pctBelow) continue;
      if (m.marks && !m.marks.every((k) => marks.includes(k))) continue;
      if (m.slot) {
        const [k, n] = m.slot.split("/").map(Number);
        if (e.boss!.castCount % n !== k) continue;
      }
      return m;
    }
    return null;
  }

  private runBossMove(e: EnemyEntity, m: BossMove, raged: boolean): void {
    const count = raged && m.countRaged !== undefined ? m.countRaged : m.count;
    switch (m.pattern) {
      case "barrage":
        this.fireBarrage(e, count ?? 8, m.tone ?? "ghost");
        break;
      case "summon":
        this.summonAdds(e, count ?? 2, m.enemyId ?? "paper_man", 1);
        break;
      case "pillar":
        this.bossPillars(e, count ?? 1, m.radius ?? 120, m.telegraph ?? 1);
        break;
      case "hazard":
        this.bossHazard(e.x, e.y, m.radius ?? 44, m.life ?? 5, m.dps ?? 5, m.kind ?? "poison");
        break;
      case "burrow": {
        b: {
          const b = e.boss!;
          b.buried = true;
          b.burrow = e.def.burrow?.telegraph ?? 1.2;
          b.emergeAt = { x: this.player.x, y: this.player.y };
        }
        break;
      }
      case "drain": {
        const dc = e.def.drain ?? {};
        // tick 是「距下一跳的倒计时」，首跳 0.2 秒后；之后的间隔由 def.drain.gap 决定
        e.boss!.drain = { t: dc.time ?? 2.6, r: dc.radius ?? 240, tick: 0.2 };
        break;
      }
      case "rain":
        this.bossRain(
          this.player.x,
          this.player.y,
          count ?? 4,
          m.radius ?? 48,
          m.life ?? 3.6,
          m.dps ?? 7,
          "blood",
        );
        break;
      case "stormRing":
        this.bossHazard(
          e.x,
          e.y,
          m.radius ?? 28,
          m.life ?? 2.6,
          m.dps ?? 12,
          "storm",
          m.speed ?? 250,
        );
        break;
      case "homing":
        this.fireHoming(e, count ?? 6, {
          speed: m.speed ?? 190,
          life: m.life ?? 6,
          radius: m.radius ?? 8,
          dmgMul: m.dmgMul ?? 0.4,
          turn: m.turn ?? 0.9,
        });
        break;
    }
    // 招名给 HUD：优先读 JSON 的 label，"毒痕"这种只有特定劫主才说得通
    e.boss!.cast = { name: m.label ?? PATTERN_NAME[m.pattern] ?? m.pattern, t: 2.2 };
  }

  /** 一次性阶段：读 enemies.json 的 stages，掉到阈值就触发一次 */
  private bossStage(e: EnemyEntity, pct: number): void {
    const b = e.boss!;
    const marks = (b.marks ??= []);

    for (const st of e.def.stages ?? []) {
      if (pct > st.pct || marks.includes(st.mark)) continue;
      marks.push(st.mark);

      if (st.frag) {
        const r = st.frag;
        for (let i = 0; i < r.count; i++) {
          this.spawnBossAdd(e, r.id, r.hpRatio, rand(r.spreadMin ?? 56, r.spreadMax ?? 118));
        }
        this.shake = Math.max(this.shake, 12);
      }
      if (st.shake) this.shake = Math.max(this.shake, st.shake);
      if (st.text) {
        this.floaters.push({
          x: e.x,
          y: e.y - e.r - 12,
          vy: -24,
          text: st.text,
          color: st.color ?? "#e0c78a",
          life: 1.6,
          maxLife: 1.6,
          size: 24,
        });
      }
    }
  }

  /** 一圈/多圈地面预警，到点落地 */
  private bossPillars(e: EnemyEntity, count: number, radius: number, telegraph: number): void {
    const b = e.boss!;
    const p = this.player;
    const anchorX = count === 1 ? p.x : clamp(e.x + (p.x - e.x) * 0.65, 120, WORLD_W - 120);
    const anchorY = count === 1 ? p.y : clamp(e.y + (p.y - e.y) * 0.65, 120, WORLD_H - 120);
    const kind = e.def.id === "tribulation_avatar" ? "thunder" : "spike";
    const list = (b.teles ??= []);
    if (count === 1) {
      list.push({ x: p.x, y: p.y, r: radius, t: telegraph, max: telegraph, kind });
    } else {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.2, 0.2);
        const rr = count === 4 ? 74 : 110;
        list.push({
          x: clamp(anchorX + Math.cos(a) * rr, 60, WORLD_W - 60),
          y: clamp(anchorY + Math.sin(a) * rr, 60, WORLD_H - 60),
          r: radius,
          t: telegraph,
          max: telegraph,
          kind,
        });
      }
    }
  }

  /** 一片落点雨：血雨 / 骨雨都走这套，落地各自结算 */
  private bossRain(
    cx: number,
    cy: number,
    count: number,
    radius: number,
    life: number,
    dps: number,
    kind: "blood" | "spike",
  ): void {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const rr = Math.sqrt(rand()) * 190;
      this.bossHazard(
        clamp(cx + Math.cos(a) * rr, 40, WORLD_W - 40),
        clamp(cy + Math.sin(a) * rr, 40, WORLD_H - 40),
        radius,
        life,
        dps,
        kind,
      );
    }
  }

  /** 区域伤害：毒痕 / 血雨 / 雷暴环，按 0.3 秒一跳结算 */
  private bossHazard(
    x: number,
    y: number,
    r: number,
    life: number,
    dps: number,
    kind: BossHazard["kind"],
    speed?: number,
  ): void {
    this.hazards.push({ x, y, r, life, max: life, dps, kind, tick: 0.3, speed });
    this.bursts.push({
      x,
      y,
      r: r * 1.3,
      life: 0.35,
      maxLife: 0.35,
      color:
        kind === "poison"
          ? "rgba(170,210,90,0.45)"
          : kind === "blood"
            ? "rgba(224,96,90,0.45)"
            : "rgba(232,208,112,0.45)",
    });
  }

  private updateHazards(dt: number): void {
    const p = this.player;
    for (const h of this.hazards) {
      h.life -= dt;
      if (h.kind === "storm") h.r += (h.speed ?? 250) * dt;
      h.tick -= dt;
      if (h.tick > 0) continue;
      h.tick = 0.3;
      const dd = Math.hypot(p.x - h.x, p.y - h.y);
      const hit = h.kind === "storm" ? Math.abs(dd - h.r) < 24 + p.r : dd < h.r + p.r;
      if (hit && p.iframes <= 0) this.damagePlayer(h.dps * 0.3);
    }
    this.hazards = this.hazards.filter((h) => h.life > 0);
  }

  /** 一片地面落点：先炸开，再按种类判定 */
  private bossGroundHit(e: EnemyEntity, t: BossTele): void {
    const p = this.player;
    const color =
      t.kind === "thunder"
        ? "rgba(232,208,112,0.8)"
        : t.kind === "blood"
          ? "rgba(224,96,90,0.7)"
          : "rgba(226,160,140,0.7)";
    this.bursts.push({ x: t.x, y: t.y, r: t.r, life: 0.35, maxLife: 0.35, color });
    this.shake = Math.max(this.shake, t.kind === "thunder" ? 12 : 9);
    if (dist(p.x, p.y, t.x, t.y) < t.r + p.r && p.iframes <= 0) {
      this.damagePlayer(t.kind === "thunder" ? e.damage * 1.15 : e.damage);
    }
  }

  /** 劫主从地下钻出：位置挪到玩家身边，附带震伤 */
  private bossEmerge(e: EnemyEntity): void {
    const b = e.boss!;
    b.buried = false;
    const t = b.emergeAt ?? { x: this.player.x, y: this.player.y };
    b.emergeAt = null;
    e.x = clamp(t.x + rand(-28, 28), e.r + 20, WORLD_W - e.r - 20);
    e.y = clamp(t.y + rand(-28, 28), e.r + 20, WORLD_H - e.r - 20);
    this.shake = Math.max(this.shake, 14);
    this.bursts.push({
      x: e.x,
      y: e.y,
      r: e.r * 2.4,
      life: 0.45,
      maxLife: 0.45,
      color: "rgba(170,210,90,0.6)",
    });
    const p = this.player;
    const bu = e.def.burrow ?? {};
    if (dist(p.x, p.y, e.x, e.y) < e.r + (bu.radius ?? 60) + p.r && p.iframes <= 0) {
      this.damagePlayer(e.damage * (bu.dmgMul ?? 0.7));
    }
  }

  /** 分裂 / 分身：生一只不带劫主 AI 的小弟，血量按比例 */
  private spawnBossAdd(e: EnemyEntity, id: string, hpRatio: number, offR: number): void {
    const def = enemyById(id);
    const a = rand(0, Math.PI * 2);
    const x = clamp(e.x + Math.cos(a) * offR, 24, WORLD_W - 24);
    const y = clamp(e.y + Math.sin(a) * offR, 24, WORLD_H - 24);
    const hp = Math.max(1, Math.round(e.maxHp * hpRatio));
    this.enemies.push({
      def,
      x,
      y,
      r: def.radius * 0.62,
      hp,
      maxHp: hp,
      speed: this.player.speed * def.speedMul * ENEMY_SPEED_SCALE * 1.15,
      damage: Math.max(1, Math.round(def.damage * this.diffDmgMul() * 0.7)),
      tags: def.tags,
      flash: 0,
      kx: 0,
      ky: 0,
      wobble: rand(0, Math.PI * 2),
      spawnT: 0.25,
      actCd: 0,
      windup: 0,
      dashT: 0,
      dirX: 0,
      dirY: 0,
      gen: 1,
    });
    this.bursts.push({ x, y, r: 44, life: 0.35, maxLife: 0.35, color: "rgba(226,150,140,0.5)" });
  }

  /** 追踪弹：慢速转向，逼玩家改走位而不是直线后退 */
  private fireHoming(
    e: EnemyEntity,
    count: number,
    opts: { speed?: number; life?: number; radius?: number; dmgMul?: number; turn?: number } = {},
  ): void {
    const base = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    const sp = opts.speed ?? 190;
    for (let i = 0; i < count; i++) {
      const ang = base + (i / count) * Math.PI * 2;
      this.bossShots.push({
        x: e.x + Math.cos(ang) * (e.r + 8),
        y: e.y + Math.sin(ang) * (e.r + 8),
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        r: opts.radius ?? 8,
        damage: Math.max(4, Math.round(e.damage * (opts.dmgMul ?? 0.4))),
        life: opts.life ?? 6,
        maxLife: opts.life ?? 6,
        tone: "thunder",
        homing: true,
        turn: opts.turn ?? 0.9,
      });
    }
  }

  private summonAdds(e: EnemyEntity, count: number, enemyId = "paper_man", hpRatio = 1): void {
    const def = enemyById(enemyId);
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const hp = BALANCE.enemy.hpBase * def.hpMul * grow * this.diffHpMul() * this.diffBossMul() * hpRatio;

    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const r = rand(70, 120);
      const x = clamp(e.x + Math.cos(a) * r, 24, WORLD_W - 24);
      const y = clamp(e.y + Math.sin(a) * r, 24, WORLD_H - 24);
      this.enemies.push({
        def,
        x,
        y,
        r: def.radius,
        hp,
        maxHp: hp,
        speed: this.player.speed * def.speedMul * ENEMY_SPEED_SCALE,
        damage: def.damage,
        tags: def.tags,
        flash: 0,
        kx: 0,
        ky: 0,
        wobble: rand(0, Math.PI * 2),
        spawnT: 0,
        actCd: rand(0.4, 1.4),
        windup: 0,
        dashT: 0,
        dirX: 0,
        dirY: 0,
      });
      this.bursts.push({ x, y, r: 34, life: 0.3, maxLife: 0.3, color: "rgba(180,160,120,0.5)" });
    }
    this.floaters.push({
      x: e.x,
      y: e.y - e.r - 8,
      vy: -22,
      text: "尸潮",
      color: "#cbb894",
      life: 1.1,
      maxLife: 1.1,
      size: 18,
    });
  }

  private fireBarrage(e: EnemyEntity, count: number, tone: "ghost" | "poison" | "blood" | "thunder" = "ghost"): void {
    const base = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    const half = 0.55; // 约 ±31°
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ang = base + t * half * 2;
      const sp = 240;
      this.bossShots.push({
        x: e.x + Math.cos(ang) * (e.r + 6),
        y: e.y + Math.sin(ang) * (e.r + 6),
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        r: 7,
        damage: Math.max(4, Math.round(e.damage * 0.45)),
        life: 3.2,
        maxLife: 3.2,
        tone,
      });
    }
    this.bursts.push({
      x: e.x,
      y: e.y,
      r: 70,
      life: 0.25,
      maxLife: 0.25,
      color:
        tone === "poison"
          ? "rgba(180,225,90,0.5)"
          : tone === "blood"
            ? "rgba(224,96,90,0.5)"
            : tone === "thunder"
              ? "rgba(232,208,112,0.5)"
              : "rgba(150,220,190,0.5)",
    });
  }

  private updateBossShots(dt: number): void {
    const p = this.player;
    for (const s of this.bossShots) {
      s.life -= dt;
      if (s.homing) {
        const cur = Math.atan2(s.vy, s.vx);
        const want = Math.atan2(p.y - s.y, p.x - s.x);
        let diff = want - cur;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const turn = Math.min(Math.abs(diff), 0.9 * dt) * Math.sign(diff);
        const sp = Math.hypot(s.vx, s.vy);
        s.vx = Math.cos(cur + turn) * sp;
        s.vy = Math.sin(cur + turn) * sp;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.x < -40 || s.x > WORLD_W + 40 || s.y < -40 || s.y > WORLD_H + 40) {
        s.life = 0;
        continue;
      }
      if (dist(s.x, s.y, p.x, p.y) < s.r + p.r && p.iframes <= 0) {
        this.damagePlayer(s.damage);
        s.life = 0;
      }
    }
    this.bossShots = this.bossShots.filter((s) => s.life > 0);
  }

  private updateEnemy(e: EnemyEntity, dt: number): void {
    if (e.hp <= 0) return;

    // 持续真伤：每 0.3 秒跳一次，避免每帧都蹦伤害数字
    if (e.dotT && e.dotT > 0) {
      e.dotT -= dt;
      e.dotTick = (e.dotTick ?? 0) - dt;
      if (e.dotTick <= 0) {
        e.dotTick = 0.3;
        this.applyHit(e, (e.dotDps ?? 0) * 0.3, false, "");
        if (e.hp <= 0) return;
      }
      if (e.dotT <= 0) {
        e.dotDps = 0;
      }
    }

    // 定身 / 眩晕：不动、不出手，但照样吃伤害
    if (e.stunT && e.stunT > 0) {
      e.stunT -= dt;
      e.flash = Math.max(0, e.flash - dt);
      e.wobble += dt * 2;
      return;
    }

    if (e.boss) {
      this.updateBoss(e, dt);
      return;
    }
    e.spawnT = Math.min(0.3, e.spawnT + dt);
    e.flash = Math.max(0, e.flash - dt);
    e.wobble += dt * 7;
    e.actCd -= dt;

    e.kx *= Math.max(0, 1 - dt * 9);
    e.ky *= Math.max(0, 1 - dt * 9);

    const p = this.player;
    const chase = this.decoy && this.decoy.t > 0 ? this.decoy : p;
    const dx = chase.x - e.x;
    const dy = chase.y - e.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = dx / l;
    const ny = dy / l;

    const beh = e.def.behavior;
    if (beh === "ranged") this.updateRanged(e, dt, l, nx, ny);
    else if (beh === "dasher") this.updateDasher(e, dt, l, nx, ny);
    else if (beh === "summoner") this.updateSummoner(e, dt, l, nx, ny);
    else if (beh === "exploder") this.updateExploder(e, dt, l, nx, ny);
    else if (beh === "float") {
      // 鬼火：不追人，朝玩家慢慢漂，叠加横向正弦，显得「飘」而不是「冲」
      const drift = e.speed * 0.4;
      const sway = Math.sin(e.wobble * 0.55) * 0.9;
      e.x += (nx * drift - ny * drift * sway + e.kx) * dt;
      e.y += (ny * drift + nx * drift * sway + e.ky) * dt;
    } else {
      e.x += (nx * e.speed + e.kx) * dt;
      e.y += (ny * e.speed + e.ky) * dt;
    }

    if (dist(e.x, e.y, p.x, p.y) < e.r + p.r && p.iframes <= 0) {
      this.damagePlayer(e.damage);
      // 撞击回收：Brotato 式手感 —— 妖物撞完自己被弹开。
      // 不加这脚的话，chaser 会掐着 0.6s 无敌帧准时再撞一次，贴脸等于自杀，
      // 玩家除了「一直跑」没有任何贴身输出窗口。
      const sx = e.x - p.x;
      const sy = e.y - p.y;
      const sl = Math.hypot(sx, sy) || 1;
      const kick = 190 + e.r * 5;
      e.kx += (sx / sl) * kick;
      e.ky += (sy / sl) * kick;
    }
  }

  /**
   * 远程：站住射程内就开火，只有被贴身（<120）才慢慢退两步。
   * 旧版在「射程 −70」（190–230）就开始后退，近战玩家站在自己 140 的攻击距离外
   * 永远进不了身，只能一路追着它跑——退让阈值必须压到近战够得着的范围里。
   */
  private updateRanged(e: EnemyEntity, dt: number, l: number, nx: number, ny: number): void {
    const range = e.def.attackRange ?? 240;
    const fleeAt = 120;
    let mv = 0;
    if (l > range + 20) mv = 1;
    else if (l < fleeAt) mv = -0.6;

    e.x += nx * e.speed * mv * dt;
    e.y += ny * e.speed * mv * dt;

    if (e.actCd <= 0 && l <= range * 1.3) {
      const sp = 330;
      this.bossShots.push({
        x: e.x,
        y: e.y,
        vx: nx * sp,
        vy: ny * sp,
        r: 5.5,
        damage: e.damage,
        life: 2.4,
        maxLife: 2.4,
        tone: e.def.id === "scorpion" ? "poison" : "ghost",
      });
      e.actCd = e.def.attackCooldown ?? 2;
    }
  }

  /** 俯冲：慢慢飘近，够得着就先蓄力 0.5 秒（方向锁死），然后 3.4 倍速直线冲 */
  private updateDasher(e: EnemyEntity, dt: number, l: number, nx: number, ny: number): void {
    if (e.windup > 0) {
      e.windup -= dt;
      if (e.windup <= 0) e.dashT = 0.34;
      return;
    }
    if (e.dashT > 0) {
      e.dashT -= dt;
      e.x += e.dirX * e.speed * 3.4 * dt;
      e.y += e.dirY * e.speed * 3.4 * dt;
      if (e.dashT <= 0) e.actCd = e.def.dashCooldown ?? 2.4;
      return;
    }

    e.x += nx * e.speed * 0.5 * dt;
    e.y += ny * e.speed * 0.5 * dt;

    if (e.actCd <= 0 && l < 560) {
      e.windup = 0.5;
      e.dirX = nx;
      e.dirY = ny;
    }
  }

  /** 召唤：躲在 220 距离外放纸人，自己不贴身 */
  private updateSummoner(e: EnemyEntity, dt: number, l: number, nx: number, ny: number): void {
    const range = 220;
    let mv = 0;
    if (l > range + 40) mv = 1;
    else if (l < range - 70) mv = -0.7;

    e.x += nx * e.speed * mv * dt;
    e.y += ny * e.speed * mv * dt;

    if (e.actCd <= 0) {
      const cfg = e.def.summon ?? { id: "paper_man", count: 2, cooldown: 6 };
      for (let i = 0; i < cfg.count; i++) {
        this.spawnAt(cfg.id, e.x + rand(-38, 38), e.y + rand(-38, 38), 1, 0.6);
      }
      this.bursts.push({
        x: e.x,
        y: e.y,
        r: 54,
        life: 0.5,
        maxLife: 0.5,
        color: "rgba(180,140,255,0.55)",
      });
      e.actCd = cfg.cooldown ?? 6;
    }
  }

  /** 自爆：贴到 110 以内点引信 0.7 秒（停住闪烁），时间到就炸，自己也消失 */
  private updateExploder(e: EnemyEntity, dt: number, l: number, nx: number, ny: number): void {
    if (e.windup > 0) {
      e.windup -= dt;
      if (e.windup <= 0) {
        const r = e.def.explodeRadius ?? 80;
        this.bursts.push({
          x: e.x,
          y: e.y,
          r,
          life: 0.42,
          maxLife: 0.42,
          color: "rgba(255,150,110,0.85)",
        });
        this.shake = Math.max(this.shake, 8);
        if (dist(this.player.x, this.player.y, e.x, e.y) < r + this.player.r) {
          this.damagePlayer(e.damage);
        }
        e.hp = 0;
      }
      return;
    }

    e.x += nx * e.speed * dt;
    e.y += ny * e.speed * dt;

    if (l < 110) e.windup = 0.7;
  }

  private damagePlayer(amount: number): void {
    const p = this.player;

    // 遁光：整次伤害直接闪掉
    const dodgeChance = Math.min(0.6, (this.stats.dodge ?? 0) / 100);
    if (dodgeChance > 0 && rand() < dodgeChance) {
      p.iframes = Math.max(p.iframes, 0.18);
      if (this.itemFlags.afterimageOnDodge) {
        this.decoy = { x: p.x, y: p.y, t: this.itemFlags.tauntDuration ?? 1 };
      }
      this.floaters.push({
        x: p.x,
        y: p.y - p.r - 10,
        vy: -30,
        text: "遁",
        color: "#9fd6ff",
        life: 0.7,
        maxLife: 0.7,
        size: 18,
      });
      return;
    }

    const armor = this.stats.armor ?? 0;
    const reduction = Math.min(0.8, armor / (armor + 15));
    // 早期伤害系数：前几波撞一下掉层皮，但「掉层皮」得真的疼——
    // 旧版 0.3 + 0.06*w 让第 1 劫只吃 36%，站桩就能过劫（实测 51/104 半血白嫖）。
    // 收成 0.42 + 0.058*w：第 1 劫约 48%、第 11 劫起全额——教学波撞人真的疼，
    // 但凡劫中期的压力曲线与旧版基本重合（多种子回归过）。
    const early = Math.min(1, 0.42 + this.wave * 0.058);
    const dmg = Math.max(1, amount * early * (1 - reduction));

    // 太极纹护体：盾先接，剩下的才入气血
    const shield = p.shield ?? 0;
    const absorbed = Math.min(shield, dmg);
    if (absorbed > 0) {
      p.shield = shield - absorbed;
      this.floaters.push({
        x: p.x,
        y: p.y - p.r - 8,
        vy: -26,
        text: `盾 ${Math.round(absorbed)}`,
        color: "#9fe0c8",
        life: 0.55,
        maxLife: 0.55,
        size: 15,
      });
    }
    const through = dmg - absorbed;
    if (through <= 0) {
      p.iframes = Math.max(p.iframes, 0.2);
      return;
    }
    p.hp -= through;

    // 太极纹：吃进去的伤害按比例再攒成护盾，护体时长由数据给
    const conv = this.itemFlags.damageToShieldPct ?? 0;
    if (conv > 0) {
      p.shield = Math.min(this.player.maxHp * 0.5, (p.shield ?? 0) + through * conv / 100);
      p.shieldT = this.itemFlags.shieldDuration ?? 3;
    }

    this.bus.emit("takeDamage", { amount, dmg });

    if (p.hp <= 0) {
      // 续命丹：留一口气，半血复活（每个丹药只顶一次）
      const rev = (this.bonuses.revive ?? 0) + (this.itemFlags.revive ?? 0);
      if (rev > 0) {
        if (this.bonuses.revive) this.bonuses.revive -= 1;
        else this.itemFlags.revive -= 1;
        p.hp = Math.max(1, Math.round(this.player.maxHp * 0.5));
        p.iframes = 1.2;
        this.floaters.push({
          x: p.x,
          y: p.y - p.r - 24,
          vy: -26,
          text: "续命 · 留一口气",
          color: "#f0d08a",
          life: 2.0,
          maxLife: 2.0,
          size: 22,
        });
        this.bursts.push({
          x: p.x,
          y: p.y,
          r: 160,
          life: 0.6,
          maxLife: 0.6,
          color: "rgba(232,200,120,0.6)",
        });
        return;
      }
    }

    p.iframes = (BALANCE as any).combat?.playerHitIframes ?? 0.35;
    p.hurt = 0.22;
    this.shake = Math.max(this.shake, 9);

    this.floaters.push({
      x: p.x,
      y: p.y - p.r - 10,
      vy: -30,
      text: `-${Math.round(dmg)}`,
      color: "#ff6b5e",
      life: 0.9,
      maxLife: 0.9,
      size: 20,
    });

    if (p.hp <= 0) {
      p.hp = 0;
      this.phase = "dead";
      this.settleRun();
    }
  }

  /** 拾取时在掉落点冒一行小字（只有大份 / 袋中释放的那种才冒，免得刷屏） */
  private popLootText(l: Loot, text: string, color: string): void {
    this.floaters.push({
      x: l.x,
      y: l.y - 10,
      vy: -30,
      text,
      color,
      life: 1.1,
      maxLife: 1.1,
      size: 16,
    });
  }

  /**
   * 掉一份东西到地上。地面有硬上限（默认 50 份）：
   * 满了就并到离它最近的那一份上，价值和经验一分不丢。
   */
  private pushLoot(
    kind: Loot["kind"],
    x: number,
    y: number,
    value: number,
    xp = 0,
    bulk = false,
  ): void {
    if (kind !== "fruit") {
      const cap = BALANCE.loot?.groundCap ?? 50;
      const ground = this.loots.filter((l) => l.kind !== "fruit");
      if (ground.length >= cap) {
        let best: Loot | null = null;
        let bd = Infinity;
        for (const l of ground) {
          const d = Math.hypot(l.x - x, l.y - y);
          if (d < bd) {
            bd = d;
            best = l;
          }
        }
        if (best) {
          best.value += value;
          best.xp = (best.xp ?? 0) + xp;
          best.bulk = true;
          best.x = best.x * 0.6 + x * 0.4;
          best.y = best.y * 0.6 + y * 0.4;
          return;
        }
      }
    }
    this.loots.push({
      kind,
      lured: false,
      x,
      y,
      vx: 0,
      vy: 0,
      value,
      xp: kind === "mat" ? xp : undefined,
      bulk,
      spin: rand(0, Math.PI * 2),
      // 灵果不过期，材料 / 赏银会闪掉（不然地上一直躺着旧账）
      life: kind === "fruit" ? undefined : LOOT_LIFE,
    });
  }

  /** 精英宝箱奖励：回血 + 一件不低于 crateItemTier 的货（照 Brotato 的 Legendary Crate） */
  private grantCrateReward(l: Loot): void {
    const ecfg = this.eliteCfg();
    const p = this.player;
    const heal = Math.min(l.value, p.maxHp - p.hp);
    if (heal >= 1) {
      p.hp += heal;
      this.floaters.push({
        x: p.x,
        y: p.y - p.r - 12,
        vy: -34,
        text: `+${Math.round(heal)}`,
        color: "#7fe0b0",
        life: 0.9,
        maxLife: 0.9,
        size: 18,
      });
    }
    // 从达标品阶的货里随机挑一件：丹药走效果、永久件走 applyItem（与坊市购买同一套口径）
    const pool = ITEMS.filter((it) => (it.tier ?? 0) >= ecfg.crateItemTier);
    if (pool.length) {
      const def = pool[randInt(0, pool.length - 1)];
      if (def.category === "pill") {
        this.applyEffect(def.effect ?? {});
      } else {
        this.applyItem(def);
      }
      this.floaters.push({
        x: p.x,
        y: p.y - p.r - 34,
        vy: -26,
        text: `宝箱 · ${def.name}`,
        color: "#e8c877",
        life: 1.4,
        maxLife: 1.4,
        size: 20,
      });
    }
  }

  /** 本劫波末能分到几份材料：采灵 × 复利，向下取整，负采灵一律不发 */
  reapNow(): number {
    const base = this.stats.harvesting ?? 0;
    if (base <= 0) return 0;
    return Math.floor(base * this.reapMul);
  }

  /** 加修为：满一档就升级，升级只扣经验，灵石一分不动 */
  gainXp(n: number): void {
    if (n <= 0) return;
    this.xp += n;
    const maxLevel = BALANCE.level?.maxLevel ?? 30;
    while (this.level < maxLevel && this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level += 1;
      // 每升一级固定 +1 点气血上限（Brotato 同款，且不吃气血 % 的放大）
      const hpGain = BALANCE.level?.hpPerLevel ?? 1;
      if (hpGain > 0) {
        this.levelHp += hpGain;
        this.player.maxHp += hpGain;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + hpGain);
        this.stats.maxHp = this.player.maxHp;
      }
      // 升一级欠一次悟道，等这一劫打完一起领
      this.pendingPicks += 1;
      this.xpNext = xpNeeded(this.level);
      this.bus.emit("levelUp", { level: this.level });
      this.floaters.push({
        x: this.player.x,
        y: this.player.y - 64,
        vy: -22,
        text: `境界提升 · Lv.${this.level}`,
        color: "#a8e0b0",
        life: 1.8,
        maxLife: 1.8,
        size: 22,
      });
      this.bursts.push({
        x: this.player.x,
        y: this.player.y,
        r: 130,
        life: 0.6,
        maxLife: 0.6,
        color: "rgba(140,220,160,0.5)",
      });
    }
  }

  /** 上一劫打包进袋的材料，在本劫开场围着玩家落出来 */
  private releaseBag(): void {
    if (this.bag.count <= 0) return;
    const gold = this.bag.gold;
    const xp = this.bag.xp;
    const count = this.bag.count;
    this.bag = { xp: 0, gold: 0, count: 0 };
    const cfg = BALANCE.loot ?? {};
    const parts = Math.min(cfg.bagReleaseMax ?? 6, Math.max(1, count));
    const r = cfg.bagReleaseRadius ?? 70;
    for (let i = 0; i < parts; i++) {
      const v = Math.floor(gold / parts) + (i === 0 ? gold % parts : 0);
      const e = Math.floor(xp / parts) + (i === 0 ? xp % parts : 0);
      if (v <= 0 && e <= 0) continue;
      const ang = (Math.PI * 2 * i) / parts - Math.PI / 2;
      this.pushLoot(
        "mat",
        this.player.x + Math.cos(ang) * r,
        this.player.y + Math.sin(ang) * r,
        v,
        e,
        true,
      );
    }
    this.setTip(`袋中 ${count} 份材料落出来了 · 捡起即得经验与灵石`);
  }

  private updateLoot(dt: number): void {
    const p = this.player;
    const lureR = LURE_R * (1 + (this.stats.harvesting ?? 0) / 100);
    for (const l of this.loots) {
      l.spin += dt * 4;
      if (l.life !== undefined) l.life -= dt;
      const dx = p.x - l.x;
      const dy = p.y - l.y;
      const d = Math.hypot(dx, dy) || 1;

      // 锁定：第一次进入半径后永久追踪，玩家再怎么跑都不会脱手
      if (!l.lured && d < lureR) l.lured = true;

      if (l.lured) {
        // 速度随距离增长，永远快过玩家，且不设上限距离
        const sp = Math.min(LURE_MAX, LURE_MIN + d * 0.75);
        l.vx = (dx / d) * sp;
        l.vy = (dy / d) * sp;
      } else {
        // 未锁定：原地不动，怪物死在哪就停在哪
        l.vx = 0;
        l.vy = 0;
      }

      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.x = clamp(l.x, 8, WORLD_W - 8);
      l.y = clamp(l.y, 8, WORLD_H - 8);

      // 拾取判定用移动后的距离，避免高速掠过时漏吃
      const px = p.x;
      const py = p.y;
      const nd = Math.hypot(px - l.x, py - l.y);
      if (nd < 30) {
        if (l.kind === "fruit") {
          const p2 = this.player;
          const heal = Math.min(l.value, p2.maxHp - p2.hp);
          if (heal >= 1) {
            p2.hp += heal;
            this.floaters.push({
              x: p2.x,
              y: p2.y - p2.r - 12,
              vy: -34,
              text: `+${Math.round(heal)}`,
              color: "#7fe0b0",
              life: 0.9,
              maxLife: 0.9,
              size: 18,
            });
          }
        } else if (l.kind === "crate") {
          // 精英宝箱：回血 + 一件高阶货（照 Brotato 的 Legendary Crate）
          this.grantCrateReward(l);
        } else if (l.kind === "gold") {
          // 只有钱的来源：赏银直接进灵石，一分修为都不给
          this.material += l.value;
          if (l.bulk) this.popLootText(l, `+${l.value} 灵石`, "#e8c877");
        } else {
          // 材料：一份同时给经验与金币
          this.material += l.value;
          this.gainXp(l.xp ?? 0);
          if (l.bulk) this.popLootText(l, `+${l.value} 材料`, "#9fe0a8");
        }
        this.bus.emit("pickup", { loot: l });
        l.value = 0;
      }
    }
    this.loots = this.loots.filter(
      (l) => l.value > 0 && (l.life === undefined || l.life > 0),
    );
  }

  private updateFx(dt: number): void {
    // 三才剑后两段：到点再打，目标死了就作废
    for (const p of this.pending) {
      p.t -= dt;
      if (p.t <= 0 && p.enemy.hp > 0) {
        const ang = Math.atan2(p.enemy.y - this.player.y, p.enemy.x - this.player.x);
        this.dealSwordHit(p.enemy, p.dmg, p.crit, p.element, ang, p.tier ?? 1);
      }
    }
    this.pending = this.pending.filter((p) => p.t > 0);

    // 剑阵：按间隔落段，段数打完自然消散
    for (const a of this.arrays) {
      a.life -= dt;
      a.timer -= dt;
      if (a.timer <= 0 && a.done < a.ticks) {
        a.timer = a.interval;
        a.done += 1;
        let sum = 0;
        let hits = 0;
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          if (dist(e.x, e.y, a.x, a.y) < a.radius) {
            sum += this.applyHit(e, a.dmg, false, a.element, true);
            hits += 1;
          }
        }
        // 一段剑阵打几十只：结算照做，但只冒一条汇总字，省绘制也看得清总伤
        if (hits > 0) {
          this.floaters.push({
            x: a.x + rand(-10, 10),
            y: a.y - 10,
            vy: -18,
            text: `${Math.round(sum)}`,
            color: "#d9c8ff",
            life: 0.8,
            maxLife: 0.8,
            size: 24,
          });
          if (this.floaters.length > 64) this.floaters.splice(0, this.floaters.length - 64);
        }
        this.bursts.push({
          x: a.x,
          y: a.y,
          r: a.radius * (0.55 + 0.45 * (a.done / a.ticks)),
          life: 0.28,
          maxLife: 0.28,
          color: "rgba(190,165,255,0.42)",
        });
      }
    }
    this.arrays = this.arrays.filter((a) => a.life > 0);

    for (const s of this.slashes) s.life -= dt;
    this.slashes = this.slashes.filter((s) => s.life > 0);

    for (const b of this.bursts) b.life -= dt;
    this.bursts = this.bursts.filter((b) => b.life > 0);

    for (const f of this.floaters) {
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= Math.max(0, 1 - dt * 3);
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  get avgDps(): number {
    return this.elapsed > 0 ? this.totalDamage / this.elapsed : 0;
  }
}

