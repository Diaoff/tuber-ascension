/** 坊市交互冒烟测试：验证购买 / 换货 / 压货 / 继续 四类点击。 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;
// 逻辑视口不再是固定 1280×720（超宽屏会延伸），点击坐标必须按真实 scale/off 换算
let view = { scale: 1, offX: 0, offY: 0 };
const toScreen = (x, y) => ({ x: x * view.scale + view.offX, y: y * view.scale + view.offY });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
view = await page.evaluate(() => window.__view());
await page.waitForTimeout(2000);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  const w = window.__world;
  w.material = 45;
  w.timeLeft = 0.01;
});
for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(100);
  const ph = await page.evaluate(() => window.__world.phase);
  if (ph === "insight") {
    await page.evaluate(() => window.__world.chooseInsight(0));
    continue;
  }
  if (ph === "shop") break;
}

const snap = () => page.evaluate(() => {
  const w = window.__world;
  return {
    phase: w.phase,
    wave: w.wave,
    mat: w.material,
    slots: w.shop.slots.map((g) => (g ? `${g.name}:${g.price}` : null)),
    locked: [...w.shop.locked],
    reroll: w.shop.rerollCost,
    tip: w.shopTip,
    weapons: w.weapons.map((x) => x.def.name),
    slotsUsed: w.usedSlots,
  };
});

let s = await snap();
console.log("初始", JSON.stringify(s));
if (s.phase !== "shop") throw new Error("未进入坊市");

// 找到第一个可买的法宝卡片
const idx = await page.evaluate(async () => {
  const { cardRect } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    const g = w.shop.slots[i];
    if (g && g.kind === "weapon" && g.price <= w.material) {
      const r = cardRect(i, n);
      return { i, x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
  }
  return null;
});
if (!idx) throw new Error("没有可买法宝");
const pt = toScreen(idx.x, idx.y);
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(250);
s = await snap();
console.log("购买后", JSON.stringify({ mat: s.mat, weapons: s.weapons, used: s.slotsUsed, covered: s.slots.filter(Boolean).length }));
// 买到同款同阶会自动合璧，件数不增，此时以提示为准
const merged = /合璧/.test(s.tip ?? "");
if (s.weapons.length !== 2 && !merged) {
  throw new Error(`购买法宝失败 tip=${s.tip} weapons=${JSON.stringify(s.weapons)}`);
}

// 压货：点第二张卡的压货按钮
const lock = await page.evaluate(async () => {
  const { cardRect } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    const g = w.shop.slots[i];
    if (!g) continue;
    const r = cardRect(i, n);
    return { i, x: r.x + r.w - 33, y: r.y + 23 };
  }
  return null;
});
let p2 = toScreen(lock.x, lock.y);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(200);
s = await snap();
const lockedName = s.slots[lock.i];
console.log("压货后", JSON.stringify({ idx: lock.i, locked: s.locked }));

// 换货：锁定项应保留
p2 = toScreen(372 + 104, 588 + 29);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(250);
s = await snap();
console.log("换货后", JSON.stringify({ reroll: s.reroll, mat: s.mat, keep: s.slots[lock.i], locked: s.locked }));
if (s.slots[lock.i] !== lockedName) throw new Error("压货未生效（换货后被换掉）");
if (s.reroll <= 2) throw new Error("换货价格未递增");

// 炼化：第一次点只选中，第二次点同一件才卖
const sellInfo = await page.evaluate(async () => {
  const { sellRect } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const inst = w.weapons[0];
  const r = sellRect(0);
  return {
    x: r.x + r.w / 2,
    y: r.y + r.h / 2,
    name: inst.def.name,
    price: w.sellPrice(inst),
    slots: inst.def.slots,
  };
});
const beforeMat = s.mat;
const beforeSlots = s.slotsUsed;
const sellPt = toScreen(sellInfo.x, sellInfo.y);
await page.mouse.click(sellPt.x, sellPt.y);
await page.waitForTimeout(220);
const sSel = await snap();
const selIdx = await page.evaluate(() => window.__world.shop.sellSelect);
if (selIdx !== 0) throw new Error("第一次点击应只进入选中态");
if (sSel.mat !== beforeMat) throw new Error("选中态不应改变灵石");
console.log("选中炼化", JSON.stringify({ sel: selIdx, mat: sSel.mat, tip: sSel.tip }));

// 选中后卡内出现「炼化 / 洗练」两个按钮，点炼化那颗
const sellBtn = await page.evaluate(async () => {
  const { sellActionRects } = await import("/src/render/shop-ui.ts");
  const b = sellActionRects(0).sell;
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
});
const sp = toScreen(sellBtn.x, sellBtn.y);
await page.mouse.click(sp.x, sp.y);
await page.waitForTimeout(220);
const sSold = await snap();
console.log(
  "炼化后",
  JSON.stringify({ mat: sSold.mat, weapons: sSold.weapons, used: sSold.slotsUsed, tip: sSold.tip }),
);
if (sSold.mat !== beforeMat + sellInfo.price) {
  throw new Error(`炼化回款不对：期望 +${sellInfo.price}，实际 ${sSold.mat - beforeMat}`);
}
if (sSold.weapons.length !== sSel.weapons.length - 1) throw new Error("炼化后法宝未减少");
if (sSold.slotsUsed !== beforeSlots - sellInfo.slots) throw new Error("炼化未释放灵窍");

// 继续
p2 = toScreen(700 + 104, 588 + 29);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(300);
s = await snap();
console.log("继续后", JSON.stringify({ phase: s.phase, wave: s.wave }));
if (s.phase !== "wave" || s.wave !== 2) throw new Error("继续未进入下一波");

// 灵窍满了：同款也要占窍，所以买不进；先合璧腾出灵窍，才买得进
const mergeSeq = await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.phase = "shop";
  // 两件同款石锁 + 一件镇魔，各 2 窍 → 正好 6/6
  const byId = (id) => WEAPONS.find((d) => d.id === id);
  const A = byId("stone_lock");
  const B = byId("demon_subdue");
  const D = byId("soul_seal");
  w.weapons = [w.makeWeapon(A, 0.3), w.makeWeapon(A, 0.3), w.makeWeapon(B, 0.3)];
  const used = w.usedSlots;
  w.material = 200;
  const mk = (def) => ({
    kind: "weapon", id: def.id, name: def.name, tier: def.tier, price: 10,
    desc: def.desc, weapon: def, slots: def.slots,
  });
  // 货架第 0 格 = 同款凡品 A（但满窍，买不进），第 1 格 = 另一件占 2 窍的
  w.shop.slots = [mk(A), mk(D), null, null];
  w.shop.locked = [false, false, false, false];

  const mat0 = w.material;
  const rBlocked = w.buy(0);
  const blocked = { result: rBlocked, mat: w.material, mat0, tip: w.shopTip, count: w.weapons.length };

  // 主动合璧：两件 A → 一件灵品，灵窍 6 → 4
  const canMerge = w.canMergeAt(0);
  const rMerge = w.mergeAt(0);
  const merged = {
    canMerge,
    result: rMerge,
    count: w.weapons.length,
    used: w.usedSlots,
    top: w.weapons.find((it) => it.baseId === A.id)?.tier,
    tip: w.shopTip,
  };

  // 腾出灵窍后，同款 A（货架那件）买得进：4 + 2 = 6
  const rBuy = w.buy(0);
  const afterBuy = { result: rBuy, count: w.weapons.length, used: w.usedSlots, tip: w.shopTip };

  // 又满 6 窍，再买非同款 D 必须被拦
  const rFull = w.buy(1);
  const full = { result: rFull, mat: w.material, tip: w.shopTip };
  return { used, blocked, merged, afterBuy, full };
});
console.log("满窍/合璧/腾窍", JSON.stringify(mergeSeq));
if (mergeSeq.used !== 6) throw new Error(`满窍构造不对：used ${mergeSeq.used}`);
if (mergeSeq.blocked.result !== "slots") throw new Error("满窍买同款也占窍，本该被拦");
if (mergeSeq.blocked.mat !== mergeSeq.blocked.mat0) throw new Error("被拦时不应扣灵石");
if (!/灵窍已满|灵窍不足/.test(mergeSeq.blocked.tip)) throw new Error("满窍提示文案不对：" + mergeSeq.blocked.tip);
if (!mergeSeq.merged.canMerge) throw new Error("两件同款同阶应可合璧");
if (mergeSeq.merged.result !== true) throw new Error("合璧失败：" + mergeSeq.merged.result);
if (mergeSeq.merged.count !== 2) throw new Error("合璧后件数应少一件");
if (mergeSeq.merged.used !== 4) throw new Error(`合璧后灵窍应降到 4，实际 ${mergeSeq.merged.used}`);
if (mergeSeq.merged.top !== 2) throw new Error("合璧后应升到灵品");
if (!/合璧/.test(mergeSeq.merged.tip)) throw new Error("合璧未给提示");
if (mergeSeq.afterBuy.result !== "ok") throw new Error("腾窍后同款仍买不进");
if (mergeSeq.afterBuy.used !== 6) throw new Error(`买进后应回到 6 窍，实际 ${mergeSeq.afterBuy.used}`);
if (mergeSeq.afterBuy.count !== 3) throw new Error("买进后件数应为 3");
if (mergeSeq.full.result !== "slots") throw new Error("满窍买非同款应被拦");
if (!/灵窍已满|灵窍不足/.test(mergeSeq.full.tip)) throw new Error("满窍提示文案不对");

console.log(errs.length ? errs : "NO_ERRORS");
await browser.close();
console.log("PASS");
