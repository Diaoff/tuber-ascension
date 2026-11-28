/**
 * 新补三件剑的斩光对比：逐月剑（水，宝品）、疾风剑（木，仙品）、太虚剑（金，道品，直线贯通）
 * 用法：node tools/shot-newswords.mjs [url] [out]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const OUT = process.argv[3] || "docs/m6-swords.png";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForTimeout(2600);

await page.evaluate(async () => {
  const { WEAPONS } = await import("/src/config.ts");
  const w = window.__world;
  w.update = () => {};
  w.startRun("qingshuang");
  w.startWave(15);
  w.enemies = [];
  w.bossTimer = 0;

  const plan = [
    { id: "zhuyue_sword", ang: -1.05 },
    { id: "gale_sword", ang: -0.1 },
    { id: "taixu_sword", ang: 1.15 },
  ];

  const made = [];
  for (const p of plan) {
    const def = WEAPONS.find((x) => x.id === p.id);
    if (!def) continue;
    const inst = { def, cd: 0, baseId: def.id, baseName: def.name, tier: def.tier };
    made.push(inst);
    w.weapons = [inst];
    w.enemies = [];
    const cos = Math.cos(p.ang);
    const sin = Math.sin(p.ang);
    // 主目标 + 身后一只：太虚剑的贯通光需要后面真的站人
    w.spawnAt("mountain_imp", w.player.x + cos * 150, w.player.y + sin * 150);
    w.spawnAt("mountain_imp", w.player.x + cos * 215, w.player.y + sin * 215);
    w.updateWeapon(inst, 0.016);
  }
  w.weapons = made;

  w.floaters = [];
  w.bursts = [];
  w.shake = 0;
});

await page.waitForTimeout(600);
await page.screenshot({ path: OUT });
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log("saved " + OUT);
await browser.close();
