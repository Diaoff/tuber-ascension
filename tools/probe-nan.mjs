/**
 * NaN 猎手：无头跑满 20 波，每帧扫世界状态的数值字段。
 * 只要有一个非有限值，就把它报出来——渲染层拿到 NaN 会静默不画，表现就是黑屏。
 */
import { World, WORLD_W, WORLD_H, setSeed } from "../.sim/world.mjs";

const SEED = Number(process.env.SIM_SEED || 7);
setSeed(SEED);
const DT = 1 / 60;
const CX = WORLD_W / 2;
const CY = WORLD_H / 2;

const w = new World();
w.meta.daohen = 9999;
w.phase = "title";
w.setDifficulty(Number(process.env.DIFF || 0));
w.startRun("tulingzi");

function decide() {
  const p = w.player;
  let nearest = null;
  let nd = Infinity;
  for (const e of w.enemies) {
    if (e.hp <= 0) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < nd) { nd = d; nearest = e; }
  }
  if (!nearest) return { x: 0, y: 0 };
  let dx = (p.x - nearest.x) * 0.5 + (CX - p.x) * 0.004;
  let dy = (p.y - nearest.y) * 0.5 + (CY - p.y) * 0.004;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

const bad = [];
let firstBadFrame = -1;

function check(frame, tag) {
  const f = (v) => Number.isFinite(v);
  const p = w.player;
  const fields = [
    ["player.x", p.x], ["player.y", p.y], ["player.hp", p.hp],
    ["player.maxHp", p.maxHp], ["cam.x", w.cam?.x], ["cam.y", w.cam?.y],
    ["material", w.material], ["timeLeft", w.timeLeft], ["wave", w.wave],
  ];
  for (const [k, v] of fields) if (typeof v === "number" && !f(v)) bad.push({ frame, tag, k, v: String(v) });
  for (let i = 0; i < w.enemies.length; i++) {
    const e = w.enemies[i];
    for (const k of ["x", "y", "r", "hp", "speed"]) {
      if (typeof e[k] === "number" && !f(e[k])) { bad.push({ frame, tag, k: `enemy[${i}].${k}`, v: String(e[k]) }); break; }
    }
  }
  if (bad.length && firstBadFrame < 0) firstBadFrame = frame;
}

let t = 0;
let frame = 0;
const MAX = 900;
while (t < MAX && w.phase !== "dead" && w.phase !== "win") {
  if (w.phase === "insight") {
    w.chooseInsight(0);
    continue;
  }
  if (w.phase === "shop") {
    if (w.material > 200) w.reroll();
    w.continueFromShop();
    continue;
  }
  w.update(DT, decide());
  t += DT;
  if (process.env.IMMORTAL) w.player.hp = w.player.maxHp;
  frame++;
  if (frame % 60 === 0) check(frame, "loop");
}

check(frame, "final");
console.log(`seed=${SEED} diff=${process.env.DIFF || 0} 结果 phase=${w.phase} wave=${w.wave} t=${t.toFixed(0)}s kills=${w.kills ?? "-"}`);
console.log(`frames=${frame} badFields=${bad.length}`);
if (bad.length) {
  console.log("first bad at frame", firstBadFrame);
  console.log(JSON.stringify(bad.slice(0, 12), null, 2));
} else {
  console.log("NO_NAN");
}
