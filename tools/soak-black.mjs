/**
 * 黑屏回归：完整流程 soak（标题→战斗→坊市→悟道→图鉴→劫主），
 * 每 2s 采样 canvas 像素（唯一色数 / 平均亮度），亮度塌了就落盘当证据。
 * 用法：node tools/soak-black.mjs [url] [秒数]
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
const SECONDS = Number(process.argv[3] || 180);
mkdirSync(".sim/black", { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const bad = [];
page.on("console", (m) => {
  if (m.type() === "error") bad.push("[console.error] " + m.text());
});
page.on("pageerror", (e) => bad.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });

await page.evaluate(() => {
  window.__probe = () => {
    const c = document.getElementById("game");
    if (!c || !c.width || !c.height) return { err: "canvas-empty", w: c ? c.width : -1, h: c ? c.height : -1 };
    const ctx = c.getContext("2d");
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const colors = new Set();
    let sum = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 37) {
      colors.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      n++;
    }
    const q = window.__qualityState ? window.__qualityState() : null;
    return { colors: colors.size, lum: Math.round(sum / n), q, w: c.width, h: c.height, phase: window.__world?.phase, wave: window.__world?.wave };
  };
  window.__auto = setInterval(() => {
    const w = window.__world;
    if (!w || !w.player) return;
    const t = performance.now() / 1000;
    w.player.vx = Math.cos(t * 0.7) * 260;
    w.player.vy = Math.sin(t * 0.7) * 260;
    // 不死模式：要测的是渲染，不是能不能打过
    w.player.hp = w.player.maxHp;
  }, 16);
});

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(1);
});

const t0 = Date.now();
const rows = [];
let firstBlack = null;
const sizes = [
  [1440, 900],
  [1100, 720],
  [760, 980],
  [1440, 900],
];
let sizeIdx = 0;

while (Date.now() - t0 < SECONDS * 1000) {
  const el = Math.round((Date.now() - t0) / 1000);

  // 尺寸/DPR 往返：拖窗口、拖到另一块屏都会走这条路
  if (el > 0 && el % 40 === 0 && el % 80 !== 0) {
    sizeIdx = (sizeIdx + 1) % sizes.length;
    await page.setViewportSize({ width: sizes[sizeIdx][0], height: sizes[sizeIdx][1] });
  }

  // 阶段推进：坊市/悟道直接过，战斗推波
  await page.evaluate((el) => {
    const w = window.__world;
    if (w.phase === "shop") w.continueFromShop();
    else if (w.phase === "insight") w.chooseInsight(0);
    else if (w.phase === "wave" && el % 45 === 0) w.timeLeft = 0.01;
  }, el);

  const s = await page.evaluate(() => window.__probe());
  const dead = s.err || s.colors <= 6 || s.lum < 12;
  rows.push({ el, ...s, dead });
  if (dead && !firstBlack) {
    firstBlack = { el, s };
    await page.screenshot({ path: `.sim/black/black-${el}.png` });
  }
  await page.waitForTimeout(2000);
}

console.log("samples:", rows.length);
const picks = rows.filter((r, i) => i % 3 === 0 || r.dead);
for (const r of picks) {
  console.log(
    `t=${String(r.el).padStart(3)}s ${String(r.phase).padEnd(7)} w=${String(r.wave).padStart(2)} colors=${String(r.colors).padStart(4)} lum=${String(r.lum).padStart(3)} q=${r.q ? r.q.lowQ : "-"} ${r.dead ? "DEAD" : "ok"}`,
  );
}
console.log("firstBlack:", firstBlack ? JSON.stringify(firstBlack) : "none");
console.log("errors:", bad.length ? bad.slice(0, 10) : "none");
await browser.close();
