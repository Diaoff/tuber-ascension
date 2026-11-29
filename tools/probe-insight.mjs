/**
 * 悟道抽取采样：连续摇 N 轮，验「同批不撞属性 / 同属性衰减 / 单条词条上限」。
 * 前置：npx esbuild src/game/world.ts --bundle --format=esm --platform=node --outfile=.sim/world.mjs
 * 用法：node tools/probe-insight.mjs [轮数]
 */
import { World } from "../.sim/world.mjs";

const ROUNDS = Number(process.argv[2] ?? 20);
const w = new World();
w.startRun("tulingzi");
w.level = 12; // 三档全开，让保底与档位权重都参与

const log = [];
for (let r = 0; r < ROUNDS; r++) {
  w.phase = "insight";
  w["rollInsights"]();
  const opts = w.insightOptions.map((d) => `${d.name}(T${d.tier}/${Object.keys(d.effect ?? {})[0] ?? d.id})`);
  const attrs = w.insightOptions.map((d) => Object.keys(d.effect ?? {})[0] ?? d.id);
  const dup = new Set(attrs).size !== attrs.length;
  log.push(`#${String(r + 1).padStart(2, "0")} ${opts.join(" | ")}${dup ? "   << 撞属性!" : ""}`);
  w.chooseInsight(0); // 总选第一张，制造偏斜，看衰减与断供是否兜得住
}

console.log(log.join("\n"));
const attrMax = Math.max(...Object.values(w.insightAttrs));
const repMax = Math.max(...Object.values(w.insightRepeats));
console.log("属性累计", JSON.stringify(w.insightAttrs));
console.log("单条累计", JSON.stringify(w.insightRepeats));
console.log(`属性单组最高 ${attrMax} 次（断供线 6）｜单条最高 ${repMax} 次（上限 2）`);
