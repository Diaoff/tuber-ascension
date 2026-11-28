import { Input } from "./core/input";
import { createLoop } from "./core/loop";
import { VIEW_H, VIEW_W, World } from "./game/world";
import { drawWorld } from "./render/draw";
import { drawHud } from "./render/hud";
import { drawShop, hitTest } from "./render/shop-ui";
import { drawInsight, hitInsight } from "./render/insight-ui";
import {
  drawTitle,
  hitPageArrow,
  hitDifficulty,
  hitTalent,
  hitTitle,
  pageIds,
  setTitlePage,
  TITLE_IDS,
  titlePage,
} from "./render/title-ui";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

const input = new Input(canvas);
const world = new World();
// 调试入口：控制台可直接读 world 状态
declare global { interface Window { __world: World } }
window.__world = world;

let cssW = 0;
let cssH = 0;
let dpr = 1;
let scale = 1;
let offX = 0;
let offY = 0;

function resize(): void {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cssW = window.innerWidth;
  cssH = window.innerHeight;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  // canvas 只负责视野那一块，世界比视野大，平移交给 drawWorld 里的相机
  scale = Math.min(cssW / VIEW_W, cssH / VIEW_H);
  offX = (cssW - VIEW_W * scale) / 2;
  offY = (cssH - VIEW_H * scale) / 2;
}

resize();
window.addEventListener("resize", resize);

let time = 0;
let pointer: { x: number; y: number } | null = null;

function toLogical(e: PointerEvent): { x: number; y: number } {
  return {
    x: (e.clientX - offX) / scale,
    y: (e.clientY - offY) / scale,
  };
}

function drawStick(): void {
  const s = input.stickVisual;
  if (!s.active) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const R = 58;
  ctx.beginPath();
  ctx.arc(s.ox, s.oy, R, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(232,226,214,0.22)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(s.ox + s.dx, s.oy + s.dy, 22, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(232,226,214,0.55)";
  ctx.fill();
}

createLoop(
  (dt) => {
    time += dt;
    world.update(dt, input.dir());
  },
  () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0f1216";
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    drawWorld(ctx, world, time);
    if (world.phase === "title") {
      drawTitle(ctx, world, time, pointer);
    } else if (world.phase === "shop") {
      drawShop(ctx, world, time, pointer);
    } else if (world.phase === "insight") {
      drawInsight(ctx, world, time, pointer);
    } else {
      drawHud(ctx, world, time);
    }

    if (world.phase === "wave" || world.phase === "dead" || world.phase === "win") drawStick();
  },
);

function restart(): void {
  world.reset();
  pointer = null;
}

window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "r" && (world.phase === "dead" || world.phase === "win")) {
    restart();
  }
  if (world.phase === "shop" && (e.key === "Enter" || e.key === " ")) {
    world.continueFromShop();
  }
  if (world.phase === "insight") {
    const n = Number(e.key);
    if (n >= 1 && n <= 3) world.chooseInsight(n - 1);
  }
  if (world.phase === "title") {
    const n = Number(e.key);
    if (n >= 1 && n <= pageIds().length) world.startRun(pageIds()[n - 1]);
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      setTitlePage(titlePage() + (e.key === "ArrowLeft" ? -1 : 1));
    }
  }
});

canvas.addEventListener("pointermove", (e) => {
  pointer = toLogical(e);
});

canvas.addEventListener("pointerleave", () => {
  pointer = null;
});

canvas.addEventListener("pointerdown", (e) => {
  if (world.phase === "title") {
    const p = toLogical(e);
    const diff = hitDifficulty(p.x, p.y);
    if (diff !== null) {
      world.setDifficulty(diff);
      return;
    }
    const tal = hitTalent(p.x, p.y);
    if (tal) {
      world.buyTalent(tal);
      return;
    }
    const turn = hitPageArrow(p.x, p.y);
    if (turn !== 0) {
      setTitlePage(titlePage() + turn);
      return;
    }
    const idx = hitTitle(p.x, p.y);
    if (idx !== null) world.startRun(TITLE_IDS[idx]);
    return;
  }
  if (world.phase === "insight") {
    const p = toLogical(e);
    const idx = hitInsight(p.x, p.y);
    if (idx !== null) world.chooseInsight(idx);
    return;
  }
  if (world.phase === "shop") {
    const p = toLogical(e);
    const hit = hitTest(world, p.x, p.y);
    if (!hit) return;
    if (hit.type === "buy") world.buy(hit.index);
    else if (hit.type === "sell") world.selectSell(hit.index);
    else if (hit.type === "sellConfirm") world.sellWeapon(hit.index);
    else if (hit.type === "reforge") world.reforgeWeapon(hit.index);
    else if (hit.type === "lock") world.toggleLock(hit.index);
    else if (hit.type === "reroll") world.reroll();
    else if (hit.type === "redeem") world.redeemDebt();
    else if (hit.type === "continue") world.continueFromShop();
    return;
  }
  if (world.phase === "dead" || world.phase === "win") {
    setTimeout(restart, 60);
  }
});
