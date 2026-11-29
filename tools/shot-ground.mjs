/**
 * 地面复现：分别在「正常画质」与「自动降档后的低画质」各截一张中心片，
 * 再报一张地面采样统计（独立色数 / 平均亮度），用来判断"变黑"到底是掉了什么。
 * 用法：node tools/shot-ground.mjs [url]
 */
import playwright from "playwright";
import fs from "node:fs";

const URL = process.argv[2] || "http://localhost:5174/";
const { chromium } = playwright;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push("PAGEERR " + e.message));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, null, { timeout: 20000 });
await page.waitForTimeout(2400);

await page.evaluate(async () => {
  const w = window.__world;
  w.startRun("tulingzi");
  w.startWave(16);
  w.enemies = [];
  w.update = () => {};
  w.floaters = [];
  w.bursts = [];
  w.shake = 0;
});

const grab = async (tag) => {
  await page.waitForTimeout(300);
  return page.evaluate((t) => {
    const src = document.getElementById("game");
    const d = src
      .getContext("2d")
      .getImageData(Math.round(src.width * 0.5 - 240), Math.round(src.height * 0.5 - 150), 480, 300);
    const px = d.data;
    const set = new Set();
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      set.add((px[i] >> 2) + "," + (px[i + 1] >> 2) + "," + (px[i + 2] >> 2));
      sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
    }
    // 只取画面四角的地面（避开中间的主角与妖物）
    const W = 480;
    const H = 300;
    const corner = [];
    for (const [ox, oy] of [[0, 0], [W - 80, 0], [0, H - 60], [W - 80, H - 60]]) {
      for (let y = oy; y < oy + 60; y += 2) {
        for (let x = ox; x < ox + 80; x += 2) {
          const i = (y * W + x) * 4;
          corner.push([px[i], px[i + 1], px[i + 2]]);
        }
      }
    }
    const cs = new Set(corner.map((c) => (c[0] >> 2) + "," + (c[1] >> 2) + "," + (c[2] >> 2)));
    const cAvg = corner.reduce((a, c) => a + (c[0] + c[1] + c[2]) / 3, 0) / corner.length;
    const shot = (() => {
      const cut = document.createElement("canvas");
      const K = 2;
      cut.width = 480 * K;
      cut.height = 300 * K;
      const c = cut.getContext("2d");
      c.imageSmoothingEnabled = false;
      c.drawImage(src, Math.round(src.width * 0.5 - 240), Math.round(src.height * 0.5 - 150), 480, 300, 0, 0, cut.width, cut.height);
      return cut.toDataURL("image/png");
    })();
    return { tag: t, colors: set.size, brightness: +(sum / (px.length / 4)).toFixed(1), groundColors: cs.size, groundAvg: +cAvg.toFixed(1), shot };
  }, tag);
};

const normal = await grab("正常画质");
await page.evaluate(() => window.__setQuality?.(true));
const low = await grab("低画质（自动降档后）");
await page.evaluate(() => window.__setQuality?.(false));

const strip = (d) =>
  `<div><div style="color:#c9b892;font-size:15px;margin:0 0 6px 2px">${d.tag}　地面独立色 ${d.groundColors}　地面均亮 ${d.groundAvg}　全片均亮 ${d.brightness}</div>` +
  `<img src="${d.shot}" style="display:block;border:1px solid #2a2620"></div>`;

await page.setContent(`<body style="margin:0;background:#12100e;font-family:'Microsoft YaHei',sans-serif">
<div style="display:flex;gap:14px;padding:16px">${strip(normal)}${strip(low)}</div>
<div style="color:#7d7568;font-size:13px;padding:0 18px 14px">判据：地面独立色数掉到个位数且均亮 &lt; 40，就说明砖纹理被整层省掉了，画面只剩暗底</div>
</body>`);
await page.screenshot({ path: "docs/m24-ground.png", fullPage: true });
await browser.close();
console.log(errs.length ? errs.join("\n") : "NO_ERRORS");
console.log(JSON.stringify({ normal, low }, (k, v) => (k === "shot" ? undefined : v), 1));
