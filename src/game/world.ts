import {
  BALANCE,
  CHARACTER,
  CHARACTERS,
  ENEMY_SPEED_SCALE,
  INSIGHTS,
  REALMS,
  realmIndexForWave,
  enemyById,
  parseRuleClasses,
  waveByNum,
  weaponById,
} from "../config";
import type { CharacterDef, InsightDef, WaveDef, WeaponDef } from "../config";
import { clamp, dist, pickWeighted, rand, randInt } from "../core/util";
import { createShop, fillShop, shopSlotCount } from "./shop";
import {
  MetaState,
  TALENTS,
  buyTalent as buyMetaTalent,
  loadMeta,
  runReward,
  saveMeta,
  talentLevel,
} from "./meta";
import type {
  BossShot,
  CurseDeal,
  EnemyEntity,
  Floater,
  Loot,
  Minion,
  Phase,
  Player,
  Projectile,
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
export const VIEW_W = 1280;
export const VIEW_H = 720;
/** 世界尺寸：比视野大一号，相机跟随玩家，远处也还有地方可跑 */
export const WORLD_W = 2400;
export const WORLD_H = 1350;
/** 一局打多少劫。M1 做 8 波验手感，M3 放长到 20 波走完整五层境界 */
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
const MERGE_MAX_TIER = 5;

/** 劫主出场延迟（秒）：先清一波小妖再压上来 */
const BOSS_INTRO_DELAY = 8;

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
  lastReward = 0;
  kills = 0;
  totalDamage = 0;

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
  bonuses: Record<string, number> = {};

  weapons: WeaponInstance[] = [];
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

  shop: ShopState = createShop();
  shopTip = "";
  shopTipTimer = 0;
  /** 标题界面的提示（买转世天赋时用） */
  titleTip = "";
  titleTipTimer = 0;

  private waveCfg: WaveDef | null = null;
  private spawned = 0;
  private spawnTimer = 0;
  private hitStop = 0;
  private bossTimer = 0;
  private bossSpawned = false;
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
  startRun(id: string): void {
    const def = CHARACTERS.find((c) => c.id === id) ?? CHARACTER;
    this.charDef = def;
    this.characterId = def.id;
    this.allowedClasses = parseRuleClasses(def.rules);
    this.reset(true);
  }

  reset(start = false): void {
    this.phase = "wave";
    this.wave = 0;
    this.timeLeft = 0;
    this.elapsed = 0;
    this.material = 0;
    this.kills = 0;
    this.totalDamage = 0;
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
    this.pending = [];
    this.arrays = [];
    this.turrets = [];
    this.barrages = [];
    this.weapons = [];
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
    for (const [k, v] of Object.entries(this.charDef.locks)) {
      base[k] = v;
    }

    // 转世天赋「淬体」：直接加气血（吃得到气血%的放大）
    base.maxHp += 10 * talentLevel(this.meta, "cuiti");
    base.maxHp = base.maxHp * (1 + base.maxHpPct / 100);
    base.speed = base.speed * (1 + base.speedPct / 100);
    // 灵窍：道体基础窍数 + 加成（开窍诀、空纹）
    const baseSlots = BALANCE.player.slots ?? 6;
    base.slots = clamp(
      (this.charDef.slots ?? baseSlots) + (base.slots - baseSlots) + talentLevel(this.meta, "juling"),
      1,
      12,
    );
    this.stats = base;

    if (this.player) {
      this.player.maxHp = base.maxHp;
      const diff = base.maxHp - prevMax;
      if (diff > 0) this.player.hp += diff;
      this.player.hp = Math.min(this.player.hp, base.maxHp);
      this.player.speed = base.speed;
    }
  }

  private applyEffect(effect: Record<string, number>): void {
    for (const [k, v] of Object.entries(effect)) {
      this.bonuses[k] = (this.bonuses[k] ?? 0) + v;
    }
    this.recomputeStats();
  }

  // ---------------------------------------------------------------- 合璧

  private makeWeapon(def: WeaponDef, cd = 0.3): WeaponInstance {
    return { def, cd, baseId: def.id, baseName: def.name, tier: def.tier };
  }

  /** 自动合璧：同名同阶两件 → 上一阶。可能连锁（两件灵品再合宝品）。 */
  private tryMergeAll(): string[] {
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
    this.timeLeft = cfg.duration;
    this.spawned = 0;
    this.spawnTimer = 0.55;
    this.enemies = [];
    this.projectiles = [];
    this.minions = [];
    this.turrets = [];
    this.barrages = [];
    this.bossShots = [];
    this.bossTimer = cfg.boss ? BOSS_INTRO_DELAY : 0;
    this.bossSpawned = false;
  }

  private endWave(): void {
    this.timeLeft = 0;
    this.enemies = [];
    this.projectiles = [];
    for (const l of this.loots) {
      if (l.kind === "stone") this.material += l.value;
      else this.player.hp = Math.min(this.player.maxHp, this.player.hp + l.value);
    }
    this.loots = [];

    // 劫赏：每渡一劫得一笔灵石，保证坊市有得买
    this.lastReward = 3 + this.wave;
    this.material += this.lastReward;

    if (this.wave >= LAST_WAVE) {
      this.phase = "win";
      this.settleRun();
      return;
    }
    // 渡劫之后先悟道，再进货
    this.rollInsights();
    this.phase = "insight";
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

  private rollInsights(): void {
    const pool = new Map<string, InsightDef>(
      INSIGHTS.filter((i) => this.insightAllowed(i)).map((i) => [i.id, i]),
    );
    this.insightOptions = [];
    for (let n = 0; n < 3 && pool.size > 0; n++) {
      const weights: Record<string, number> = {};
      for (const [id, def] of pool) weights[id] = def.weight;
      const picked = pickWeighted(weights);
      this.insightOptions.push(pool.get(picked)!);
      pool.delete(picked);
    }
  }

  /** 选一条悟道，随后进坊市 */
  chooseInsight(index: number): boolean {
    if (this.phase !== "insight") return false;
    const def = this.insightOptions[index];
    if (!def) return false;

    this.applyEffect(def.effect);
    this.insightOptions = [];
    this.setTip(`悟道 · ${def.name}`);
    this.phase = "shop";
    fillShop(this.shop, shopSlotCount(this.stats), {
      // 前两劫一定要有一件法宝：否则开局坊市可能四格全是丹药，第一劫无从构建
      guaranteeWeapon: this.wave <= 2,
      classes: this.allowedClasses,
      wave: this.wave,
      luck: this.stats.luck ?? 0,
      bossWave: !!waveByNum(this.wave)?.boss,
    });
    this.shop.sellSelect = -1;
    this.shop.rerollCost = BALANCE.economy.rerollBase;
    return true;
  }

  continueFromShop(): void {
    if (this.phase !== "shop") return;
    this.startWave(this.wave + 1);
  }

  // ---------------------------------------------------------------- 坊市

  buy(index: number): BuyResult {
    if (this.phase !== "shop") return "empty";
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
      if (this.usedSlots + need > this.slotLimit) {
        this.setTip("灵窍已满");
        return "slots";
      }
      if (good.weapon) this.weapons.push(this.makeWeapon(good.weapon, 0.3));
    } else if (good.effect) {
      this.applyEffect(good.effect);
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
    const merged = good.kind === "weapon" ? this.tryMergeAll() : [];
    const curseNote = good.curse ? `（受业障 · ${good.curse.name}）` : "";
    if (merged.length) {
      this.setTip(`合璧！${good.name} → ${merged[merged.length - 1]}${curseNote}`);
    } else {
      this.setTip(`已购得 ${good.name}${curseNote}`);
    }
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
    this.shop.rerollCost = cost + BALANCE.economy.rerollStep;
    fillShop(this.shop, shopSlotCount(this.stats), {
      classes: this.allowedClasses,
      wave: this.wave,
      luck: this.stats.luck ?? 0,
      bossWave: !!waveByNum(this.wave)?.boss,
      guaranteeWeapon: this.wave <= 2,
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
    const value = Math.round(pick.base * inst.tier * (0.8 + Math.random() * 0.4) * 2) / 2;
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
    const gain = runReward(this.kills, this.wave, this.phase === "win");
    this.lastGain = gain;
    this.meta.daohen += gain;
    this.meta.runs += 1;
    if (this.phase === "win") this.meta.wins += 1;
    this.meta.best = Math.max(this.meta.best, this.wave);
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

  /** 还愿价：90 + 60 × 已还条数，越还越贵 */
  redeemCost(): number {
    if (!this.debts.length) return 0;
    return 90 + 60 * this.redeemed;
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
    p.hurt = Math.max(0, p.hurt - dt);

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

    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.endWave();
      return;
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

    for (const inst of this.weapons) this.updateWeapon(inst, dt);
    this.updateTurrets(dt);
    this.updateBarrages(dt);
    for (const e of this.enemies) this.updateEnemy(e, dt);
    this.updateProjectiles(dt);
    this.updateBossShots(dt);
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
    if (this.spawned >= cfg.spawnBudget) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;

    const perBatch = Math.max(
      1,
      Math.ceil((cfg.spawnBudget * cfg.interval) / cfg.duration),
    );
    const n = Math.min(perBatch, cfg.spawnBudget - this.spawned);
    for (let i = 0; i < n; i++) this.spawnOne(cfg);
    this.spawnTimer = cfg.interval;
  }

  private spawnOne(cfg: WaveDef): void {
    const id = pickWeighted(cfg.pool);

    // 环生成：优先在视野矩形之外（屏幕外走两步再进来），
    // 玩家贴边时退化成一圈 430+ 的远点，最后兜底朝世界中心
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

    this.spawnAt(id, x, y);
    this.spawned += 1;
  }

  /** 在指定坐标生成一只敌人。gen=1 表示分裂出的小体，hpScale 压低血量与体型。 */
  private spawnAt(id: string, x: number, y: number, gen = 0, hpScale = 1): void {
    const def = enemyById(id);
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const hp = BALANCE.enemy.hpBase * def.hpMul * grow * hpScale;

    this.enemies.push({
      def,
      x,
      y,
      r: def.radius * (hpScale < 1 ? 0.72 : 1),
      hp,
      maxHp: hp,
      speed: this.player.speed * def.speedMul * ENEMY_SPEED_SCALE,
      damage: Math.max(1, Math.round(def.damage * (hpScale < 1 ? 0.7 : 1))),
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
    });
  }

  // ---------------------------------------------------------------- 法宝

  private updateWeapon(inst: WeaponInstance, dt: number): void {
    inst.cd -= dt;
    if (inst.cd > 0) return;

    const def = inst.def;
    const range = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    const target = this.nearestEnemy(range);
    if (!target) return;

    inst.cd = def.cooldown / (1 + (this.stats.attackSpeed ?? 0) / 100 + this.rampSpeed);

    // 诛仙剑是蓄力剑阵，出手间隔取蓄力时间与冷却的较大者
    if (def.special?.type === "burstArray") {
      inst.cd = Math.max(def.special.chargeTime ?? 2, def.cooldown) / (1 + (this.stats.attackSpeed ?? 0) / 100);
      this.castSwordArray(def, target);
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
        this.castShell(def, target);
        break;
      case "ranged":
        this.shootBullet(def, target);
        break;
      case "sound":
        this.ringWave(def, target);
        break;
      case "array":
        if (def.special?.type === "turret") this.placeTurret(def, target);
        else if (def.special?.type === "screenBarrage") this.castBarrage(def);
        else this.summonMinion(def);
        break;
      default:
        this.shootBullet(def, target);
    }
  }

  private rollCrit(def: WeaponDef): boolean {
    const chance = (this.stats.crit ?? 0) + def.critBonus;
    return Math.random() * 100 < chance;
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

    if (aoe) {
      const radius = sp?.radius ?? 70;
      for (const e of this.enemies) {
        if (e === target || e.hp <= 0) continue;
        if (dist(e.x, e.y, target.x, target.y) < radius + e.r) {
          this.applyHit(e, dmg * 0.55, false, def.element);
        }
      }
      this.bursts.push({
        x: target.x,
        y: target.y,
        r: radius,
        life: 0.24,
        maxLife: 0.24,
        color: "rgba(255,240,210,0.5)",
      });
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

    // 青霜剑：暴击时顺着剑势穿透，连带目标身后的敌人
    if (crit && sp?.type === "pierceOnCrit") {
      this.cleaveAlong(def, target, dmg, 46, sp.count ?? 2, sp.ratio ?? 0.6);
    }

    // 太虚剑：不靠暴击，剑势本身就是一道走廊
    if (sp?.type === "cleave") {
      this.cleaveAlong(def, target, dmg, sp.width ?? 52, sp.count ?? 2, sp.ratio ?? 0.7);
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
      explodeRadius: def.special?.radius ?? 60,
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
      element: def.element,
      color: "rgba(168,230,207,0.85)",
      radius: 18,
      growth: radius * 2.6,
      tx: 0,
      ty: 0,
      speed: 0,
    });
  }

  // ---------------------------------------------------------------- 阵法

  /** 放置阵眼（阵盘 / 九宫阵）：同款最多 mirrors 枚，满员就空转 */
  private placeTurret(def: WeaponDef, target: EnemyEntity): void {
    const sp = def.special ?? {};
    const mirrors = Math.max(1, Number(sp.mirrors ?? 1));
    const alive = this.turrets.filter((t) => t.id === def.id).length;
    if (alive >= mirrors) return;

    const duration = Number(sp.duration ?? 6);
    const interval = Number(sp.interval ?? 0.6);
    const link = Number(sp.linkRangeBonus ?? 0);
    const baseRange = def.range * (1 + (this.stats.rangePct ?? 0) / 100);
    // 九宫阵：一次成阵的几枚互为犄角，射程 +25%（最多叠两枚的加成）
    const range = baseRange * (1 + link * Math.min(2, mirrors - 1));
    const dmg =
      def.damage *
      (1 + (this.stats.damagePct ?? 0) / 100) *
      (1 + (this.stats.engineering ?? 0) / 100);

    const toPlace = mirrors - alive;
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
    const crit = Math.random() * 100 < (this.stats.crit ?? 0) + t.critBonus;
    const dmg = t.damage * (crit ? BALANCE.formulas.damage.critMultiplier : 1);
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
      (1 + (this.stats.damagePct ?? 0) / 100) *
      (1 + (this.stats.engineering ?? 0) / 100);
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
      const side = Math.random();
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
      const crit = Math.random() * 100 < (this.stats.crit ?? 0) + b.critBonus;
      this.projectiles.push({
        kind: "bullet",
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        r: 5,
        damage: b.damage * (crit ? BALANCE.formulas.damage.critMultiplier : 1),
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

  private summonMinion(def: WeaponDef): void {
    const maxAlive = def.special?.maxAlive ?? 1;
    if (this.minions.length >= maxAlive) return;
    const inherit = def.special?.inherit ?? 0.3;
    const atk = (6 + 20 * inherit) * (1 + (this.stats.engineering ?? 0) / 100);

    this.minions.push({
      x: this.player.x + rand(-26, 26),
      y: this.player.y + 46,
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
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private rollDamage(def: WeaponDef, enemy: EnemyEntity, crit: boolean): number {
    let dmg = def.damage;
    dmg *= 1 + (this.stats.damagePct ?? 0) / 100;
    if (def.tags.includes("melee")) dmg *= 1 + (this.stats.melee ?? 0) / 100;
    if (def.tags.includes("ranged")) dmg *= 1 + (this.stats.ranged ?? 0) / 100;
    if (def.tags.includes("element")) dmg *= 1 + (this.stats.elemental ?? 0) / 100;

    const sp = def.special;
    if (sp && sp.type === "bonusVsTag" && enemy.tags.includes(sp.tag)) {
      dmg *= 1 + sp.value;
    }
    if (crit) dmg *= BALANCE.formulas.damage.critMultiplier;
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
            p.hit.add(e);
          }
        }
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -60 || p.y > WORLD_H + 60) {
        p.life = 0;
        continue;
      }

      if (p.kind === "shell" && dist(p.x, p.y, p.tx, p.ty) < 16) {
        this.explodeAt(p.x, p.y, p.explodeRadius, p.damage, p.crit, p.hit, p.element);
        p.life = 0;
        continue;
      }

      for (const e of this.enemies) {
        if (e.hp <= 0 || p.hit.has(e)) continue;
        if (dist(p.x, p.y, e.x, e.y) < p.r + e.r) {
          this.applyHit(e, p.damage, p.crit, p.element);
          p.hit.add(e);

          if (p.explodeRadius > 0) {
            this.explodeAt(p.x, p.y, p.explodeRadius, p.damage, p.crit, p.hit, p.element);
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

      const dx = this.player.x - m.x;
      const dy = this.player.y - m.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 78) {
        m.x += (dx / d) * 240 * dt;
        m.y += (dy / d) * 240 * dt;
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

  private applyHit(e: EnemyEntity, dmg: number, crit: boolean, element = ""): void {
    // 骨甲：非火属性伤害减半（数据表 brokenBy: fire）
    if (e.boss?.armored && element !== "fire") dmg *= 0.5;

    e.hp -= dmg;
    e.flash = 0.15;
    this.totalDamage += dmg;

    const ls = Math.min(0.15, (this.stats.lifesteal ?? 0) / 100);
    if (ls > 0) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + dmg * ls);
    }

    const dx = e.x - this.player.x;
    const dy = e.y - this.player.y;
    const l = Math.hypot(dx, dy) || 1;
    const kb = e.boss ? 22 : 150 * (18 / (e.r + 10));
    e.kx += (dx / l) * kb;
    e.ky += (dy / l) * kb;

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

    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: EnemyEntity): void {
    this.kills += 1;

    // 蜈蚣被劈开会断成两截，各带 45% 血量，断出来的不再分裂
    if (e.def.behavior === "splitter" && !e.gen) {
      for (let i = 0; i < 2; i++) {
        this.spawnAt(e.def.id, e.x + rand(-26, 26), e.y + rand(-26, 26), 1, 0.45);
      }
    }

    if (e.boss) {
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

    // 灵果：低概率掉落，拾取回血（Brotato 式回血口子）
    if (Math.random() < 0.3 + (this.stats.luck ?? 0) / 100) {
      this.loots.push({
        kind: "fruit",
        lured: false,
        x: e.x,
        y: e.y,
        vx: 0,
        vy: 0,
        value: 12,
        spin: 0,
        life: LOOT_LIFE,
      });
    }

    // 灵石面值随劫数走：20 波长局里后期一件玄品要 90+，面值还停在 1 就永远买不起
    const gem = 1 + Math.floor((this.wave - 1) / 4);
    const drops = e.boss ? 10 : e.def.radius >= 22 ? 2 : 1;
    for (let i = 0; i < drops; i++) {
      this.loots.push({
        kind: "stone",
        lured: false,
        x: e.x + rand(-6, 6),
        y: e.y + rand(-6, 6),
        vx: 0,
        vy: 0,
        value: gem,
        spin: rand(0, Math.PI * 2),
        life: LOOT_LIFE,
      });
    }
  }

  // ---------------------------------------------------------------- 劫主

  private spawnBoss(id: string): void {
    const def = enemyById(id);
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const hp = BALANCE.enemy.hpBase * def.hpMul * grow;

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
      damage: def.damage,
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
        tele: null,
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

  private updateBoss(e: EnemyEntity, dt: number): void {
    const b = e.boss!;
    e.flash = Math.max(0, e.flash - dt);
    e.wobble += dt * 2;
    b.intro = Math.max(0, b.intro - dt);

    const p = this.player;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;

    // 贴身压迫：卡在 95~130 之间，近战够得着、又不至于一直贴脸
    if (b.intro <= 0 && !b.tele) {
      if (d > 130) {
        e.x += (dx / d) * e.speed * dt;
        e.y += (dy / d) * e.speed * dt;
      } else if (d < 95) {
        e.x -= (dx / d) * e.speed * 0.6 * dt;
        e.y -= (dy / d) * e.speed * 0.6 * dt;
      }
    }
    e.x = clamp(e.x, e.r, WORLD_W - e.r);
    e.y = clamp(e.y, e.r, WORLD_H - e.r);

    // 阶段不能只由血量驱动：DPS 高的构筑能在两秒内把血条打穿，
    // 骨甲与狂暴就被跳过了。时间到点也强制进下一阶段。
    if (b.intro <= 0) b.age += dt;
    const pct = e.hp / e.maxHp;
    b.armored = pct <= 0.5 || b.age >= 3;
    b.raged = pct <= 0.35 || b.age >= 5.5;

    if (d < e.r + p.r && p.iframes <= 0) this.damagePlayer(e.damage);

    // 骨刺预警落地
    if (b.tele) {
      b.tele.t -= dt;
      if (b.tele.t <= 0) {
        const t = b.tele;
        this.bursts.push({
          x: t.x,
          y: t.y,
          r: t.r,
          life: 0.35,
          maxLife: 0.35,
          color: "rgba(226,160,140,0.7)",
        });
        this.shake = Math.max(this.shake, 10);
        if (dist(p.x, p.y, t.x, t.y) < t.r + p.r && p.iframes <= 0) {
          this.damagePlayer(e.damage);
        }
        b.tele = null;
        b.cd = 1.4;
      }
      return;
    }

    if (b.intro > 0) return;

    b.cd -= dt;
    if (b.cd > 0) return;

    b.castCount += 1;
    let kind: "summon" | "spikes" | "barrage";
    if (b.raged && b.castCount % 3 === 0) kind = "barrage";
    else if (pct > 0.6) kind = "summon";
    else if (b.castCount % 2 === 1) kind = "spikes";
    else kind = "barrage";
    b.pattern = kind;

    if (kind === "summon") {
      this.summonAdds(e, b.raged ? 3 : 2);
      b.cd = b.raged ? 6 : 9;
    } else if (kind === "spikes") {
      b.tele = { x: p.x, y: p.y, r: 120, t: 1.0, max: 1.0 };
      b.cd = b.raged ? 2.8 : 4;
    } else {
      this.fireBarrage(e, b.raged ? 16 : 10);
      b.cd = b.raged ? 2.4 : 3.4;
    }
  }

  private summonAdds(e: EnemyEntity, count: number): void {
    const def = enemyById("paper_man");
    const grow = Math.pow(1 + BALANCE.enemy.hpGrowthPerWave, this.wave - 1);
    const hp = BALANCE.enemy.hpBase * def.hpMul * grow;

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

  private fireBarrage(e: EnemyEntity, count: number): void {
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
      });
    }
    this.bursts.push({
      x: e.x,
      y: e.y,
      r: 70,
      life: 0.25,
      maxLife: 0.25,
      color: "rgba(150,220,190,0.5)",
    });
  }

  private updateBossShots(dt: number): void {
    const p = this.player;
    for (const s of this.bossShots) {
      s.life -= dt;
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
    const dx = p.x - e.x;
    const dy = p.y - e.y;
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
    }
  }

  /** 远程：卡在射程边缘来回走位，冷却好就吐一发弹，不贴身 */
  private updateRanged(e: EnemyEntity, dt: number, l: number, nx: number, ny: number): void {
    const range = e.def.attackRange ?? 240;
    let mv = 0;
    if (l > range + 20) mv = 1;
    else if (l < range - 70) mv = -0.8;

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
    if (dodgeChance > 0 && Math.random() < dodgeChance) {
      p.iframes = Math.max(p.iframes, 0.18);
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
    const dmg = Math.max(1, amount * (1 - reduction));

    p.hp -= dmg;
    p.iframes = 0.6;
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
        } else {
          this.material += l.value;
        }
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
        for (const e of this.enemies) {
          if (e.hp <= 0) continue;
          if (dist(e.x, e.y, a.x, a.y) < a.radius) this.applyHit(e, a.dmg, false, a.element);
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
