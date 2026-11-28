/**
 * 视口实拍：手机横屏 / 21:9 超宽 / 手机竖屏提示。
 * 用法：node tools/shot-view.mjs phone|ultra|rotate [url]
 */
import { chromium } from "playwright";

const mode = process.argv[2] || "phone";
const URL = process.argv[3] || "http://localhost:5174/";

const SIZES = {
  phone: { width: 844, height: 390 },
  ultra: { width: 2560, height: 1080 },
  rotate: { width: 390, height: 844 },
};
const size = SIZES[mode];
if (!size) {
  console.error("mode 只能是 phone / ultra / rotate");
  process.exit(1);
}

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: size,
  deviceScaleFactor: 1,
  // phone 模式要带触摸：否则 matchMedia("(pointer: coarse)") 不成立，提示还是 WASD
  hasTouch: mode === "phone",
});
await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world && !!window.__view, { timeout: 20000 });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world && !!window.__view, { timeout: 20000 });
await page.waitForTimeout(900);

const info = await page.evaluate(async (mode) => {
  const w = window.__world;
  if (mode === "rotate") {
    // 竖屏：世界是停的，画面被遮罩盖住，什么都不用摆
    return { view: window.__view(), phase: w.phase };
  }
  const { WEAPONS, ENEMIES } = await import("/src/config.ts");
  w.setDifficulty(0);
  w.startRun("qingshuang");
  w.stats.maxHp = 300;
  w.player.hp = 300;
  const pick = (id) => WEAPONS.find((d) => d.id === id) ?? WEAPONS[0];
  w.weapons = ["frost_sword", "trinity_sword", "myriad_swords", "thunder_pearl"].map((id) => ({
    def: pick(id),
    cd: 0,
    baseId: id,
    baseName: pick(id).name,
    tier: 3,
  }));
  w.startWave(9);
  // 摆一圈敌人，让画面里不是空的
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    w.spawnAt("paper_man", w.player.x + Math.cos(a) * 190, w.player.y + Math.sin(a) * 170);
  }
  w.spawnBoss("bone_daoist");
  const b = w.enemies.find((e) => e.boss);
  if (b) b.hp = b.maxHp * 0.7;
  w.floaters = [];
  w.bursts = [];
  return {
    view: window.__view(),
    phase: w.phase,
    enemies: w.enemies.length,
    coarse: window.matchMedia("(pointer: coarse)").matches,
  };
}, mode);

await page.waitForTimeout(mode === "rotate" ? 300 : 1500);
const name = `docs/m12-view-${mode}.png`;
await page.screenshot({ path: name });
console.log(JSON.stringify(info));
console.log(name);
await browser.close();
