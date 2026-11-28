import { TAU } from "../core/util";
import { MERGE_MAX_TIER, type World } from "../game/world";
import type { ShopGood } from "../types";
import BALANCE from "../data/balance.json";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

const TIER_COLOR: Record<number, string> = {
  1: "#cfc8b6",
  2: "#7cc47f",
  3: "#6fb3e0",
  4: "#b58ce0",
  5: "#e2c069",
};

const TIER_NAME: Record<number, string> = {
  1: "凡品",
  2: "灵品",
  3: "宝品",
  4: "仙品",
  5: "道品",
};

const STAT_NAME: Record<string, string> = {
  maxHp: "气血",
  regen: "回春",
  lifesteal: "噬灵",
  damage: "术威",
  damagePct: "术威%",
  armor: "罡气",
  dodge: "遁光",
  speed: "移速",
  speedPct: "移速%",
  attackSpeed: "疾手",
  crit: "破妄",
  luck: "气运",
  pickup: "采灵",
  range: "器长",
  slots: "灵窍",
  harvesting: "采灵",
  materialDropPct: "灵石%",
  materialPct: "灵石%",
  melee: "近战",
  elemental: "五行",
  rangePct: "器长%",
  slowOnHitPct: "寒滞%",
  thunderOnHit: "雷击",
  thunderDamagePct: "雷伤%",
  revive: "还魂",
  damageToShieldPct: "护体%",
  shieldDuration: "护体时长",
  everyNthHit: "连击",
  healOnKillPct: "击杀回春%",
  knockbackBonusPct: "击退%",
  knockedDamageBonusPct: "追伤%",
  afterimageOnDodge: "遁影",
  tauntDuration: "引仇",
  autoTurretPerWave: "灵阵",
  turretPowerPct: "阵威%",
  shopSlots: "货位",
  shopGuaranteeTier: "保底品阶",
  curse: "业障",
};

const KIND_NAME: Record<string, string> = {
  weapon: "法宝",
  pill: "丹药",
  material: "灵材",
  daoMark: "道纹",
  accessory: "配饰",
};

const AREA_TOP = 120;
const CARD_H = 330;
const MAX_TOTAL_W = 1110;
const GAP = 18;

export const REROLL_BTN = { x: 372, y: 588, w: 208, h: 58 };
/** 已装法宝（炼化区）：卡片区与按钮区之间的空档 */
const SELL_Y = 470;
const SELL_H = 60;
const SELL_W = 152;
const SELL_GAP = 12;
const SELL_X0 = 132;

export function sellRect(index: number): { x: number; y: number; w: number; h: number } {
  return { x: SELL_X0 + index * (SELL_W + SELL_GAP), y: SELL_Y, w: SELL_W, h: SELL_H };
}
export const CONTINUE_BTN = { x: 700, y: 588, w: 208, h: 58 };
/** 左侧空位：还愿（赎掉一条业障） */
export const REDEEM_BTN = { x: 44, y: 588, w: 208, h: 58 };

function cardWidths(n: number): { w: number; startX: number } {
  if (n <= 0) return { w: 0, startX: 640 };
  const w = Math.min(250, (MAX_TOTAL_W - GAP * (n - 1)) / n);
  const total = n * w + GAP * (n - 1);
  return { w, startX: (1280 - total) / 2 };
}

export function cardRect(
  index: number,
  count: number,
): { x: number; y: number; w: number; h: number } {
  const { w, startX } = cardWidths(count);
  return { x: startX + index * (w + GAP), y: AREA_TOP, w, h: CARD_H };
}

/**
 * 选中态下卡片底部的三个小按钮：炼化 / 洗练 / 合璧（只有同款凑齐才画合璧）。
 * 卡片只有 152 宽，三个按钮必须挤在卡内，否则右侧那颗会落进下一张卡。
 */
export function sellActionRects(index: number): {
  sell: { x: number; y: number; w: number; h: number };
  reforge: { x: number; y: number; w: number; h: number };
  merge: { x: number; y: number; w: number; h: number };
} {
  const r = sellRect(index);
  return {
    sell: { x: r.x + 6, y: r.y + 36, w: 44, h: 18 },
    reforge: { x: r.x + 54, y: r.y + 36, w: 48, h: 18 },
    merge: { x: r.x + 106, y: r.y + 36, w: 44, h: 18 },
  };
}

export type ShopHit =
  | { type: "buy"; index: number }
  | { type: "sell"; index: number }
  | { type: "sellConfirm"; index: number }
  | { type: "reforge"; index: number }
  | { type: "merge"; index: number }
  | { type: "lock"; index: number }
  | { type: "reroll" }
  | { type: "redeem" }
  | { type: "continue" };

function inside(r: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function hitTest(w: World, x: number, y: number): ShopHit | null {
  if (w.phase !== "shop") return null;

  if (inside(REROLL_BTN, x, y)) return { type: "reroll" };
  if (inside(REDEEM_BTN, x, y)) return { type: "redeem" };
  if (inside(CONTINUE_BTN, x, y)) return { type: "continue" };

  for (let i = 0; i < w.weapons.length; i++) {
    const r = sellRect(i);
    if (!inside(r, x, y)) continue;
    if (w.shop.sellSelect === i) {
      const b = sellActionRects(i);
      if (inside(b.sell, x, y)) return { type: "sellConfirm", index: i };
      if (inside(b.reforge, x, y)) return { type: "reforge", index: i };
      // 只有真能合的时候，合璧按钮才吃点击，否则落到下面的「保持选中」
      if (inside(b.merge, x, y)) {
        if (w.canMergeAt(i)) return { type: "merge", index: i };
        return { type: "sell", index: i };
      }
    }
    return { type: "sell", index: i };
  }

  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    const r = cardRect(i, n);
    if (!inside(r, x, y)) continue;
    const good = w.shop.slots[i];
    if (!good) return null;
    // 右上角压货按钮
    const lockBox = { x: r.x + r.w - 56, y: r.y + 10, w: 46, h: 26 };
    if (inside(lockBox, x, y)) return { type: "lock", index: i };
    return { type: "buy", index: i };
  }
  return null;
}

function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 14) {
      lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 2)) + "…";
    }
  }
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawShop(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
  pointer: { x: number; y: number } | null,
): void {
  // 背幕
  ctx.fillStyle = "rgba(8,10,13,0.86)";
  ctx.fillRect(0, 0, 1280, 720);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // 标题
  ctx.font = `300 42px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.92)";
  ctx.fillText("坊 市", 640, 56);

  ctx.font = `500 14px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  ctx.fillText(`第 ${w.wave} 劫已渡　·　货随缘来，钱随命去`, 640, 92);

  // 气血（买丹药时要看得见）
  ctx.textAlign = "right";
  ctx.font = `600 15px ${FONT}`;
  const hpRatio = w.player.hp / w.player.maxHp;
  ctx.fillStyle = hpRatio > 0.5 ? "rgba(214,126,116,0.95)" : "rgba(232,120,106,1)";
  ctx.fillText(`气血 ${Math.ceil(w.player.hp)} / ${Math.round(w.player.maxHp)}`, 1236, 56);
  if (w.debts.length) {
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = "rgba(212,122,118,0.92)";
    ctx.fillText(`业障 ${w.debts.length} 条　${w.debts[w.debts.length - 1].name}`, 1236, 78);
    ctx.font = `600 15px ${FONT}`;
  }
  ctx.textAlign = "center";

  const n = w.shop.slots.length;
  for (let i = 0; i < n; i++) {
    drawCard(ctx, w, i, n, time, pointer);
  }

  drawSellRow(ctx, w, pointer);
  drawButtons(ctx, w, pointer);
  drawFooter(ctx, w, time);
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  w: World,
  index: number,
  count: number,
  time: number,
  pointer: { x: number; y: number } | null,
): void {
  const r = cardRect(index, count);
  const good = w.shop.slots[index];
  const hovered =
    pointer !== null &&
    pointer.x >= r.x &&
    pointer.x <= r.x + r.w &&
    pointer.y >= r.y &&
    pointer.y <= r.y + r.h &&
    good !== null;

  if (!good) {
    ctx.save();
    ctx.strokeStyle = "rgba(232,226,214,0.12)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.stroke();
    ctx.fillStyle = "rgba(232,226,214,0.22)";
    ctx.font = `400 16px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("已 售 罄", r.x + r.w / 2, r.y + r.h / 2);
    ctx.restore();
    return;
  }

  const color = TIER_COLOR[good.tier] ?? "#ccc";
  const black = !!good.curse;
  const affordable = w.material >= good.price;

  // 卡片底
  ctx.save();
  ctx.fillStyle = black
    ? hovered
      ? "rgba(56,24,30,0.98)"
      : "rgba(40,20,25,0.96)"
    : hovered
      ? "rgba(38,46,54,0.98)"
      : "rgba(28,34,41,0.96)";
  roundRect(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fill();

  ctx.strokeStyle = black ? "rgba(200,92,92,0.75)" : color;
  ctx.globalAlpha = hovered ? 0.85 : 0.45;
  ctx.lineWidth = hovered ? 2.5 : 1.5;
  roundRect(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 顶部品阶条
  ctx.fillStyle = black ? "#c45a5a" : color;
  ctx.globalAlpha = 0.16;
  roundRect(ctx, r.x + 1, r.y + 1, r.w - 2, 34, 11);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = black ? "rgba(232,150,150,0.95)" : color;
  const head = `${black ? "黑市 · 业障货" : TIER_NAME[good.tier] ?? ""}　${KIND_NAME[good.kind] ?? ""}${good.item ? " · 买定" : ""}`;
  ctx.fillText(head, r.x + 14, r.y + 18);

  // 占用灵窍标记（左对齐到压货按钮左侧，避免重叠）
  // 同款同品阶买进来会立刻合璧、件数与占窍都不变，所以满窍时这件反而该能买：
  // 标成「可合璧 · 不占窍」，比一句「灵窍已满」更能说明为什么不拦
  if (good.kind === "weapon" && good.slots) {
    const mergeable = !!good.id
      && good.tier < MERGE_MAX_TIER
      && w.weapons.some((it) => it.baseId === good.id && it.tier === good.tier);
    ctx.textAlign = "right";
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = mergeable ? "#e8c877" : "rgba(232,226,214,0.55)";
    ctx.fillText(mergeable ? `可合璧 · 占 ${good.slots} 窍` : `占 ${good.slots} 窍`, r.x + r.w - 62, r.y + 18);
    ctx.textAlign = "left";
  }

  // 压货按钮
  const lockBox = { x: r.x + r.w - 56, y: r.y + 10, w: 46, h: 26 };
  const locked = w.shop.locked[index];
  ctx.textAlign = "center";
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = locked ? "rgba(200,162,74,0.95)" : "rgba(232,226,214,0.45)";
  roundRect(ctx, lockBox.x, lockBox.y, lockBox.w, lockBox.h, 5);
  if (locked) {
    ctx.strokeStyle = "rgba(200,162,74,0.8)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.fillStyle = locked ? "rgba(226,192,105,1)" : "rgba(232,226,214,0.5)";
  ctx.fillText(locked ? "已压" : "压货", lockBox.x + lockBox.w / 2, lockBox.y + 13);

  // 名称
  ctx.textAlign = "left";
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = "rgba(240,236,226,0.96)";
  let title = good.name;
  while (ctx.measureText(title).width > r.w - 28 && title.length > 3) title = title.slice(0, -1);
  ctx.fillText(title, r.x + 14, r.y + 68);

  // 描述
  ctx.font = `400 13px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.6)";
  const lines = wrap(ctx, good.desc, r.w - 28, black ? 2 : 3);
  let ly = r.y + 106;
  for (const line of lines) {
    ctx.fillText(line, r.x + 14, ly);
    ly += 20;
  }

  if (black && good.curse) {
    const eff = good.curse.effect;
    const stat = Object.keys(eff)[0] ?? "";
    const val = eff[stat] ?? 0;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = "rgba(226,124,120,0.95)";
    const pct = stat === "damagePct" || stat === "maxHpPct" || stat === "speedPct";
    const label = (STAT_NAME[stat] ?? stat).replace(/%$/, "");
    ctx.fillText(
      `业障 · ${good.curse.name}　${label} ${val}${pct ? "%" : ""}`,
      r.x + 14,
      r.y + 148,
    );
  }

  // 数值区块（法宝给战斗数值，丹药灵材给功效条目）
  const bx = r.x + 14;
  const by = r.y + 172;
  ctx.fillStyle = "rgba(232,226,214,0.08)";
  roundRect(ctx, bx, by, r.w - 28, 4, 2);
  ctx.fill();

  let ny = by + 24;
  ctx.font = `500 12px ${FONT}`;

  if (good.weapon) {
    const wd = good.weapon;
    const dps = wd.damage / wd.cooldown;
    const rows: [string, string][] = [
      ["伤害", String(wd.damage)],
      ["冷却", `${wd.cooldown}s`],
      ["射程", String(wd.range)],
      ["均伤", `${dps.toFixed(1)} /s`],
    ];
    for (let i = 0; i < rows.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx2 = bx + col * ((r.w - 28) / 2);
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(232,226,214,0.4)";
      ctx.fillText(rows[i][0], cx2, ny + row * 22);
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(150,205,225,0.9)";
      ctx.fillText(rows[i][1], cx2 + 40, ny + row * 22);
    }
  } else if (good.effect) {
    const entries = Object.entries(good.effect).slice(0, 5);
    for (const [k, v] of entries) {
      const label = STAT_NAME[k] ?? k;
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(232,226,214,0.45)";
      ctx.fillText(label, bx, ny);
      ctx.textAlign = "right";
      ctx.fillStyle = v >= 0 ? "rgba(126,214,176,0.95)" : "rgba(214,126,116,0.95)";
      ctx.fillText(v >= 0 ? `+${v}` : String(v), bx + (r.w - 28), ny);
      ny += 20;
    }

    // 链接属性：每 per 点 of 加 value，写成一行给人看
    const lk = good.item?.linked;
    if (lk && ny < r.y + r.h - 60) {
      ctx.textAlign = "left";
      ctx.font = `500 12px ${FONT}`;
      ctx.fillStyle = "rgba(196,220,232,0.75)";
      const ofName = STAT_NAME[lk.of] ?? (lk.of === "level" ? "境界" : lk.of === "weapons" ? "法宝" : lk.of);
      ctx.fillText(`每 ${lk.per} ${ofName} +${lk.value} ${STAT_NAME[lk.stat] ?? lk.stat}`, bx, ny);
      ny += 20;
    }

    // 道具自带业障：卡片上直接点明，别等买完才发现
    const cur = good.item?.curse ?? 0;
    if (cur > 0 && ny < r.y + r.h - 56) {
      ctx.textAlign = "left";
      ctx.font = `500 12px ${FONT}`;
      ctx.fillStyle = "rgba(214,150,120,0.8)";
      ctx.fillText(`业障 ${cur} 条 · 气血上限 −${cur * 2}%（可还愿）`, bx, ny);
    }
  }

  // 价格
  const py = r.y + r.h - 46;
  ctx.save();
  ctx.translate(r.x + 24, py);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = affordable ? "#59c2a8" : "#8a5a55";
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = affordable ? "#59c2a8" : "#d0766a";
  ctx.fillText(String(good.price), r.x + 42, py);
  if (good.listPrice) {
    const pw = ctx.measureText(String(good.price)).width;
    ctx.font = `500 13px ${FONT}`;
    const tx = `原 ${good.listPrice}`;
    const tw = ctx.measureText(tx).width;
    const px2 = r.x + 42 + pw + 8;
    ctx.fillStyle = "rgba(232,226,214,0.38)";
    ctx.fillText(tx, px2, py);
    ctx.strokeStyle = "rgba(232,226,214,0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px2, py + 1);
    ctx.lineTo(px2 + tw, py + 1);
    ctx.stroke();
  }

  ctx.textAlign = "right";
  ctx.font = `500 13px ${FONT}`;
  if (!affordable) {
    ctx.fillStyle = "rgba(208,118,106,0.85)";
    ctx.fillText("灵石不足", r.x + r.w - 14, py);
  } else {
    ctx.fillStyle = hovered ? "rgba(232,226,214,0.9)" : "rgba(232,226,214,0.35)";
    ctx.fillText(hovered ? "点击购得" : "购入", r.x + r.w - 14, py);
  }

  // 购买后短暂高亮的提示留给 footer
  ctx.restore();
  void time;
}

function drawSellRow(
  ctx: CanvasRenderingContext2D,
  w: World,
  pointer: { x: number; y: number } | null,
): void {
  const hover = (r: { x: number; y: number; w: number; h: number }) =>
    pointer !== null &&
    pointer.x >= r.x &&
    pointer.x <= r.x + r.w &&
    pointer.y >= r.y &&
    pointer.y <= r.y + r.h;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `500 13px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  ctx.fillText("已装法宝", 44, SELL_Y + SELL_H / 2);

  if (!w.weapons.length) {
    ctx.font = `400 12px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.25)";
    ctx.fillText("空手", 132, SELL_Y + SELL_H / 2);
    ctx.restore();
    return;
  }

  w.weapons.forEach((inst, i) => {
    const r = sellRect(i);
    const selected = w.shop.sellSelect === i;
    const hov = hover(r);
    const color = TIER_COLOR[inst.tier] ?? "#cfc8b6";

    ctx.save();
    ctx.fillStyle = selected
      ? "rgba(140,110,50,0.45)"
      : hov
        ? "rgba(232,226,214,0.10)"
        : "rgba(232,226,214,0.04)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fill();
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeStyle = selected
      ? "rgba(226,192,105,0.95)"
      : hov
        ? "rgba(232,226,214,0.32)"
        : "rgba(232,226,214,0.10)";
    ctx.stroke();

    // 品阶菱形
    ctx.save();
    ctx.translate(r.x + 17, r.y + 28);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = color;
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();

    // 名称（过长就截）
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = selected ? "#f3e8cf" : "rgba(240,235,224,0.9)";
    let name = inst.def.name;
    while (ctx.measureText(name).width > r.w - 60 && name.length > 2) name = name.slice(0, -1);
    ctx.fillText(name, r.x + 30, r.y + 22);

    // 右侧挂类别小签，凑套装时一眼能看出这把算哪一路
    const cls = (inst.def as { class?: string }).class;
    const setName = cls
      ? ((BALANCE.classSets as Record<string, { name: string }> | undefined)?.[cls]?.name ?? cls)
      : "";
    if (setName) {
      ctx.textAlign = "right";
      ctx.font = `600 10px ${FONT}`;
      ctx.fillStyle = "rgba(232,226,214,0.38)";
      ctx.fillText(setName, r.x + r.w - 10, r.y + 22);
      ctx.textAlign = "left";
    }

    if (selected) {
      // 两个小按钮：炼化 / 洗练
      const b = sellActionRects(i);
      const canSell = true;
      const rCost = w.reforgeCost(i);
      const canReforge = rCost > 0 && w.material >= rCost;
      const canMerge = w.canMergeAt(i);
      const paint = (
        box: { x: number; y: number; w: number; h: number },
        label: string,
        on: boolean,
        tone: string,
      ) => {
        const hv =
          pointer !== null &&
          pointer.x >= box.x &&
          pointer.x <= box.x + box.w &&
          pointer.y >= box.y &&
          pointer.y <= box.y + box.h;
        ctx.fillStyle = on
          ? hv
            ? "rgba(226,192,105,0.28)"
            : "rgba(226,192,105,0.16)"
          : "rgba(232,226,214,0.05)";
        roundRect(ctx, box.x, box.y, box.w, box.h, 5);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = on ? tone : "rgba(232,226,214,0.14)";
        ctx.stroke();
        ctx.font = `600 9.5px ${FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = on ? tone : "rgba(232,226,214,0.3)";
        ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 1);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
      };
      paint(b.sell, `炼 +${w.sellPrice(inst)}`, canSell, "rgba(226,192,105,0.95)");
      paint(
        b.reforge,
        rCost > 0 ? `${inst.affix ? "洗" : "纹"} ${rCost}` : "已定",
        canReforge,
        "rgba(120,208,224,0.95)",
      );
      // 同款同阶凑齐了才出现：合璧是玩家主动点的，不是买进来自动变
      if (canMerge) {
        paint(b.merge, "合璧", true, "rgba(196,148,232,0.95)");
      }
    } else {
      // 未选中：第二行显示灵纹状态，右侧给炼化价
      ctx.font = `500 11px ${FONT}`;
      if (inst.affix) {
        ctx.fillStyle = "rgba(120,208,224,0.9)";
        let txt = `${inst.affix.name} +${inst.affix.value}`;
        while (ctx.measureText(txt).width > r.w - 74 && txt.length > 3) txt = txt.slice(0, -1);
        ctx.fillText(txt, r.x + 30, r.y + 44);
      } else {
        ctx.fillStyle = "rgba(232,226,214,0.28)";
        ctx.fillText("未开灵纹", r.x + 30, r.y + 44);
      }
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(89,194,168,0.85)";
      ctx.fillText(`炼 +${w.sellPrice(inst)}`, r.x + r.w - 10, r.y + 44);
      ctx.textAlign = "left";
    }
    ctx.restore();
  });
  ctx.restore();
}

function drawButtons(
  ctx: CanvasRenderingContext2D,
  w: World,
  pointer: { x: number; y: number } | null,
): void {
  const hover = (b: { x: number; y: number; w: number; h: number }) =>
    pointer !== null &&
    pointer.x >= b.x &&
    pointer.x <= b.x + b.w &&
    pointer.y >= b.y &&
    pointer.y <= b.y + b.h;

  // 还愿（左侧）：有业障才亮
  const db = REDEEM_BTN;
  const hasDebt = w.debts.length > 0;
  const cost = w.redeemCost();
  const canRedeem = hasDebt && w.material >= cost;
  ctx.save();
  ctx.fillStyle = hasDebt
    ? hover(db) && canRedeem
      ? "rgba(64,30,34,0.98)"
      : "rgba(46,24,28,0.96)"
    : "rgba(30,34,40,0.9)";
  roundRect(ctx, db.x, db.y, db.w, db.h, 10);
  ctx.fill();
  ctx.strokeStyle = hasDebt
    ? canRedeem
      ? "rgba(200,110,110,0.6)"
      : "rgba(200,110,110,0.25)"
    : "rgba(232,226,214,0.1)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = hasDebt ? "rgba(238,206,206,0.95)" : "rgba(232,226,214,0.3)";
  ctx.fillText(hasDebt ? `还愿 · ${cost}` : "无业障可还", db.x + db.w / 2, db.y + 21);
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = hasDebt ? "rgba(214,150,146,0.8)" : "rgba(232,226,214,0.2)";
  ctx.fillText(
    hasDebt ? `送走 ${w.debts[w.debts.length - 1].name}　业障 ${w.debts.length} 条` : "黑市换来的债，可在此了结",
    db.x + db.w / 2,
    db.y + 42,
  );
  ctx.restore();

  // 换货
  const rb = REROLL_BTN;
  const canRoll = w.material >= w.shop.rerollCost;
  ctx.save();
  ctx.fillStyle = hover(rb) && canRoll ? "rgba(60,72,84,0.98)" : "rgba(34,42,50,0.95)";
  roundRect(ctx, rb.x, rb.y, rb.w, rb.h, 10);
  ctx.fill();
  ctx.strokeStyle = canRoll ? "rgba(232,226,214,0.35)" : "rgba(232,226,214,0.12)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 17px ${FONT}`;
  ctx.fillStyle = canRoll ? "rgba(238,234,224,0.95)" : "rgba(238,234,224,0.35)";
  ctx.fillText(`换 货　${w.shop.rerollCost} 灵石`, rb.x + rb.w / 2, rb.y + rb.h / 2);
  ctx.restore();

  // 继续
  const cb = CONTINUE_BTN;
  ctx.save();
  const g = ctx.createLinearGradient(cb.x, cb.y, cb.x, cb.y + cb.h);
  g.addColorStop(0, hover(cb) ? "#2f6f62" : "#27594f");
  g.addColorStop(1, hover(cb) ? "#24564c" : "#1d443c");
  ctx.fillStyle = g;
  roundRect(ctx, cb.x, cb.y, cb.w, cb.h, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(89,194,168,0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 17px ${FONT}`;
  ctx.fillStyle = "rgba(226,240,235,0.95)";
  ctx.fillText(`赴下一劫 →`, cb.x + cb.w / 2, cb.y + cb.h / 2);
  ctx.restore();
}

function drawFooter(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `500 14px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.55)";
  const FOOT_Y = 672;
  ctx.fillText(`灵窍　${w.usedSlots} / ${w.slotLimit}`, 44, FOOT_Y);

  // 灵窍小格
  const filledSlots = new Set<number>();
  let cursor = 0;
  for (const inst of w.weapons) {
    for (let k = 0; k < inst.def.slots; k++) filledSlots.add(cursor + k);
    cursor += inst.def.slots;
  }
  for (let i = 0; i < Math.min(w.slotLimit, 12); i++) {
    const usedBy = filledSlots.has(i);
    ctx.save();
    ctx.translate(130 + i * 18, FOOT_Y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = usedBy ? "rgba(89,194,168,0.85)" : "rgba(232,226,214,0.14)";
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
  }

  // 修为：等级 + 细条，让人看清离下一次悟道还差几份材料
  const xpR = Math.max(0, Math.min(1, w.xp / Math.max(1, w.xpNext)));
  ctx.textAlign = "left";
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = "#a8e0b0";
  ctx.fillText(`Lv.${w.level}`, 380, FOOT_Y);
  const bx = 420;
  const bwd = 130;
  const bht = 6;
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  roundRect(ctx, bx, FOOT_Y - bht / 2, bwd, bht, bht / 2);
  ctx.fill();
  ctx.fillStyle = "#8fd6a8";
  roundRect(ctx, bx, FOOT_Y - bht / 2, Math.max(bht, bwd * xpR), bht, bht / 2);
  ctx.fill();
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = "rgba(159,224,168,0.7)";
  ctx.fillText(`${w.xp} / ${w.xpNext}`, bx + bwd + 10, FOOT_Y);
  if (w.bag.count > 0) {
    ctx.fillStyle = "rgba(159,224,168,0.85)";
    ctx.fillText(`袋 ${w.bag.count} 份 · 下劫开场落出`, bx + bwd + 86, FOOT_Y);
  }

  // 采灵：唯一的复利，波末按这个数分材料，分完自己涨
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText(
    `采灵 ${w.stats.harvesting ?? 0} · 本劫 ${w.reapNow()} 份 · 复利 ×${w.reapMul.toFixed(2)}`,
    720,
    FOOT_Y,
  );

  // 灵石
  ctx.textAlign = "right";
  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = "rgba(89,194,168,0.95)";
  ctx.fillText(`${w.material}`, 1236, FOOT_Y);
  ctx.save();
  ctx.translate(1204, FOOT_Y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#59c2a8";
  ctx.fillRect(-6, -6, 12, 12);
  ctx.restore();
  ctx.textAlign = "right";
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  ctx.fillText("灵石", 1188, FOOT_Y);

  // 提示
  if (w.shopTipTimer > 0) {
    const a = Math.min(1, w.shopTipTimer / 0.4);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = "rgba(226,192,105,0.95)";
    ctx.fillText(w.shopTip, 640, 566);
    ctx.restore();
  }

  // 呼吸提示
  const pulse = 0.45 + Math.sin(time * 2.2) * 0.15;
  ctx.globalAlpha = pulse;
  ctx.textAlign = "center";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  // 套装进度：把手上每一路的把数与下一档缺口摊开
  const counts = w.weaponClassCount();
  const parts: string[] = [];
  for (const [cls, n] of Object.entries(counts)) {
    const info = w.classSetInfo(cls);
    if (!info.name) continue;
    const mark = info.tier > 0 ? `（${info.tier}档）` : "";
    const gap = info.next ? `差${info.next - n}` : "满档";
    parts.push(`${info.name}${n}${mark}·${gap}`);
  }
  if (parts.length) {
    ctx.textAlign = "left";
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = "rgba(196,220,232,0.6)";
    const txt = `套装　${parts.slice(0, 4).join("　")}`;
    ctx.fillText(txt, 44, 686);
  }

  ctx.textAlign = "center";
  const heldN = w.heldItems.length;
  ctx.fillStyle = heldN > 0 ? "rgba(159,201,232,0.68)" : "rgba(232,226,214,0.5)";
  ctx.fillText(
    `${heldN > 0 ? `道具 ${heldN} 件　·　` : ""}门票已付，去留自便`,
    640,
    686,
  );
  ctx.globalAlpha = 1;
  void TAU;
}
