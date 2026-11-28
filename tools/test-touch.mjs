/**
 * 触屏摇杆冒烟：手机视口下按住拖动应该带着道体走，松手立刻停；鼠标不触发摇杆。
 * 用法：node tools/test-touch.mjs [url]
 */
import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();

let pass = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
  if (ok) pass += 1;
};

const errs = [];

const page = await browser.newPage({
  viewport: { width: 844, height: 390 },
  hasTouch: true,
});
page.on("pageerror", (e) => errs.push(`PAGEERR ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errs.push(`CONSOLE ${m.text()}`);
});

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world && !!window.__input, { timeout: 20000 });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => !!window.__world && !!window.__input, { timeout: 20000 });
await page.waitForTimeout(400);

// 开局进战斗：走正规流程（startRun → continueFromShop），不直接改 phase，
// 直接改 phase 会跳过 startWave，主循环会卡在半初始化状态
const start = await page.evaluate(() => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.continueFromShop();
  w.enemies = [];
  w.loot = [];
  w.spawnTimer = 99;
  return { x: w.player.x, y: w.player.y, dir: window.__input(), view: window.__view(), phase: w.phase };
});
check("开局进战斗", start.phase === "wave" && start.dir.x === 0 && start.dir.y === 0, `phase ${start.phase} dir ${start.dir.x},${start.dir.y}`);
check("手机视口是紧凑 HUD", start.view.hudK === 1, `hudK ${start.view.hudK}`);

const canvas = await page.$("#game");
const fire = (type, x, y, pointerType = "touch") =>
  canvas.dispatchEvent(type, {
    pointerType,
    pointerId: 7,
    isPrimary: true,
    button: 0,
    buttons: 1,
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
  });

// 1) 触摸按下 + 往右拖 52px：右移
await fire("pointerdown", 420, 200);
await fire("pointermove", 472, 200);
const right = await page.evaluate(() => {
  const w = window.__world;
  const from = w.player.x;
  return new Promise((resolve) => {
    setTimeout(() => resolve({ dir: window.__input(), from, to: w.player.x }), 300);
  });
});
check("触摸右拖 → 方向朝右", right.dir.x > 0.5 && Math.abs(right.dir.y) < 0.2, `dir ${right.dir.x.toFixed(2)},${right.dir.y.toFixed(2)}`);
check("触摸右拖 → 道体真的右移", right.to > right.from + 10, `x ${Math.round(right.from)}→${Math.round(right.to)}`);

// 2) 松手：方向归零，人停下（只可能被惯性余量推动几像素）
await fire("pointerup", 472, 200);
const released = await page.evaluate(() => {
  const w = window.__world;
  return new Promise((resolve) => {
    setTimeout(() => {
      const a = w.player.x;
      setTimeout(() => resolve({ dir: window.__input(), a, b: w.player.x }), 220);
    }, 60);
  });
});
check("松手方向归零", Math.abs(released.dir.x) < 1e-6 && Math.abs(released.dir.y) < 1e-6, `dir ${released.dir.x},${released.dir.y}`);
check("松手后道体停下", Math.abs(released.b - released.a) < 2, `x ${Math.round(released.a)}→${Math.round(released.b)}`);

// 3) 往上拖：方向朝上
await fire("pointerdown", 420, 200);
await fire("pointermove", 420, 148);
const up = await page.evaluate(() => window.__input());
check("触摸上拖 → 方向朝上", up.y < -0.5 && Math.abs(up.x) < 0.2, `dir ${up.x.toFixed(2)},${up.y.toFixed(2)}`);
await fire("pointerup", 420, 148);

// 4) 鼠标按下拖动不该激活摇杆（桌面端点界面时不能顺手把人推走）
await fire("pointerdown", 420, 200, "mouse");
await fire("pointermove", 472, 200, "mouse");
const mouse = await page.evaluate(() => window.__input());
check("鼠标不触发摇杆", Math.abs(mouse.x) < 1e-6 && Math.abs(mouse.y) < 1e-6, `dir ${mouse.x},${mouse.y}`);
await fire("pointerup", 472, 200, "mouse");

// 5) 摇杆视觉状态：按下时出现、松手时消失
await fire("pointerdown", 420, 200);
await fire("pointermove", 470, 230);
const visualOn = await page.evaluate(() => window.__stick());
check("摇杆视觉出现", visualOn.active === true, `active ${visualOn.active} dx ${visualOn.dx}`);
await fire("pointerup", 470, 230);
const visualOff = await page.evaluate(() => window.__stick());
check("摇杆视觉消失", visualOff.active === false, `active ${visualOff.active}`);

await page.close();
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
if (errs.length === 0) console.log(`${pass} 项 PASS`);
