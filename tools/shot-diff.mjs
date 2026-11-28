/**
 * 劫数实拍：标题界面左下角六档难度，选上「3 大劫」，前两档已通关打勾
 * 用法：node tools/shot-diff.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

// 1) 标题：选上「3 大劫」，前两档已通关（打勾）
await page.evaluate(() => {
  const w = window.__world;
  w.phase = "title";
  w.meta.daohen = 640;
  w.meta.maxDiff = 2;
  w.setDifficulty(3);
});
await page.waitForTimeout(500);
await page.screenshot({ path: "docs/m8-diff-title.png" });

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved docs/m8-diff-title.png");
await browser.close();
