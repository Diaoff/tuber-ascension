/**
 * 图鉴界面：五册（法宝 / 道具 / 妖物 / 悟道 / 道体），一页 15 张卡，
 * 未识得只露品阶与类别，名字打码；点卡片开详情。照官方数据模板的字段口径排。
 */
import { TAU } from "../core/util";
import type { World } from "../game/world";
import {
  CODEX_TABS,
  codexEntries,
  codexTotal,
  filterEntries,
  isSeen,
  maxTier,
  pageCount,
  pageSlice,
  seenCount,
  tabDef,
  type CodexEntry,
} from "../game/codex";
import { TIER_COLOR, TIER_NAME } from "../game/labels";
import type { CodexKind, MetaState } from "../game/meta";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';
const W = 1280;
const H = 720;

export type CodexMode = "all" | "seen" | "unseen";

export interface CodexView {
  open: boolean;
  tab: CodexKind;
  page: number;
  /** 0 = 全部品阶 */
  tier: number;
  mode: CodexMode;
  /** 详情面板里的条目 id；null = 不展开 */
  detail: string | null;
}

const view: CodexView = {
  open: false,
  tab: "weapons",
  page: 0,
  tier: 0,
  mode: "all",
  detail: null,
};

export function codexView(): CodexView {
  return { ...view };
}

export function openCodex(tab?: CodexKind): void {
  view.open = true;
  if (tab) view.tab = tab;
  view.page = 0;
  view.detail = null;
}

export function closeCodex(): void {
  view.open = false;
  view.detail = null;
}

export function setCodexTab(kind: CodexKind): void {
  view.tab = kind;
  view.page = 0;
  view.tier = 0;
  view.detail = null;
}

export function setCodexTier(t: number): void {
  view.tier = t;
  view.page = 0;
}

export function setCodexMode(m: CodexMode): void {
  view.mode = m;
  view.page = 0;
}

export function codexTurn(m: MetaState, delta: number): void {
  const list = currentList(m);
  const pc = pageCount(list.length);
  view.page = (view.page + delta + pc) % pc;
  view.detail = null;
}

export function setCodexDetail(id: string | null): void {
  view.detail = id;
}

function currentList(m: MetaState): CodexEntry[] {
  return filterEntries(view.tab, m, view.tier, view.mode);
}

// ---------------------------------------------------------------- 布局

const TAB_W = 212;
const TAB_H = 34;
const TAB_GAP = 12;
const TAB_Y = 96;

const CARD_W = 228;
const CARD_H = 146;
const CARD_GX = 12;
const CARD_GY = 10;
const GRID_X = (W - (CARD_W * 5 + CARD_GX * 4)) / 2;
const GRID_Y = 178;

function tabRect(i: number): { x: number; y: number; w: number; h: number } {
  const total = TAB_W * 5 + TAB_GAP * 4;
  return { x: (W - total) / 2 + i * (TAB_W + TAB_GAP), y: TAB_Y, w: TAB_W, h: TAB_H };
}

function tierRect(i: number): { x: number; y: number; w: number; h: number } {
  return { x: 96 + i * 46, y: 140, w: 40, h: 22 };
}

function modeRect(i: number): { x: number; y: number; w: number; h: number } {
  return { x: 1086 + i * 58, y: 140, w: 52, h: 22 };
}

function cardRect(i: number): { x: number; y: number; w: number; h: number } {
  const col = i % 5;
  const row = Math.floor(i / 5);
  return {
    x: GRID_X + col * (CARD_W + CARD_GX),
    y: GRID_Y + row * (CARD_H + CARD_GY),
    w: CARD_W,
    h: CARD_H,
  };
}

function pageArrowRect(side: -1 | 1): { x: number; y: number; w: number; h: number } {
  return side < 0 ? { x: 520, y: 648, w: 44, h: 26 } : { x: 716, y: 648, w: 44, h: 26 };
}

/** 主界面右下角「合上」 */
function closeRect(): { x: number; y: number; w: number; h: number } {
  return { x: 1088, y: 640, w: 128, h: 30 };
}

/** 详情面板右上角「合上」 */
function detailCloseRect(): { x: number; y: number; w: number; h: number } {
  return { x: 984, y: 120, w: 76, h: 26 };
}

function detailRect(): { x: number; y: number; w: number; h: number } {
  return { x: 200, y: 108, w: 880, h: 508 };
}

function inRect(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export type CodexHit =
  | { type: "tab"; kind: CodexKind }
  | { type: "tier"; tier: number }
  | { type: "mode"; mode: CodexMode }
  | { type: "card"; id: string }
  | { type: "turn"; delta: number }
  | { type: "close" }
  | { type: "detailClose" }
  | null;

export function hitCodex(m: MetaState, x: number, y: number): CodexHit {
  const p = { x, y };
  if (!view.open) return null;

  if (view.detail) {
    if (inRect(p, detailCloseRect())) return { type: "detailClose" };
    // 点面板外面也关
    if (!inRect(p, detailRect())) return { type: "detailClose" };
    return null;
  }

  for (let i = 0; i < CODEX_TABS.length; i++) {
    const def = CODEX_TABS[i]!;
    if (inRect(p, tabRect(i))) return { type: "tab", kind: def.kind };
  }
  for (let i = 0; i <= 5; i++) {
    if (inRect(p, tierRect(i))) return { type: "tier", tier: i };
  }
  const modes: CodexMode[] = ["all", "seen", "unseen"];
  for (let i = 0; i < modes.length; i++) {
    if (inRect(p, modeRect(i))) return { type: "mode", mode: modes[i]! };
  }
  if (inRect(p, closeRect())) return { type: "close" };
  if (inRect(p, pageArrowRect(-1))) return { type: "turn", delta: -1 };
  if (inRect(p, pageArrowRect(1))) return { type: "turn", delta: 1 };

  const list = currentList(m);
  const shown = pageSlice(list, view.page);
  for (let i = 0; i < shown.length; i++) {
    if (inRect(p, cardRect(i))) return { type: "card", id: shown[i]!.id };
  }
  return null;
}

// ---------------------------------------------------------------- 绘制

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

/** 按字数折行（中文为主，粗算即可） */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxW) {
      out.push(line);
      line = ch;
      if (out.length >= maxLines) break;
    } else line += ch;
  }
  if (out.length < maxLines && line) out.push(line);
  if (out.length >= maxLines) {
    const last = out[maxLines - 1]!;
    if (ctx.measureText(last).width > maxW - 12) out[maxLines - 1] = clip(last, last.length - 2);
  }
  return out;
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
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawCodex(
  ctx: CanvasRenderingContext2D,
  w: World,
  time: number,
  pointer: { x: number; y: number } | null,
): void {
  if (!view.open) return;
  const meta = w.meta;

  // 底：压暗整屏，让世界彻底退到背景
  ctx.fillStyle = "#080a0d";
  ctx.fillRect(0, 0, W, H);

  const total = codexTotal();
  const seenAll = CODEX_TABS.reduce((n, t) => n + seenCount(t.kind, meta), 0);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `300 40px ${FONT}`;
  ctx.fillStyle = "#e8e2d6";
  ctx.fillText("图　鉴", W / 2, 42);

  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText(`已识 ${seenAll} / ${total}　·　见过、买过、杀过、选过，才补得上这一笔`, W / 2, 70);

  // 分册
  CODEX_TABS.forEach((def, i) => {
    const r = tabRect(i);
    const active = view.tab === def.kind;
    const seen = seenCount(def.kind, meta);
    const n = codexEntries(def.kind).length;
    ctx.fillStyle = active ? "rgba(200,162,74,0.16)" : "rgba(232,226,214,0.04)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 7);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(200,162,74,0.7)" : "rgba(232,226,214,0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = active ? "#e8c877" : "rgba(232,226,214,0.7)";
    ctx.fillText(def.name, r.x + 16, r.y + r.h / 2);
    ctx.textAlign = "right";
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = active ? "rgba(232,200,120,0.75)" : "rgba(232,226,214,0.38)";
    ctx.fillText(`${seen} / ${n}`, r.x + r.w - 14, r.y + r.h / 2);
  });

  // 品阶筛选
  const mt = maxTier(view.tab);
  ctx.textAlign = "left";
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.4)";
  ctx.fillText("品阶", 56, 151);
  for (let i = 0; i <= 5; i++) {
    const r = tierRect(i);
    const dead = i > mt;
    const active = view.tier === i;
    ctx.fillStyle = active ? "rgba(200,162,74,0.22)" : "rgba(232,226,214,0.05)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 5);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(200,162,74,0.75)" : dead ? "rgba(232,226,214,0.06)" : "rgba(232,226,214,0.16)";
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = dead ? "rgba(232,226,214,0.18)" : active ? "#e8c877" : i === 0 ? "rgba(232,226,214,0.62)" : TIER_COLOR[i] ?? "#888";
    ctx.fillText(i === 0 ? "全部" : `T${i}`, r.x + r.w / 2, r.y + r.h / 2);
  }

  // 见闻筛选
  const modeNames: Array<[CodexMode, string]> = [["all", "全见"], ["seen", "已识"], ["unseen", "未见"]];
  modeNames.forEach(([m, name], i) => {
    const r = modeRect(i);
    const active = view.mode === m;
    ctx.fillStyle = active ? "rgba(200,162,74,0.2)" : "rgba(232,226,214,0.05)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 5);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(200,162,74,0.7)" : "rgba(232,226,214,0.14)";
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = active ? "#e8c877" : "rgba(232,226,214,0.5)";
    ctx.fillText(name, r.x + r.w / 2, r.y + r.h / 2);
  });

  // 卡片网格
  const list = currentList(meta);
  const shown = pageSlice(list, view.page);
  const hover = pointer;

  shown.forEach((e, i) => {
    const r = cardRect(i);
    const seen = isSeen(meta, view.tab, e.id);
    const hot = hover && inRect(hover, r);

    ctx.fillStyle = seen ? "rgba(22,26,31,0.92)" : "rgba(16,18,21,0.9)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fill();
    ctx.strokeStyle = hot
      ? "rgba(232,200,120,0.65)"
      : seen
        ? "rgba(232,226,214,0.16)"
        : "rgba(232,226,214,0.07)";
    ctx.lineWidth = hot ? 1.6 : 1;
    ctx.stroke();

    // 左侧品阶条
    ctx.fillStyle = seen ? TIER_COLOR[e.tier] ?? "#888" : "rgba(232,226,214,0.14)";
    roundRect(ctx, r.x, r.y + 1, 4, r.h - 2, 2);
    ctx.fill();

    // 右上类别
    ctx.textAlign = "right";
    ctx.font = `500 10px ${FONT}`;
    ctx.fillStyle = seen ? TIER_COLOR[e.tier] ?? "#888" : "rgba(232,226,214,0.22)";
    ctx.fillText(seen ? e.tag : "未识", r.x + r.w - 12, r.y + 16);

    // 名字
    ctx.textAlign = "left";
    ctx.font = `600 19px ${FONT}`;
    ctx.fillStyle = seen ? "#e8e2d6" : "rgba(232,226,214,0.30)";
    ctx.fillText(seen ? clip(e.name, 8) : "？？？", r.x + 16, r.y + 42);

    // 一行说明（未见只露解锁提示）
    ctx.font = `400 11px ${FONT}`;
    ctx.fillStyle = seen ? "rgba(232,226,214,0.55)" : "rgba(232,226,214,0.3)";
    const lines = wrap(ctx, seen ? e.line : e.howto, r.w - 30, 2);
    lines.forEach((ln, k) => ctx.fillText(ln, r.x + 16, r.y + 66 + k * 15));

    // 底部：品阶名 + 见闻状态
    ctx.font = `500 10px ${FONT}`;
    ctx.fillStyle = seen ? "rgba(232,226,214,0.4)" : "rgba(232,226,214,0.16)";
    ctx.fillText(seen ? `${TIER_NAME[e.tier] ?? ""} · ${tabDef(view.tab).unit}` : "未录", r.x + 16, r.y + r.h - 12);
    ctx.textAlign = "right";
    ctx.fillStyle = seen ? "rgba(143,210,138,0.75)" : "rgba(232,226,214,0.2)";
    ctx.fillText(seen ? "已识" : "待录", r.x + r.w - 12, r.y + r.h - 12);
  });

  if (!shown.length) {
    ctx.textAlign = "center";
    ctx.font = `500 14px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.4)";
    ctx.fillText(view.mode === "seen" ? "这一册还一件都没识得" : "没有符合条件的条目", W / 2, GRID_Y + 160);
  }

  // 翻页
  const pc = pageCount(list.length);
  ctx.textAlign = "center";
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  const pr = pageArrowRect(-1);
  const nr = pageArrowRect(1);
  ctx.fillText("‹", pr.x + pr.w / 2, pr.y + pr.h / 2);
  ctx.fillText("›", nr.x + nr.w / 2, nr.y + nr.h / 2);
  ctx.fillStyle = "rgba(232,226,214,0.6)";
  ctx.fillText(`第 ${view.page + 1} / ${pc} 页　·　共 ${list.length} 条`, W / 2, 661);

  // 底注
  ctx.font = `400 11px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.34)";
  ctx.fillText(
    "点条目看详情　·　← → 翻页　·　1–5 筛品阶（0 全部）　·　↑ ↓ 换册　·　C / Esc 合上",
    W / 2,
    696,
  );

  // 合上
  {
    const cr = closeRect();
    ctx.fillStyle = "rgba(232,226,214,0.05)";
    roundRect(ctx, cr.x, cr.y, cr.w, cr.h, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(232,226,214,0.2)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.7)";
    ctx.fillText("合上 · C", cr.x + cr.w / 2, cr.y + cr.h / 2);
  }

  // 详情
  if (view.detail) drawDetail(ctx, w, time);

}

function drawDetail(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  const all = CODEX_TABS.reduce<CodexEntry[]>((acc, t) => acc.concat(codexEntries(t.kind)), []);
  const e = all.find((x) => x.id === view.detail);
  if (!e) return;
  const seen = isSeen(w.meta, e.tab, e.id);
  const dr = detailRect();

  ctx.fillStyle = "rgba(4,6,8,0.62)";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(18,21,25,0.98)";
  roundRect(ctx, dr.x, dr.y, dr.w, dr.h, 10);
  ctx.fill();
  ctx.strokeStyle = seen ? TIER_COLOR[e.tier] ?? "#888" : "rgba(232,226,214,0.18)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 头
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = seen ? TIER_COLOR[e.tier] ?? "#888" : "rgba(232,226,214,0.2)";
  roundRect(ctx, dr.x + 28, dr.y + 26, 56, 22, 4);
  ctx.fill();
  ctx.textAlign = "center";
  ctx.font = `600 11px ${FONT}`;
  ctx.fillStyle = "rgba(14,16,19,0.9)";
  ctx.fillText(seen ? `T${e.tier}` : "T?", dr.x + 56, dr.y + 37);

  ctx.textAlign = "left";
  ctx.font = `600 26px ${FONT}`;
  ctx.fillStyle = seen ? "#e8e2d6" : "rgba(232,226,214,0.28)";
  ctx.fillText(seen ? e.name : "？？？", dr.x + 96, dr.y + 38);

  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.45)";
  ctx.fillText(
    `${tabDef(e.tab).name.replace(/\s/g, "")}　·　${seen ? e.tag : "未识"}　·　${seen ? TIER_NAME[e.tier] ?? "" : ""}`,
    dr.x + 98,
    dr.y + 64,
  );

  ctx.strokeStyle = "rgba(232,226,214,0.12)";
  ctx.beginPath();
  ctx.moveTo(dr.x + 28, dr.y + 82);
  ctx.lineTo(dr.x + dr.w - 28, dr.y + 82);
  ctx.stroke();

  if (!seen) {
    ctx.textAlign = "left";
    ctx.font = `500 14px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.55)";
    ctx.fillText("尚未录得此条", dr.x + 30, dr.y + 118);
    const hint = wrap(ctx, `${e.howto}。`, dr.w - 60, 2);
    ctx.font = `400 12px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.4)";
    hint.forEach((ln, i) => ctx.fillText(ln, dr.x + 30, dr.y + 150 + i * 19));
  } else {
    // 键值两列
    const rows = e.rows;
    const colW = (dr.w - 60) / 2;
    rows.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = dr.x + 30 + col * colW;
      const y = dr.y + 112 + row * 30;
      ctx.textAlign = "left";
      ctx.font = `500 11px ${FONT}`;
      ctx.fillStyle = "rgba(232,226,214,0.38)";
      ctx.fillText(k, x, y);
      ctx.font = `500 14px ${FONT}`;
      ctx.fillStyle = "rgba(232,226,214,0.88)";
      ctx.fillText(clip(v, 26), x + 84, y);
    });

    // 说明
    const y0 = dr.y + 112 + Math.ceil(rows.length / 2) * 30 + 18;
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.38)";
    ctx.fillText("说明", dr.x + 30, y0);
    const body = wrap(ctx, e.note, dr.w - 100, 3);
    ctx.font = `400 12.5px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.62)";
    body.forEach((ln, i) => ctx.fillText(ln, dr.x + 84, y0 + i * 19));
  }

  // 见闻：怎么记上、这一册的进度
  const fy = dr.y + 350;
  ctx.fillStyle = "rgba(232,226,214,0.07)";
  roundRect(ctx, dr.x + 28, fy - 22, dr.w - 56, 108, 8);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText("见 闻", dr.x + 46, fy);
  ctx.font = `400 12.5px ${FONT}`;
  ctx.fillStyle = seen ? "rgba(143,210,138,0.9)" : "rgba(232,226,214,0.45)";
  ctx.fillText(seen ? "已 识" : "待 录", dr.x + 118, fy);
  ctx.fillStyle = "rgba(232,226,214,0.6)";
  ctx.fillText(e.howto, dr.x + 176, fy);

  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.38)";
  ctx.fillText("这一册", dr.x + 46, fy + 34);
  ctx.font = `500 14px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.85)";
  ctx.fillText(`${seenCount(e.tab, w.meta)} / ${codexEntries(e.tab).length}`, dr.x + 118, fy + 34);
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.38)";
  ctx.fillText("整本", dr.x + 46, fy + 62);
  ctx.font = `500 14px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.85)";
  const allSeen = CODEX_TABS.reduce((n, t) => n + seenCount(t.kind, w.meta), 0);
  ctx.fillText(`${allSeen} / ${codexTotal()}`, dr.x + 118, fy + 62);

  // 关闭
  const cr = detailCloseRect();
  ctx.fillStyle = "rgba(232,226,214,0.06)";
  roundRect(ctx, cr.x, cr.y, cr.w, cr.h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(232,226,214,0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = `500 13px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.75)";
  ctx.fillText("合上 Esc", cr.x + cr.w / 2, cr.y + cr.h / 2);

  // 呼吸提示线（纯装饰）
  ctx.globalAlpha = 0.25 + Math.sin(time * 2) * 0.1;
  ctx.fillStyle = TIER_COLOR[e.tier] ?? "#888";
  ctx.fillRect(dr.x + 28, dr.y + 84, dr.w - 56, 1);
  ctx.globalAlpha = 1;
}
