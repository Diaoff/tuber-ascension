import { TAU } from "../core/util";
import type { World } from "../game/world";
import type { InsightDef } from "../types";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

const TIER_COLOR: Record<number, string> = {
  1: "#cfc8b6",
  2: "#7cc47f",
  3: "#e2c069",
};

const TIER_NAME: Record<number, string> = {
  1: "常悟",
  2: "妙悟",
  3: "顿悟",
};

const CARD_W = 224;
const CARD_H = 300;
const GAP = 24;

export function insightRects(): { x: number; y: number; w: number; h: number }[] {
  const total = CARD_W * 4 + GAP * 3;
  const x0 = (1280 - total) / 2;
  const y = 226;
  return [0, 1, 2, 3].map((i) => ({
    x: x0 + i * (CARD_W + GAP),
    y,
    w: CARD_W,
    h: CARD_H,
  }));
}

/** 悟道界面的「换一批」按钮 */
export function insightRerollRect(): { x: number; y: number; w: number; h: number } {
  return { x: 500, y: 546, w: 280, h: 38 };
}

export function hitInsightReroll(x: number, y: number): boolean {
  const r = insightRerollRect();
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function hitInsight(x: number, y: number): number | null {
  const rects = insightRects();
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
  }
  return null;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxW && line) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  r: { x: number; y: number; w: number; h: number },
  def: InsightDef,
  hot: boolean,
  idx: number,
  time: number,
): void {
  const color = TIER_COLOR[def.tier] ?? "#cfc8b6";

  ctx.save();
  ctx.shadowColor = hot ? "rgba(226,192,105,0.45)" : "rgba(0,0,0,0.4)";
  ctx.shadowBlur = hot ? 26 : 14;
  ctx.fillStyle = hot ? "rgba(30,34,40,0.98)" : "rgba(22,26,31,0.96)";
  roundRect(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = hot ? color : "rgba(190,180,160,0.22)";
  ctx.lineWidth = hot ? 2.4 : 1.4;
  roundRect(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.stroke();

  const cx = r.x + r.w / 2;

  // 品阶条
  ctx.fillStyle = color;
  roundRect(ctx, r.x, r.y, r.w, 4, 2);
  ctx.fill();

  // 序号
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 13px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText(String(idx + 1), r.x + 14, r.y + 26);

  // 品阶
  ctx.textAlign = "right";
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = color;
  ctx.fillText(TIER_NAME[def.tier] ?? "", r.x + r.w - 14, r.y + 26);

  // 卡牌符号（悟道用的圆形符号，随品阶变色）
  const gy = r.y + 92;
  const rad = 34;
  ctx.save();
  ctx.translate(cx, gy);
  ctx.rotate(time * (def.tier >= 3 ? 0.5 : 0.22));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.arc(0, 0, rad, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, rad * 0.62, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * rad * 0.31, Math.sin(a) * rad * 0.31, 3.6, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();

  // 名字
  ctx.textAlign = "center";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = "#f0e9d6";
  ctx.fillText(def.name, cx, r.y + 158);

  // 描述：主收益一行，顿悟的代价（逗号之后）单独用暗红标出
  ctx.font = `400 14px ${FONT}`;
  const [gain, cost] = def.desc.split("，");
  let ly = r.y + 190;
  ctx.fillStyle = "rgba(214,206,190,0.82)";
  for (const l of wrap(ctx, gain ?? "", r.w - 40)) {
    ctx.fillText(l, cx, ly);
    ly += 21;
  }
  if (cost) {
    ctx.fillStyle = "rgba(224,146,122,0.92)";
    for (const l of wrap(ctx, cost, r.w - 40)) {
      ctx.fillText(l, cx, ly);
      ly += 21;
    }
  }

  // 底部提示
  const pulse = 0.55 + Math.sin(time * 3) * 0.15;
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = hot ? `rgba(232,192,105,${pulse + 0.35})` : "rgba(190,180,160,0.45)";
  ctx.fillText(hot ? "择此道" : "点选悟道", cx, r.y + r.h - 24);
}

export function drawInsight(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
  pointer: { x: number; y: number } | null,
): void {
  ctx.fillStyle = "rgba(10,12,15,0.86)";
  ctx.fillRect(0, 0, 1280, 720);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 34px ${FONT}`;
  ctx.fillStyle = "#e8c877";
  ctx.fillText("悟 道", 640, 96);

  ctx.font = `400 15px ${FONT}`;
  ctx.fillStyle = "rgba(214,206,190,0.7)";
  const left = w.pendingPicks;
  ctx.fillText(
    `第 ${w.wave} 劫已渡 · 天地留一线机缘，择其一${left > 0 ? `　（还欠 ${left} 次）` : ""}`,
    640,
    140,
  );

  const rects = insightRects();
  let hot = -1;
  if (pointer) hot = hitInsight(pointer.x, pointer.y) ?? -1;

  w.insightOptions.forEach((def, i) => {
    drawCard(ctx, rects[i], def, hot === i, i, time);
  });

  // 换一批：花灵石重摇四张（不消耗攒下的次数）
  const rr = insightRerollRect();
  const cost = w.insightRerollCost();
  const can = w.material >= cost;
  const hv = pointer !== null && hitInsightReroll(pointer.x, pointer.y);
  ctx.save();
  ctx.fillStyle = can
    ? hv
      ? "rgba(226,192,105,0.30)"
      : "rgba(226,192,105,0.16)"
    : "rgba(232,226,214,0.05)";
  roundRect(ctx, rr.x, rr.y, rr.w, rr.h, 8);
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = can ? "rgba(226,192,105,0.9)" : "rgba(232,226,214,0.14)";
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 14px ${FONT}`;
  ctx.fillStyle = can ? "rgba(240,224,180,0.95)" : "rgba(232,226,214,0.3)";
  ctx.fillText(`换一批　${cost} 灵石（现有 ${w.material}）`, 640, rr.y + rr.h / 2 + 1);
  ctx.restore();

  // 保底提示
  const floor = w.insightFloorTier();
  if (floor > 1) {
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = "rgba(232,192,105,0.6)";
    ctx.fillText(`本境保底 ${TIER_NAME[floor]}`, 640, 168);
  }

  ctx.font = `400 13px ${FONT}`;
  ctx.fillStyle = "rgba(190,180,160,0.5)";
  ctx.fillText("点击卡片，或按 1 / 2 / 3 / 4　·　按 R 换一批", 640, 608);
}

/** 与 shop-ui 共用的圆角矩形 */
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
