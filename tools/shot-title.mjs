/**
 * 选角界面分页实拍：第 1 页（三个默认道体）与第 4 页（白狐/诸葛可用性）
 * 用法：node tools/shot-title.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

// 标题界面：直接点一下「重新开始」到 title 需要走完一局，这里改世界状态
await page.evaluate(() => {
  const w = window.__world;
  w.phase = "title";
  w.meta.daohen = 150; // 解锁白狐（120）与诸葛（150），好一眼看到两种状态
  w.meta.runs = 6;
  w.meta.wins = 2;
  w.meta.best = 18;
});

await page.waitForTimeout(300);
await page.screenshot({ path: "docs/m7-title-p1.png" });

for (let i = 0; i < 3; i++) {
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(160);
}
await page.waitForTimeout(240);
await page.screenshot({ path: "docs/m7-title-p4.png" });

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved docs/m7-title-p1.png / docs/m7-title-p4.png");
await browser.close();
