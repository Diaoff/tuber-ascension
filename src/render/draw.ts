import { TAU, easeOut } from "../core/util";
import type { EnemyEntity } from "../types";
import { VIEW_H, VIEW_W, WORLD_H, WORLD_W } from "../game/world";
import type { World } from "../game/world";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

/**
 * 像素风：世界层不再按屏幕分辨率画，而是先画进一块 1/ART_PX 大小的离屏画布，
 * 再用最近邻放上去。一个「艺术像素」= ART_PX 个逻辑像素（1280×720 时 640×360）。
 * HUD / 坊市 / 图鉴 / 标题仍走全分辨率，中文字才不会被像素格吃掉。
 */
export const ART_PX = 2;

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

/**
 * 低画质开关：手机端在剑阵清场这类瞬间顶不住时由主循环自动打开。
 * 关掉的是「每帧重建渐变 / 阴影模糊」这类最贵的修饰，玩法表现不动。
 */
let lowFx = false;
export function setLowFx(v: boolean): void {
  lowFx = v;
}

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

  // 相机：世界比视野大，把世界坐标平移成视野坐标
  ctx.translate(-w.cam.x, -w.cam.y);

  drawBackground(ctx, w);
  drawLoots(ctx, w, time);
  drawTelegraphs(ctx, w, time);
  drawBossHazards(ctx, w, time);
  drawSwordArrays(ctx, w);
  drawTurrets(ctx, w, time);
  drawBursts(ctx, w);
  for (const e of w.enemies) drawEnemy(ctx, e, time);
  drawProjectiles(ctx, w);
  drawBossShots(ctx, w, time);
  drawMinions(ctx, w, time);
  drawSlashes(ctx, w);
  drawDecoy(ctx, w, time);
  drawPlayer(ctx, w, time);

  ctx.restore();
}

/** 世界层里不该被像素化的东西（伤害飘字）：单独一遍，用全分辨率画在像素层之上 */
export function drawWorldText(
  ctx: CanvasRenderingContext2D,
  w: World,
): void {
  ctx.save();
  ctx.translate(-w.cam.x, -w.cam.y);
  drawFloaters(ctx, w);
  ctx.restore();
}

/**
 * 把一小块矢量插画（道体头像、法宝图标）压成像素再贴回来，界面文字仍保持矢量清晰。
 * 复用一块草稿画布，避免每帧新建。
 */
let blitCv: HTMLCanvasElement | null = null;
export function pixelBlit(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
): void {
  if (!blitCv) blitCv = document.createElement("canvas");
  const cw = Math.ceil(w / ART_PX);
  const ch = Math.ceil(h / ART_PX);
  if (blitCv.width !== cw || blitCv.height !== ch) {
    blitCv.width = cw;
    blitCv.height = ch;
  }
  const c = blitCv.getContext("2d");
  if (!c) return;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cw, ch);
  c.imageSmoothingEnabled = false;
  c.translate(cw / 2, ch / 2);
  c.scale(1 / ART_PX, 1 / ART_PX);
  draw(c);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(blitCv, -w / 2, -h / 2, w, h);
  ctx.restore();
}

let groundPat: CanvasPattern | null = null;

/** 地面：错缝青砖。像素风下按「艺术像素」为最小单位烘：一格砖 = 24 艺术像素（48 逻辑像素） */
function groundPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (groundPat) return groundPat;
  const S = 96; // 贴图边长（艺术像素）：4×4 块砖，避免碎屑排成一眼可见的方格
  const B = 24; // 一块砖
  const cv = document.createElement("canvas");
  cv.width = S;
  cv.height = S;
  const c = cv.getContext("2d");
  if (!c) return null;
  c.imageSmoothingEnabled = false;
  c.fillStyle = "#1a232a";
  c.fillRect(0, 0, S, S);

  let seed = 20261129;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  // 错缝铺砖：逐行错半块，每块砖自己一点色差，砖棱左上一线亮、右下一线暗（各 1 艺术像素）
  for (let r = 0; r < 4; r++) {
    const y = r * B;
    const shift = r % 2 === 0 ? 0 : -B / 2;
    for (let i = -1; i < 5; i++) {
      const x = shift + i * B;
      const tint = (rnd() - 0.5) * 0.045;
      c.fillStyle = tint > 0 ? `rgba(255,255,255,${tint.toFixed(3)})` : `rgba(0,0,0,${(-tint).toFixed(3)})`;
      c.fillRect(x, y, B, B);
      c.fillStyle = "rgba(226,240,232,0.075)";
      c.fillRect(x, y, B, 1);
      c.fillRect(x, y, 1, B);
      c.fillStyle = "rgba(0,0,0,0.22)";
      c.fillRect(x, y + B - 1, B, 1);
      c.fillRect(x + B - 1, y, 1, B);
    }
  }
  // 碎屑：散在整个 4×4 贴图里，重复周期拉长后就不显眼
  for (let k = 0; k < 64; k++) {
    c.fillStyle = `rgba(170,200,186,${(0.05 + rnd() * 0.07).toFixed(3)})`;
    c.fillRect(Math.floor(rnd() * S), Math.floor(rnd() * S), 1, 1);
  }
  groundPat = ctx.createPattern(cv, "repeat");
  // 贴图一格 = 1 艺术像素：把 pattern 放到「逻辑像素 → 艺术像素」的比例上
  const dm = typeof DOMMatrix !== "undefined" ? new DOMMatrix([ART_PX, 0, 0, ART_PX, 0, 0]) : null;
  if (groundPat && dm && groundPat.setTransform) groundPat.setTransform(dm);
  return groundPat;
}

function drawBackground(ctx: CanvasRenderingContext2D, w: World): void {
  const cx = w.cam.x + VIEW_W / 2;
  const cy = w.cam.y + VIEW_H / 2;
  const pat = lowFx ? null : groundPattern(ctx);
  if (!pat) {
    // 低画质：满屏纹理和径向渐变都省掉，直接铺纯色
    ctx.fillStyle = "#161d22";
  } else {
    ctx.fillStyle = pat;
  }
  ctx.fillRect(w.cam.x - 2, w.cam.y - 2, VIEW_W + 4, VIEW_H + 4);
  if (pat) {
    // 暗角：只压一点，石板纹理不能被吃掉
    const g = ctx.createRadialGradient(cx, cy, 90, cx, cy, 1000);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(4,8,10,0.42)");
    ctx.fillStyle = g;
    ctx.fillRect(w.cam.x - 2, w.cam.y - 2, VIEW_W + 4, VIEW_H + 4);
  }

  // 网格跟着相机走：只画视野里能看见的那几十条（有石板纹理时就不叠网格了，两套线会打架）
  if (!pat) {
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gx0 = Math.floor(w.cam.x / 64) * 64;
    const gy0 = Math.floor(w.cam.y / 64) * 64;
    for (let x = gx0; x <= w.cam.x + VIEW_W; x += 64) {
      ctx.moveTo(x, w.cam.y);
      ctx.lineTo(x, w.cam.y + VIEW_H);
    }
    for (let y = gy0; y <= w.cam.y + VIEW_H; y += 64) {
      ctx.moveTo(w.cam.x, y);
      ctx.lineTo(w.cam.x + VIEW_W, y);
    }
    ctx.stroke();
  }

  // 世界边界：只有跑到地图角落才看得见
  ctx.strokeStyle = C.wall;
  ctx.lineWidth = 3;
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

    // 星斗：发光的小星点 + 十字光芒，和箭矢区分开
    if (p.star) {
      const g2 = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 12);
      g2.addColorStop(0, "rgba(255,240,190,0.9)");
      g2.addColorStop(1, "rgba(255,224,138,0)");
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,244,200,0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - 7, p.y);
      ctx.lineTo(p.x + 7, p.y);
      ctx.moveTo(p.x, p.y - 7);
      ctx.lineTo(p.x, p.y + 7);
      ctx.stroke();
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


/** 阵眼：土黄八边形卦盘，旋转外环 + 中心符文 + 剩余寿命弧 */
function drawTurrets(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  for (const t of w.turrets) {
    const fade = Math.min(1, t.life / 1.2);
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.globalAlpha = 0.55 + 0.45 * fade;

    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, t.r + 24);
    g.addColorStop(0, "rgba(255,224,150,0.45)");
    g.addColorStop(1, "rgba(232,195,125,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 24, 0, TAU);
    ctx.fill();

    ctx.rotate(t.rot + time * 0.9);
    ctx.strokeStyle = "rgba(255,232,170,0.95)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const px = Math.cos(a) * (t.r + 4);
      const py = Math.sin(a) * (t.r + 4);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = "rgba(232,195,125,0.75)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
      ctx.lineTo(Math.cos(a) * (t.r - 3), Math.sin(a) * (t.r - 3));
      ctx.stroke();
    }

    ctx.fillStyle = t.flash > 0.3 ? "rgba(255,244,200,0.95)" : "rgba(232,195,125,0.65)";
    ctx.beginPath();
    ctx.arc(0, 0, 4 + t.flash * 3, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 寿命弧：不随阵盘旋转，读起来才稳
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.globalAlpha = 0.35 + 0.35 * fade;
    ctx.strokeStyle = "rgba(232,195,125,0.8)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, t.r + 9, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, t.life / t.maxLife));
    ctx.stroke();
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
    ctx.ellipse(0, 9, 8, 3.5, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 鬼仆：半透明幽紫，体型明显小于主人；按站位槽微调色相
    const slot = m.slot ?? 0;
    const hue = 258 + slot * 14;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 13);
    g.addColorStop(0, `hsla(${hue}, 62%, 78%, 0.9)`);
    g.addColorStop(1, `hsla(${hue}, 58%, 58%, 0.15)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(40,25,70,0.85)";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * 3, -2, 1.6, 0, TAU);
      ctx.fill();
    }
    // 尾焰
    ctx.strokeStyle = `hsla(${hue}, 60%, 72%, 0.5)`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.quadraticCurveTo(Math.sin(time * 4) * 5, 18, 0, 23);
    ctx.stroke();

    // 头顶小幡：每只鬼仆都挂一面，两把招魂幡并排时一眼看出是两只
    ctx.save();
    ctx.translate(0, -15);
    ctx.rotate(Math.sin(time * 2 + m.wobble) * 0.12 + slot * 0.18);
    ctx.strokeStyle = "#6b4a2a";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(0, -8);
    ctx.stroke();
    ctx.fillStyle = `hsla(${hue}, 55%, 66%, 0.95)`;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, -5.5);
    ctx.lineTo(6, 1);
    ctx.lineTo(0, -1.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}

function drawLoots(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  for (const l of w.loots) {
    // 灵石会过期：最后 3 秒闪烁、缩小，提醒「再不回去就没了」
    let fadeA = 1;
    let sc = 1;
    if (l.life !== undefined && l.life < 3) {
      fadeA = 0.45 + 0.55 * Math.abs(Math.sin(time * 9));
      sc = 0.72 + 0.28 * (l.life / 3);
    }
    ctx.save();
    ctx.globalAlpha = fadeA;
    if (sc !== 1) {
      ctx.translate(l.x, l.y);
      ctx.scale(sc, sc);
      ctx.translate(-l.x, -l.y);
    }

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
      ctx.restore();
      continue;
    }

    // 材料是绿的（经验 + 金币双份），纯赏银是金的（只给钱），一眼分得开
    const isGold = l.kind === "gold";
    const tone = isGold ? "232,200,120" : "89,194,168";
    const rr = l.bulk ? 13 : 8;

    // 锁定追踪中的拖尾，让玩家看清"它已经粘上你了"
    const sp = Math.hypot(l.vx, l.vy);
    if (l.lured && sp > 40) {
      ctx.strokeStyle = `rgba(${tone},0.32)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(l.x - (l.vx / sp) * (l.bulk ? 22 : 16), l.y - (l.vy / sp) * (l.bulk ? 22 : 16));
      ctx.stroke();
    }

    const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, rr * 2);
    glow.addColorStop(0, `rgba(${tone},0.55)`);
    glow.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(l.x, l.y, rr * 2, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.spin);
    ctx.fillStyle = isGold ? "#e8c877" : C.jade;
    ctx.beginPath();
    ctx.moveTo(0, -rr);
    ctx.lineTo(rr * 0.72, 0);
    ctx.lineTo(0, rr);
    ctx.lineTo(-rr * 0.72, 0);
    ctx.closePath();
    ctx.fill();
    // 大份（袋中释放 / 地面合并出来的）中间点一颗亮芯
    if (l.bulk) {
      ctx.fillStyle = isGold ? "rgba(255,246,220,0.9)" : "rgba(226,255,238,0.9)";
      ctx.beginPath();
      ctx.arc(0, 0, rr * 0.26, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }
}

/** 骨刺预警：地面上收缩的红圈 */
function drawTelegraphs(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  // 万剑符的落点：还没落下的先画一圈收束的细环 + 一道淡剑影
  for (const r of w.rains) {
    if (r.delay <= 0) continue;
    const k = Math.min(1, r.delay / 0.4);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = "rgba(200,220,255,0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r * (0.7 + 0.5 * k), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 0.35 + 0.3 * (1 - k);
    ctx.strokeStyle = "rgba(230,240,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r.x, r.y - 120 - 40 * (1 - k));
    ctx.lineTo(r.x, r.y - 6);
    ctx.stroke();
    ctx.restore();
  }

  for (const e of w.enemies) {
    const list = e.boss?.teles;
    if (!list) continue;
    for (const t of list) {
      const k = Math.max(0, t.t / t.max);
      const r = t.r * (0.35 + 0.65 * k);
      const rgb =
        t.kind === "thunder" ? "232,208,112" : t.kind === "blood" ? "224,96,90" : "210,90,80";

      ctx.save();
      const g = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, t.r);
      g.addColorStop(0, `rgba(${rgb},0.22)`);
      g.addColorStop(0.75, `rgba(${rgb},0.10)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = `rgba(${rgb},0.9)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, TAU);
      ctx.stroke();

      // 内圈闪烁
      const pulse = 0.4 + Math.sin(time * 14) * 0.25;
      ctx.strokeStyle = `rgba(${rgb},${pulse})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * 0.9, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** 劫主留下的区域伤害：毒痕与血雨是实心圈，雷暴环是会走的一圈线 */
function drawBossHazards(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  for (const h of w.hazards) {
    const k = Math.max(0, h.life / h.max);
    const rgb =
      h.kind === "poison" ? "170,210,90" : h.kind === "blood" ? "224,96,90" : "232,208,112";
    ctx.save();
    if (h.kind === "storm") {
      ctx.strokeStyle = `rgba(${rgb},${0.3 + 0.5 * k})`;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${rgb},${0.5 + 0.4 * k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.stroke();
    } else {
      ctx.globalAlpha = 0.45 + 0.45 * k;
      const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r);
      g.addColorStop(0, `rgba(${rgb},0.85)`);
      g.addColorStop(0.55, `rgba(${rgb},0.55)`);
      g.addColorStop(0.88, `rgba(${rgb},0.28)`);
      g.addColorStop(1, `rgba(${rgb},0.06)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.fill();
      const pulse = 0.5 + Math.sin(time * 4 + h.x * 0.01) * 0.2;
      ctx.strokeStyle = `rgba(${rgb},${pulse * k})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r * 0.92, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBossShots(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  for (const s of w.bossShots) {
    const tone = s.tone ?? "ghost";
    const rgb =
      tone === "poison" ? "180,225,90" : tone === "blood" ? "224,96,90" : tone === "thunder" ? "232,208,112" : "140,230,190";
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 18);
    g.addColorStop(0, `rgba(255,255,255,0.7)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 18, 0, TAU);
    ctx.fill();

    // 尾迹
    const sp = Math.hypot(s.vx, s.vy) || 1;
    const tx = s.x - (s.vx / sp) * 22;
    const ty = s.y - (s.vy / sp) * 22;
    const tg = ctx.createLinearGradient(tx, ty, s.x, s.y);
    tg.addColorStop(0, `rgba(${rgb},0)`);
    tg.addColorStop(1, `rgba(${rgb},0.55)`);
    ctx.strokeStyle = tg;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();

    ctx.fillStyle = `rgba(${rgb},0.95)`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(24,32,26,0.8)";
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * 0.45, 0, TAU);
    ctx.fill();
    void time;
  }
}

function drawBoss(ctx: CanvasRenderingContext2D, e: EnemyEntity, time: number): void {
  const b = e.boss!;
  if (b.buried) return; // 遁地中不露头
  const r = e.r;
  const id = e.def.id;
  const introK = Math.min(1, 1 - b.intro / 1.4);
  const scale = (0.7 + 0.3 * easeOut(introK)) * 1.3;

  ctx.save();
  ctx.translate(e.x, e.y);

  // 地面阴影
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.8, r * 1.05, r * 0.42, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.scale(scale, scale);

  // 骨甲：外圈六段骨板，比整圈更像护甲（只有白骨道人吃这套）
  if (b.armored) {
    ctx.strokeStyle = "rgba(236,232,218,0.85)";
    ctx.lineWidth = 6;
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * TAU + 0.12;
      ctx.beginPath();
      ctx.arc(0, 0, r + 9, a0, a0 + TAU / 6 - 0.24);
      ctx.stroke();
    }
  }

  // 狂暴红晕
  if (b.raged) {
    const g = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.6);
    g.addColorStop(0, "rgba(226,90,80,0.35)");
    g.addColorStop(1, "rgba(226,90,80,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.6, 0, TAU);
    ctx.fill();
  }

  if (id === "bone_daoist") drawBossSkull(ctx, e, b, r);
  else if (id === "millennium_centipede") drawBossCentipede(ctx, e, b, r);
  else if (id === "blood_ancestor") drawBossBlood(ctx, e, b, r, time);
  else drawBossAvatar(ctx, e, b, r, time);

  ctx.restore();
  void time;
}

/** 白骨道人：骷髅头 + 骨冠 + 眼火 */
function drawBossSkull(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  b: { raged: boolean },
  r: number,
): void {
  ctx.fillStyle = e.flash > 0 ? "#fff4e2" : "#d9d2bd";
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 1.05, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = e.flash > 0 ? "#fff4e2" : "#c9c1aa";
  ctx.beginPath();
  ctx.roundRect(-r * 0.55, r * 0.35, r * 1.1, r * 0.55, 6);
  ctx.fill();

  ctx.fillStyle = "rgba(150,140,120,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.26, r * 0.7, r * 0.18, 0, 0, TAU);
  ctx.fill();

  for (const sx of [-1, 1]) {
    ctx.fillStyle = "rgba(120,112,96,0.55)";
    ctx.beginPath();
    ctx.ellipse(sx * r * 0.36, -r * 0.12, r * 0.3, r * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(22,18,16,0.97)";
    ctx.beginPath();
    ctx.ellipse(sx * r * 0.36, -r * 0.1, r * 0.24, r * 0.28, 0, 0, TAU);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(30,26,22,0.9)";
  ctx.beginPath();
  ctx.moveTo(0, r * 0.06);
  ctx.lineTo(r * 0.11, r * 0.24);
  ctx.lineTo(-r * 0.11, r * 0.24);
  ctx.closePath();
  ctx.fill();

  const glow = b.raged ? "rgba(255,120,90,1)" : "rgba(140,220,190,1)";
  for (const sx of [-1, 1]) {
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx * r * 0.36, -r * 0.1, r * 0.09, 0, TAU);
    ctx.fill();
  }

  ctx.strokeStyle = "rgba(60,54,46,0.55)";
  ctx.lineWidth = 2;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * r * 0.18, r * 0.42);
    ctx.lineTo(i * r * 0.18, r * 0.68);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(200,192,170,0.9)";
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * r * 0.3 - 5, -r * 0.9);
    ctx.lineTo(i * r * 0.3, -r * 1.12);
    ctx.lineTo(i * r * 0.3 + 5, -r * 0.9);
    ctx.closePath();
    ctx.fill();
  }
}

/** 千年蜈蚣：一节一节的躯干，头后拖着六段，扭头时整条跟着摆 */
function drawBossCentipede(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  b: { raged: boolean },
  r: number,
): void {
  const sway = Math.sin(e.wobble * 1.6) * 0.16;
  const segs = 7;
  for (let i = segs - 1; i >= 0; i--) {
    const t = i / segs;
    const ang = Math.PI + sway * (1 + t * 2);
    const sx = Math.cos(ang) * r * 0.62 * i;
    const sy = Math.sin(ang) * r * 0.62 * i;
    const rr = r * 0.46 * (1 - t * 0.45);
    ctx.fillStyle = i % 2 === 0 ? "#9cbf4b" : "#86ab3d";
    ctx.beginPath();
    ctx.arc(sx, sy, rr, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(60,80,26,0.55)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, rr, 0, TAU);
    ctx.stroke();
  }
  // 头
  ctx.fillStyle = e.flash > 0 ? "#e8ffb0" : "#a9c95a";
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.92, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(60,80,26,0.6)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.92, 0, 0, TAU);
  ctx.stroke();
  // 触须
  ctx.strokeStyle = "rgba(170,200,110,0.9)";
  ctx.lineWidth = 3;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * r * 0.45, -r * 0.55);
    ctx.quadraticCurveTo(sx * r * 1.1, -r * 1.3, sx * r * 0.6, -r * 1.7);
    ctx.stroke();
  }
  // 复眼
  for (const sx of [-1, 1]) {
    ctx.fillStyle = b.raged ? "rgba(255,110,80,1)" : "rgba(40,60,16,0.95)";
    ctx.beginPath();
    ctx.arc(sx * r * 0.3, -r * 0.18, r * 0.16, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,220,0.75)";
    ctx.beginPath();
    ctx.arc(sx * r * 0.34, -r * 0.24, r * 0.05, 0, TAU);
    ctx.fill();
  }
  // 毒涎
  ctx.fillStyle = "rgba(170,210,90,0.5)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.7, r * 0.5, r * 0.12, 0, 0, TAU);
  ctx.fill();
}

/** 血魔老祖：一团暗血，外面套三层脉动血环与两只竖瞳 */
function drawBossBlood(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  b: { raged: boolean },
  r: number,
  time: number,
): void {
  const pulse = 1 + Math.sin(time * 3) * 0.04;
  ctx.save();
  ctx.scale(pulse, pulse);
  const g = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.15, 0, 0, r);
  g.addColorStop(0, e.flash > 0 ? "#ffd9d4" : "#b84656");
  g.addColorStop(0.6, "#8f2a3c");
  g.addColorStop(1, "#5d1522");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 血管
  ctx.strokeStyle = "rgba(40,10,16,0.45)";
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + e.wobble * 0.35;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.35, Math.sin(a) * r * 0.35);
    ctx.quadraticCurveTo(
      Math.cos(a + 0.4) * r * 0.75,
      Math.sin(a + 0.4) * r * 0.75,
      Math.cos(a) * r * 0.95,
      Math.sin(a) * r * 0.95,
    );
    ctx.stroke();
  }

  // 竖瞳
  for (const sx of [-1, 1]) {
    ctx.fillStyle = "rgba(20,8,10,0.9)";
    ctx.beginPath();
    ctx.ellipse(sx * r * 0.32, -r * 0.1, r * 0.2, r * 0.28, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = b.raged ? "rgba(255,120,90,1)" : "rgba(240,190,120,0.95)";
    ctx.beginPath();
    ctx.ellipse(sx * r * 0.32, -r * 0.1, r * 0.07, r * 0.22, 0, 0, TAU);
    ctx.fill();
  }

  // 吸血的爪
  ctx.strokeStyle = "rgba(226,140,130,0.75)";
  ctx.lineWidth = 4;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * r * 0.8, r * 0.4);
    ctx.lineTo(sx * r * 1.15, r * 0.95);
    ctx.stroke();
  }
}

/** 雷劫化身：黑核 + 三圈反向旋转的雷环 */
function drawBossAvatar(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  b: { raged: boolean },
  r: number,
  time: number,
): void {
  const g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
  g.addColorStop(0, e.flash > 0 ? "#fffbe0" : "#4a4430");
  g.addColorStop(0.65, "#2a2820");
  g.addColorStop(1, "#14130e");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, TAU);
  ctx.fill();

  // 三圈雷环
  for (let i = 0; i < 3; i++) {
    const rr = r * (1.02 + i * 0.16);
    const dir = i % 2 === 0 ? 1 : -1;
    const spin = time * dir * (0.9 + i * 0.3);
    ctx.strokeStyle = b.raged ? `rgba(255,170,110,${0.8 - i * 0.18})` : `rgba(232,208,112,${0.8 - i * 0.18})`;
    ctx.lineWidth = 3 - i * 0.6;
    for (let k = 0; k < 4; k++) {
      const a0 = spin + (k / 4) * TAU;
      ctx.beginPath();
      ctx.arc(0, 0, rr, a0, a0 + 0.42);
      ctx.stroke();
    }
  }

  // 核心闪电
  ctx.fillStyle = b.raged ? "rgba(255,150,90,1)" : "rgba(232,208,112,1)";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.18, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,240,180,0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const a = time * 1.4 + (i / 3) * TAU;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    ctx.stroke();
  }
}

/** 敌人族配色：按标签分色，让 20 波里的十几种怪一眼能分清 */
function enemyPalette(e: EnemyEntity): { body: string; dark: string } {
  if (e.boss) return { body: "#8a6fa8", dark: "#5b4670" };
  if (e.tags.includes("thunder")) return { body: "#dcc063", dark: "#8f7420" };
  if (e.tags.includes("blood")) return { body: "#a53549", dark: "#6b1e2c" };
  if (e.tags.includes("ren")) return { body: "#7b8a99", dark: "#4a5560" };
  if (e.tags.includes("xie")) return { body: "#8f74ab", dark: "#5c4a73" };
  return { body: "#e08a4b", dark: "#c06a30" };
}

/** 敌身贴图缓存：同一种妖形状是固定的，每帧重复走几十条路径纯属浪费填充率 */
const enemySprites = new Map<string, { img: HTMLCanvasElement; half: number }>();

/**
 * 像素风描边：把贴图当遮罩，压成纯黑剪影后按 8 向各偏 1 艺术像素铺一遍，
 * 再把原图盖回去。烘焙期一次性开销，运行时零成本；浏览器不支持 filter 就原样返回。
 */
function outlineSprite(src: HTMLCanvasElement): HTMLCanvasElement {
  const sil = document.createElement("canvas");
  sil.width = src.width;
  sil.height = src.height;
  const sc = sil.getContext("2d");
  if (!sc) return src;
  sc.filter = "brightness(0)";
  if (sc.filter !== "brightness(0)") return src; // 老浏览器：宁可不描边，也别画成彩色重影
  sc.drawImage(src, 0, 0);
  sc.filter = "none";

  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const oc = out.getContext("2d");
  if (!oc) return src;
  oc.imageSmoothingEnabled = false;
  const offs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  for (const [dx, dy] of offs) oc.drawImage(sil, dx, dy);
  oc.drawImage(src, 0, 0);
  return out;
}

function enemySprite(e: EnemyEntity): { img: HTMLCanvasElement; half: number } | null {
  const key = `${e.def.id}|${Math.round(e.r * 2)}`;
  const hit = enemySprites.get(key);
  if (hit) return hit;
  // 贴图覆盖半个边长：妖身最宽的触须约 1.7r，再留一圈余量
  // 鬼火星光晕本就大一圈，单给它更宽的边
  const reach = e.def.id === "ghost_fire" ? 2.3 : 1.75;
  const half = Math.ceil(e.r * 1.18 * reach) + 8;
  // 像素风：贴图按「艺术像素」为最小单位烘，一格就一格，放大时不会糊成灰边
  const S = 1 / ART_PX;
  const cv = document.createElement("canvas");
  cv.width = Math.max(8, Math.round(half * 2 * S));
  cv.height = Math.max(8, Math.round(half * 2 * S));
  const c = cv.getContext("2d");
  if (!c) return null;
  c.imageSmoothingEnabled = false;
  c.scale(S, S);
  const fake = {
    ...e,
    x: half,
    y: half,
    flash: 0,
    wobble: 0,
    spawnT: 1,
    windup: 0,
    stunT: 0,
    dotDps: 0,
  } as EnemyEntity;
  drawEnemyBody(c, fake, 0);
  const rec = { img: outlineSprite(cv), half };
  enemySprites.set(key, rec);
  return rec;
}

function drawEnemy(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  time: number,
): void {
  if (e.boss) {
    drawBoss(ctx, e, time);
    return;
  }

  drawEnemyStatus(ctx, e, time);

  const spr = enemySprite(e);
  if (!spr) {
    drawEnemyBody(ctx, e, time);
    return;
  }

  // 常见路径：整只妖只做位移 + 缩放，不再逐条画路径和渐变
  const k = Math.min(1, e.spawnT / 0.3);
  const spawn = 0.55 + 0.45 * easeOut(k);
  const squash = 1 + Math.sin(e.wobble) * 0.06;
  // 地面阴影单独画：贴图里画不进（低画质时也直接省掉）
  if (!lowFx) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.r * spawn * 0.92, e.r * spawn * 1.02, e.r * spawn * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.scale(spawn, spawn * squash);
  ctx.drawImage(spr.img, -spr.half, -spr.half, spr.half * 2, spr.half * 2);
  ctx.restore();

  // 受击闪白：贴图颜色写死了，用一层叠加椭圆代替
  if (e.flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, e.flash / 0.15) * 0.7;
    ctx.fillStyle = "#fff3d0";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y, e.r * spawn, e.r * spawn * 0.92, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 自爆妖蓄力时身上那圈闪红是动画，贴图会冻住，这里补一层
  if (e.def.behavior === "exploder" && e.windup > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, e.windup * 3) * (0.7 + 0.3 * Math.sin(time * 40));
    ctx.strokeStyle = "rgba(255,120,90,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r * (1.12 + 0.1 * Math.sin(time * 24)), 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

/** 状态层：定身 / 真伤 / 预警，每只妖都要实时动的部分，不进贴图 */
function drawEnemyStatus(
  ctx: CanvasRenderingContext2D,
  e: EnemyEntity,
  time: number,
): void {
  if (e.boss) {
    drawBoss(ctx, e, time);
    return;
  }

  // 定身 / 眩晕：脚下淡蓝环 + 头顶一点冷光，和减速的视觉分开
  if (e.stunT && e.stunT > 0) {
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.2 * Math.sin(time * 16);
    // 脚下地环
    ctx.strokeStyle = "rgba(150,190,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.r * 0.7, e.r * 1.15, e.r * 0.5, 0, 0, TAU);
    ctx.stroke();
    // 头顶钟形罩：一记开口朝下的弧 + 竖符，和「减速」区分开
    ctx.globalAlpha = 0.35 + 0.15 * Math.sin(time * 16);
    ctx.strokeStyle = "rgba(160,200,255,0.9)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(e.x, e.y + e.r * 0.4, e.r * 1.3, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = "rgba(190,215,255,0.95)";
    ctx.fillRect(e.x - 1, e.y - e.r - 12, 2, 7);
    // 持续真伤：头顶三粒紫点
    if (e.dotDps) {
      ctx.fillStyle = "rgba(200,150,255,0.9)";
      for (let k = 0; k < 3; k++) {
        const ph = (time * 2 + k / 3) % 1;
        ctx.globalAlpha = 0.85 - ph * 0.6;
        ctx.beginPath();
        ctx.arc(e.x - 5 + k * 5, e.y - e.r - 14 - ph * 10, 1.8, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 预警先画在世界坐标：俯冲方向线、自爆杀伤圈
  if (e.def.behavior === "dasher" && e.windup > 0) {
    const kk = 1 - e.windup / 0.5;
    ctx.save();
    ctx.globalAlpha = 0.3 + 0.45 * kk;
    ctx.strokeStyle = "#ff7a5c";
    ctx.lineWidth = 2 + 2.5 * kk;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(e.x, e.y);
    ctx.lineTo(e.x + e.dirX * 330, e.y + e.dirY * 330);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (e.def.behavior === "exploder" && e.windup > 0) {
    const rr = e.def.explodeRadius ?? 80;
    const kk = e.windup / 0.7;
    ctx.save();
    ctx.globalAlpha = 0.12 + 0.2 * (1 - kk);
    ctx.fillStyle = "#ff7a5c";
    ctx.beginPath();
    ctx.arc(e.x, e.y, rr, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 0.4 + 0.45 * (1 - kk);
    ctx.strokeStyle = "#ff9a6a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e.x, e.y, rr * (1 - kk * 0.5), 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

/** 敌身本体：形状固定，只在烘焙贴图时跑一次 */
function drawEnemyBody(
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


  if (e.def.id === "ghost_fire") {
    // 鬼火：半透明发光球，飘在半空
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.9);
    g.addColorStop(0, "rgba(214,255,238,0.95)");
    g.addColorStop(0.45, "rgba(150,236,198,0.55)");
    g.addColorStop(1, "rgba(120,220,180,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.9, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(190,255,228,0.95)";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, TAU);
    ctx.fill();
  } else if (e.def.id === "mountain_imp") {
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
    // 其余按族上色：妖=橙、邪=紫、人=青、血=暗红、雷=金
    const pal = enemyPalette(e);

    ctx.fillStyle = pal.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * squash, 0, 0, TAU);
    ctx.fill();

    // 妖有耳，邪祟人形没有
    if (e.tags.includes("yao")) {
      ctx.fillStyle = pal.dark;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * r * 0.45, -r * 0.72);
        ctx.lineTo(s * r * 0.82, -r * 1.28);
        ctx.lineTo(s * r * 0.16, -r * 0.95);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 行为标记：分裂画节、自爆画符带、俯冲画小翅、召唤头顶法环
    if (e.def.behavior === "splitter") {
      ctx.strokeStyle = pal.dark;
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.9, i * r * 0.34);
        ctx.quadraticCurveTo(0, i * r * 0.34 + r * 0.18, r * 0.9, i * r * 0.34);
        ctx.stroke();
      }
    } else if (e.def.behavior === "exploder") {
      ctx.fillStyle = "rgba(255,196,92,0.92)";
      for (let i = -1; i <= 1; i++) {
        ctx.fillRect(-r * 0.85, i * r * 0.36 - 1.5, r * 1.7, 3);
      }
      if (e.windup > 0) {
        ctx.globalAlpha = Math.min(1, e.windup * 3) * (0.7 + 0.3 * Math.sin(time * 40));
        ctx.fillStyle = "#ff5a3c";
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.04, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    } else if (e.def.behavior === "dasher") {
      ctx.fillStyle = pal.dark;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * r * 0.62, -r * 0.2);
        ctx.lineTo(s * r * 1.5, -r * 0.85);
        ctx.lineTo(s * r * 1.42, r * 0.35);
        ctx.closePath();
        ctx.fill();
      }
    } else if (e.def.behavior === "summoner") {
      ctx.strokeStyle = "rgba(196,152,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -r * 1.35, r * 0.38, 0, TAU);
      ctx.stroke();
    } else if (e.def.behavior === "ranged") {
      // 远程背一根法器
      ctx.strokeStyle = pal.dark;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-r * 1.05, -r * 0.55);
      ctx.lineTo(-r * 1.3, r * 0.5);
      ctx.stroke();
    }

    ctx.fillStyle = "#2b211a";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * r * 0.32, -r * 0.16, r * 0.14, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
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

function drawSwordArrays(ctx: CanvasRenderingContext2D, w: World): void {
  for (const a of w.arrays) {
    const k = Math.max(0, a.life / a.maxLife);
    const grow = 0.88 + 0.12 * (1 - k);
    ctx.save();
    // 外阵圈
    ctx.globalAlpha = 0.9 * Math.min(1, k * 2.2);
    ctx.strokeStyle = "rgba(200,176,255,1)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.radius * grow, 0, TAU);
    ctx.stroke();
    // 内阵圈
    ctx.globalAlpha = 0.55 * k;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.radius * 0.6 * grow, 0, TAU);
    ctx.stroke();
    // 放射剑影，随段数旋转
    ctx.globalAlpha = 0.75 * k;
    ctx.lineWidth = 2;
    const spin = a.done * 0.24;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU + spin;
      const r1 = a.radius * 0.32;
      const r2 = a.radius * (0.62 + 0.32 * k);
      ctx.beginPath();
      ctx.moveTo(a.x + Math.cos(ang) * r1, a.y + Math.sin(ang) * r1);
      ctx.lineTo(a.x + Math.cos(ang) * r2, a.y + Math.sin(ang) * r2);
      ctx.stroke();
    }
    // 已落段：中心一道竖向剑光柱
    if (a.done > 0) {
      const frac = a.done / a.ticks;
      const g = ctx.createLinearGradient(a.x, a.y - 260, a.x, a.y + 40);
      g.addColorStop(0, "rgba(200,180,255,0)");
      g.addColorStop(1, `rgba(214,196,255,${0.45 * frac})`);
      ctx.fillStyle = g;
      ctx.fillRect(a.x - 10, a.y - 260, 20, 300);
    }
    ctx.restore();
  }
}

/** 品阶符纹：宝品以上在斩光末端缀 N 枚菱形，N = tier - 2 */
function drawRune(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  n: number,
  k: number,
  color: string,
  dist = 0,
): void {
  ctx.save();
  ctx.translate(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.92 * k;
  const sz = 7 + 1.8 * k;
  for (let i = 0; i < n; i++) {
    const oy = (i - (n - 1) / 2) * 13;
    ctx.beginPath();
    ctx.moveTo(0, oy - sz);
    ctx.lineTo(sz * 0.62, oy);
    ctx.lineTo(0, oy + sz);
    ctx.lineTo(-sz * 0.62, oy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawSlashes(ctx: CanvasRenderingContext2D, w: World): void {
  for (const s of w.slashes) {
    const k = s.life / s.maxLife;
    const stroke = s.crit ? "#ffd76a" : (s.color ?? "rgba(255,255,255,0.92)");
    const tier = s.tier ?? 1;
    // 品阶越高斩光越粗：凡品 1.0 → 道品 1.64
    const tierScale = 1 + (tier - 1) * 0.16;
    const runes = tier - 2;

    // 光束（落日弓）：像素风不吃「加法发光」，改成「暗边 + 实心光柱 + 1 像素白芯」
    if (s.beamWidth) {
      const bw = s.beamWidth * 0.52 * (0.94 + 0.06 * k);
      ctx.save();
      ctx.lineCap = "butt";
      ctx.strokeStyle = stroke;

      ctx.globalAlpha = 0.55 * k;
      ctx.strokeStyle = "rgba(8,11,13,0.75)";
      ctx.lineWidth = bw * 1.12;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();

      ctx.strokeStyle = stroke;
      ctx.globalAlpha = 0.4 * k;
      ctx.lineWidth = bw;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();

      ctx.globalAlpha = k;
      ctx.lineWidth = bw * 0.5;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();

      ctx.strokeStyle = "#fffdf2";
      ctx.globalAlpha = 0.75 * k;
      ctx.lineWidth = ART_PX;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    // 扇形扫击（狐尾鞭 / 石锁）：以玩家为心铺一段扇环 + 淡扇形底
    if (s.arc) {
      const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const rad = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      const a1 = ang - s.arc / 2;
      const a2 = ang + s.arc / 2;

      ctx.save();
      ctx.globalAlpha = 0.13 * k;
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.arc(s.x1, s.y1, rad, a1, a2);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.globalAlpha = k;
      ctx.strokeStyle = stroke;
      // 像素风：把「宽淡线辉光」换成「更宽一档的暗边」，斩光才有硬边
      ctx.lineCap = "butt";
      ctx.strokeStyle = "rgba(8,11,13,0.8)";
      ctx.globalAlpha = 0.7 * k;
      ctx.lineWidth = (3 + 6 * k) * (s.weight ?? 1) * tierScale + ART_PX * 2;
      ctx.beginPath();
      ctx.arc(s.x1, s.y1, rad * (0.9 + 0.1 * k), a1, a2);
      ctx.stroke();

      ctx.globalAlpha = k;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = (3 + 6 * k) * (s.weight ?? 1) * tierScale;
      ctx.beginPath();
      ctx.arc(s.x1, s.y1, rad * (0.9 + 0.1 * k), a1, a2);
      ctx.stroke();

      // 弧心一道极细的亮芯，读起来像「挥过去的刃」
      ctx.strokeStyle = "#fffdf2";
      ctx.globalAlpha = 0.55 * k;
      ctx.lineWidth = ART_PX * 0.5;
      ctx.beginPath();
      ctx.arc(s.x1, s.y1, rad * (0.9 + 0.1 * k), a1, a2);
      ctx.stroke();

      // 扇口两端的散点，强调「扫过去」的观感
      ctx.fillStyle = stroke;
      ctx.globalAlpha = 0.8 * k;
      for (const a of [a1, a2]) {
        ctx.beginPath();
        ctx.arc(s.x1 + Math.cos(a) * rad, s.y1 + Math.sin(a) * rad, 3 + 2 * k, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      // 品阶符纹落在弧顶
      if (runes > 0) {
        const mid = ang;
        drawRune(
          ctx,
          s.x1 + Math.cos(mid) * rad,
          s.y1 + Math.sin(mid) * rad,
          mid + Math.PI / 2,
          runes,
          k,
          stroke,
          16,
        );
      }
      continue;
    }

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
    ctx.strokeStyle = stroke;
    // 像素风：暗边垫底代替辉光，五行色依然分得开
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(8,11,13,0.8)";
    ctx.globalAlpha = 0.7 * k;
    ctx.lineWidth = (2 + 5 * k) * (s.weight ?? 1) * tierScale + ART_PX * 2;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.quadraticCurveTo(cx, cy, s.x2, s.y2);
    ctx.stroke();

    ctx.globalAlpha = k;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (2 + 5 * k) * (s.weight ?? 1) * tierScale;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.quadraticCurveTo(cx, cy, s.x2, s.y2);
    ctx.stroke();

    ctx.strokeStyle = "#fffdf2";
    ctx.globalAlpha = 0.5 * k;
    ctx.lineWidth = ART_PX * 0.5;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.quadraticCurveTo(cx, cy, s.x2, s.y2);
    ctx.stroke();

    ctx.fillStyle = s.crit ? "#ffe9b0" : stroke;
    ctx.globalAlpha = 0.95 * k;
    ctx.beginPath();
    ctx.arc(s.x2, s.y2, (3 + 3 * k) * (s.weight ?? 1) * tierScale, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (runes > 0) {
      drawRune(ctx, s.x2, s.y2, Math.atan2(s.y2 - s.y1, s.x2 - s.x1), runes, k, stroke, 18);
    }
  }
}


/** 幻纹的残影：一圈半透明的虚影，让敌人扑过去的那点时间看得见 */
function drawDecoy(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  const d = w.decoy;
  if (!d || d.t <= 0) return;
  const k = Math.min(1, d.t);
  ctx.save();
  ctx.globalAlpha = 0.32 * k;
  ctx.fillStyle = "#9fd6ff";
  ctx.beginPath();
  ctx.ellipse(d.x, d.y, 19, 17, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.16 * k;
  ctx.strokeStyle = "#9fd6ff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(d.x, d.y, 26 + Math.sin(time * 8) * 2, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/** 阶位主色：凡灰、灵青、宝蓝、仙紫、道金 */
function tierTint(tier: number): string {
  return tier >= 5 ? "#ffd37a" : tier === 4 ? "#d3a6ff" : tier === 3 ? "#8fb0ff" : tier === 2 ? "#9fd8c8" : "#cbd5e1";
}

/**
 * 手持法宝：每件绕身一圈站位，出手时朝目标甩出去。
 * 零美术方案——按类别画剪影：剑/钝器/符/铃/旗/弓/镜与葫芦。
 */
function drawHeldWeapons(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  const list = w.weapons.slice(0, 6);
  const n = list.length;
  if (!n) return;

  for (let i = 0; i < n; i++) {
    const inst = list[i];
    const anim = w.weaponAnim[i];
    // 左右各一列：靠身体两侧立着，不绕圈、不糊脸
    const half = Math.ceil(n / 2);
    const side = i < half ? -1 : 1;
    const row = i < half ? i : i - half;
    const rows = n === 1 ? 1 : Math.max(1, n - half);
    const hx = side * 42;
    const hy = -((rows - 1) * 14) + row * 28 + 6;
    const restA = side < 0 ? -Math.PI / 2 : Math.PI / 2;

    ctx.save();
    ctx.translate(hx, hy);
    let rot = restA + (side < 0 ? -0.22 : 0.22) * (row === 0 ? 1 : -0.4);
    let lunge = 0;
    if (anim && anim.t > 0.02) {
      const k = Math.min(1, anim.t);
      rot = anim.aim + Math.PI / 2 + 0.3;
      lunge = 9 * k;
    }
    ctx.translate(Math.cos(rot - Math.PI / 2) * lunge, Math.sin(rot - Math.PI / 2) * lunge);
    ctx.rotate(rot);
    ctx.scale(0.9, 0.9);
    // 出手时留一记残影，静止时轻微呼吸摆动
    if (anim && anim.t > 0.05) {
      ctx.save();
      ctx.globalAlpha = 0.25 * anim.t;
      ctx.rotate(-0.55 * anim.t);
      ctx.translate(0, -2);
      drawWeaponShape(ctx, inst.def.class, inst.baseId, inst.tier, 0);
      ctx.restore();
    }
    drawWeaponShape(ctx, inst.def.class, inst.baseId, inst.tier, Math.sin(time * 2.1 + i) * 0.04);
    ctx.restore();
  }
}

/** 单件法宝剪影：手柄在原点，刃/头朝 -y */
function drawWeaponShape(
  ctx: CanvasRenderingContext2D,
  cls: string,
  id: string,
  tier: number,
  tilt: number,
): void {
  const tint = tierTint(tier);
  const len = 12 + tier * 1.2;
  ctx.save();
  ctx.rotate(tilt);

  const handle = () => {
    ctx.strokeStyle = "#7a5230";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(0, -2);
    ctx.stroke();
    ctx.fillStyle = "#c9a24a";
    ctx.fillRect(-2.6, 4, 5.2, 2.2);
  };

  if (cls === "sword") {
    handle();
    ctx.fillStyle = tint;
    ctx.globalAlpha = id === "taixu_sword" ? 0.72 : 1;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(2.4, -6);
    ctx.lineTo(1.5, -len - 8);
    ctx.lineTo(0, -len - 12);
    ctx.lineTo(-1.5, -len - 8);
    ctx.lineTo(-2.4, -6);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, -len - 6);
    ctx.stroke();
  } else if (cls === "blade") {
    handle();
    ctx.fillStyle = tint;
    if (id === "stone_lock") {
      ctx.beginPath();
      ctx.arc(0, -len - 2, 7.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath();
      ctx.arc(-2, -len - 4, 2.2, 0, TAU);
      ctx.fill();
    } else if (id === "vajra_fist") {
      ctx.beginPath();
      ctx.roundRect(-4, -len - 6, 8, 10, 3);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(-2.6, -4);
      ctx.lineTo(2.6, -4);
      ctx.lineTo(3.6, -len - 4);
      ctx.lineTo(-3.6, -len - 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (cls === "talisman") {
    ctx.fillStyle = "#e8d8a4";
    ctx.fillRect(-3.6, -len - 10, 7.2, len + 4);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(-1.6, -len - 6 + k * 5);
      ctx.lineTo(1.6, -len - 6 + k * 5);
      ctx.stroke();
    }
    ctx.strokeStyle = "#9a6a3a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(0, 3);
    ctx.stroke();
  } else if (cls === "sound") {
    ctx.strokeStyle = "#7a5230";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -len + 4, 6, Math.PI * 0.9, Math.PI * 2.1);
    ctx.stroke();
    ctx.fillStyle = tint;
    if (id === "jiaowei_qin") {
      ctx.beginPath();
      ctx.moveTo(-7, -4);
      ctx.quadraticCurveTo(0, -12, 7, -4);
      ctx.quadraticCurveTo(0, -7, -7, -4);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, -len + 4, 6.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.beginPath();
      ctx.arc(0, -len + 4, 2.4, 0, TAU);
      ctx.fill();
    }
  } else if (cls === "array") {
    // 旗：杆 + 布。招魂幡的布是幽紫，万魂幡双旗
    ctx.strokeStyle = "#6b4a2a";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(0, -len - 10);
    ctx.stroke();
    const sx = Math.sin(0) * 0.0 + 7;
    const col = id === "soul_banner" ? "#a98cff" : id === "ten_thousand_souls" ? "#8f7ae6" : tint;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, -len - 10);
    ctx.lineTo(sx, -len - 6);
    ctx.lineTo(sx + 1, -len + 2);
    ctx.lineTo(0, -len - 2);
    ctx.closePath();
    ctx.fill();
    if (id === "ten_thousand_souls") {
      ctx.beginPath();
      ctx.moveTo(0, -len - 2);
      ctx.lineTo(sx - 1, -len + 1);
      ctx.lineTo(sx, -len + 9);
      ctx.lineTo(0, -len + 5);
      ctx.closePath();
      ctx.fill();
    }
  } else if (cls === "ranged") {
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(3, -len, 12, Math.PI * 0.62, Math.PI * 1.38);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4, -len - 6);
    ctx.lineTo(-4, -len + 6);
    ctx.stroke();
  } else {
    // 奇门：照妖镜 / 紫金葫芦
    if (id === "demon_gourd") {
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.arc(0, -8, 5, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -17, 6.5, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#6b4a2a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-2, -22);
      ctx.lineTo(0, -26);
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(210,235,255,0.85)";
      ctx.beginPath();
      ctx.arc(0, -len + 2, 7.4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = tint;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -len + 2, 7.4, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-3, -len - 1);
      ctx.lineTo(3, -len + 5);
      ctx.stroke();
    }
  }

  // 阶位微光，让高阶法宝在暗场里能看出差别
  if (tier >= 3) {
    ctx.globalAlpha = 0.16 + tier * 0.03;
    ctx.fillStyle = tint;
    ctx.beginPath();
    ctx.arc(0, -len / 2 - 3, 2.6, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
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

  // 主体光晕：像素风不用径向渐变（糊成一片），靠亮色本体 + 地面阴影把自己托出来


  // 护体（太极纹）：盾越厚圈越亮
  const shield = p.shield ?? 0;
  if (shield > 0) {
    const k = Math.min(1, shield / Math.max(1, p.maxHp * 0.5));
    ctx.strokeStyle = `rgba(159,224,200,${0.3 + k * 0.45})`;
    ctx.lineWidth = 1.8 + k * 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, TAU);
    ctx.stroke();
  }

  // 阴影
  ctx.globalAlpha = blink * 0.24;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(0, 16, 16, 6, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = blink;

  const isQing = w.characterId === "qingshuang";

  // 身体
  const bodyCol = p.hurt > 0 ? "#ff8f76" : isQing ? "#c8dce6" : C.potato;
  // 薯身用径向渐变：左上受光、右下压暗，平面圆点才有体积
  if (p.hurt > 0) {
    ctx.fillStyle = bodyCol;
  } else {
    // 像素风：渐变换成「两档实色」——整颗底色 + 左上受光块（色阶跳变本身就是像素质感）
    ctx.fillStyle = isQing ? "#a8c8d8" : C.potatoDark;
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 17, 0, 0, TAU);
  ctx.fill();

  // 受光面：左上压一块更亮的实色，代替渐变里的第一档
  if (p.hurt <= 0) {
    ctx.fillStyle = isQing ? "#e8f6ff" : "#f2d5a2";
    ctx.beginPath();
    ctx.ellipse(-2, -3, 16, 13.5, 0, 0, TAU);
    ctx.fill();
  }

  // 底部暗面
  ctx.fillStyle = p.hurt > 0 ? "#e06a55" : isQing ? "#8fb4c8" : C.potatoDark;
  ctx.globalAlpha = blink * 0.55;
  ctx.beginPath();
  ctx.ellipse(0, 7, 16, 9, 0, 0, Math.PI);
  ctx.fill();
  ctx.globalAlpha = blink;

  // 轮廓：暗底上钉一圈更深的边，主体才不糊进地面（像素风下按 1 艺术像素起算）
  ctx.strokeStyle = "rgba(14,12,11,0.85)";
  ctx.lineWidth = ART_PX;
  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 17, 0, 0, TAU);
  ctx.stroke();

  // 高光：左上一点，跟渐变一起给圆脸加光
  ctx.fillStyle = "rgba(255,252,240,0.38)";
  ctx.beginPath();
  ctx.ellipse(-6.5, -7.5, 7.5, 4.6, -0.5, 0, TAU);
  ctx.fill();

  if (isQing && w.weapons.length === 0) {
    // 剑修背剑，代替灵薯的芽（手里拿到法宝后就让位给真法宝）
    const sway = Math.sin(time * 2.2) * 0.05;
    ctx.save();
    ctx.rotate(-0.5 + sway);
    ctx.fillStyle = "rgba(240,252,255,0.95)";
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(3.6, -22);
    ctx.lineTo(1.7, 10);
    ctx.lineTo(-1.7, 10);
    ctx.lineTo(-3.6, -22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#c9a24a";
    ctx.fillRect(-9, 8, 18, 3);
    ctx.restore();
  } else {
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

  // 手里的法宝（最后画，压在身上，看起来是握着）
  drawHeldWeapons(ctx, w, time);

  ctx.restore();
}

const fontCache = new Map<number, string>();

function floaterFont(size: number): string {
  let f = fontCache.get(size);
  if (!f) {
    f = `bold ${size}px ${FONT}`;
    fontCache.set(size, f);
  }
  return f;
}

function drawFloaters(ctx: CanvasRenderingContext2D, w: World): void {
  // 字一多就不描黑边：既看不清，描边还要把每条字画两遍
  const outline = w.floaters.length <= 14 && !lowFx;
  for (const f of w.floaters) {
    const k = f.life / f.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.font = floaterFont(f.size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (outline) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.strokeText(f.text, f.x, f.y);
    }
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }
}
