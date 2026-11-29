// 生成 20×20 灵薯本体（椭圆体 + 左上受光 + 右下暗面 + 腰部微收），写回 CHAMP_BODY
import fs from "node:fs";

const N = 20;
const cells = [];
const lits = [];
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const nx = (x - 9.5) / 9.3;
    const ny = (y - 9.4) / 7.4;
    // 腰线：中段略收，像一颗压扁的薯
    const waist = 1 - 0.06 * Math.abs(ny);
    const inside = nx ** 2 / (waist * waist) + ny ** 2 <= 1;
    if (!inside) { cells.push({ x, y, inside: false }); continue; }
    const gx = nx / waist, gy = ny;
    // 球面法线 + 左上点光源：等值线是弧线，不是斜条，才不会看着像"切开的月饼"
    const gz = Math.sqrt(Math.max(0, 1 - gx * gx - gy * gy));
    const lit = gx * -0.46 + gy * -0.56 + gz * 0.69;
    cells.push({ x, y, inside: true, lit });
    lits.push(lit);
  }
}
lits.sort((a, b) => a - b);
const qHi = lits[Math.floor(lits.length * 0.72)];
const qLo = lits[Math.floor(lits.length * 0.28)];

const rows = [];
for (let y = 0; y < N; y++) {
  let line = "";
  for (let x = 0; x < N; x++) {
    const c = cells.find((k) => k.x === x && k.y === y);
    if (!c || !c.inside) { line += "."; continue; }
    line += c.lit >= qHi ? "l" : c.lit <= qLo ? "d" : "b";
  }
  rows.push(line.padEnd(N, ".").slice(0, N));
}

// 收一下边缘噪点：孤立的 l / d 退回 b
const clean = rows.map((r) => {
  let out = "";
  for (let x = 0; x < N; x++) {
    const c = r[x];
    if (c === "l" || c === "d") {
      const left = x > 0 ? r[x - 1] : ".";
      const right = x < N - 1 ? r[x + 1] : ".";
      if (left === c || right === c) out += c;
      else out += "b";
    } else out += c;
  }
  return out;
});

const file = "src/render/pixels.ts";
const text = fs.readFileSync(file, "utf8");
const start = text.indexOf("export const CHAMP_BODY: PixelArt = {");
const endMarker = "\n};";
const end = text.indexOf(endMarker, start);
const block = [
  "export const CHAMP_BODY: PixelArt = {",
  '  id: "champ:body",',
  '  pal: palOf("#c99a5b", "#8d6432", "#f2d5a2"),',
  "  rows: [",
  ...clean.map((r) => `    "${r}",`),
  "  ],",
].join("\n");
const next = text.slice(0, start) + block + text.slice(end);
fs.writeFileSync(file, next, "utf8");

console.log(clean.join("\n"));
console.log("\nwidth check:", clean.map((r) => r.length).filter((n) => n !== N).length === 0 ? "OK" : "BAD");
console.log("light/dark cells:", clean.join("").split("").filter((c) => c === "l").length, clean.join("").split("").filter((c) => c === "d").length);
