/**
 * 破境与劫主阶段冒烟：
 * 1. 每 5 劫进一层境界，增益只发一次，不因回退波次重复叠加
 * 2. 劫主阶段不只看血量：时间到点也强制进骨甲 / 狂暴
 * 用法：node tools/test-realm.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2600);
await page.evaluate(() => window.__world.startRun("tulingzi"));

const results = [];
const check = (name, ok, info) => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${info ?? ""}`);
};

const snap = () =>
  page.evaluate(() => {
    const w = window.__world;
    return {
      wave: w.wave,
      realm: w.realm.name,
      maxHp: Math.round(w.player.maxHp),
      hp: Math.round(w.player.hp),
      dmg: w.stats.damagePct,
      applied: w.realmApplied,
    };
  });

// ---- 境界推进
const s1 = await snap();
check("第 1 劫是练气，无加成", s1.realm === "练气" && s1.maxHp === 100, JSON.stringify(s1));

await page.evaluate(() => window.__world.startWave(5));
const s5 = await snap();
check(
  // 土灵子自带术威 -5，所以筑基后是 0
  "第 5 劫破境筑基（气血 +10% 补满、术威 +5%）",
  s5.realm === "筑基" && s5.maxHp === 110 && s5.hp === 110 && s5.dmg === 0,
  JSON.stringify(s5),
);

await page.evaluate(() => window.__world.startWave(1));
const sBack = await snap();
check(
  "波次回退不重复发境界增益",
  sBack.realm === "练气" && sBack.maxHp === 110 && sBack.applied === 1,
  JSON.stringify(sBack),
);

await page.evaluate(() => window.__world.startWave(10));
const s10 = await snap();
check(
  // 境界增益是线性叠加：气血 +10% +10% = ×1.2，术威 -5 +5 +5 = 5
  "第 10 劫再破境金丹（气血 ×1.2、术威 5）",
  s10.realm === "金丹" && s10.maxHp === 120 && s10.dmg === 5,
  JSON.stringify(s10),
);

// ---- 劫主阶段：血量满也不该永远停在第一阶段
await page.evaluate(() => {
  const w = window.__world;
  w.startWave(5);
  w.bossTimer = 0.1;
});
await page.waitForTimeout(900);
const phase = () =>
  page.evaluate(() => {
    const w = window.__world;
    const b = w.enemies.find((e) => e.boss);
    if (!b) return null;
    return { age: Number(b.boss.age.toFixed(2)), armored: b.boss.armored, raged: b.boss.raged, pct: Math.round((b.hp / b.maxHp) * 100) };
  });
let b0 = await phase();
check("劫主出现时未上骨甲", b0 && !b0.armored && !b0.raged, JSON.stringify(b0));

// 血条拉满、只推时间：3 秒后应强制上骨甲
await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.boss.age = 3.05;
  b.hp = b.maxHp;
  b.boss.intro = 0;
  w.updateBoss(b, 0.016);
});
const b1 = await phase();
check("血量 100% 但到 3 秒仍进骨甲阶段", b1 && b1.armored && !b1.raged && b1.pct === 100, JSON.stringify(b1));

await page.evaluate(() => {
  const w = window.__world;
  const b = w.enemies.find((e) => e.boss);
  b.boss.age = 9.2;
  b.hp = b.maxHp;
  w.updateBoss(b, 0.016);
});
const b2 = await phase();
check("血量 100% 但到 9 秒仍进狂暴阶段", b2 && b2.raged, JSON.stringify(b2));

const failed = results.filter((r) => !r.ok);
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(failed.length ? "FAIL" : "PASS");
await browser.close();
process.exit(failed.length || errs.length ? 1 : 0);
