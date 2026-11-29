/**
 * 高波次渲染 soak：快速推波到 w20，怪最多的时候盯 __lastRenderErr。
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const SECONDS = Number(process.argv[3] || 200);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on("pageerror", (e) => logs.push("PAGEERR " + e.message));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") logs.push(`[${m.type()}] ${m.text()}`);
});

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });

await page.evaluate(() => {
  const w = window.__world;
  w.meta.daohen = 9999;
  w.startRun("tulingzi");
  w.startWave(1);
  window.__auto = setInterval(() => {
    if (!w.player) return;
    const t = performance.now() / 1000;
    w.player.vx = Math.cos(t * 0.7) * 260;
    w.player.vy = Math.sin(t * 0.7) * 260;
    w.player.hp = w.player.maxHp;
  }, 16);
});

const t0 = Date.now();
let err = null;
let maxEnemies = 0;
while (Date.now() - t0 < SECONDS * 1000) {
  const s = await page.evaluate(() => {
    const w = window.__world;
    if (w.phase === "shop") w.continueFromShop();
    else if (w.phase === "insight") w.chooseInsight(0);
    else if (w.phase === "wave") w.timeLeft = Math.min(w.timeLeft, 1.2);
    return {
      wave: w.wave,
      phase: w.phase,
      enemies: w.enemies.length,
      e: window.__lastRenderErr || null,
    };
  });
  maxEnemies = Math.max(maxEnemies, s.enemies);
  if (s.e && !err) {
    err = { wave: s.wave, enemies: s.enemies, ...s.e };
    await page.screenshot({ path: `.sim/black/err-w${s.wave}.png` });
    break;
  }
  await page.waitForTimeout(1500);
}

const last = await page.evaluate(() => ({
  wave: window.__world.wave,
  phase: window.__world.phase,
  fps: window.__qualityState ? window.__qualityState() : null,
}));
console.log("last:", JSON.stringify(last), "maxEnemies:", maxEnemies);
console.log("renderErr:", err ? JSON.stringify(err, null, 2) : "none");
console.log("logs:", logs.length ? logs.slice(-6) : "none");
await browser.close();
