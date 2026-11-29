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
const rerollBefore = s.reroll;
p2 = toScreen(372 + 104, 588 + 29);
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(250);
s = await snap();
console.log("换货后", JSON.stringify({ reroll: s.reroll, mat: s.mat, keep: s.slots[lock.i], locked: s.locked }));
if (s.slots[lock.i] !== lockedName) throw new Error("压货未生效（换货后被换掉）");
if (s.reroll <= rerollBefore) throw new Error("换货价格未递增");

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

// 满窍时同款同阶：买进来就能当场合璧，窍位不增反减；非同款仍进不来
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
  // 第 0 格 = 同款凡品 A（满窍也不拦，买进后当场合璧），第 1 格 = 非同款
  w.shop.slots = [mk(A), mk(D), null, null];
  w.shop.locked = [false, false, false, false];

  const mat0 = w.material;
  const rDupe = w.buy(0);
  const dupe = {
    result: rDupe,
    mat: w.material,
    mat0,
    tip: w.shopTip,
    count: w.weapons.length,
    used: w.usedSlots,
    top: Math.max(...w.weapons.filter((it) => it.baseId === A.id).map((it) => it.tier)),
  };

  // 买完仍是 6/6（三件各 2 窍），此时买非同款必须被拦
  const usedFull = w.usedSlots;
  const rFull = w.buy(1);
  const full = { used: usedFull, result: rFull, mat: w.material, tip: w.shopTip };

  // 手动合璧仍可用：两件同款同阶并成下一品
  w.weapons = [w.makeWeapon(A, 0.3), w.makeWeapon(A, 0.3)];
  w.material = 200;
  const canMerge = w.canMergeAt(0);
  const rMerge = w.mergeAt(0);
  const merged = { canMerge, result: rMerge, count: w.weapons.length, used: w.usedSlots, top: w.weapons[0]?.tier, tip: w.shopTip };
  return { used, dupe, full, merged };
});
console.log("满窍/同款合璧", JSON.stringify(mergeSeq));
if (mergeSeq.used !== 6) throw new Error(`满窍构造不对：used ${mergeSeq.used}`);
if (mergeSeq.dupe.result !== "ok") throw new Error("满窍买同款应能买进, 实际 " + mergeSeq.dupe.result + " / " + mergeSeq.dupe.tip);
if (!/合璧/.test(mergeSeq.dupe.tip)) throw new Error("满窍买同款应当场合璧，提示：" + mergeSeq.dupe.tip);
if (mergeSeq.dupe.mat !== mergeSeq.dupe.mat0 - 10) throw new Error("买进应扣 10 灵石");
if (mergeSeq.dupe.count !== 3) throw new Error(`应当场并掉一对（三件），实际 ${mergeSeq.dupe.count}`);
if (mergeSeq.dupe.used !== 6) throw new Error(`买完仍应是 6 窍，实际 ${mergeSeq.dupe.used}`);
if (mergeSeq.dupe.top !== 2) throw new Error("同款应升到灵品");
if (mergeSeq.full.used !== 6) throw new Error(`补满窍构造不对：used ${mergeSeq.full.used}`);
if (mergeSeq.full.result !== "slots") throw new Error("满窍买非同款应被拦");
if (!/灵窍已满|灵窍不足/.test(mergeSeq.full.tip)) throw new Error("满窍提示文案不对：" + mergeSeq.full.tip);
if (!mergeSeq.merged.canMerge) throw new Error("两件同款同阶应可手动合璧");
if (mergeSeq.merged.result !== true) throw new Error("手动合璧失败");
if (mergeSeq.merged.count !== 1 || mergeSeq.merged.used !== 2) throw new Error("手动合璧后应并成一件 2 窍");
if (mergeSeq.merged.top !== 2) throw new Error("手动合璧后应升到灵品");

console.log(errs.length ? errs : "NO_ERRORS");
await browser.close();
console.log("PASS");
