// 3×3 九宫格图标 → 24×24 字符网格（contain，保持长宽比）→ 写回 WEAPON_ART
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const S = 24;

// 与光栅图九宫格顺序一一对应（行优先）
const JOBS = [
  { file: "melee", keys: ["sword", "sword_wide", "bamboo", "stone_lock", "pestle", "mace", "fist", "whip", "disk"] },
  { file: "mage", keys: ["orb", "bell", "qin", "talisman", "banner", "mirror", "gourd", "bow", "crossbow"] },
  // 细长/细结构那几件重画成实心构图，同 key 覆盖前面的结果
  { file: "icon2", keys: ["fist", "qin", "bow", "crossbow", "", "", "", "", ""] },
];

const jobs = JOBS.map((j) => ({
  ...j,
  b64: fs.readFileSync(path.join(".sim/art", j.file + ".png")).toString("base64"),
}));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto("about:blank");

const grids = await page.evaluate(async ({ jobs, S }) => {
  const load = (b64) =>
    new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = "data:image/png;base64," + b64;
    });

  const out = [];
  for (const job of jobs) {
    const img = await load(job.b64);
    const W = img.width, H = img.height;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const src = cx.getImageData(0, 0, W, H).data;

    const cw = W / 3, chh = H / 3;
    for (let idx = 0; idx < 9; idx++) {
      if (!job.keys[idx]) continue;
      const gx0 = Math.floor((idx % 3) * cw), gy0 = Math.floor(Math.floor(idx / 3) * chh);
      const gx1 = Math.floor(((idx % 3) + 1) * cw), gy1 = Math.floor((Math.floor(idx / 3) + 1) * chh);
      // 该格内 alpha bbox
      let x0 = gx1, y0 = gy1, x1 = gx0, y1 = gy0;
      for (let y = gy0; y < gy1; y++) {
        for (let x = gx0; x < gx1; x++) {
          if (src[(y * W + x) * 4 + 3] > 24) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < x0) { out.push({ key: job.keys[idx], grid: null }); continue; }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      const side = Math.max(bw, bh);           // contain：长边撑满 24 格，短边留白，保持比例
      const cell = side / S;
      const ccx = (x0 + x1 + 1) / 2, ccy = (y0 + y1 + 1) / 2;
      const px = (ix, iy) => {
        const x = Math.min(W - 1, Math.max(0, Math.round(ix)));
        const y = Math.min(H - 1, Math.max(0, Math.round(iy)));
        const o = (y * W + x) * 4;
        return [src[o], src[o + 1], src[o + 2], src[o + 3]];
      };

      const grid = [];
      for (let gy = 0; gy < S; gy++) {
        const row = [];
        for (let gx = 0; gx < S; gx++) {
          const sx = ccx - side / 2 + gx * cell;
          const sy = ccy - side / 2 + gy * cell;
          let n = 0, t = 0;
          const local = new Map();
          const step = Math.max(1, Math.floor(cell / 14));
          for (let yy = 0; yy < cell; yy += step) {
            for (let xx = 0; xx < cell; xx += step) {
              t++;
              const c = px(sx + xx, sy + yy);
              if (c[3] > 120) {
                n++;
                const k = `${Math.round(c[0] / 12) * 12},${Math.round(c[1] / 12) * 12},${Math.round(c[2] / 12) * 12}`;
                local.set(k, (local.get(k) ?? 0) + 1);
              }
            }
          }
          if (n / t < 0.4) { row.push(null); continue; }
          const best = [...local.entries()].sort((a, b) => b[1] - a[1])[0][0];
          row.push(best.split(",").map(Number));
        }
        grid.push(row);
      }
      // 闭缝：细杆、弦、旗绳这类单像素结构别碎成点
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
              for (const c of nb) tally.set(c.join(","), (tally.get(c.join(",")) ?? 0) + 1);
              grid[y][x] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
            }
          }
        }
      }
      out.push({ key: job.keys[idx], grid });
    }
  }
  return out;
}, { jobs, S });

await browser.close();

// ── 分档 ──────────────────────────────
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const sat = (c) => Math.max(...c) - Math.min(...c);
const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const toRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mul = (h, f) => "#" + toRgb(h).map((v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0")).join("");

const byKey = new Map();
for (const g of grids) {
  if (!g.grid) { console.log("EMPTY", g.key); continue; }
  const counts = new Map();
  for (const row of g.grid) for (const c of row) {
    if (!c) continue;
    const k = c.join(",");
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const rawAll = [...counts.entries()].map(([k, n]) => ({ c: k.split(",").map(Number), n })).sort((a, b) => b.n - a.n);
  const rawToRep = new Map();
  const all = [];
  for (const e of rawAll) {
    const j = all.find((k) => dist(e.c, k.c) < 1400);
    if (j) { j.n += e.n; rawToRep.set(e.c.join(","), j.c.join(",")); }
    else all.push({ c: e.c, n: e.n });
  }

  const inky = (c) => Math.max(...c) < 52 && sat(c) < 30;
  const whiteish = (c) => lum(c) > 226 && sat(c) < 40;
  const pool = all.filter((e) => !inky(e.c) && !whiteish(e.c));
  // 图标体量小，主色取面积最大的非黑非白，不按饱和度（否则符纸会被朱红符纹、剑会被金护手抢走）
  let body = pool.length ? [...pool].sort((a, b) => b.n - a.n)[0] : all[0];
  const bl = lum(body.c);

  const base = (c) => {
    if (inky(c)) return "k";
    if (whiteish(c)) return "w";
    const L = lum(c);
    if (L >= bl + 8) return "l";
    if (L <= bl - 8) return "d";
    return "b";
  };
  const assign = new Map();
  for (const e of all) assign.set(e.c.join(","), base(e.c));

  const extraChars = ["a", "c"];
  const byBucket = new Map();
  for (const e of all) {
    const ch = assign.get(e.c.join(","));
    const arr = byBucket.get(ch) ?? [];
    arr.push(e); byBucket.set(ch, arr);
  }
  for (const [ch, arr] of byBucket) {
    if (ch === "k" || ch === "w") continue;
    arr.sort((a, b) => b.n - a.n);
    const rep = arr[0].c;
    const total = arr.reduce((s, e) => s + e.n, 0);
    for (const e of arr.slice(1)) {
      if (dist(e.c, rep) > 2600 && e.n / total > 0.06 && extraChars.length) assign.set(e.c.join(","), extraChars.shift());
    }
  }

  const repMap = new Map();
  for (const e of all) {
    const ch = assign.get(e.c.join(","));
    const cur = repMap.get(ch);
    if (!cur || e.n > cur.n) repMap.set(ch, e);
  }

  let rows = g.grid.map((row) => row.map((c) => {
    if (!c) return ".";
    const k = c.join(",");
    return assign.get(rawToRep.get(k) ?? k) ?? ".";
  }).join(""));

  // 大块黑转暗色，只保留单层描边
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
  for (const [ch, e] of repMap) pal[ch] = ch === "k" ? "#141010" : "#" + e.c.map((v) => v.toString(16).padStart(2, "0")).join("");
  if (pal.d && pal.b && pal.d === pal.b) pal.d = mul(pal.d, 0.6);
  if (pal.d && lum(toRgb(pal.d)) < 62) pal.d = mul(pal.d, 1.3);
  if (pal.l && pal.d && lum(toRgb(pal.l)) - lum(toRgb(pal.d)) < 48) pal.l = mul(pal.l, 1.22);

  const mainB = pal.b ?? pal.d ?? pal.l ?? "#888888";
  let mainD = pal.d ?? pal.b ?? mainB;
  let mainL = pal.l ?? pal.w ?? pal.b ?? mainB;
  // 三档必须真的分开，否则整个图标糊成一块死色（古琴、拳套都踩过）
  if (mainD === mainB) mainD = mul(mainB, 0.62);
  if (mainL === mainB || mainL === mainD) mainL = mul(mainB, 1.38);
  const extra = {};
  for (const c of ["k", "w", "a", "c"]) if (pal[c]) extra[c] = pal[c];
  byKey.set(g.key, { rows, mainB, mainD, mainL, extra });
}

// ── 写回 WEAPON_ART ─────────────────────
const file = "src/render/pixels.ts";
let lines = fs.readFileSync(file, "utf8").split("\n");
let changed = 0;
for (const [key, v] of byKey) {
  const startIdx = lines.findIndex((l) => l.startsWith(`  ${key}: weaponArt(`));
  if (startIdx < 0) { console.log("MISS", key); continue; }
  const idm = lines[startIdx].match(/"w:[^"]+"/);
  const id = idm ? idm[0] : '"w:' + key + '"';
  let endIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^  \]?\),\s*$/.test(lines[i]) || /^  \],\s*\{.*\}\),\s*$/.test(lines[i])) { endIdx = i; break; }
    if (/^  [a-z_]+: (weaponArt\(|\{)/.test(lines[i])) break;
  }
  if (endIdx < 0) { console.log("NOCLOSE", key); continue; }
  const extraStr = Object.keys(v.extra).length
    ? "{" + Object.entries(v.extra).map(([k, h]) => `${k}: "${h}"`).join(", ") + "}"
    : "{}";
  const block = [
    `  ${key}: weaponArt(${id}, "${v.mainB}", "${v.mainD}", "${v.mainL}", [`,
    ...v.rows.map((r) => `    "${r}",`),
    `  ], ${extraStr}),`,
  ];
  lines.splice(startIdx, endIdx - startIdx + 1, ...block);
  changed++;
  console.log(key.padEnd(12), v.mainB, v.mainD, v.mainL, Object.keys(v.extra).join(""));
}
fs.writeFileSync(file, lines.join("\n"), "utf8");
console.log("patched", changed);
