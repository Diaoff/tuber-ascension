/**
 * 坊市供给探针：量「拿到长射程远程」有多容易
 * 用法：node tools/probe-shop.mjs [轮数]
 * 统计前 2 劫（M1 固定池）与中期（w6 / w10）货架里长射程远程（range ≥ 250）的占比。
 */
import { availableWeapons, createShop, fillShop } from "../src/game/shop";
import { WEAPONS } from "../src/config";

const ROUNDS = Number(process.argv[2] || 400);
const longRange = (id) => {
  const d = WEAPONS.find((w) => w.id === id);
  return !!d && d.tags.includes("ranged") && d.range >= 250;
};

const shop = createShop(6);
const stats = {};
for (const wave of [1, 3, 6, 10]) {
  const pool = availableWeapons(null, wave);
  const poolLong = pool.filter(longRange).length;
  let slots = 0;
  let hits = 0;
  let rowsWithLong = 0;
  for (let i = 0; i < ROUNDS; i++) {
    fillShop(shop, 6, { wave, force: true });
    let row = 0;
    for (const g of shop.slots) {
      if (!g) continue;
      slots++;
      if (longRange(g.id)) {
        hits++;
        row++;
      }
    }
    if (row > 0) rowsWithLong++;
  }
  stats[wave] = {
    poolSize: pool.length,
    poolLong,
    poolShare: `${((poolLong / pool.length) * 100).toFixed(0)}%`,
    slotShare: `${((hits / slots) * 100).toFixed(1)}%`,
    rowWithLong: `${((rowsWithLong / ROUNDS) * 100).toFixed(0)}%`,
  };
}
console.log(`采样 ${ROUNDS} 轮 × 6 货位`);
for (const [w, s] of Object.entries(stats)) {
  console.log(
    `w${w.padStart(2)}  池 ${String(s.poolSize).padStart(2)} 件（长射程 ${String(s.poolLong).padStart(2)} 件 ${s.poolShare}）  货位出现率 ${s.slotShare}  整架至少一件 ${s.rowWithLong}`,
  );
}
