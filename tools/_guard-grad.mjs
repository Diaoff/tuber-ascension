/**
 * 一次性：把 draw.ts 里所有 ctx.createRadialGradient / ctx.createLinearGradient
 * 换成带 NaN 守卫的 radialGrad / linearGrad。
 */
import { readFileSync, writeFileSync } from "node:fs";

const p = "src/render/draw.ts";
let s = readFileSync(p, "utf8");
const r0 = (s.match(/ctx\.createRadialGradient\(/g) || []).length;
const l0 = (s.match(/ctx\.createLinearGradient\(/g) || []).length;
s = s.replace(/ctx\.createRadialGradient\(/g, "radialGrad(ctx, ");
s = s.replace(/ctx\.createLinearGradient\(/g, "linearGrad(ctx, ");
writeFileSync(p, s, "utf8");
console.log(`radial ${r0} / linear ${l0} -> 已替换`);
