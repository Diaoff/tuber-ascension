import { CHARACTERS } from "../config";
import { TALENTS, talentCost, talentLevel } from "../game/meta";
import type { World } from "../game/world";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

const CARD_W = 352;
const CARD_H = 392;
const GAP = 56;
const CARD_Y = 208;

/** 目前可选的两个道体 */
export const TITLE_IDS = ["tulingzi", "qingshuang"];

export function titleRects(): { x: number; y: number; w: number; h: number }[] {
  const total = CARD_W * TITLE_IDS.length + GAP * (TITLE_IDS.length - 1);
  const x0 = (1280 - total) / 2;
  return TITLE_IDS.map((_, i) => ({
    x: x0 + i * (CARD_W + GAP),
    y: CARD_Y,
    w: CARD_W,
    h: CARD_H,
  }));
}

/** 底部一排转世天赋按钮 */
const TAL_W = 182;
const TAL_H = 34;
const TAL_GAP = 12;
const TAL_Y = 626;

export function talentRects(): { x: number; y: number; w: number; h: number }[] {
  const total = TAL_W * TALENTS.length + TAL_GAP * (TALENTS.length - 1);
  const x0 = (1280 - total) / 2;
  return TALENTS.map((_, i) => ({
    x: x0 + i * (TAL_W + TAL_GAP),
    y: TAL_Y,
    w: TAL_W,
    h: TAL_H,
  }));
}

export function hitTalent(x: number, y: number): string | null {
  const rects = talentRects();
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return TALENTS[i].id;
  }
  return null;
}

export function hitTitle(x: number, y: number): number | null {
  const rects = titleRects();
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
  }
  return null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  id: string,
  time: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  if (id === "qingshuang") {
    // 青霜：青白身影 + 一道横剑
    ctx.fillStyle = "#c8dce6";
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8fb4c8";
    ctx.beginPath();
    ctx.ellipse(0, 22, 30, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    // 眼
    ctx.fillStyle = "rgba(28,38,46,0.9)";
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sx * 12, -4, 4.2, 5.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 剑
    const sway = Math.sin(time * 1.4) * 0.05;
    ctx.save();
    ctx.translate(30, 14);
    ctx.rotate(0.62 + sway);
    ctx.fillStyle = "rgba(236,250,255,0.95)";
    ctx.beginPath();
    ctx.moveTo(0, -70);
    ctx.lineTo(4.6, -54);
    ctx.lineTo(2, 20);
    ctx.lineTo(-2, 20);
    ctx.lineTo(-4.6, -54);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#c9a24a";
    ctx.fillRect(-10, 16, 20, 4);
    ctx.restore();
  } else {
    // 土灵子：土黄灵薯 + 芽
    ctx.fillStyle = "#c99a5b";
    ctx.beginPath();
    ctx.ellipse(0, 4, 36, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(150,110,60,0.5)";
    for (const [dx, dy] of [[-14, 18], [12, 22], [-2, 30]]) {
      ctx.beginPath();
      ctx.ellipse(dx, dy, 3.4, 2.6, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(28,24,20,0.85)";
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sx * 12, -2, 4.2, 5.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 芽
    ctx.strokeStyle = "#7fae6a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -36);
    ctx.quadraticCurveTo(6, -52, 16, -56);
    ctx.stroke();
    ctx.fillStyle = "#8fc47a";
    ctx.beginPath();
    ctx.ellipse(19, -57, 9, 5, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function statLine(k: string, v: number): string {
  const names: Record<string, string> = {
    damagePct: "术威",
    crit: "破妄",
    harvesting: "采灵",
    elemental: "五行",
    melee: "锋锐",
    ranged: "灵射",
    armor: "罡气",
    dodge: "遁光",
    attackSpeed: "疾手",
    speedPct: "御风",
    maxHp: "气血",
  };
  const n = names[k] ?? k;
  return `${n} ${v > 0 ? "+" : ""}${v}${k.endsWith("Pct") || k === "crit" || k === "dodge" || k === "harvesting" ? "%" : ""}`;
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  r: { x: number; y: number; w: number; h: number },
  id: string,
  hot: boolean,
  idx: number,
  time: number,
): void {
  const def = CHARACTERS.find((c) => c.id === id);
  if (!def) return;
  const accent = id === "qingshuang" ? "#8fc8e8" : "#d8b56a";

  ctx.save();
  ctx.shadowColor = hot ? "rgba(226,192,105,0.4)" : "rgba(0,0,0,0.45)";
  ctx.shadowBlur = hot ? 28 : 16;
  ctx.fillStyle = hot ? "rgba(30,34,40,0.98)" : "rgba(20,24,29,0.96)";
  roundRect(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = hot ? accent : "rgba(190,180,160,0.2)";
  ctx.lineWidth = hot ? 2.4 : 1.3;
  roundRect(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.stroke();

  ctx.fillStyle = accent;
  roundRect(ctx, r.x, r.y, r.w, 4, 2);
  ctx.fill();

  const cx = r.x + r.w / 2;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 13px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  ctx.fillText(String(idx + 1), r.x + 16, r.y + 24);

  ctx.textAlign = "right";
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.55)";
  ctx.fillText(`${def.slots} 灵窍`, r.x + r.w - 16, r.y + 24);

  drawAvatar(ctx, cx, r.y + 96, id, time);

  ctx.textAlign = "center";
  ctx.font = `700 30px ${FONT}`;
  ctx.fillStyle = "#f0e9d6";
  ctx.fillText(def.name, cx, r.y + 168);

  ctx.font = `400 13px ${FONT}`;
  ctx.fillStyle = "rgba(200,192,176,0.6)";
  ctx.fillText(def.title, cx, r.y + 194);

  // 属性行
  ctx.font = `400 13px ${FONT}`;
  const entries = Object.entries(def.stats);
  const lineH = 20;
  let y = r.y + 224;
  for (const [k, v] of entries) {
    ctx.fillStyle = v > 0 ? "rgba(150,214,150,0.9)" : "rgba(220,140,130,0.9)";
    ctx.fillText(statLine(k, v), cx, y);
    y += lineH;
  }

  // 规则
  const cls = def.rules.find((x) => x.startsWith("only_class:"));
  if (cls) {
    ctx.fillStyle = "#e8c877";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText("只认剑类法宝", cx, y + 6);
    y += lineH + 4;
  }

  // 初始法宝
  ctx.fillStyle = "rgba(200,192,176,0.6)";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(`初始法宝 · ${id === "qingshuang" ? "青霜剑" : "桃木剑"}`, cx, r.y + 302);

  // 玩法
  ctx.fillStyle = "rgba(214,206,190,0.72)";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(def.playstyle.slice(0, 20), cx, r.y + 328);
  if (def.playstyle.length > 20) {
    ctx.fillText(def.playstyle.slice(20, 40), cx, r.y + 346);
  }

  const pulse = 0.6 + Math.sin(time * 3) * 0.16;
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = hot ? `rgba(232,192,105,${pulse + 0.3})` : "rgba(190,180,160,0.4)";
  ctx.fillText(hot ? "入此道" : "点选道体", cx, r.y + r.h - 22);
}

export function drawTitle(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
  pointer: { x: number; y: number } | null,
): void {
  ctx.fillStyle = "#0d1014";
  ctx.fillRect(0, 0, 1280, 720);

  // 背景微光
  const g = ctx.createRadialGradient(640, 300, 40, 640, 300, 620);
  g.addColorStop(0, "rgba(60,70,84,0.55)");
  g.addColorStop(1, "rgba(13,16,20,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 720);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 46px ${FONT}`;
  ctx.fillStyle = "#e8c877";
  ctx.fillText("灵 薯 问 道", 640, 96);

  ctx.font = `400 14px ${FONT}`;
  ctx.fillStyle = "rgba(200,192,176,0.5)";
  ctx.fillText("TUBER ASCENSION · DAO OF THE SPUD", 640, 140);

  ctx.font = `400 14px ${FONT}`;
  ctx.fillStyle = "rgba(214,206,190,0.62)";
  ctx.fillText("择一道体，入此劫", 640, 172);

  const rects = titleRects();
  let hot = -1;
  if (pointer) hot = hitTitle(pointer.x, pointer.y) ?? -1;

  TITLE_IDS.forEach((id, i) => {
    drawCard(ctx, rects[i], id, hot === i, i, time);
  });

  // 道行与转世履历（右上角）
  ctx.textAlign = "right";
  ctx.font = `700 17px ${FONT}`;
  ctx.fillStyle = "#e8c877";
  ctx.fillText(`道行 ${w.meta.daohen}`, 1240, 96);
  ctx.font = `400 12px ${FONT}`;
  ctx.fillStyle = "rgba(200,192,176,0.55)";
  ctx.fillText(
    `第 ${w.meta.runs} 世 · 通关 ${w.meta.wins} 次 · 最远第 ${w.meta.best} 劫`,
    1240,
    118,
  );
  ctx.textAlign = "center";

  // 转世天赋
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = "rgba(200,192,176,0.42)";
  ctx.fillText("转世天赋 · 用道行买，下一世开局生效", 640, 608);

  const rects2 = talentRects();
  TALENTS.forEach((def, i) => {
    const r = rects2[i];
    const lv = talentLevel(w.meta, def.id);
    const cost = talentCost(w.meta, def.id);
    const maxed = lv >= def.max;
    const afford = !maxed && w.meta.daohen >= cost;
    const hot =
      pointer !== null &&
      pointer.x >= r.x &&
      pointer.x <= r.x + r.w &&
      pointer.y >= r.y &&
      pointer.y <= r.y + r.h;

    ctx.save();
    ctx.fillStyle = maxed
      ? "rgba(40,54,48,0.95)"
      : hot && afford
        ? "rgba(52,50,38,0.98)"
        : "rgba(24,28,34,0.95)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fill();
    ctx.strokeStyle = maxed
      ? "rgba(126,196,150,0.5)"
      : afford
        ? "rgba(226,192,105,0.55)"
        : "rgba(200,192,176,0.16)";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = maxed ? "rgba(150,214,160,0.95)" : "rgba(238,232,220,0.92)";
    ctx.fillText(`${def.name} ${lv}/${def.max}`, r.x + 12, r.y + 13);
    ctx.font = `400 10.5px ${FONT}`;
    ctx.fillStyle = "rgba(200,192,176,0.55)";
    ctx.fillText(def.desc, r.x + 12, r.y + 28);

    ctx.textAlign = "right";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = maxed ? "rgba(126,196,150,0.85)" : afford ? "#e8c877" : "rgba(200,192,176,0.35)";
    ctx.fillText(maxed ? "已满" : `${cost}`, r.x + r.w - 12, r.y + 19);
    ctx.restore();
  });

  if (w.titleTip && w.titleTipTimer > 0) {
    ctx.textAlign = "center";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = "rgba(226,192,105,0.9)";
    ctx.fillText(w.titleTip, 640, 678);
  }

  ctx.textAlign = "center";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillStyle = "rgba(190,180,160,0.4)";
  ctx.fillText("点击卡片，或按 1 / 2", 640, 700);
  void w;
}
