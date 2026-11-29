import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const items = [
  { name: "qingshuang", label: "青霜 道体", S: 32 },
  { name: "fox", label: "赤狐妖", S: 40 },
  { name: "bone", label: "白骨道人", S: 56 },
];

const payload = items.map((it) => ({
  ...it,
  b64: fs.readFileSync(path.join(".sim/art", it.name + ".png")).toString("base64"),
}));

const hex = (c) => "#" + c.map((v) => Math.min(255, Math.max(0, v)).toString(16).padStart(2, "0")).join("");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto("about:blank");

const out = await page.evaluate(async ({ payload }) => {
  const load = (b64) =>
    new Promise((ok, bad) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = bad;
      img.src = "data:image/png;base64," + b64;
    });

  const results = [];

  for (const it of payload) {
    const img = await load(it.b64);
    const W = img.width;
    const H = img.height;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const src = cx.getImageData(0, 0, W, H);

    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const a = src.data[(y * W + x) * 4 + 3];
        if (a > 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;

    const px = (fx, fy) => {
      const ix = Math.min(W - 1, Math.max(0, Math.round(x0 + fx)));
      const iy = Math.min(H - 1, Math.max(0, Math.round(y0 + fy)));
      const o = (iy * W + ix) * 4;
      return [src.data[o], src.data[o + 1], src.data[o + 2], src.data[o + 3]];
    };

    const S = it.S;
    const cell = bw / S, cellY = bh / S;
    const grid = [];
    const counts = new Map();

    for (let gy = 0; gy < S; gy++) {
      const row = [];
      for (let gx = 0; gx < S; gx++) {
        let opaque = 0, total = 0;
        const local = new Map();
        const step = Math.max(1, Math.floor(Math.min(cell, cellY) / 26));
        for (let yy = 0; yy < cellY; yy += step) {
          for (let xx = 0; xx < cell; xx += step) {
            total++;
            const c = px(gx * cell + xx, gy * cellY + yy);
            if (c[3] > 110) {
              opaque++;
              const k = `${Math.round(c[0] / 16) * 16},${Math.round(c[1] / 16) * 16},${Math.round(c[2] / 16) * 16}`;
              local.set(k, (local.get(k) ?? 0) + 1);
            }
          }
        }
        // 暗像素（描边）单独统计：格子边缘常有黑边，会被亮色淹没
        let dark = 0;
        for (let yy = 0; yy < cellY; yy += step) {
          for (let xx = 0; xx < cell; xx += step) {
            const c = px(gx * cell + xx, gy * cellY + yy);
            if (c[3] > 110 && c[0] + c[1] + c[2] < 150) dark++;
          }
        }
        if (opaque / total < 0.45) {
          row.push([0, 0, 0, 0]);
          continue;
        }
        let pick = null;
        if (dark / opaque > 0.62) {
          pick = [34, 26, 28];
        } else {
          const best = [...local.entries()].sort((a, b) => b[1] - a[1])[0];
          pick = best[0].split(",").map(Number);
        }
        row.push([pick[0], pick[1], pick[2], 255]);
        const k = `${pick[0]},${pick[1]},${pick[2]}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      grid.push(row);
    }

    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map((e) => e[0].split(",").map(Number));

    const nearest = (c) => {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < top.length; i++) {
        const d = (top[i][0] - c[0]) ** 2 + (top[i][1] - c[1]) ** 2 + (top[i][2] - c[2]) ** 2;
        if (d < bd) { bd = d; bi = i; }
      }
      return top[bi];
    };

    const canvas = document.createElement("canvas");
    canvas.width = S;
    canvas.height = S;
    const g2 = canvas.getContext("2d");
    const id = g2.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const c = grid[y][x];
        const o = (y * S + x) * 4;
        if (c[3] === 0) { id.data[o + 3] = 0; continue; }
        const q = nearest(c);
        id.data[o] = q[0];
        id.data[o + 1] = q[1];
        id.data[o + 2] = q[2];
        id.data[o + 3] = 255;
      }
    }
    g2.putImageData(id, 0, 0);

    results.push({ name: it.name, label: it.label, S, src: canvas.toDataURL("image/png"), palette: top });
  }

  // 对比板：每个素材一格，大图 ×6 + 游戏内尺寸 ×2 小图 + 调色板
  const SC = 6;
  const cells = results.map((r) => ({ r, w: r.S * SC + 56 }));
  const maxSide = Math.max(...results.map((r) => r.S * SC));
  const width = cells.reduce((a, c) => a + c.w, 0) + 20;
  const height = 20 + maxSide + 16 + 190;
  const board = document.createElement("canvas");
  board.width = width;
  board.height = height;
  const bx = board.getContext("2d");
  bx.fillStyle = "#14161c";
  bx.fillRect(0, 0, width, height);

  let ox = 20;
  for (const { r, w } of cells) {
    const side = r.S * SC;
    const im = await load(r.src.split(",")[1]);
    bx.fillStyle = "#1b1f28";
    bx.fillRect(ox, 20, w - 16, maxSide + 16);
    bx.strokeStyle = "#2a3140";
    bx.lineWidth = 1;
    bx.strokeRect(ox, 20, w - 16, maxSide + 16);
    bx.imageSmoothingEnabled = false;
    bx.drawImage(im, ox + (w - 16 - side) / 2, 20 + (maxSide + 16 - side) / 2, side, side);

    const small = r.S * 2;
    const sy = 20 + maxSide + 16 + 12;
    bx.fillStyle = "#1b1f28";
    bx.fillRect(ox + 6, sy, small + 8, small + 8);
    bx.drawImage(im, ox + 10, sy + 4, small, small);

    bx.fillStyle = "#c8d2e0";
    bx.font = "20px ui-monospace, Consolas, monospace";
    bx.fillText(`${r.label} ${r.S}×${r.S}`, ox + small + 24, sy + 20);
    bx.fillStyle = "#7f8aa0";
    bx.font = "15px ui-monospace, Consolas, monospace";
    bx.fillText("游戏内 2×", ox + small + 24, sy + 44);

    const sw = 22;
    for (let k = 0; k < r.palette.length; k++) {
      const c = r.palette[k];
      bx.fillStyle = "rgb(" + c.join(",") + ")";
      bx.fillRect(ox + small + 24 + k * (sw + 5), sy + 56, sw, sw);
    }
    ox += w;
  }
  return { results, board: board.toDataURL("image/png") };
}, { payload });

await browser.close();

fs.mkdirSync(".sim/art/px", { recursive: true });
for (const r of out.results) {
  const b64 = r.src.split(",")[1];
  fs.writeFileSync(path.join(".sim/art/px", r.name + ".png"), Buffer.from(b64, "base64"));
  console.log(r.name, r.S + "x" + r.S, r.palette.map(hex).join(" "));
}
fs.writeFileSync("docs/m28-art-px.png", Buffer.from(out.board.split(",")[1], "base64"));
console.log("board ok");
