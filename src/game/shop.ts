import { BALANCE, ITEMS, WEAPONS, rerollFirstForWave, type WeaponDef } from "../config";
import type { CurseDeal, ItemDef, ShopGood, ShopState } from "../types";
import { next } from "../core/util";

/** M1 只开放这批法宝，覆盖近战/远程/范围/召唤四类。
 *  池子与期限收在 `balance.shop.starterPool`（weaponIds / starterLastWave），
 *  这里只是运行时读取 + 兜底，保证没配数据时行为不变。 */
const STARTER_POOL = (BALANCE.shop as any)?.starterPool ?? {};
const M1_WEAPON_IDS: string[] = STARTER_POOL.weaponIds ?? [
  "peach_sword",
  "fire_talisman",
  "bamboo_sword",
  "bronze_bell",
  "stone_lock",
  "soul_banner",
];
const STARTER_LAST_WAVE: number = STARTER_POOL.starterLastWave ?? 2;
const RANGED_GATE_RANGE_MIN: number = (BALANCE.shop as any)?.rangedGate?.rangeMin ?? 250;
const RANGED_GATE_SWAP_CHANCE: number = (BALANCE.shop as any)?.rangedGate?.swapChance ?? 0.45;

/**
 * 业障池：黑市货永久带的负词条。数值 = base × 品阶，所以道品的黑市货便宜得离谱，
 * 代价也重得离谱（-30% 术威）。
 */
const CURSE_POOL: { id: string; name: string; desc: string; stat: string; base: number }[] = [
  { id: "fenshen", name: "焚身", desc: "术威受损", stat: "damagePct", base: -6 },
  { id: "zhimai", name: "滞脉", desc: "出手变慢", stat: "attackSpeed", base: -4 },
  { id: "zheshou", name: "折寿", desc: "气血上限受损", stat: "maxHpPct", base: -8 },
  { id: "chanzu", name: "缠足", desc: "步法迟滞", stat: "speedPct", base: -6 },
  { id: "mizhang", name: "迷障", desc: "灵识被遮，采灵变难", stat: "harvesting", base: -10 },
  { id: "dunqi", name: "钝器", desc: "破妄之机变少", stat: "crit", base: -4 },
];

/** M1 商品只到二阶 */
const ITEM_MAX_TIER: number = STARTER_POOL.starterItemMaxTier ?? 2;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function fromWeapon(id: string): ShopGood | null {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) return null;
  return {
    kind: "weapon",
    id: w.id,
    name: w.name,
    tier: w.tier,
    price: w.price,
    desc: w.desc,
    weapon: w,
    slots: w.slots,
  };
}

/** 货品品阶上限随劫数抬高：前两劫只出低阶，15 劫后才见五阶 */
export function itemTierCap(wave: number): number {
  if (wave <= 2) return 2;
  if (wave <= 5) return 3;
  if (wave <= 9) return 4;
  return 5;
}

/**
 * 货品品阶的抽样权重：逐波分布直接取自 Brotato `05-商店与稀有度.md` 的 Luck=0 表
 * （`balance.shop.tierTable.rows`，w1–w19 逐格照抄）。第五档 T5 是本项目自有，
 * 从 `t5FromWave` 起按 `t5Share` 从 T4 里拆出。
 * 返回的是归一化权重，抽样时还会按「本波可用池」再归一 ——
 * 原版靠 T1 恒有 40% 来保低档，本项目靠 `availableWeapons` 的 floor/cap 硬边界，
 * 所以裁剪后 T1/T2 的大份额会按比例分给高档，这是两套设计必然的换算。
 */
export function tierWeightsForWave(wave: number): number[] {
  const tb = (BALANCE.shop?.tierTable ?? {}) as {
    rows?: number[][];
    t5FromWave?: number;
    t5Share?: number;
  };
  const rows = tb.rows ?? [];
  if (!rows.length) return [1, 0, 0, 0, 0];
  const idx = Math.max(0, Math.min(rows.length - 1, Math.floor(wave) - 1));
  const row = rows[idx]!;
  const out = [row[0] ?? 0, row[1] ?? 0, row[2] ?? 0, row[3] ?? 0, 0];
  const from = tb.t5FromWave ?? 14;
  const share = tb.t5Share ?? 0.25;
  if (wave >= from) {
    out[4] = (row[3] ?? 0) * share;
    out[3] = (row[3] ?? 0) - out[4]!;
  }
  const sum = out.reduce((a, b) => a + b, 0);
  return sum > 0 ? out.map((v) => v / sum) : [1, 0, 0, 0, 0];
}

/** 在一批候选里按品阶权重抽；候选只剩某几档时在这些档之间重新归一 */
function pickByTier<T>(list: T[], tierOf: (x: T) => number, wave: number): T | null {
  if (!list.length) return null;
  const w = tierWeightsForWave(wave);
  const groups = new Map<number, T[]>();
  for (const x of list) {
    const t = Math.max(1, Math.min(5, tierOf(x)));
    const g = groups.get(t);
    if (g) g.push(x);
    else groups.set(t, [x]);
  }
  const tiers = [...groups.keys()].sort((a, b) => a - b);
  const weights = tiers.map((t) => w[t - 1] ?? 0);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return list[Math.floor(next() * list.length)];
  let r = next() * sum;
  for (let i = 0; i < tiers.length; i++) {
    r -= weights[i]!;
    if (r <= 0) {
      const g = groups.get(tiers[i]!)!;
      return g[Math.floor(next() * g.length)]!;
    }
  }
  const last = groups.get(tiers[tiers.length - 1]!)!;
  return last[Math.floor(next() * last.length)]!;
}

/** 从法宝 id 池里按品阶权重挑一件 */
function pickWeaponId(pool: string[], wave: number): string | null {
  const defs = pool
    .map((id) => WEAPONS.find((w) => w.id === id))
    .filter(Boolean) as WeaponDef[];
  const d = pickByTier(defs, (x) => x.tier, wave);
  return d ? d.id : null;
}

function fromItem(id: string, wave = 1): ShopGood | null {
  const it = ITEMS.find((x) => x.id === id) as ItemDef | undefined;
  if (!it) return null;
  if (it.tier > itemTierCap(wave)) return null;
  if (it.category === "weapon") return null;
  return {
    kind: it.category,
    id: it.id,
    name: it.name,
    tier: it.tier,
    price: it.price,
    desc: it.desc,
    effect: it.effect,
    consume: it.consume,
    item: it.category === "pill" ? undefined : it,
  };
}

const PILLS = ITEMS.filter((i) => i.category === "pill");
const MATERIALS = ITEMS.filter((i) => i.category === "material");
const DAO_MARKS = ITEMS.filter((i) => i.category === "daoMark");
const ACCESSORIES = ITEMS.filter((i) => i.category === "accessory");

/** 从一批里按品阶权重挑一件，全部超阶就返回 null */
function pickAny(list: any[], wave: number): any | null {
  const cap = itemTierCap(wave);
  const pool = list.filter((i) => i.tier <= cap);
  if (!pool.length) return null;
  return pickByTier(pool, (i) => i.tier, wave);
}

/**
 * 取本劫可用法宝：
 * - 土灵子（无限制）：前两劫锁 M1 六件池保证开局可复现，第 3 劫起放开全池
 * - 有限制道体（青霜）：取该类全池
 * 两者都按品阶门槛走，20 波长局才供得上货。
 */
export function availableWeapons(classes: string[] | null, wave: number): string[] {
  const cap = wave <= 2 ? 2 : wave <= 4 ? 3 : wave <= 8 ? 4 : 5;
  // 下限比上限更要紧：不留下限的话第 15 劫还在出竹叶剑（7 伤害），四个货位能废掉三个
  const floor = wave <= 5 ? 1 : wave <= 9 ? 2 : wave <= 13 ? 3 : 4;
  if (!classes || classes.length === 0) {
    if (wave <= STARTER_LAST_WAVE) return M1_WEAPON_IDS;
    return WEAPONS.filter((w) => w.tier >= floor && w.tier <= cap).map((w) => w.id);
  }
  return WEAPONS.filter((w) => classes.includes(w.class) && w.tier >= floor && w.tier <= cap).map(
    (w) => w.id,
  );
}

function pickGood(
  used: Set<string>,
  pool: string[],
  noWeapon = false,
  wave = 1,
): ShopGood | null {
  for (let attempt = 0; attempt < 14; attempt++) {
    const r = next();
    let good: ShopGood | null = null;

    if (noWeapon) {
      // 无序（散修）：坊市只卖丹药灵材，法宝全靠「每劫随机」
      const it = r < 0.7
        ? PILLS[Math.floor(next() * PILLS.length)]
        : MATERIALS[Math.floor(next() * MATERIALS.length)];
      good = it ? fromItem(it.id, wave) : null;
    } else if (r < 0.55) {
      const id = pickWeaponId(pool, wave) ?? pool[Math.floor(next() * pool.length)]!;
      good = fromWeapon(id);
      // 长射程法宝（range ≥ 250）对上是白送的：三劫之后玩家普遍 300+ 射程，
      // 而劫主只在 112px 悬停，等于站着不动就能把它点死。这里给它们一条上架门槛：
      // 抽到长射程远程时 45% 概率换成同池的短手货，让「拿到远程」不是一个必然发生的事。
      const def = WEAPONS.find((w) => w.id === id);
      if (
        def &&
        def.tags.includes("ranged") &&
        def.range >= RANGED_GATE_RANGE_MIN &&
        next() < RANGED_GATE_SWAP_CHANCE
      ) {
        const shortPool = pool.filter((pid) => {
          const d = WEAPONS.find((w) => w.id === pid);
          return d && !(d.tags.includes("ranged") && d.range >= RANGED_GATE_RANGE_MIN);
        });
        if (shortPool.length) {
          const sid = pickWeaponId(shortPool, wave) ?? shortPool[Math.floor(next() * shortPool.length)]!;
          good = fromWeapon(sid);
        }
      }
    } else if (r < 0.70) {
      const it = pickByTier(PILLS, (i: any) => i.tier, wave);
      good = it ? fromItem(it.id, wave) : null;
    } else if (r < 0.82) {
      const it = pickByTier(MATERIALS, (i: any) => i.tier, wave);
      good = it ? fromItem(it.id, wave) : null;
    } else if (r < 0.92 && wave >= 5) {
      // 道纹：永久机制件，从中期才进货
      const it = pickAny(DAO_MARKS, wave);
      good = it ? fromItem(it.id, wave) : null;
    } else if (wave >= 3) {
      // 配饰：带正面也有负面，买定离手
      const it = pickAny(ACCESSORIES, wave);
      good = it ? fromItem(it.id, wave) : null;
    }
    if (!good) {
      const it = PILLS[Math.floor(next() * PILLS.length)];
      good = it ? fromItem(it.id, wave) : null;
    }

    if (good && !used.has(good.id)) {
      used.add(good.id);
      return good;
    }
  }
  return null;
}

export function createShop(): ShopState {
  const shop: ShopState = {
    slots: [],
    locked: [],
    rerollCost: rerollFirstForWave(1),
    sellSelect: -1,
  };
  fillShop(shop, BALANCE.shop.slotsBase);
  return shop;
}

/** 重新铺货：已锁定的货位保留，其余重掷。 */
export function fillShop(
  shop: ShopState,
  count: number,
  opts: {
    guaranteeWeapon?: boolean;
    classes?: string[] | null;
    wave?: number;
    luck?: number;
    /** 劫主波必开黑市，其余按概率 */
    bossWave?: boolean;
    /** 坊市不出法宝（no_shop_weapon） */
    noWeapon?: boolean;
    /** 货位保底至少一件该品类（诸葛「array_bias」：坊市常备阵法） */
    biasClass?: string;
    /** 品阶保底：手里有心魔镜这类「坊市必出某品阶」的道具 */
    guaranteeTier?: number;
    /** 当前灵石（富裕保底 sinkOffer 用） */
    material?: number;
    /** 已购的永久道具 id（sinkOffer 限购件数买满后不再保底占位） */
    heldItemIds?: string[];
  } = {},
): void {
  const keep: (ShopGood | null)[] = [];
  const locks: boolean[] = [];
  for (let i = 0; i < shop.slots.length; i++) {
    const g = shop.slots[i];
    if (shop.locked[i] && g) {
      keep.push(g);
      locks.push(true);
    } else {
      keep.push(null);
      locks.push(false);
    }
  }

  const pool = availableWeapons(opts.classes ?? null, opts.wave ?? 1);
  const used = new Set<string>();
  for (const g of keep) if (g) used.add(g.id);

  const slots: (ShopGood | null)[] = [];
  const locked: boolean[] = [];
  for (let i = 0; i < count; i++) {
    const g = keep[i] ?? null;
    if (g) {
      slots.push(g);
      locked.push(true);
    } else {
      slots.push(pickGood(used, pool, opts.noWeapon, opts.wave ?? 1));
      locked.push(false);
    }
  }

  // 保底：首两劫若一件法宝都没有，强塞一把，避免开局无从构建
  if (opts.guaranteeWeapon && !opts.noWeapon) {
    const hasWeapon = slots.some((g, i) => g !== null && locked[i] === false && g.kind === "weapon");
    if (!hasWeapon) {
      const used2 = new Set<string>(slots.filter(Boolean).map((g) => g!.id));
      const freeIdx = slots.findIndex((g, i) => !locked[i]);
      if (freeIdx >= 0) {
        const g = pickGood(used2, pool, false, opts.wave ?? 1);
        const wg = g && g.kind === "weapon" ? g : pickWeaponOnly(pool, opts.wave ?? 1);
        if (wg) slots[freeIdx] = wg;
      }
    }
  }

  // 阵道倾向：货位里一件该品类都没有时，替掉一格普通货，保证阵师永远有阵可买
  if (opts.biasClass) {
    const hasClass = slots.some(
      (g) => g && g.kind === "weapon" && g.weapon?.class === opts.biasClass,
    );
    if (!hasClass) {
      const cands = availableWeapons([opts.biasClass], opts.wave ?? 1);
      if (cands.length) {
        const used3 = new Set<string>(slots.filter(Boolean).map((g) => g!.id));
        const free = cands.filter((id) => !used3.has(id));
        const list = free.length ? free : cands;
        const id = pickWeaponId(list, opts.wave ?? 1) ?? list[Math.floor(next() * list.length)]!;
        const g = fromWeapon(id);
        if (g) {
          const at = slots.findIndex((x, i) => !locked[i]);
          const weak = slots.findIndex((x, i) => !locked[i] && x && x.kind === "weapon");
          const idx = weak >= 0 ? weak : at;
          if (idx >= 0) slots[idx] = g;
        }
      }
    }
  }

  // 品阶保底（心魔镜）：一件该品阶以上的货都没有时，替掉一格普通货
  const needTier = opts.guaranteeTier ?? 0;
  if (needTier > 0 && !slots.some((g) => g && g.tier >= needTier)) {
    const free = slots.findIndex((g, i) => !locked[i]);
    if (free >= 0) {
      // 浪数不够时把浪数抬到「该品阶能出场」的下限，否则池子被品阶门槛清空
      const waveForTier = Math.max(opts.wave ?? 1, needTier === 4 ? 8 : needTier === 5 ? 14 : 1);
      const pool = availableWeapons(opts.classes ?? null, waveForTier).filter(
        (id) => (WEAPONS.find((x) => x.id === id)?.tier ?? 0) >= needTier,
      );
      if (pool.length) {
        const g = fromWeapon(pool[Math.floor(next() * pool.length)]);
        if (g) slots[free] = g;
      } else {
        // 没有高品阶法宝，就用高品阶道具顶上
        const items = ITEMS.filter(
          (i) => i.category !== "weapon" && i.tier >= needTier && i.tier <= itemTierCap(waveForTier),
        );
        if (items.length) {
          const g = fromItem(items[Math.floor(next() * items.length)].id, waveForTier);
          if (g) slots[free] = g;
        }
      }
    }
  }

  // 气运议价（Brotato 的 Luck 折扣口径）：每 perPoints 点气运，chance 概率让一件未锁的货打 ratio 折
  const dis = BALANCE.economy?.luckDiscount;
  if (dis && (opts.luck ?? 0) > 0) {
    const luckChance = ((opts.luck ?? 0) / (dis.perPoints ?? 20)) * (dis.chance ?? 0.05);
    const ratio = dis.ratio ?? 0.7;
    for (let i = 0; i < slots.length; i++) {
      const g = slots[i];
      if (!g || locked[i] || g.curse) continue;
      if (next() >= luckChance) continue;
      slots[i] = { ...g, listPrice: g.price, price: Math.max(1, Math.round(g.price * ratio)) };
    }
  }

  // 富裕保底（M26 灵石终局出口）：后期灵石严重过剩，把大额消耗品「渡劫护符」
  // 抬成保底货——波次与身家都到位（balance.shop.sinkOffer）时，没锁的货位里
  // 必有一格是它，玩家「花不出去」的钱从此有地方去。
  const sink = (BALANCE.shop as any)?.sinkOffer;
  const sinkHeld = (opts.heldItemIds ?? []).filter((id) => id === sink?.itemId).length;
  if (
    sink &&
    (opts.wave ?? 1) >= (sink.fromWave ?? 15) &&
    (opts.material ?? 0) >= (sink.materialMin ?? 800) &&
    sinkHeld < 1
  ) {
    const hasSink = slots.some((g) => g && g.id === sink.itemId);
    if (!hasSink) {
      const free = slots.findIndex((g, i) => !locked[i]);
      if (free >= 0) {
        const it = ITEMS.find((x) => x.id === sink.itemId);
        const g = it ? fromItem(it.id, opts.wave ?? 1) : null;
        if (g) slots[free] = g;
      }
    }
  }

  // 黑市：一格货折价卖，但永久带一条业障
  const chance = clamp(
    0.4 + (opts.luck ?? 0) * 0.003,
    0.2,
    0.85,
  );
  if (opts.bossWave || next() < chance) {
    injectBlackMarket(slots, locked);
  }

  shop.slots = slots;
  shop.locked = locked;
}

/** 把一格普通货换成黑市货：六折价 + 一条按品阶缩放的业障 */
function injectBlackMarket(slots: (ShopGood | null)[], locked: boolean[]): void {
  if (slots.some((g) => g && g.curse)) return;
  const pick = (): number[] =>
    slots
      .map((g, i) => (g && !locked[i] && !g.curse ? i : -1))
      .filter((i) => i >= 0);

  const candidates = pick();
  if (!candidates.length) return;
  const idx = candidates[Math.floor(next() * candidates.length)];
  const g = slots[idx];
  if (!g) return;

  const curseBase = CURSE_POOL[Math.floor(next() * CURSE_POOL.length)];
  const value = Math.round(curseBase.base * Math.max(1, g.tier));
  const curse: CurseDeal = {
    id: curseBase.id,
    name: curseBase.name,
    desc: curseBase.desc,
    effect: { [curseBase.stat]: value },
  };
  const listPrice = g.price;
  const ratio = 1 - BALANCE.economy.blackMarketDiscount;
  slots[idx] = {
    ...g,
    name: `黑市 · ${g.name}`,
    listPrice,
    price: Math.max(1, Math.round(listPrice * ratio)),
    curse,
  };
}

function pickWeaponOnly(pool: string[], wave = 1): ShopGood | null {
  for (let i = 0; i < 10; i++) {
    const id = pickWeaponId(pool, wave);
    if (!id) return null;
    const g = fromWeapon(id);
    if (g) return g;
  }
  return null;
}

export function shopSlotCount(stats: Record<string, number>): number {
  return clamp(stats.shopSlots ?? BALANCE.shop.slotsBase, 3, BALANCE.shop.slotsMax);
}
