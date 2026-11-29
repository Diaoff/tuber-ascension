/**
 * M17 验片：真实跑到第 16 波自然积累的同屏密度（不摆怪、不调血上限，只持续回血防止暴毙）。
 * 用法：node tools/shot-density.mjs [url]
 */
import playwright from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = "docs/m25-density.png";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2200);
await page.evaluate(() => window.__setQuality?.(false));

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(16);
});
// 跑 12 秒，期间只补血（模拟一个输出跟得上的玩家），不干预刷怪
for (let i = 0; i < 24; i++) {
  await page.evaluate(() => {
    const w = window.__world;
    if (w.player) w.player.hp = w.player.maxHp;
    w.player.iframes = 0.6;
  });
  await page.waitForTimeout(500);
}
const stat = await page.evaluate(() => {
  const w = window.__world;
  const ids = {};
  for (const e of w.enemies) ids[e.def.id] = (ids[e.def.id] || 0) + 1;
  return { alive: w.enemies.length, wave: w.wave, hp: Math.round(w.player.hp), max: Math.round(w.player.maxHp), ids };
});
await page.screenshot({ path: OUT });
console.log("saved", OUT, JSON.stringify(stat));
if (errs.length) console.log(errs.join("\n"));
await browser.close();
