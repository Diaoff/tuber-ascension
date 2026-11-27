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

function pickGood(used: Set<string>): ShopGood | null {
  for (let attempt = 0; attempt < 14; attempt++) {
    const r = Math.random();
    let good: ShopGood | null = null;

    if (r < 0.62) {
      const id = M1_WEAPON_IDS[Math.floor(Math.random() * M1_WEAPON_IDS.length)];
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
  };
  fillShop(shop, BALANCE.shop.slotsBase);
  return shop;
}

/** 重新铺货：已锁定的货位保留，其余重掷。 */
export function fillShop(
  shop: ShopState,
  count: number,
  opts: { guaranteeWeapon?: boolean } = {},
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
      slots.push(pickGood(used));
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
        const g = pickGood(used2);
        const wg = g && g.kind === "weapon" ? g : pickWeaponOnly();
        if (wg) slots[freeIdx] = wg;
      }
    }
  }

  shop.slots = slots;
  shop.locked = locked;
}

function pickWeaponOnly(): ShopGood | null {
  for (let i = 0; i < 10; i++) {
    const id = M1_WEAPON_IDS[Math.floor(Math.random() * M1_WEAPON_IDS.length)];
    const g = fromWeapon(id);
    if (g) return g;
  }
  return null;
}

export function shopSlotCount(stats: Record<string, number>): number {
  return clamp(stats.shopSlots ?? BALANCE.shop.slotsBase, 3, BALANCE.shop.slotsMax);
}
