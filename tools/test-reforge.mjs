/**
 * 洗练（灵纹）冒烟测试：
 * 1. 首次洗练 = 开纹，扣对应灵石，属性真的进 stats
 * 2. 同一件再洗价格递增
 * 3. 灵石不足时拒绝，灵纹不变
 * 4. 品阶越高开纹越贵
 * 5. 合璧保留两件里更强的那条灵纹
 * 6. 卡片里的洗练按钮能被 hitTest 命中
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const VW = 1440;
const VH = 900;
// 逻辑视口不再是固定 1280×720（超宽屏会延伸），点击坐标必须按真实 scale/off 换算
let view = { scale: 1, offX: 0, offY: 0 };
const toScreen = (x, y) => ({ x: x * view.scale + view.offX, y: y * view.scale + view.offY });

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
view = await page.evaluate(() => window.__view());
await page.waitForTimeout(1800);
await page.evaluate(() => window.__world.startRun("tulingzi"));
await page.evaluate(() => {
  window.__world.material = 300;
  window.__world.timeLeft = 0.01;
});
let phase = "";
for (let i = 0; i < 50; i++) {
  await page.waitForTimeout(100);
  phase = await page.evaluate(() => window.__world.phase);
  if (phase === "shop") break;
  if (phase === "insight") await page.evaluate(() => window.__world.chooseInsight(0));
}
ok("进入坊市", phase === "shop", phase);

// 选中 0 号法宝
const first = await page.evaluate(() => {
  const w = window.__world;
  w.selectSell(0);
  const inst = w.weapons[0];
  return {
    name: inst.def.name,
    tier: inst.tier,
    cost: w.reforgeCost(0),
    mat: w.material,
    hasAffix: !!inst.affix,
  };
});
ok(
  "凡品开纹价 = 9",
  first.cost === 9,
  `tier=${first.tier} cost=${first.cost} affix=${first.hasAffix}`,
);

// --- 1. 点洗练按钮（走真实点击路径）
const btn = await page.evaluate(async () => {
  const { sellActionRects, hitTest } = await import("/src/render/shop-ui.ts");
  const w = window.__world;
  const b = sellActionRects(0).reforge;
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  return { c, hit: hitTest(w, c.x, c.y) };
});
ok("洗练按钮命中", btn.hit && btn.hit.type === "reforge", JSON.stringify(btn.hit));

const p = toScreen(btn.c.x, btn.c.y);
await page.mouse.click(p.x, p.y);
await page.waitForTimeout(250);

const after1 = await page.evaluate(() => {
  const w = window.__world;
  const inst = w.weapons[0];
  return {
    mat: w.material,
    affix: inst.affix,
    stat: inst.affix ? w.stats[inst.affix.stat] : null,
    nextCost: w.reforgeCost(0),
    tip: w.shopTip,
  };
});
ok("开纹扣 9 灵石", after1.mat === first.mat - 9, `${first.mat} -> ${after1.mat}`);
ok("灵纹已生成", !!after1.affix, JSON.stringify(after1.affix));
ok(
  "灵纹数值进 stats",
  after1.stat !== null && after1.stat !== undefined,
  `${after1.affix?.stat}=${after1.stat} +${after1.affix?.value}`,
);
ok("洗过之后价格递增", after1.nextCost > 9, `next=${after1.nextCost}`);

// --- 2. 再洗一次，价格继续涨
const cost2 = after1.nextCost;
await page.evaluate(() => window.__world.reforgeWeapon(0));
await page.waitForTimeout(120);
const after2 = await page.evaluate(() => {
  const w = window.__world;
  const inst = w.weapons[0];
  return { mat: w.material, rolls: inst.affix?.rolls, next: w.reforgeCost(0) };
});
ok("第二次按新价扣费", after2.mat === after1.mat - cost2, `${after1.mat} - ${cost2} = ${after2.mat}`);
ok("rolls 累加", after2.rolls === 2, `rolls=${after2.rolls}`);
ok("第三次更贵", after2.next > cost2, `${cost2} -> ${after2.next}`);

// --- 3. 灵石不足
const poor = await page.evaluate(() => {
  const w = window.__world;
  const before = JSON.stringify(w.weapons[0].affix);
  w.material = 0;
  w.shop.sellSelect = 0;
  const r = w.reforgeWeapon(0);
  return { r, before, after: JSON.stringify(w.weapons[0].affix), tip: w.shopTip };
});
ok("灵石不足被拒", poor.r === false, poor.tip);
ok("被拒时灵纹不变", poor.before === poor.after, poor.after);

// --- 4. 品阶越高开纹越贵
const tier5 = await page.evaluate(async () => {
  const { weaponById } = await import("/src/config.ts");
  const w = window.__world;
  w.material = 500;
  const def = weaponById("immortal_slayer");
  w.weapons.push(w.makeWeapon(def, 0.3));
  const i = w.weapons.length - 1;
  return { i, tier: w.weapons[i].tier, cost: w.reforgeCost(i) };
});
ok("道品开纹价 = 25", tier5.tier === 5 && tier5.cost === 25, `tier=${tier5.tier} cost=${tier5.cost}`);

// --- 5. 合璧保留更强的灵纹
const merge = await page.evaluate(() => {
  const w = window.__world;
  const base = w.weapons[0];
  const mk = (value, name, stat, id) => ({
    def: base.def,
    cd: 0,
    baseId: base.baseId,
    baseName: base.baseName,
    tier: base.tier,
    affix: { id, name, stat, value, rolls: 1 },
  });
  w.weapons.push(mk(3, "采灵", "harvesting", "cailing"));
  w.weapons.push(mk(9, "术威", "damagePct", "shuwei"));
  const before = w.weapons.length;
  const merged = w.tryMergeAll();
  const last = w.weapons[w.weapons.length - 1];
  return {
    before,
    after: w.weapons.length,
    merged,
    affix: last.affix,
    tier: last.tier,
  };
});
ok("合璧发生了", merge.after < merge.before, `${merge.before} -> ${merge.after} ${merge.merged}`);
ok(
  "保留更强灵纹（术威 +9 > 采灵 +3）",
  merge.affix && merge.affix.stat === "damagePct",
  JSON.stringify(merge.affix),
);

// --- 6. 洗练后属性立刻反映（合璧后重算）
const recalc = await page.evaluate(() => {
  const w = window.__world;
  const list = w.weapons.filter((x) => x.affix && x.affix.stat === "damagePct");
  const sum = list.reduce((n, x) => n + x.affix.value, 0);
  // 土灵子自带 damagePct -5，所以 stats 应为 -5 + 所有术威灵纹之和
  return { count: list.length, stamp: w.stats.damagePct, expect: -5 + sum, sum };
});
ok(
  "术威灵纹并入 stats",
  recalc.count > 0 && Math.abs(recalc.stamp - recalc.expect) < 1e-6,
  JSON.stringify(recalc),
);

if (errs.length) throw new Error("页面报错: " + errs.join(" | "));
await browser.close();
console.log(`\n${pass} 项全部 PASS`);
