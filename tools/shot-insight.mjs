/**
 * 悟道四选一实拍：四张卡 + 稀有度保底 + 「换一批」价签。
 * 用法：node tools/shot-insight.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(800);

const info = await page.evaluate(() => {
  const w = window.__world;
  w.update = () => {};
  w.setDifficulty(0);
  w.startRun("tulingzi");
  w.wave = 6;
  w.material = 46;
  w.level = 12;
  w.xp = 30;
  w.xpNext = 256;
  w.pendingPicks = 1;
  w.insightPicks = ["淬体诀·一重", "玄元诀·一重", "罡气诀·一重", "疾手诀·一重"];
  w.insightRerollWave = 6;
  w.insightRerolls = 0;
  w.phase = "insight";
  // 重摇到出现「带代价的顿悟」，否则截不到这一轮的重点
  for (let i = 0; i < 12; i++) {
    w.rollInsights();
    if (w.insightOptions.some((o) => o.tier === 3 && o.desc.includes("，"))) break;
  }
  w.floaters = [];
  w.bursts = [];
  return {
    phase: w.phase,
    level: w.level,
    material: w.material,
    floor: w.insightFloorTier(),
    cost: w.insightRerollCost(),
    picks: w.insightOptions.map((o) => `${o.name}/${o.tier}`),
  };
});
console.log(JSON.stringify(info));

await page.waitForTimeout(500);
const out = "docs/m26-insight.png";
await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1280, height: 720 } });
await browser.close();
console.log("saved " + out);
