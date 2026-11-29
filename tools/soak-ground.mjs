/**
 * 跑机：真实游戏循环连跑 2 分钟，中途用 CPU 限速逼出自动降档，再放开看能否升回。
 * 全程采样地面独立色数 —— 这是"地图变黑"的判据：砖纹理在 ⇒ 色数 ≥ 8；被整层省掉 ⇒ 掉到 1~2。
 * 用法：node tools/soak-ground.mjs [url]
 */
import playwright from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2000);

await page.evaluate(() => {
  const w = window.__world;
  w.startRun("qingshuang");
  // 跑机不为了赢，只为看画面：把血拉厚，避免中途进结算
  w.player.maxHp = 1e7;
  w.player.hp = 1e7;
  // 坊市/灵窍冒出来就自动点掉，让循环一直停在战斗画面上
  window.__auto = setInterval(() => {
    if (w.phase === "shop") w.continueFromShop();
    else if (w.phase === "insight") w.chooseInsight(0);
    if (w.player) w.player.hp = Math.max(w.player.hp, w.player.maxHp * 0.5);
  }, 700);
});

const cdp = await page.context().newCDPSession(page);
const probe = () =>
  page.evaluate(() => {
    const src = document.getElementById("game");
    const c = src.getContext("2d");
    const W = 480;
    const H = 300;
    const d = c.getImageData(Math.round(src.width * 0.5 - W / 2), Math.round(src.height * 0.5 - H / 2), W, H);
    const px = d.data;
    const corner = [];
    for (const [ox, oy] of [[0, 0], [W - 80, 0], [0, H - 60], [W - 80, H - 60]]) {
      for (let y = oy; y < oy + 60; y += 2) {
        for (let x = ox; x < ox + 80; x += 2) {
          const i = (y * W + x) * 4;
          corner.push((px[i] >> 2) + "," + (px[i + 1] >> 2) + "," + (px[i + 2] >> 2));
        }
      }
    }
    const colors = new Set(corner).size;
    const w = window.__world;
    return {
      colors: w.phase === "wave" ? colors : 999, // 非战斗画面（坊市/结算）不参与地面判据
      wave: w.wave,
      enemies: w.enemies.length,
      hp: Math.round(w.player.hp),
      phase: w.phase,
    };
  });

const log = [];
const record = async (tag) => {
  const d = await probe();
  log.push({ tag, ...d });
  console.log(
    `${tag.padEnd(22)} 地面色 ${String(d.colors).padStart(3)}  波次 ${d.wave}  妖物 ${String(d.enemies).padStart(3)}  hp ${d.hp}  ${d.phase}`,
  );
};

// 真按键移动，让画面按正常游戏节奏推进（世界滚动 + 相机 clamp 都跑到）
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};

await record("开局");
await hold("KeyA", 8000);
await record("走动 8s");
await hold("KeyD", 8000);
await record("走动 16s");

console.log("--- CPU 限速 x8：逼出自动降档 ---");
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
await page.waitForTimeout(45000);
await record("限速 45s（应已降档）");

console.log("--- 解除限速：看能否自动升回 ---");
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
for (let i = 0; i < 4; i++) {
  await page.waitForTimeout(15000);
  await record(`解除后 ${15 * (i + 1)}s`);
}

await page.screenshot({ path: "docs/m24-soak.png" });

const worst = Math.min(...log.map((x) => x.colors));
const ok = worst >= 8 && !errs.length;
console.log(`\n最低地面色数 ${worst} → ${ok ? "PASS（全程地面砖纹理都在）" : "FAIL（出现过地面成黑底）"}`);
await browser.close();
if (!ok) process.exitCode = 1;
