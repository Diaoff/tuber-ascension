import { CHARACTERS, DIFFICULTIES, charUnlockCost, isCharUnlocked, weaponById } from "../config";
import { TALENTS, talentCost, talentLevel } from "../game/meta";
import { CODEX_TABS, codexTotal, seenCount } from "../game/codex";
import { pixelBlit } from "./draw";
import type { CharacterDef } from "../config";
import type { World } from "../game/world";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

const CARD_W = 352;
const CARD_H = 392;
const GAP = 56;
const CARD_Y = 190;

/** 全部道体（10 个），一页放 3 张，左右翻页 */
export const TITLE_IDS = CHARACTERS.map((c) => c.id);
const PAGE_SIZE = 3;
let page = 0;

export function titlePageCount(): number {
  return Math.ceil(TITLE_IDS.length / PAGE_SIZE);
}

export function titlePage(): number {
  return page;
}

export function setTitlePage(p: number): void {
  page = Math.max(0, Math.min(titlePageCount() - 1, p));
}

/** 当前页的道体 id */
export function pageIds(): string[] {
  return TITLE_IDS.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
}

export function titleRects(): { x: number; y: number; w: number; h: number }[] {
  const ids = pageIds();
  const total = CARD_W * ids.length + GAP * (ids.length - 1);
  const x0 = (1280 - total) / 2;
  return ids.map((_, i) => ({
    x: x0 + i * (CARD_W + GAP),
    y: CARD_Y,
    w: CARD_W,
    h: CARD_H,
  }));
}

/** 翻页箭头：返回 -1 左 / 1 右 / 0 没点到 */
const ARROW = { w: 44, h: 84, gap: 18 };
export function hitPageArrow(x: number, y: number): number {
  const ids = pageIds();
  const total = CARD_W * ids.length + GAP * (ids.length - 1);
  const x0 = (1280 - total) / 2;
  const y0 = CARD_Y + CARD_H / 2 - ARROW.h / 2;
  const leftX = x0 - ARROW.gap - ARROW.w;
  const rightX = x0 + total + ARROW.gap;
  if (x >= leftX && x <= leftX + ARROW.w && y >= y0 && y <= y0 + ARROW.h) return -1;
  if (x >= rightX && x <= rightX + ARROW.w && y >= y0 && y <= y0 + ARROW.h) return 1;
  return 0;
}

export function arrowRects(): { left: { x: number; y: number; w: number; h: number }; right: { x: number; y: number; w: number; h: number } } {
  const ids = pageIds();
  const total = CARD_W * ids.length + GAP * (ids.length - 1);
  const x0 = (1280 - total) / 2;
  const y0 = CARD_Y + CARD_H / 2 - ARROW.h / 2;
  return {
    left: { x: x0 - ARROW.gap - ARROW.w, y: y0, w: ARROW.w, h: ARROW.h },
    right: { x: x0 + total + ARROW.gap, y: y0, w: ARROW.w, h: ARROW.h },
  };
}

/** 左下角一排劫数（难度）按钮：一页 6 档 */
const DIFF_W = 74;
const DIFF_H = 26;
const DIFF_GAP = 6;
const DIFF_X = 40;
const DIFF_Y = 596;

export function difficultyRects(): { x: number; y: number; w: number; h: number }[] {
  return DIFFICULTIES.map((_, i) => ({
    x: DIFF_X + i * (DIFF_W + DIFF_GAP),
    y: DIFF_Y,
    w: DIFF_W,
    h: DIFF_H,
  }));
}

/** 返回劫数序号 0..5 */
export function hitDifficulty(x: number, y: number): number | null {
  const rects = difficultyRects();
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
  }
  return null;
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

/** 返回全局道体序号（不是页内序号） */
/** 标题页左上角的「图鉴」按钮 */
export function codexButtonRect(): { x: number; y: number; w: number; h: number } {
  return { x: 28, y: 78, w: 152, h: 32 };
}

export function hitCodexButton(x: number, y: number): boolean {
  const r = codexButtonRect();
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function hitTitle(x: number, y: number): number | null {
  const rects = titleRects();
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return page * PAGE_SIZE + i;
    }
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


/** 十位道体的外形：底色 + 头顶标志物 */
const CHAR_LOOK: Record<string, { body: string; shade: string; mark: string }> = {
  tulingzi: { body: "#c99a5b", shade: "rgba(150,110,60,0.5)", mark: "sprout" },
  qingshuang: { body: "#c8dce6", shade: "#8fb4c8", mark: "sword" },
  yaolao: { body: "#a8a279", shade: "rgba(96,90,52,0.5)", mark: "gourd" },
  zhusha: { body: "#c8786a", shade: "rgba(140,70,60,0.5)", mark: "talisman" },
  tieniu: { body: "#8b8378", shade: "rgba(60,56,50,0.5)", mark: "horn" },
  zixiao: { body: "#9b8ad0", shade: "rgba(96,80,150,0.5)", mark: "bolt" },
  mengpo: { body: "#7f8f84", shade: "rgba(56,72,64,0.5)", mark: "bowl" },
  wuxu: { body: "#b3aca0", shade: "rgba(96,92,86,0.5)", mark: "question" },
  baihu: { body: "#efeadf", shade: "rgba(190,180,166,0.55)", mark: "tail" },
  zhuge: { body: "#ded4b8", shade: "rgba(150,130,96,0.5)", mark: "fan" },
};

function drawMark(
  ctx: CanvasRenderingContext2D,
  mark: string,
  shade: string,
  time: number,
): void {
  switch (mark) {
    case "sprout": {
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
      break;
    }
    case "gourd": {
      // 药葫芦
      ctx.fillStyle = "#7c9a6a";
      ctx.beginPath();
      ctx.arc(-6, -50, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-6, -38, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#b9905a";
      ctx.fillRect(-9, -64, 6, 8);
      break;
    }
    case "talisman": {
      const sway = Math.sin(time * 2) * 0.12;
      ctx.save();
      ctx.translate(16, -46);
      ctx.rotate(0.2 + sway);
      ctx.fillStyle = "#d8533f";
      ctx.fillRect(-7, -14, 14, 26);
      ctx.strokeStyle = "rgba(250,230,180,0.85)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-4, -8);
      ctx.lineTo(4, -8);
      ctx.moveTo(-4, -2);
      ctx.lineTo(2, -2);
      ctx.moveTo(-4, 4);
      ctx.lineTo(4, 4);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "horn": {
      ctx.fillStyle = "#5f5a52";
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * 12, -38);
        ctx.quadraticCurveTo(sx * 26, -56, sx * 16, -64);
        ctx.quadraticCurveTo(sx * 18, -50, sx * 8, -36);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "bolt": {
      ctx.strokeStyle = "#e9e0ff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(2, -66);
      ctx.lineTo(-8, -46);
      ctx.lineTo(2, -44);
      ctx.lineTo(-6, -26);
      ctx.stroke();
      break;
    }
    case "bowl": {
      ctx.fillStyle = "#5c6660";
      ctx.beginPath();
      ctx.ellipse(14, -40, 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(210,225,215,0.7)";
      ctx.beginPath();
      ctx.ellipse(14, -41, 12, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "question": {
      ctx.strokeStyle = "rgba(240,235,225,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(4, -50, 9, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
      ctx.fillStyle = "rgba(240,235,225,0.9)";
      ctx.beginPath();
      ctx.arc(4, -32, 3.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "tail": {
      const sway2 = Math.sin(time * 1.6) * 0.16;
      ctx.save();
      ctx.translate(-30, 26);
      ctx.rotate(-0.5 + sway2);
      ctx.fillStyle = "#f3eee3";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-34, -18, -18, -44);
      ctx.quadraticCurveTo(-10, -24, 6, -8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(220,205,190,0.75)";
      ctx.beginPath();
      ctx.arc(-18, -40, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // 狐耳
      ctx.fillStyle = "#efeadf";
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * 10, -40);
        ctx.lineTo(sx * 18, -64);
        ctx.lineTo(sx * 26, -40);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "fan": {
      const sway3 = Math.sin(time * 1.2) * 0.14;
      ctx.save();
      ctx.translate(26, -50);
      ctx.rotate(0.4 + sway3);
      ctx.fillStyle = "rgba(240,236,222,0.9)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 20, -0.45, 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#a8965f";
      ctx.lineWidth = 1.6;
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.18;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 19, Math.sin(a) * 19);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    default:
      break;
  }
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
  // 头像跟着战斗层走像素风：先把矢量画进 1/2 草稿再最近邻贴回来
  pixelBlit(ctx, 150, 170, (c) => drawAvatarShapes(c, id, time));
  ctx.restore();
}

function drawAvatarShapes(
  ctx: CanvasRenderingContext2D,
  id: string,
  time: number,
): void {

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
    // 其余八位：同一颗灵薯身，靠底色与头顶标志物区分
    const look = CHAR_LOOK[id] ?? CHAR_LOOK.tulingzi;
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, 4, 36, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.shade;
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
    drawMark(ctx, look.mark, look.shade, time);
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
    maxHpPct: "气血",
    rangePct: "射程",
    luck: "气运",
    engineering: "阵道",
    curse: "业障",
    regen: "回春",
    lifesteal: "噬灵",
  };
  const n = names[k] ?? k;
  return `${n} ${v > 0 ? "+" : ""}${v}${k.endsWith("Pct") || k === "crit" || k === "dodge" || k === "harvesting" ? "%" : ""}`;
}

/** 把 rules 翻成人话，卡片上最多两行 */
function ruleText(def: CharacterDef): string[] {
  const map: Record<string, string> = {
    four_slots: "四窍",
    dodge_locked: "不修遁光",
    regen_locked: "不修回春",
    chain_thunder_on_crit: "暴击引雷",
    random_per_wave: "每劫赌一把",
    no_shop_weapon: "坊市不卖法宝",
    array_bias: "坊市常备阵法",
  };
  const out: string[] = [];
  for (const r of def.rules) {
    if (r.startsWith("only_class:")) {
      const cls = r.slice("only_class:".length);
      const names: Record<string, string> = { sword: "剑", blade: "近战", talisman: "符", ranged: "弩", array: "阵", sound: "音" };
      out.push(`只认${cls.split(",").map((c) => names[c] ?? c).join("/")}类`);
    } else if (r.startsWith("self_damage_per_wave:")) {
      out.push(`每劫自损 ${Math.round(Number(r.split(":")[1]) * 100)}%`);
    } else if (r.startsWith("max_turrets:")) {
      out.push(`阵眼上限 ${r.split(":")[1]}`);
    } else if (r.startsWith("array_mastery:")) {
      out.push(`阵眼 ×${r.split(":")[1]}（强·久）`);
    } else if (r.startsWith("pill_slots:")) {
      out.push(`药囊 ${r.split(":")[1]}`);
    } else if (map[r]) {
      out.push(map[r]);
    }
  }
  return out.slice(0, 2);
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  r: { x: number; y: number; w: number; h: number },
  id: string,
  hot: boolean,
  idx: number,
  time: number,
  locked = false,
  cost: number | null = null,
  daohen = 0,
): void {
  const def = CHARACTERS.find((c) => c.id === id);
  if (!def) return;
  const accent = locked ? "#7c7a74" : id === "qingshuang" ? "#8fc8e8" : "#d8b56a";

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
  for (const line of ruleText(def)) {
    ctx.fillStyle = "#e8c877";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(line, cx, y + 6);
    y += lineH + 2;
  }

  // 初始法宝（跟着属性/规则走，别撞上去）
  const startName = def.startWeapon ? weaponById(def.startWeapon).name : "无";
  const startY = Math.min(Math.max(y + 16, r.y + 288), r.y + 318);
  ctx.fillStyle = "rgba(200,192,176,0.6)";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(`初始法宝 · ${startName}`, cx, startY);

  // 玩法
  const playY = startY + 24;
  ctx.fillStyle = "rgba(214,206,190,0.72)";
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(def.playstyle.slice(0, 20), cx, playY);
  if (def.playstyle.length > 20) {
    ctx.fillText(def.playstyle.slice(20, 40), cx, playY + 17);
  }

  if (locked) {
    // 遮住上部内容，只留底部提示位
    ctx.save();
    ctx.fillStyle = "rgba(10,12,15,0.62)";
    roundRect(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 48, 12);
    ctx.fill();
    ctx.restore();

    ctx.textAlign = "center";
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = "rgba(226,200,120,0.92)";
    ctx.fillText(`道行 ${cost ?? 0} 解锁`, cx, r.y + r.h / 2 + 2);
    ctx.font = `400 12px ${FONT}`;
    ctx.fillStyle = "rgba(200,192,176,0.55)";
    ctx.fillText(`现有道行 ${daohen}`, cx, r.y + r.h / 2 + 26);
  }

  const pulse = 0.6 + Math.sin(time * 3) * 0.16;
  ctx.font = `600 13px ${FONT}`;
  ctx.fillStyle = locked
    ? "rgba(190,180,160,0.4)"
    : hot
      ? `rgba(232,192,105,${pulse + 0.3})`
      : "rgba(190,180,160,0.4)";
  ctx.fillText(locked ? "尚未解锁" : hot ? "入此道" : "点选道体", cx, r.y + r.h - 22);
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
  const dsel = DIFFICULTIES[w.difficulty] ?? DIFFICULTIES[0];
  ctx.fillText(`择一道体，入此劫　·　${dsel.name}（敌人 ${Math.round(dsel.enemyHp * 100)}% 血、道行 ×${dsel.reward}）`, 640, 172);

  // 图鉴入口：标题页左上角
  {
    const r = codexButtonRect();
    const on = pointer ? hitCodexButton(pointer.x, pointer.y) : false;
    ctx.fillStyle = on ? "rgba(200,162,74,0.18)" : "rgba(232,226,214,0.05)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 6);
    ctx.fill();
    ctx.strokeStyle = on ? "rgba(200,162,74,0.75)" : "rgba(232,226,214,0.16)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = on ? "#e8c877" : "rgba(232,226,214,0.62)";
    const seenAll = CODEX_TABS.reduce((n, t) => n + seenCount(t.kind, w.meta), 0);
    ctx.fillText(`图 鉴 ${seenAll}/${codexTotal()} · C`, r.x + r.w / 2, r.y + r.h / 2);
  }

  const rects = titleRects();
  let hot = -1;
  if (pointer) hot = hitTitle(pointer.x, pointer.y) ?? -1;

  pageIds().forEach((id, i) => {
    const def = CHARACTERS.find((c) => c.id === id);
    const cost = def ? charUnlockCost(def) : null;
    const locked = def ? !isCharUnlocked(def, w.meta.daohen) : true;
    drawCard(ctx, rects[i], id, hot === i && !locked, i, time, locked, cost, w.meta.daohen);
  });

  // 翻页：两侧箭头 + 底部圆点
  const arrows = arrowRects();
  const canPrev = titlePage() > 0;
  const canNext = titlePage() < titlePageCount() - 1;
  for (const [side, r] of [
    ["left", arrows.left],
    ["right", arrows.right],
  ] as const) {
    const on = side === "left" ? canPrev : canNext;
    const hover =
      pointer !== null &&
      pointer.x >= r.x &&
      pointer.x <= r.x + r.w &&
      pointer.y >= r.y &&
      pointer.y <= r.y + r.h;
    ctx.save();
    ctx.globalAlpha = on ? (hover ? 1 : 0.72) : 0.16;
    ctx.fillStyle = hover && on ? "rgba(52,50,38,0.95)" : "rgba(22,26,31,0.9)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 10);
    ctx.fill();
    ctx.strokeStyle = on ? "rgba(226,192,105,0.5)" : "rgba(200,192,176,0.16)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = on ? "#e8c877" : "rgba(200,192,176,0.3)";
    ctx.fillText(side === "left" ? "‹" : "›", r.x + r.w / 2, r.y + r.h / 2);
    ctx.restore();
  }

  // 劫数（难度）：左下角一排，已通关的档位右上角打勾
  const drows = difficultyRects();
  const clearedMax = w.meta.maxDiff ?? 0;
  DIFFICULTIES.forEach((d, i) => {
    const r = drows[i];
    const on = i === w.difficulty;
    const cleared = i <= clearedMax;
    const hover =
      pointer !== null &&
      pointer.x >= r.x &&
      pointer.x <= r.x + r.w &&
      pointer.y >= r.y &&
      pointer.y <= r.y + r.h;
    ctx.save();
    ctx.fillStyle = on
      ? "rgba(72,60,32,0.98)"
      : hover
        ? "rgba(42,42,34,0.95)"
        : "rgba(22,26,31,0.88)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fill();
    ctx.strokeStyle = on ? "rgba(232,200,119,0.85)" : "rgba(200,192,176,0.2)";
    ctx.lineWidth = on ? 1.6 : 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${on ? 700 : 500} 12px ${FONT}`;
    ctx.fillStyle = on ? "#f0d08a" : "rgba(214,206,190,0.66)";
    ctx.fillText(`${d.id} ${d.name}`, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
    if (cleared) {
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = "rgba(226,192,105,0.9)";
      ctx.fillText("✓", r.x + r.w - 8, r.y + 7);
    }
    ctx.restore();
  });

  const dotsY = CARD_Y + CARD_H + 14;
  const n = titlePageCount();
  for (let i = 0; i < n; i++) {
    const dx = 640 - (n - 1) * 11 + i * 22;
    ctx.beginPath();
    ctx.arc(dx, dotsY, i === titlePage() ? 5 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = i === titlePage() ? "#e8c877" : "rgba(200,192,176,0.28)";
    ctx.fill();
  }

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
  ctx.fillText("点击卡片，或按 1 / 2 / 3 · ← → 翻页", 640, 700);
  void w;
}
