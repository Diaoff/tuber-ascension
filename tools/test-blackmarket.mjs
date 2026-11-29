/**
 * 黑市 / 业障冒烟测试：
 * 1. 劫主波必出一格黑市
 * 2. 黑市价 = 原价 × (1 - blackMarketDiscount)，原价留在 listPrice
 * 3. 非劫主波按概率出（Math.random 可控）
 * 4. 买下黑市货：业障记入 debts、属性按业障值下调、提示带「业障」
 * 5. 黑市卡片能被 hitTest 命中 buy
 * 6. 同一坊市不会出两格黑市
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;

let pass = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  pass++;
  console.log(`PASS ${name} ${extra}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1800);
await page.evaluate(() => window.__world.startRun("tulingzi"));

// --- 1. 劫主波必出
const boss = await page.evaluate(async () => {
  const { fillShop } = await import("/src/game/shop.ts");
  const shop = { slots: [], locked: [], rerollCost: 2, sellSelect: -1 };
  fillShop(shop, 4, { wave: 5, bossWave: true, classes: null });
  return shop.slots.map((g) =>
    g ? { name: g.name, price: g.price, list: g.listPrice, curse: g.curse?.name ?? null } : null,
  );
});
const blackSlots = boss.filter((g) => g && g.curse);
ok("劫主波必出一格黑市", blackSlots.length === 1, JSON.stringify(boss));

const b = blackSlots[0];
ok("黑市名带前缀", b.name.startsWith("黑市 · "), b.name);
ok(
  "黑市价 = 原价六折",
  b.price === Math.max(1, Math.round(b.list * 0.6)),
  `原 ${b.list} → ${b.price}`,
);

// --- 2. 非劫主波：随机值够低时也会出（概率 0.4）
// 注意：shop 走 util.next() 的 Alea 统一随机源（M21），stub Math.random 管不到它；
// 必须用 setRng 注入固定值，否则这条用例本身就是 40% 概率的抽奖测试。
const forced = await page.evaluate(async () => {
  const { fillShop } = await import("/src/game/shop.ts");
  const { setRng } = await import("/src/core/util.ts");
  const prev = null;
  setRng(() => 0.01);
  const shop = { slots: [], locked: [], rerollCost: 2, sellSelect: -1 };
  fillShop(shop, 4, { wave: 3, bossWave: false, classes: null });
  setRng(Math.random);
  return shop.slots.filter((g) => g && g.curse).length;
});
ok("普通劫也会按概率开黑市", forced === 1, `黑市格数 ${forced}`);

// --- 3. 已有黑市时不再叠加
const noDouble = await page.evaluate(async () => {
  const { fillShop } = await import("/src/game/shop.ts");
  const shop = { slots: [], locked: [], rerollCost: 2, sellSelect: -1 };
  fillShop(shop, 4, { wave: 5, bossWave: true, classes: null });
  const first = shop.slots.filter((g) => g && g.curse).length;
  // 再铺一次：已锁位保留，未锁位重掷，但仍不应出现第二格黑市
  fillShop(shop, 4, { wave: 5, bossWave: true, classes: null });
  return { first, second: shop.slots.filter((g) => g && g.curse).length };
});
ok("同一坊市不出两格黑市", noDouble.second <= 1, JSON.stringify(noDouble));

// --- 4. 买下黑市货
const buy = await page.evaluate(async () => {
  const { fillShop } = await import("/src/game/shop.ts");
  const w = window.__world;
  w.phase = "shop";
  w.material = 500;
  fillShop(w.shop, w.shop.slots.length || 4, { wave: 5, bossWave: true, classes: null });
  const i = w.shop.slots.findIndex((g) => g && g.curse);
  const good = w.shop.slots[i];
  const stat = Object.keys(good.curse.effect)[0];
  const val = good.curse.effect[stat];
  const beforeMat = w.material;
  const beforeStat = w.stats[stat] ?? 0;
  const beforeDebt = w.debts.length;
  const r = w.buy(i);
  return {
    i,
    r,
    price: good.price,
    name: good.name,
    curse: good.curse,
    stat,
    val,
    matAfter: w.material,
    statAfter: w.stats[stat] ?? 0,
    statBefore: beforeStat,
    matBefore: beforeMat,
    debts: w.debts.length,
    debtsBefore: beforeDebt,
    tip: w.shopTip,
  };
});
ok("黑市货可购买", buy.r === "ok", `slot ${buy.i} ${buy.name}`);
ok("扣的是折后价", buy.matBefore - buy.matAfter === buy.price, `${buy.matBefore} -> ${buy.matAfter}`);
ok("业障记入 debts", buy.debts === buy.debtsBefore + 1, JSON.stringify(buy.debts));
ok(
  "属性按业障下调",
  Math.abs(buy.statAfter - (buy.statBefore + buy.val)) < 1e-6,
  `${buy.stat} ${buy.statBefore} ${buy.val} → ${buy.statAfter}`,
);
ok("提示带业障名", buy.tip.includes("业障") && buy.tip.includes(buy.curse.name), buy.tip);

// --- 5. hitTest 命中
const hit = await page.evaluate(async () => {
  const { fillShop } = await import("/src/game/shop.ts");
  const { cardRect, hitTest } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  w.phase = "shop";
  fillShop(w.shop, w.shop.slots.length || 4, { wave: 5, bossWave: true, classes: null });
  const i = w.shop.slots.findIndex((g) => g && g.curse);
  if (i < 0) return null;
  const n = w.shop.slots.length;
  const r = cardRect(i, n);
  return { i, res: hitTest(w, r.x + r.w / 2, r.y + r.h / 2) };
});
ok("黑市卡片可点击", hit && hit.res && hit.res.type === "buy", JSON.stringify(hit));

// --- 6. 业障汇总只在展示用，不参与法宝结算
const debtList = await page.evaluate(() => ({ debts: window.__world.debts, latest: window.__world.debts.at(-1) }));
ok("业障名可回溯", Array.isArray(debtList.debts) && debtList.debts.length > 0, JSON.stringify(debtList));

if (errs.length) throw new Error("页面报错: " + errs.join(" | "));
await browser.close();
console.log(`\n${pass} 项全部 PASS`);
