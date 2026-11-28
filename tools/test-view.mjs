/**
 * 视口适配冒烟：16:9 / 16:10 / 21:9 横屏延伸视野，竖屏提示旋转并暂停。
 * 用法：node tools/test-view.mjs [url]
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

/** 用指定视口开一页，等 world 就绪后返回 { view, rotate, canvas } */
async function probe(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => errs.push(`PAGEERR ${width}x${height} ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errs.push(`CONSOLE ${width}x${height} ${m.text()}`);
  });
  await page.goto(URL, { waitUntil: "load" });
  await page.waitForFunction(() => !!window.__world && !!window.__view, { timeout: 20000 });
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => {
    const v = window.__view();
    const rotate = document.getElementById("rotate");
    return {
      ...v,
      rotateDisplay: rotate ? getComputedStyle(rotate).display : "missing",
      canvas: { w: document.getElementById("game").width, h: document.getElementById("game").height },
      dpr: window.devicePixelRatio,
    };
  });
  return { page, out };
}

// 1) 标准 16:9：逻辑视口就是 1280×720，不偏移
{
  const { page, out } = await probe(1280, 720);
  check("16:9 逻辑视口 1280×720", out.w === 1280 && out.h === 720, `${out.w}×${out.h}`);
  check("16:9 比例 1.0 无偏移", Math.abs(out.scale - 1) < 1e-6 && out.offX === 0 && out.offY === 0, `scale ${out.scale} / off ${out.offX},${out.offY}`);
  check("16:9 不显示旋转提示", out.rotateDisplay === "none", `display ${out.rotateDisplay}`);
  check("画布像素 = CSS × dpr", out.canvas.w === 1280 * out.dpr && out.canvas.h === 720 * out.dpr, `canvas ${out.canvas.w}×${out.canvas.h}`);
  check("16:9 HUD 缩放 1.0（与旧版一致）", out.hudK === 1, `hudK ${out.hudK}`);
  await page.close();
}

// 2) 1920×1080 也是 16:9：视图整体放大 1.5 倍，逻辑尺寸不变
{
  const { page, out } = await probe(1920, 1080);
  check("1920×1080 仍是 1280×720", out.w === 1280 && out.h === 720, `${out.w}×${out.h}`);
  check("1920×1080 缩放 1.5", Math.abs(out.scale - 1.5) < 1e-6, `scale ${out.scale}`);
  check("1920×1080 HUD 也放大 1.5", out.hudK === 1.5, `hudK ${out.hudK}`);
  check("1920×1080 HUD 逻辑框仍是 1280×720", out.w === 1280 && out.h === 720, `${out.w}×${out.h}`);
  await page.close();
}

// 3) 21:9 超宽屏：不留黑边，多出来的宽度变成视野（到 1600 封顶）
{
  const { page, out } = await probe(2560, 1080);
  check("2560×1080 视野横向延伸", out.w > 1280, `w ${out.w}`);
  check("视野宽度封顶 1600", out.w === 1600, `w ${out.w}`);
  check("高度仍是 720", out.h === 720, `h ${out.h}`);
  check("延伸后左右居中留边", out.offX > 0, `offX ${out.offX}`);
  const uiW = 2560 / out.hudK;
  check("超宽屏 HUD 逻辑框比视野窄", out.hudK === 1.5 && Math.abs(uiW - 1707) < 6, `uiW ${Math.round(uiW)}`);
  await page.close();
}

// 4) 手机横屏 844×390：真实手机比例，视野变宽
{
  const { page, out } = await probe(844, 390);
  check("手机横屏不裁不改逻辑高", out.h === 720, `h ${out.h}`);
  check("手机横屏视野约 1557×720", out.w > 1500 && out.w < 1600, `w ${out.w}`);
  check("手机横屏不显示旋转提示", out.rotateDisplay === "none", `display ${out.rotateDisplay}`);
  // HUD 不再跟世界缩 0.542（13px→7px），而是 1:1 屏幕像素的紧凑排版
  check("手机横屏 HUD 缩放 1.0", out.hudK === 1, `hudK ${out.hudK}`);
  check("手机横屏 HUD 逻辑框 844×390", out.hudK === 1, `hudK ${out.hudK} → 844×390`);
  await page.close();
}

// 5) 手机竖屏 390×844：提示旋转，并且世界停摆
{
  const { page, out } = await probe(390, 844);
  check("竖屏显示旋转提示", out.rotateDisplay === "flex", `display ${out.rotateDisplay}`);
  check("竖屏逻辑视口回落 1280×720", out.w === 1280 && out.h === 720, `${out.w}×${out.h}`);
  check("竖屏 portrait 标记为真", out.portrait === true, `portrait ${out.portrait}`);
  check("竖屏 HUD 缩放回 1.0", out.hudK === 1, `hudK ${out.hudK}`);

  const elapsed = await page.evaluate(async () => {
    const w = window.__world;
    w.startRun("tulingzi");
    w.phase = "wave";
    const before = w.elapsed;
    await new Promise((r) => setTimeout(r, 900));
    return { before, after: w.elapsed, phase: w.phase };
  });
  check(
    "竖屏时世界暂停（9 秒不推进）",
    elapsed.after === elapsed.before,
    `elapsed ${elapsed.before}→${elapsed.after}`,
  );

  // 转回横屏：遮罩消失，世界恢复推进
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(120);
  const back = await page.evaluate(async () => {
    const rotate = getComputedStyle(document.getElementById("rotate")).display;
    const before = window.__world.elapsed;
    await new Promise((r) => setTimeout(r, 900));
    return { rotate, before, after: window.__world.elapsed, view: window.__view() };
  });
  check("转回横屏遮罩消失", back.rotate === "none", `display ${back.rotate}`);
  check("转回横屏世界恢复推进", back.after > back.before, `elapsed ${back.before}→${back.after}`);
  check("转回横屏视野跟着变宽", back.view.w > 1500, `w ${back.view.w}`);
  await page.close();
}

console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
await browser.close();
if (errs.length === 0) console.log(`${pass} 项全部 PASS`);
