/**
 * 走步帧验证：场上妖物 speed 归零（位置不动），只让时间走，
 * 连拍 6 帧到 .sim/walk-*.png，交给 PowerShell 拼成横向条带——两张之间只该有动画差异。
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
mkdirSync(".sim", { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });
await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(3);
});
await page.waitForTimeout(1500);

const n = await page.evaluate(() => {
  const w = window.__world;
  const p = w.player;
  w.enemies.forEach((e, i) => {
    e.x = p.x + 170 + i * 96;
    e.y = p.y - 40;
    e.speed = 0;
    e.windup = 0;
    e.dashT = 0;
    e.kx = 0;
    e.ky = 0;
    e.hp = 9999;
    e.maxHp = 9999;
  });
  return w.enemies.length;
});
console.log("enemies frozen:", n);

const clip = { x: 820, y: 320, width: 300, height: 150 };
for (let i = 0; i < 6; i++) {
  await page.screenshot({ path: `.sim/walk-${i}.png`, clip });
  await page.waitForTimeout(95);
}

console.log("frames saved to .sim/walk-0..5.png", errs.length ? errs : "NO_ERRORS");
await browser.close();
