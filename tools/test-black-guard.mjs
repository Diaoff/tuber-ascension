/** 画布自愈回归：canvas 尺寸被清成 0 后能不能自己长回来，__diag 是否报得清楚 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const warns = [];
page.on("console", (m) => {
  if (m.type() === "warning" || m.type() === "error") warns.push(`[${m.type()}] ${m.text()}`);
});
page.on("pageerror", (e) => warns.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });
await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(3);
});
await page.waitForTimeout(1200);

const base = await page.evaluate(() => window.__diag());
console.log("baseline art:", JSON.stringify(base.art), "main:", JSON.stringify(base.main));

// 把主画布尺寸清成 0，模拟窗口被压到 0
await page.evaluate(() => {
  const c = document.getElementById("game");
  c.width = 0;
  c.height = 0;
});
await page.waitForTimeout(500);
const after = await page.evaluate(() => window.__diag());
console.log("after zero:", JSON.stringify(after.canvas), "art:", JSON.stringify(after.art));

// 手动清屏并涂黑，确认下一帧照常重绘
await page.evaluate(() => {
  const c = document.getElementById("game").getContext("2d");
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#000";
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
});
await page.waitForTimeout(300);
const colors = await page.evaluate(() => {
  const c = document.getElementById("game").getContext("2d");
  const d = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
  const set = new Set();
  let lum = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4 * 53) {
    set.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
    lum += (d[i] + d[i + 1] + d[i + 2]) / 3;
    n++;
  }
  return { colors: set.size, lum: Math.round(lum / n) };
});
console.log("after paint-black:", JSON.stringify(colors), colors.colors > 20 ? "PASS 自愈重绘" : "FAIL 仍是黑");

// __nudge 可用
const nudged = await page.evaluate(() => {
  window.__nudge();
  return window.__diag().canvas;
});
console.log("nudge:", JSON.stringify(nudged));

console.log("warns:", warns.length ? warns.slice(-6) : "none");
await page.screenshot({ path: ".sim/black/selfheal.png" });
await browser.close();
