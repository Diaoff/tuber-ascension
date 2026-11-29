/**
 * 复现 HMR 叠加：打开页面 → 正常截图 → 触发一次 main.ts 热更新 → 再截图。
 * 若第二张塌成深色，说明 dev 热更新堆了多个 rAF 循环，各自用自己闭包里的
 * cssW/scale 抢着画，后画的（旧尺寸）盖掉前画的。
 */
import { chromium } from "playwright";
import { appendFileSync } from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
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
  w.startRun("tulingzi");
  w.startWave(3);
});
await page.waitForTimeout(1500);

const probe = async (tag) => {
  const s = await page.evaluate(() => {
    const c = document.getElementById("game").getContext("2d");
    const d = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
    const colors = new Set();
    let sum = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 53) {
      colors.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      n++;
    }
    return { colors: colors.size, lum: Math.round(sum / n), view: window.__view?.(), err: window.__lastRenderErr || null };
  });
  console.log(tag, JSON.stringify(s));
  return s;
};

await probe("before-hmr");
await page.screenshot({ path: ".sim/black/hmr-0.png" });

// 触发 HMR
appendFileSync("src/main.ts", "\n// hmr-probe\n");
await page.waitForTimeout(2500);
const after = await probe("after-hmr");
await page.screenshot({ path: ".sim/black/hmr-1.png" });

// 再触发一次
appendFileSync("src/main.ts", "// hmr-probe2\n");
await page.waitForTimeout(2500);
await probe("after-hmr2");
await page.screenshot({ path: ".sim/black/hmr-2.png" });

console.log("logs:", logs.slice(-8));
await browser.close();
