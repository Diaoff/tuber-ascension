/**
 * 渲染韧性回归：
 *   A. 人为让渲染抛异常（cam.x = NaN），要求 rAF 链不断、帧数继续涨、红条出现
 *   B. 人为 stop() 循环，要求看门狗 2s 内自动起搏
 *   C. 玩家坐标 NaN，要求守卫把坐标拽回场中心
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));
page.on("console", (m) => {
  if (m.type() === "error") errs.push("[console.error] " + m.text());
});

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(1);
  window.__frames = 0;
  window.__lastFn = 0;
  // 用 rAF 自己数帧，与游戏循环独立：游戏循环死了这里也还在数
  const tick = () => {
    window.__lastFn = performance.now();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // 数游戏自己的绘制次数：借 lastPaintAt 不可见，改用画布像素变化判断不可靠，
  // 这里直接读 loop 状态
});
await page.waitForTimeout(1200);

// ---- A：让渲染真的抛异常（用 Proxy 让 enemies 的迭代炸掉）
const a = await page.evaluate(async () => {
  const w = window.__world;
  window.__savedEnemies = w.enemies;
  w.enemies = new Proxy([], {
    get(t, k) {
      if (k === Symbol.iterator) throw new Error("boom: enemies 迭代失败");
      return t[k];
    },
  });
  await new Promise((r) => setTimeout(r, 500));
  return { running: window.__loop.isRunning() };
});
const bar = await page.evaluate(() => {
  const c = document.getElementById("game").getContext("2d");
  const d = c.getImageData(0, 0, 400, 30).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i + 1] < 70 && d[i + 2] < 70) red++;
  return red;
});
console.log("A 渲染异常：loop running =", a.running, " 红条像素 =", bar, "（应 >0，说明报错可见且循环未死）");

// 恢复
await page.evaluate(() => {
  const w = window.__world;
  w.enemies = window.__savedEnemies;
});
await page.waitForTimeout(800);
const recovered = await page.evaluate(() => {
  const c = document.getElementById("game").getContext("2d");
  const d = c.getImageData(0, 0, 400, 30).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i + 1] < 70 && d[i + 2] < 70) red++;
  return red;
});
console.log("A2 恢复后红条像素 =", recovered, "（应为 0）");

// ---- B：看门狗重启
await page.evaluate(() => window.__loop.stop());
const stoppedAt = await page.evaluate(() => window.__loop.isRunning());
await page.waitForTimeout(2600);
const revived = await page.evaluate(() => window.__loop.isRunning());
console.log("B 看门狗：stop 后 running =", stoppedAt, " 2.6s 后 running =", revived);

// ---- C：坐标守卫
const c = await page.evaluate(async () => {
  const w = window.__world;
  w.player.x = NaN;
  await new Promise((r) => setTimeout(r, 400));
  return { x: Math.round(w.player.x), y: Math.round(w.player.y) };
});
console.log("C 坐标守卫：player =", c.x, c.y, "（应落在场中央 1600,1000 附近）");

console.log("errors:", errs.length ? errs.slice(0, 8) : "none");
await page.screenshot({ path: ".sim/black/guard.png" });
await browser.close();
