import { TAU, easeOut } from "../core/util";
import type { EnemyEntity } from "../types";
import { WORLD_H, WORLD_W } from "../game/world";
import type { World } from "../game/world";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

const C = {
  bg: "#141a1f",
  bgEdge: "#0b0f12",
  grid: "rgba(126,158,146,0.055)",
  wall: "rgba(200,162,74,0.16)",
  potato: "#d8b073",
  potatoDark: "#a8804a",
  leaf: "#7cc47f",
  ink: "#221f1a",
  jade: "#59c2a8",
};

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
): void {
  ctx.save();
  if (w.shake > 0.2) {
    ctx.translate(
      (Math.random() - 0.5) * w.shake,
      (Math.random() - 0.5) * w.shake,
    );
  }

  drawBackground(ctx);
  drawLoots(ctx, w);
  drawBursts(ctx, w);
  for (const e of w.enemies) drawEnemy(ctx, e, time);
  drawProjectiles(ctx, w);
  drawMinions(ctx, w, time);
  drawSlashes(ctx, w);
  drawPlayer(ctx, w, time);
  drawFloaters(ctx, w);

  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createRadialGradient(
    WORLD_W / 2,
    WORLD_H / 2,
    60,
    WORLD_W / 2,
    WORLD_H / 2,
    760,
  );
  g.addColorStop(0, "#1a2229");
  g.addColorStop(1, C.bgEdge);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 64) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD_H);
  }
  for (let y = 0; y <= WORLD_H; y += 64) {
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD_W, y);
  }
  ctx.stroke();

  // 场地边框
  ctx.strokeStyle = C.wall;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, WORLD_W - 20, WORLD_H - 20);

  // 四角印记
  ctx.strokeStyle = "rgba(200,162,74,0.35)";
  ctx.lineWidth = 2;
  const L = 26;
  const corners: Array<[number, number, number, number]> = [
    [10, 10, 1, 1],
    [WORLD_W - 10, 10, -1, 1],
    [10, WORLD_H - 10, 1, -1],
    [WORLD_W - 10, WORLD_H - 10, -1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + 8 * sx, y);
    ctx.lineTo(x + (8 + L) * sx, y);
    ctx.moveTo(x, y + 8 * sy);
    ctx.lineTo(x, y + (8 + L) * sy);
    ctx.stroke();
  }
}

function drawBursts(ctx: CanvasRenderingContext2D, w: World): void {
  for (const b of w.bursts) {
    const k = b.life / b.maxLife;
    ctx.save();
    ctx.globalAlpha = k * 0.9;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * (1.05 - k * 0.25), 0, TAU);
    ctx.stroke();

    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    g.addColorStop(0, b.color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawProjectiles(ctx: CanvasRenderingContext2D, w: World): void {
  for (const p of w.projectiles) {
    if (p.kind === "ring") {
      ctx.save();
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, TAU);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (p.kind === "shell") {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 18);
      g.addColorStop(0, "rgba(255,220,160,0.9)");
      g.addColorStop(1, "rgba(255,110,40,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 18, 0, TAU);
      ctx.fill();

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
      continue;
    }

    // 箭矢：沿速度方向拉伸
    const ang = Math.atan2(p.vy, p.vx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, 4);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, -4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawMinions(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  for (const m of w.minions) {
    const bob = Math.sin(time * 3 + m.wobble) * 2;
    ctx.save();
    ctx.translate(m.x, m.y + bob);

    ctx.globalAlpha = 0.3;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(0, 12, 12, 5, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 鬼仆：半透明幽紫
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
    g.addColorStop(0, "rgba(180,160,240,0.9)");
    g.addColorStop(1, "rgba(120,90,190,0.15)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(40,25,70,0.85)";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * 4, -2, 2, 0, TAU);
      ctx.fill();
    }
    // 尾焰
    ctx.strokeStyle = "rgba(170,140,230,0.5)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.quadraticCurveTo(Math.sin(time * 4) * 6, 22, 0, 28);
    ctx.stroke();

    ctx.restore();
  }
}

function drawLoots(ctx: CanvasRenderingContext2D, w: World): void {
  for (const l of w.loots) {
    if (l.kind === "fruit") {
      const g2 = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, 18);
      g2.addColorStop(0, "rgba(232,120,110,0.6)");
      g2.addColorStop(1, "rgba(232,120,110,0)");
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 18, 0, TAU);
      ctx.fill();

      ctx.fillStyle = "#e8786e";
      ctx.beginPath();
      ctx.arc(l.x, l.y, 7, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(255,220,215,0.85)";
      ctx.beginPath();
      ctx.arc(l.x - 2, l.y - 2.5, 2.4, 0, TAU);
      ctx.fill();
      // 灵果叶片
      ctx.strokeStyle = "#7fc08a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y - 7);
      ctx.lineTo(l.x + 3, l.y - 12);
      ctx.stroke();
      continue;
    }

    // 锁定追踪中的拖尾，让玩家看清"它已经粘上你了"
    const sp = Math.hypot(l.vx, l.vy);
    if (l.lured && sp > 40) {
      ctx.strokeStyle = "rgba(89,194,168,0.32)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(l.x - (l.vx / sp) * 16, l.y - (l.vy / sp) * 16);
      ctx.stroke();
    }

    const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, 16);
    glow.addColorStop(0, "rgba(89,194,168,0.55)");
    glow.addColorStop(1, "rgba(89,194,168,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(l.x, l.y, 16, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.spin);
    ctx.fillStyle = C.jade;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 0);
    ctx.lineTo(0, 7);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawEnemy(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  time: number,
): void {
  const k = Math.min(1, e.spawnT / 0.3);
  const scale = 0.55 + 0.45 * easeOut(k);
  const squash = 1 + Math.sin(e.wobble) * 0.06;
  const r = e.r * scale;

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.scale(1.15, 1.15);

  // 地面阴影
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.92, r * 1.02, r * 0.42, 0, 0, TAU);
  ctx.fill();

  if (e.def.id === "mountain_imp") {
    // 山魈：深褐大块，双角
    ctx.fillStyle = "#6b5443";
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * squash * 0.92, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#4d3b2e";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.55, -r * 0.6);
      ctx.lineTo(s * r * 0.85, -r * 1.15);
      ctx.lineTo(s * r * 0.25, -r * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = "#ffe9c4";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * r * 0.34, -r * 0.12, r * 0.12, 0, TAU);
      ctx.fill();
    }
  } else {
    // 狸猫妖：橙圆，双耳
    ctx.fillStyle = "#e08a4b";
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * squash, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#c06a30";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.45, -r * 0.72);
      ctx.lineTo(s * r * 0.82, -r * 1.28);
      ctx.lineTo(s * r * 0.16, -r * 0.95);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = "#2b211a";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * r * 0.32, -r * 0.16, r * 0.14, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, r * 0.3);
    ctx.quadraticCurveTo(0, r * 0.42, r * 0.2, r * 0.3);
    ctx.stroke();
  }

  if (e.flash > 0) {
    ctx.globalAlpha = Math.min(1, e.flash / 0.15) * 0.9;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function drawSlashes(ctx: CanvasRenderingContext2D, w: World): void {
  for (const s of w.slashes) {
    const k = s.life / s.maxLife;
    const mx = (s.x1 + s.x2) / 2;
    const my = (s.y1 + s.y2) / 2;
    const nx = -(s.y2 - s.y1);
    const ny = s.x2 - s.x1;
    const nl = Math.hypot(nx, ny) || 1;
    const off = 26 * k;
    const cx = mx + (nx / nl) * off;
    const cy = my + (ny / nl) * off;

    ctx.save();
    ctx.globalAlpha = k;
    ctx.strokeStyle = s.crit ? "#ffd76a" : "rgba(255,255,255,0.92)";
    ctx.lineWidth = 2 + 5 * k;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.quadraticCurveTo(cx, cy, s.x2, s.y2);
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(s.x2, s.y2, 3 + 3 * k, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
): void {
  const p = w.player;
  if (w.phase === "dead") return;

  const blink = p.iframes > 0 ? 0.55 + Math.sin(time * 42) * 0.22 : 1;
  const bob = Math.sin(time * 2.4) * 1.6;

  ctx.save();
  ctx.globalAlpha = blink;
  ctx.translate(p.x, p.y + bob);

  // 主体光晕，让玩家在暗场里先被看见
  const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
  halo.addColorStop(0, "rgba(216,176,115,0.13)");
  halo.addColorStop(1, "rgba(216,176,115,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, TAU);
  ctx.fill();

  // 阴影
  ctx.globalAlpha = blink * 0.35;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(0, 18, 20, 8, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = blink;

  // 身体
  const bodyCol = p.hurt > 0 ? "#ff8f76" : C.potato;
  ctx.fillStyle = bodyCol;
  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 17, 0, 0, TAU);
  ctx.fill();

  // 底部暗面
  ctx.fillStyle = p.hurt > 0 ? "#e06a55" : C.potatoDark;
  ctx.globalAlpha = blink * 0.55;
  ctx.beginPath();
  ctx.ellipse(0, 7, 16, 9, 0, 0, Math.PI);
  ctx.fill();
  ctx.globalAlpha = blink;

  // 灵芽
  const sway = Math.sin(time * 2.2) * 0.12;
  ctx.strokeStyle = C.leaf;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.quadraticCurveTo(sway * 10, -24, sway * 6, -30);
  ctx.stroke();

  ctx.fillStyle = C.leaf;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(
      s * 7 + sway * 6,
      -27,
      7,
      4,
      s * 0.5 + sway * 0.4,
      0,
      TAU,
    );
    ctx.fill();
  }

  // 眼睛（朝向移动方向）
  ctx.fillStyle = C.ink;
  const ex = p.faceX * 3.2;
  const ey = p.faceY * 2.4;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 6.5 + ex, -2 + ey, 2.6, 0, TAU);
    ctx.fill();
  }

  // 腮红
  ctx.fillStyle = "rgba(200,120,90,0.5)";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 11, 5, 3.4, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

function drawFloaters(ctx: CanvasRenderingContext2D, w: World): void {
  for (const f of w.floaters) {
    const k = f.life / f.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.font = `bold ${f.size}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }
}
