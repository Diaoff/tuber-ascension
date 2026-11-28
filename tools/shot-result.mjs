/**
 * 结算界面实拍：通关（八劫已渡）与阵亡（道体崩解）各一张。
 * 用法：node tools/shot-result.mjs [url] [--win|--dead] [--phone]
 *   --phone 用 844×390 触屏视口，拍紧凑版结算（HUD 1:1 屏幕像素那一套）
 */
import { chromium } from "playwright";

const URL = process.argv.find((a) => a.startsWith("http")) || "http://localhost:5174/";
const mode = process.argv.includes("--dead") ? "dead" : "win";
const phone = process.argv.includes("--phone");
const outName = phone ? `docs/m13-result-phone.png` : `docs/m11-result-${mode}.png`;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: phone ? { width: 844, height: 390 } : { width: 1440, height: 900 },
  hasTouch: phone,
});
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(900);

const info = await page.evaluate(async (mode) => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.update = () => {};
  w.phase = "title";
  w.setDifficulty(3);
  w.meta.daohen = 999;
  w.startRun("qingshuang");
  w.stats.maxHp = 200;
  w.player.hp = 200;
  w.startWave(20);

  // 摆一套像样的阵容：三件高阶 + 一件低阶
  const pick = (id) => WEAPONS.find((d) => d.id === id) ?? WEAPONS[0];
  w.weapons = [
    { def: pick("frost_sword"), cd: 0, baseId: "frost_sword", baseName: "青霜剑", tier: 4 },
    { def: pick("trinity_sword"), cd: 0, baseId: "trinity_sword", baseName: "三才剑", tier: 3 },
    { def: pick("myriad_swords"), cd: 0, baseId: "myriad_swords", baseName: "万剑符", tier: 5 },
    { def: pick("thunder_pearl"), cd: 0, baseId: "thunder_pearl", baseName: "雷珠", tier: 2 },
  ];
  w.insightPicks = ["淬体", "归元", "灵台清明", "剑心通明"];
  // 冻结后飘字不会自己消失，「破境 · 化神」会一直挂在结算面板上
  w.floaters = [];
  w.bursts = [];
  w.kills = mode === "win" ? 4217 : 1830;
  w.totalDamage = 5.6e6;
  w.elapsed = mode === "win" ? 646.3 : 412.7;
  w.material = 268;
  w.lastGain = mode === "win" ? 1520 : 212;
  w.bossSlain =
    mode === "win"
      ? ["白骨道人", "千年蜈蚣", "血魔老祖", "雷劫化身"]
      : ["白骨道人", "千年蜈蚣"];

  if (mode === "win") {
    w.phase = "win";
  } else {
    w.wave = 15;
    w.bossEscaped = false;
    w.player.hp = 0;
    w.phase = "dead";
  }
  return { phase: w.phase, wave: w.wave, slain: w.bossSlain.length };
}, mode);

console.log(JSON.stringify(info));
await page.waitForTimeout(600);
await page.screenshot({ path: outName });
console.log(outName);
await browser.close();
