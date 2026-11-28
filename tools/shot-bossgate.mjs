/**
 * 劫主锁波实拍：第 5 劫倒计时走完，界面转成「斩劫主 · N」
 * 用法：node tools/shot-bossgate.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(2000);

// 开一局到第 5 劫（劫主波），劫主现身，倒计时只留 0.3 秒
await page.evaluate(() => {
  const w = window.__world;
  w.phase = "title";
  w.setDifficulty(1);
  w.meta.daohen = 200;
  w.startRun("tulingzi");
  w.stats.maxHp = 999;
  w.player.hp = 999;
  w.startWave(5);
  w.spawnBoss("bone_daoist");
  w.timeLeft = 0.3;
  w.spawnTimer = 999;
});
// 让真实循环跑：倒计时归零 → 进锁波 → HUD 换成斩首秒数
// 等劫主降临横幅淡出，画面只剩锁波倒计时
await page.waitForTimeout(6200);

const state = await page.evaluate(() => {
  const w = window.__world;
  return {
    phase: w.phase,
    timeLeft: w.timeLeft,
    gateStarted: w.gateStarted,
    gateLeft: w.gateLeft,
    bossHp: Math.round(w.enemies.find((e) => e.boss)?.hp ?? 0),
  };
});
console.log(JSON.stringify(state));

await page.screenshot({ path: "docs/m9-bossgate.png" });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved docs/m9-bossgate.png");
await browser.close();
