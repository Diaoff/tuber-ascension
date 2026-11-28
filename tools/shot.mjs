/**
 * 开发用截图：启动无头 chromium 打开 dev server，抓一帧游戏画面并收集报错。
 * 用法：node tools/shot.mjs [url] [输出路径] [等待毫秒]
 */
import { chromium } from "playwright";

const url = process.argv[2] || "http://localhost:5174/";
const out = process.argv[3] || "docs/m0-shot.png";
const wait = Number(process.argv[4] || 4500);
const holdKey = process.argv[5] || "";
const forceWave = Number(process.argv[6] || 0);

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});

const errors = [];
page.on("pageerror", (e) => errors.push(`PAGEERROR ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") {
    errors.push(`${m.type().toUpperCase()} ${m.text()}`);
  }
});

await page.goto(url, { waitUntil: "load" });

if (process.env.GIVE === "1") {
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const { WEAPONS } = await import("/src/config.ts");
    const w = window.__world;
    w.weapons = [];
    for (const id of ["peach_sword", "peach_sword", "spirit_bow", "fire_talisman", "bronze_bell"]) {
      const def = WEAPONS.find((x) => x.id === id);
      if (def && w.usedSlots + def.slots <= w.slotLimit) {
        w.weapons.push({ def, cd: 0.2, baseId: def.id, baseName: def.name, tier: def.tier });
      }
    }
    if (typeof w.tryMergeAll === "function") w.tryMergeAll();
    w.startWave(6);
  });
  const chk = await page.evaluate(() => ({ wave: window.__world.wave, n: window.__world.weapons.length }));
  console.log("GIVE ->", JSON.stringify(chk));
}

if (process.env.SHOP === "1") {
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const w = window.__world;
    w.material = 42;
    w.timeLeft = 0.01;
  });
  await page.waitForTimeout(700);
}
if (forceWave) {
  await page.waitForTimeout(400);
  await page.evaluate((n) => window.__world.startWave(n), forceWave);
}
await page.waitForTimeout(Math.max(0, wait - 1600));
if (holdKey) {
  await page.keyboard.down(holdKey);
  await page.waitForTimeout(1200);
  await page.keyboard.up(holdKey);
}
await page.waitForTimeout(300);
await page.screenshot({ path: out });
await browser.close();

console.log(errors.length ? errors.join("\n") : "NO_ERRORS");
console.log("saved", out);
