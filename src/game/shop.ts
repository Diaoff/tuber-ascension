import { BALANCE, ITEMS, WEAPONS } from "../config";
import type { ShopGood, ShopState } from "../types";

/** M1 只开放这批法宝，覆盖近战/远程/范围/召唤四类 */
export const M1_WEAPON_IDS = [
  "peach_sword",
  "fire_talisman",
  "spirit_bow",
  "bronze_bell",
  "stone_lock",
  "soul_banner",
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

function fromItem(id: string): ShopGood | null {
  const it = ITEMS.find((x) => x.id === id);
  if (!it) return null;
  if (it.tier > ITEM_MAX_TIER) return null;
  if (it.category !== "pill" && it.category !== "material") return null;
  return {
    kind: it.category,
    id: it.id,
    name: it.name,
    tier: it.tier,
    price: it.price,
    desc: it.desc,
    effect: it.effect,
    consume: it.consume,
  };
}

const PILLS = ITEMS.filter((i) => i.category === "pill" && i.tier <= ITEM_MAX_TIER);
const MATERIALS = ITEMS.filter(
  (i) => i.category === "material" && i.tier <= ITEM_MAX_TIER,
);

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

function pickGood(used: Set<string>, pool: string[]): ShopGood | null {
  for (let attempt = 0; attempt < 14; attempt++) {
    const r = Math.random();
    let good: ShopGood | null = null;

    if (r < 0.62) {
      const id = pool[Math.floor(Math.random() * pool.length)];
      good = fromWeapon(id);
    } else if (r < 0.80) {
      const it = PILLS[Math.floor(Math.random() * PILLS.length)];
      good = it ? fromItem(it.id) : null;
    } else {
      const it = MATERIALS[Math.floor(Math.random() * MATERIALS.length)];
      good = it ? fromItem(it.id) : null;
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
  opts: { guaranteeWeapon?: boolean; classes?: string[] | null; wave?: number } = {},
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
      slots.push(pickGood(used, pool));
      locked.push(false);
    }
  }

  // 保底：首两劫若一件法宝都没有，强塞一把，避免开局无从构建
  if (opts.guaranteeWeapon) {
    const hasWeapon = slots.some((g, i) => g !== null && locked[i] === false && g.kind === "weapon");
    if (!hasWeapon) {
      const used2 = new Set<string>(slots.filter(Boolean).map((g) => g!.id));
      const freeIdx = slots.findIndex((g, i) => !locked[i]);
      if (freeIdx >= 0) {
        const g = pickGood(used2, pool);
        const wg = g && g.kind === "weapon" ? g : pickWeaponOnly(pool);
        if (wg) slots[freeIdx] = wg;
      }
    }
  }

  shop.slots = slots;
  shop.locked = locked;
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
