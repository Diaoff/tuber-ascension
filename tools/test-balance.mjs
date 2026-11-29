// 平衡回归：灵果掉率（满血不掉 / 残血才掉）、回复量按上限百分比、噬灵封顶、暴伤基线、百分比软上限
import { chromium } from "playwright";

const BASE = process.env.URL ?? "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.waitForFunction(() => window.__world, null, { timeout: 15000 });

let pass = 0;
const fails = [];
const ok = (name, cond, extra = "") => {
  if (cond) pass += 1;
  else fails.push(`${name} ${extra}`);
};

const run = await page.evaluate(async () => {
  const m = await import("/src/game/meta.ts");
  const w = window.__world;
  w.update = () => {};
  localStorage.clear();
  w.meta = m.loadMeta();
  w.startRun("tulingzi");
  w.phase = "wave";
  w.timeLeft = 999;

  const hp = w.player;
  const fruits = () => w.loots.filter((l) => l.kind === "fruit");
  const clearLoot = () => {
    w.loots = [];
  };
  /** 生成一只然后立刻结算死亡，走 killEnemy 的真实掉路 */
  const killOne = () => {
    w.spawnAt("fox_spirit", 400 + Math.random() * 300, 300 + Math.random() * 200);
    const e = w.enemies[w.enemies.length - 1];
    e.hp = 0;
    w.killEnemy(e);
    w.enemies.pop();
  };
  const killMany = (n) => {
    for (let i = 0; i < n; i++) killOne();
  };

  // A. 满血时一颗都不掉
  hp.hp = hp.maxHp;
  clearLoot();
  killMany(80);
  const fullCount = fruits().length;

  // B. 半血时掉，但也不过密
  hp.hp = hp.maxHp * 0.5;
  clearLoot();
  killMany(300);
  const halfCount = fruits().length;
  const halfRatio = halfCount / 300;
  const halfMissing = 0.5;
  const expectedChance = 0.28 * Math.min(1, halfMissing * 1.6);

  // C. 单颗回复量 = 7% 上限，落在 10–26
  const val = fruits()[0]?.value ?? 0;
  const expectVal = Math.max(10, Math.min(26, Math.round(hp.maxHp * 0.07)));

  // D. 上限很高时封顶 26
  const oldMax = hp.maxHp;
  hp.maxHp = 900;
  hp.hp = 450;
  clearLoot();
  killMany(40);
  const bigVal = fruits()[0]?.value ?? 0;
  hp.maxHp = oldMax;
  hp.hp = oldMax;

  // E. 暴击基线：普通 1.8、白狐 1.8×2.2
  const critT = w.critMultiplier();
  w.meta.daohen = 99999;
  w.startRun("baihu");
  w.update = () => {};
  w.phase = "wave";
  const critB = w.critMultiplier();

  // F. 百分比软上限：术威 250% 只按 100% 全价 + 150% 半价
  w.startRun("tulingzi");
  w.update = () => {};
  w.phase = "wave";
  const fakeDef = { id: "x", name: "x", damage: 100, cooldown: 1, range: 100, tags: [], tier: 1, class: "sword", slots: 1, price: 1, desc: "" };
  const fakeEnemy = { tags: [], def: {}, x: 0, y: 0, r: 10, hp: 1000 };
  w.stats.damagePct = 100;
  const d100 = w.rollDamage(fakeDef, fakeEnemy, false);
  w.stats.damagePct = 250;
  const d250 = w.rollDamage(fakeDef, fakeEnemy, false);
  w.stats.damagePct = 0;

  // G. 噬灵：属性封顶 10%，孟婆 ×2 后 20%（上限调高，让百分比成为瓶颈）
  const p0 = w.player; // startRun 会换新 player 对象，别用早先的引用
  p0.hp = 10;
  p0.maxHp = 1000;
  w.stats.lifesteal = 30;
  w.lsCd = 0;
  w.spawnAt("fox_spirit", p0.x + 10, p0.y);
  const lsE = w.enemies[w.enemies.length - 1];
  lsE.hp = 1000;
  w.applyHit(lsE, 100, false);
  const gainT = p0.hp - 10;
  w.startRun("mengpo");
  w.update = () => {};
  w.phase = "wave";
  const p1 = w.player;
  p1.hp = 10;
  p1.maxHp = 1000;
  w.stats.lifesteal = 30;
  w.lsCd = 0;
  w.spawnAt("fox_spirit", p1.x + 10, p1.y);
  const lsE2 = w.enemies[w.enemies.length - 1];
  lsE2.hp = 1000;
  w.applyHit(lsE2, 100, false);
  const gainM = p1.hp - 10;

  // H. 单次噬灵回复封顶：500 伤害 × 10% 本应回 50，maxHp 100 时只给 2（2% 上限）
  const p2 = w.player;
  w.startRun("tulingzi");
  w.update = () => {};
  w.phase = "wave";
  const p2b = w.player;
  p2b.hp = 5;
  p2b.maxHp = 100;
  w.stats.lifesteal = 50;
  w.lsCd = 0;
  w.spawnAt("fox_spirit", p2b.x + 10, p2b.y);
  const bigE = w.enemies[w.enemies.length - 1];
  bigE.hp = 5000;
  w.applyHit(bigE, 500, false);
  const gainCap = p2b.hp - 5;

  // I. 用户报的组合：诛仙剑阵 + 噬纹，20 只怪一波清空，回血不得超过 35% 上限
  w.startRun("tulingzi");
  w.update = () => {};
  w.phase = "wave";
  const w3 = w.player;
  w3.maxHp = 300;
  w3.hp = 90;
  w.stats.lifesteal = 30;
  w.stats.damagePct = 200;
  w.stats.melee = 150;
  const its = await import("/src/config.ts");
  w.applyItem(its.ITEMS.find((x) => x.id === "devour_mark"));
  for (let i = 0; i < 20; i++) {
    w.spawnAt("fox_spirit", w3.x + 60 + Math.random() * 200, w3.y + Math.random() * 200);
    const e = w.enemies[w.enemies.length - 1];
    e.hp = 40;
    e.maxHp = 40;
    e.damage = 0;
  }
  const defArr = its.WEAPONS.find((x) => x.id === "immortal_slayer");
  w.castSwordArray(defArr, w.enemies[0]);
  for (let i = 0; i < 16; i++) w.updateFx(0.1);
  const gainArray = w3.hp - 90;

  return {
    fullCount,
    halfRatio,
    expectedChance,
    val,
    expectVal,
    bigVal,
    critT,
    critB,
    d100,
    d250,
    gainT,
    gainM,
    gainCap,
    gainArray,
  };
});

ok("满血击杀不掉灵果", run.fullCount === 0, `got ${run.fullCount}`);
ok("半血掉率 ≈ 0.28×0.8", Math.abs(run.halfRatio - run.expectedChance) < 0.08, `${run.halfRatio.toFixed(3)} vs ${run.expectedChance.toFixed(3)}`);
ok("单颗回复 = 7% 上限（10–26）", run.val === run.expectVal && run.val >= 10 && run.val <= 26, `${run.val} vs ${run.expectVal}`);
ok("上限 900 时封顶 26", run.bigVal === 26, `got ${run.bigVal}`);
ok("暴击基线 1.8", Math.abs(run.critT - 1.8) < 1e-6, `${run.critT}`);
ok("白狐暴伤 3.96", Math.abs(run.critB - 3.96) < 1e-6, `${run.critB}`);
ok("软上限 100% 全价", Math.abs(run.d100 - 200) < 1e-6, `${run.d100}`);
ok("250% 只到 275（超出半价）", Math.abs(run.d250 - 275) < 1e-6, `${run.d250}`);
ok("噬灵封顶 10%", Math.abs(run.gainT - 10) < 0.5, `${run.gainT}`);
ok("孟婆噬灵翻倍 20%", Math.abs(run.gainM - 20) < 0.5, `${run.gainM}`);
ok("单次噬灵封顶 2% 上限", Math.abs(run.gainCap - 2) < 0.5, `${run.gainCap}`);
ok("剑阵清场回血 < 35% 上限", run.gainArray > 0 && run.gainArray < 105, `回 ${run.gainArray.toFixed(0)} / 300`);

await browser.close();
if (fails.length) {
  console.log(`FAIL ${fails.length} / PASS ${pass}`);
  for (const f of fails) console.log("  ×", f);
  process.exit(1);
}
console.log(`PASS ${pass} 组`);
