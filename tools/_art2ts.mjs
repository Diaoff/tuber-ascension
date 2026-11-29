import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const jobs = [
  { file: "fox.png", key: "fox_spirit", S: 32 },
  { file: "snake.png", key: "snake_demon", S: 32 },
  { file: "ghost.png", key: "ghost_fire", S: 32 },
  { file: "paper.png", key: "paper_man", S: 32 },
  { file: "imp.png", key: "mountain_imp", S: 32 },
  { file: "scorpion.png", key: "scorpion", S: 32 },
  { file: "corpse.png", key: "corpse_puppet", S: 32 },
  { file: "centipede.png", key: "centipede", S: 32 },
  { file: "head.png", key: "flying_head", S: 32 },
  { file: "cultivator.png", key: "evil_cultivator", S: 32 },
  { file: "puppeteer.png", key: "puppeteer", S: 32 },
  { file: "powder.png", key: "powder_corpse", S: 32 },
];

const payload = jobs.map((j) => ({
  ...j,
  b64: fs.readFileSync(path.join(".sim/art", j.file)).toString("base64"),
}));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto("about:blank");

const grids = await page.evaluate(async ({ payload }) => {
  const load = (b64) =>
    new Promise((ok, bad) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = bad;
      img.src = "data:image/png;base64," + b64;
    });

  const out = [];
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

    // 按列/行统计不透明像素，用 2% 分位裁掉极细的离群线条（丝线、须、尾），
    // 否则细线会把 bbox 拉宽数倍，主体在网格里只剩几格
    const colCnt = new Array(W).fill(0);
    const rowCnt = new Array(H).fill(0);
    let tot = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (src.data[(y * W + x) * 4 + 3] > 24) {
          colCnt[x]++; rowCnt[y]++; tot++;
        }
      }
    }
    const span = (cnt) => {
      const need = tot * 0.02;
      let acc = 0, lo = 0, hi = cnt.length - 1;
      for (let i = 0; i < cnt.length; i++) { acc += cnt[i]; if (acc >= need) { lo = i; break; } }
      acc = 0;
      for (let i = cnt.length - 1; i >= 0; i--) { acc += cnt[i]; if (acc >= need) { hi = i; break; } }
      return [lo, hi];
    };
    const [x0, x1] = span(colCnt);
    const [y0, y1] = span(rowCnt);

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
    for (let gy = 0; gy < S; gy++) {
      const row = [];
      for (let gx = 0; gx < S; gx++) {
        let n = 0, t = 0;
        const local = new Map();
        const step = Math.max(1, Math.floor(Math.min(cell, cellY) / 24));
        for (let yy = 0; yy < cellY; yy += step) {
          for (let xx = 0; xx < cell; xx += step) {
            t++;
            const c = px(gx * cell + xx, gy * cellY + yy);
            if (c[3] > 120) {
              n++;
              const k = `${Math.round(c[0] / 12) * 12},${Math.round(c[1] / 12) * 12},${Math.round(c[2] / 12) * 12}`;
              local.set(k, (local.get(k) ?? 0) + 1);
            }
          }
        }
        if (n / t < 0.42) { row.push(null); continue; }
        const best = [...local.entries()].sort((a, b) => b[1] - a[1])[0][0];
        row.push(best.split(",").map(Number));
      }
      grid.push(row);
    }
    // 闭缝：骨架、肋骨这类细结构在 32 格下会碎成棋盘，被 6 个以上实心邻居包围的空格填成邻居众数
    for (let pass = 0; pass < 2; pass++) {
      const snap = grid.map((r) => r.slice());
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          if (snap[y][x]) continue;
          const nb = [];
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dy && !dx) continue;
              const yy = y + dy, xx = x + dx;
              if (yy < 0 || yy >= S || xx < 0 || xx >= S) continue;
              if (snap[yy][xx]) nb.push(snap[yy][xx]);
            }
          }
          if (nb.length >= 6) {
            const tally = new Map();
            for (const c of nb) {
              const k = c.join(",");
              tally.set(k, (tally.get(k) ?? 0) + 1);
            }
            const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
            grid[y][x] = top.split(",").map(Number);
          }
        }
      }
    }
    out.push({ key: it.key, S, grid });
  }
  return out;
}, { payload });

await browser.close();

// ── 分档 ──────────────────────────────────────────────
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const sat = (c) => Math.max(...c) - Math.min(...c);
const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

for (const g of grids) {
  const counts = new Map();
  for (const row of g.grid) for (const c of row) {
    if (!c) continue;
    const k = c.join(",");
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const rawAll = [...counts.entries()]
    .map(([k, n]) => ({ c: k.split(",").map(Number), n }))
    .sort((a, b) => b.n - a.n);

  // 近似色合并：距离很近的两色并到面积大的那个，避免主色被拆成碎块（蛇的绿边以前被拆成 3 档）
  const rawToRep = new Map();
  const all = [];
  for (const e of rawAll) {
    const j = all.find((k) => dist(e.c, k.c) < 1400);
    if (j) {
      j.n += e.n;
      rawToRep.set(e.c.join(","), j.c.join(","));
    } else {
      all.push({ c: e.c, n: e.n });
    }
  }

  // 主色：饱和度够高且面积够撑起主体的，取饱和度最高；否则退回面积最大的中性色
  const inky = (c) => Math.max(...c) < 52 && sat(c) < 30;
  const whiteish = (c) => lum(c) > 226 && sat(c) < 40;
  const pool = all.filter((e) => !inky(e.c) && !whiteish(e.c));
  const totalPool = pool.reduce((s, e) => s + e.n, 0) || 1;
  const strong = pool
    .filter((e) => sat(e.c) >= 60 && e.n >= totalPool * 0.06)
    .sort((a, b) => sat(b.c) - sat(a.c) || b.n - a.n);
  let body;
  if (strong.length) body = strong[0];
  else if (pool.length) body = [...pool].sort((a, b) => b.n - a.n)[0];
  else body = all[0];
  const bl = lum(body.c);

  const base = (c) => {
    if (inky(c)) return "k";
    if (whiteish(c)) return "w";
    const L = lum(c);
    if (L >= bl + 7) return "l";
    if (L <= bl - 7) return "d";
    return "b";
  };

  const assign = new Map();
  for (const e of all) assign.set(e.c.join(","), base(e.c));

  // 同档里"色相/明度都差得远"的颜色单独拆成 a / c，避免红点、金饰被吃掉
  const extraChars = ["a", "c"];
  const byBucket = new Map();
  for (const e of all) {
    const ch = assign.get(e.c.join(","));
    const arr = byBucket.get(ch) ?? [];
    arr.push(e);
    byBucket.set(ch, arr);
  }
  for (const [ch, arr] of byBucket) {
    if (ch === "k" || ch === "w") continue;
    arr.sort((a, b) => b.n - a.n);
    const rep = arr[0].c;
    const total = arr.reduce((s, e) => s + e.n, 0);
    for (const e of arr.slice(1)) {
      if (dist(e.c, rep) > 2600 && e.n / total > 0.05 && extraChars.length) {
        assign.set(e.c.join(","), extraChars.shift());
      }
    }
  }

  const repMap = new Map();
  for (const e of all) {
    const ch = assign.get(e.c.join(","));
    const cur = repMap.get(ch);
    if (!cur || e.n > cur.n) repMap.set(ch, e);
  }

  let rows = g.grid.map((row) =>
    row
      .map((c) => {
        if (!c) return ".";
        const k = c.join(",");
        return assign.get(rawToRep.get(k) ?? k) ?? ".";
      })
      .join(""),
  );

  // 深色主体的大块黑（长袍暗部会被判成描边）转暗色，只留单层黑描边，
  // 否则整只怪在深色地面上糊成一团黑
  for (let pass = 0; pass < 2; pass++) {
    const cur = rows.map((r) => r.split(""));
    for (let y = 0; y < cur.length; y++) {
      for (let x = 0; x < cur[y].length; x++) {
        if (cur[y][x] !== "k") continue;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dy && !dx) continue;
            const yy = y + dy, xx = x + dx;
            if (yy < 0 || yy >= cur.length || xx < 0 || xx >= cur[y].length) continue;
            if (cur[yy][xx] === "k") cnt++;
          }
        }
        if (cnt >= 5) cur[y][x] = "d";
      }
    }
    rows = cur.map((a) => a.join(""));
  }

  const pal = {};
  for (const [ch, e] of repMap) {
    pal[ch] = ch === "k" ? "#141010" : "#" + e.c.map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  // 深色主体在深色地面上会糊成一团：拉开 b/d/l 三档的明度
  const toRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mul = (h, f) => "#" + toRgb(h).map((v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0")).join("");
  if (pal.d && pal.b && pal.d === pal.b) pal.d = mul(pal.d, 0.6);
  if (pal.d && lum(toRgb(pal.d)) < 62) pal.d = mul(pal.d, 1.35);
  if (pal.l && pal.d && lum(toRgb(pal.l)) - lum(toRgb(pal.d)) < 48) pal.l = mul(pal.l, 1.25);
  if (pal.b && pal.d && lum(toRgb(pal.b)) - lum(toRgb(pal.d)) < 16) pal.b = mul(pal.b, 1.2);
  const mainB = pal.b ?? pal.d ?? pal.l ?? "#888888";
  const mainD = pal.d ?? mainB;
  const mainL = pal.l ?? pal.w ?? mainB;
  const extra = {};
  if (pal.k) extra.k = pal.k;
  if (pal.w) extra.w = pal.w;
  if (pal.a) extra.a = pal.a;
  if (pal.c) extra.c = pal.c;

  const snippet = [
    `  ${g.key}: {`,
    `    id: "",`,
    `    pal: palOf("${mainB}", "${mainD}", "${mainL}", ${Object.keys(extra).length ? "{" + Object.entries(extra).map(([k, v]) => `${k}: "${v}"`).join(", ") + "}" : "{}"}),`,
    "    rows: [",
    ...rows.map((r) => `      "${r}",`),
    "    ],",
    "  },",
  ].join("\n");

  g.snippet = snippet;
  g.rows = rows;
  g.pal = pal;
}

// ── 写回 pixels.ts ────────────────────────────────────
const file = "src/render/pixels.ts";
let src = fs.readFileSync(file, "utf8");
let changed = 0;

for (const g of grids) {
  const re = new RegExp(`^  ${g.key}: \\{[\\s\\S]*?^  \\},`, "m");
  const m = src.match(re);
  if (!m) {
    console.log("MISS", g.key);
    continue;
  }
  const idm = m[0].match(/id: "([^"]+)"/);
  const id = idm ? idm[1] : "";
  const block = g.snippet.replace('id: ""', `id: "${id}"`);
  src = src.replace(re, block);
  changed++;
  console.log(g.key, g.S + "x" + g.S, Object.entries(g.pal).map(([k, v]) => k + v).join(" "));
}

fs.writeFileSync(file, src, "utf8");
console.log("patched", changed);

const sheet = grids
  .map((g) => g.rows.map((r) => r.replace(/\./g, " ")).join("\n"))
  .join("\n\n");
fs.writeFileSync(".sim/art/snippets.txt", grids.map((g) => g.snippet).join("\n"), "utf8");
console.log("rows preview:\n" + sheet);
