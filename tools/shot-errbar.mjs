/** 拍一张「渲染异常红条」示意，供文档留证 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });
await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(3);
});
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const w = window.__world;
  window.__saved = w.enemies;
  w.enemies = new Proxy([], {
    get(t, k) {
      if (k === Symbol.iterator) throw new Error("enemies 迭代失败（人为注入，用于演示）");
      return t[k];
    },
  });
});
await page.waitForTimeout(400);
await page.screenshot({ path: "docs/m23-errbar.png" });
await page.evaluate(() => (window.__world.enemies = window.__saved));
await browser.close();
console.log("saved docs/m23-errbar.png");
