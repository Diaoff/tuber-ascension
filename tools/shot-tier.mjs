/**
 * 品阶斩光对比：同一件桃木剑的凡→道五阶同屏各斩一刀
 * 用法：node tools/shot-tier.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m5-tier.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERR", e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
});

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(9);
  w.enemies = [];
  w.bossTimer = 0;
  w.floaters = [];
  w.bursts = [];
  w.slashes = [];
  w.shake = 0;

  const px = w.player.x;
  const py = w.player.y;
  const NAMES = ["凡品", "灵品", "宝品", "仙品", "道品"];
  // 直接塞斩光条目：不进伤害结算，画面里只剩「品阶差」这一个变量
  [-90, -45, 0, 45, 90].forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const tier = i + 1;
    const reach = 150;
    w.slashes.push({
      x1: px,
      y1: py,
      x2: px + Math.cos(a) * reach,
      y2: py + Math.sin(a) * reach,
      life: 999,
      maxLife: 999,
      crit: false,
      color: "#8fe0a0",
      weight: 1,
      tier,
    });
    w.floaters.push({
      x: px + Math.cos(a) * (reach + 74),
      y: py + Math.sin(a) * (reach + 70),
      vy: 0,
      text: NAMES[i],
      color: "#dfeee1",
      life: 999,
      maxLife: 999,
      size: 15,
    });
  });
});

await page.waitForTimeout(700);
await page.screenshot({ path: OUT });
console.log("saved", OUT);
await browser.close();
