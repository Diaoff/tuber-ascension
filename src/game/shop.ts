import { BALANCE, ITEMS, WEAPONS } from "../config";
import type { CurseDeal, ItemDef, ShopGood, ShopState } from "../types";

/** M1 只开放这批法宝，覆盖近战/远程/范围/召唤四类。
 *  灵弓（T1 / range 350）换成了竹叶剑：前两劫只给一把长射程（火符），
 *  否则开局六件池里两把 300+ 射程，玩家几乎必然在第一劫就拿到「远远点射」的解法。 */
export const M1_WEAPON_IDS = [
  "peach_sword",
  "fire_talisman",
  "bamboo_sword",
  "bronze_bell",
  "stone_lock",
  "soul_banner",
];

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
const ITEM_MAX_TIER = 2;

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

/** 从一批里按品阶门槛随机挑一件，全部超阶就返回 null */
function pickAny(list: any[], wave: number): any | null {
  const cap = itemTierCap(wave);
  const pool = list.filter((i) => i.tier <= cap);
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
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
    if (wave <= 2) return M1_WEAPON_IDS;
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
    const r = Math.random();
    let good: ShopGood | null = null;

    if (noWeapon) {
      // 无序（散修）：坊市只卖丹药灵材，法宝全靠「每劫随机」
      const it = r < 0.7
        ? PILLS[Math.floor(Math.random() * PILLS.length)]
        : MATERIALS[Math.floor(Math.random() * MATERIALS.length)];
      good = it ? fromItem(it.id, wave) : null;
    } else if (r < 0.55) {
      const id = pool[Math.floor(Math.random() * pool.length)];
      good = fromWeapon(id);
      // 长射程法宝（range ≥ 250）对上是白送的：三劫之后玩家普遍 300+ 射程，
      // 而劫主只在 112px 悬停，等于站着不动就能把它点死。这里给它们一条上架门槛：
      // 抽到长射程远程时 45% 概率换成同池的短手货，让「拿到远程」不是一个必然发生的事。
      const def = WEAPONS.find((w) => w.id === id);
      if (def && def.tags.includes("ranged") && def.range >= 250 && Math.random() < 0.45) {
        const shortPool = pool.filter((pid) => {
          const d = WEAPONS.find((w) => w.id === pid);
          return d && !(d.tags.includes("ranged") && d.range >= 250);
        });
        if (shortPool.length) {
          good = fromWeapon(shortPool[Math.floor(Math.random() * shortPool.length)]);
        }
      }
    } else if (r < 0.70) {
      const it = PILLS[Math.floor(Math.random() * PILLS.length)];
      good = it ? fromItem(it.id, wave) : null;
    } else if (r < 0.82) {
      const it = MATERIALS[Math.floor(Math.random() * MATERIALS.length)];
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
      const it = PILLS[Math.floor(Math.random() * PILLS.length)];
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
    rerollCost: BALANCE.economy.rerollBase,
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
        const wg = g && g.kind === "weapon" ? g : pickWeaponOnly(pool);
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
        const id = (free.length ? free : cands)[
          Math.floor(Math.random() * (free.length ? free.length : cands.length))
        ];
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
        const g = fromWeapon(pool[Math.floor(Math.random() * pool.length)]);
        if (g) slots[free] = g;
      } else {
        // 没有高品阶法宝，就用高品阶道具顶上
        const items = ITEMS.filter(
          (i) => i.category !== "weapon" && i.tier >= needTier && i.tier <= itemTierCap(waveForTier),
        );
        if (items.length) {
          const g = fromItem(items[Math.floor(Math.random() * items.length)].id, waveForTier);
          if (g) slots[free] = g;
        }
      }
    }
  }

  // 黑市：一格货折价卖，但永久带一条业障
  const chance = clamp(
    0.4 + (opts.luck ?? 0) * 0.003,
    0.2,
    0.85,
  );
  if (opts.bossWave || Math.random() < chance) {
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
  const idx = candidates[Math.floor(Math.random() * candidates.length)];
  const g = slots[idx];
  if (!g) return;

  const curseBase = CURSE_POOL[Math.floor(Math.random() * CURSE_POOL.length)];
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

function pickWeaponOnly(pool: string[]): ShopGood | null {
  for (let i = 0; i < 10; i++) {
    const id = pool[Math.floor(Math.random() * pool.length)];
    const g = fromWeapon(id);
    if (g) return g;
  }
  return null;
}

export function shopSlotCount(stats: Record<string, number>): number {
  return clamp(stats.shopSlots ?? BALANCE.shop.slotsBase, 3, BALANCE.shop.slotsMax);
}
