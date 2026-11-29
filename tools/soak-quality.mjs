/**
 * 画质自适应往返：限速逼降档 → 读 lowQ → 解除 → 确认能自己升回（这是"永久黑地图"的根因检查）
 * 用法：node tools/soak-quality.mjs [url]
 */
import playwright from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2000);

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("qingshuang");
  w.player.maxHp = 1e7;
  w.player.hp = 1e7;
  window.__auto = setInterval(() => {
    if (w.phase === "shop") w.continueFromShop();
    else if (w.phase === "insight") w.chooseInsight(0);
    if (w.player) w.player.hp = Math.max(w.player.hp, w.player.maxHp * 0.5);
  }, 700);
});

const state = () => page.evaluate(() => window.__qualityState?.() ?? null);
const ground = () =>
  page.evaluate(() => {
    const src = document.getElementById("game");
    const c = src.getContext("2d");
    const W = 480;
    const H = 300;
    const d = c.getImageData(Math.round(src.width * 0.5 - W / 2), Math.round(src.height * 0.5 - H / 2), W, H);
    const px = d.data;
    const s = new Set();
    for (let y = 0; y < 60; y += 2) {
      for (let x = 0; x < 80; x += 2) {
        const i = (y * W + x) * 4;
        s.add((px[i] >> 2) + "," + (px[i + 1] >> 2) + "," + (px[i + 2] >> 2));
      }
    }
    return s.size;
  });

const cdp = await page.context().newCDPSession(page);
console.log("基准", await state(), "地面色", await ground());

await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
await page.waitForTimeout(40000);
const lowS = await state();
console.log("限速 40s 后", lowS, "地面色", await ground());

await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
let backAt = -1;
for (let i = 1; i <= 8; i++) {
  await page.waitForTimeout(10000);
  const s = await state();
  console.log(`解除后 ${i * 10}s`, s, "地面色", await ground());
  if (!s?.lowQ && backAt < 0) backAt = i * 10;
}

const ok = lowS?.lowQ === true && backAt > 0 && !errs.length;
console.log(`\n${ok ? `PASS：降档后 ${backAt}s 内自动升回正常画质` : "FAIL：降档后没有回升"}`);
await page.screenshot({ path: "docs/m24-soak.png" });
await browser.close();
if (!ok) process.exitCode = 1;
