import { getSeed, TAU } from "../core/util";
import { CHARACTERS, DIFFICULTIES, ENEMIES, WAVES } from "../config";
import { LAST_WAVE } from "../game/world";
import type { World } from "../game/world";

const FONT = '"PingFang SC","Noto Sans SC","Hiragino Sans GB",sans-serif';

/**
 * HUD 不跟世界缩放：它画在屏幕空间（main.ts 用 dpr × hudK 的变换），
 * 这样 844 宽的手机上 13px 字还是 13px，而不是缩成 7px。
 * 桌面 16:9 时 uiW/uiH 正好等于 1280×720，和旧版逐像素一致。
 */
let uiW = 1280;
let uiH = 720;

export function setHudView(w: number, h: number): void {
  uiW = w;
  uiH = h;
}

/** 矮屏（手机横屏 390~500 高）：HUD 换紧凑排版 */
const isCompact = (): boolean => uiH < 560;

/** 触屏设备：开局提示别再教玩家按 WASD，手机上根本没有键盘 */
const TOUCH_ONLY =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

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

const TIER_C: Record<number, string> = {
  1: "#cfc8b6",
  2: "#7cc47f",
  3: "#6fb3e0",
  4: "#b58ce0",
  5: "#e2c069",
};

export function drawHud(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  // 结算态只留战绩面板：血条 / 倒计时 / 灵石 / 操作提示都该退场，否则和战绩叠在一起
  if (w.phase === "dead" || w.phase === "win") {
    drawOverlay(ctx, w, time);
    return;
  }
  drawHealth(ctx, w);
  drawWeapons(ctx, w);
  drawWaveInfo(ctx, w, time);
  drawBossBar(ctx, w);
  drawMaterial(ctx, w);
  drawXp(ctx, w);
  drawDebug(ctx, w);
  drawHint(ctx, w, time);
  drawOverlay(ctx, w, time);
}

function drawHealth(ctx: CanvasRenderingContext2D, w: World): void {
  const p = w.player;
  const small = isCompact();
  const x = small ? 14 : 26;
  const y = small ? 6 : 24;
  const bw = small ? 140 : 250;
  const bh = small ? 12 : 18;
  const ratio = Math.max(0, p.hp / p.maxHp);

  ctx.fillStyle = "rgba(0,0,0,0.45)";
  roundRect(ctx, x, y, bw, bh, 9);
  ctx.fill();

  const grad = ctx.createLinearGradient(x, 0, x + bw, 0);
  grad.addColorStop(0, "#a83724");
  grad.addColorStop(1, "#d9563c");
  ctx.fillStyle = grad;
  roundRect(ctx, x + 2, y + 2, Math.max(0, (bw - 4) * ratio), bh - 4, 7);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.22)";
  roundRect(ctx, x + 4, y + 4, Math.max(0, (bw - 8) * ratio), 5, 3);
  ctx.fill();

  ctx.font = small ? `600 10px ${FONT}` : `600 13px ${FONT}`;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const hpText = small
    ? `${Math.round(p.hp)} / ${Math.round(p.maxHp)}`
    : `气血 ${Math.round(p.hp)} / ${Math.round(p.maxHp)}`;
  ctx.fillText(hpText, x + 8, y + bh / 2 + 1);
}

function drawWaveInfo(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  const cx = uiW / 2;
  const small = isCompact();
  // 紧凑屏：波次与倒计时从顶部居中改到左侧一列，中央整块让给敌人
  const topX = small ? 14 : cx;
  ctx.textAlign = small ? "left" : "center";
  ctx.textBaseline = "middle";

  ctx.font = small ? `600 11px ${FONT}` : `600 15px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.62)";
  ctx.fillText(
    small ? `第 ${w.wave} 劫 / ${LAST_WAVE}　${w.realm.name}` : `第 ${w.wave} 劫 / ${LAST_WAVE}　·　${w.realm.name}`,
    topX,
    32,
  );

  // 劫主锁波：倒计时已尽但劫主仍在，这里换成限时斩首的秒数
  const gate = w.gateStarted && w.gateLeft > 0 && w.timeLeft <= 0;
  const t = Math.max(0, Math.ceil(gate ? w.gateLeft : w.timeLeft));
  const pulse = 1 + Math.sin(time * (gate ? 7 : 3)) * (gate ? 0.045 : 0.02);
  ctx.save();
  ctx.translate(topX, small ? 56 : 62);
  ctx.textAlign = small ? "left" : "center";
  ctx.scale(pulse, pulse);
  if (gate) {
    ctx.font = small ? `700 20px ${FONT}` : `700 26px ${FONT}`;
    ctx.fillStyle = "#e8836f";
    ctx.fillText(`斩劫主 · ${t}`, 0, 0);
    ctx.font = small ? `600 10px ${FONT}` : `600 12px ${FONT}`;
    ctx.fillStyle = "rgba(232,131,111,0.7)";
    ctx.fillText("劫主未除，期满遁走", 0, small ? 20 : 26);
  } else {
    ctx.font = small ? `700 26px ${FONT}` : `700 34px ${FONT}`;
    ctx.fillStyle = t <= 5 ? "#e8836f" : "rgba(232,226,214,0.95)";
    ctx.fillText(t > 0 ? String(t) : "劫 过", 0, 0);
  }
  ctx.restore();
}

/** 劫主血条：贴屏幕最上沿的一条，文字内嵌，不遮挡战场 */
function drawBossBar(ctx: CanvasRenderingContext2D, w: World): void {
  const boss = w.enemies.find((e) => e.boss && e.hp > 0);
  if (!boss) return;

  const small = isCompact();
  const bw = small ? Math.min(500, uiW * 0.6) : 780;
  const bh = small ? 12 : 16;
  const x = (uiW - bw) / 2;
  const y = small ? 4 : 6;
  const ratio = Math.max(0, boss.hp / boss.maxHp);
  const b = boss.boss!;

  ctx.fillStyle = "rgba(0,0,0,0.55)";
  roundRect(ctx, x, y, bw, bh, 3);
  ctx.fill();

  const g = ctx.createLinearGradient(x, 0, x + bw, 0);
  g.addColorStop(0, "#8d6c26");
  g.addColorStop(0.55, "#d8b55a");
  g.addColorStop(1, "#e8836f");
  ctx.fillStyle = g;
  roundRect(ctx, x + 1, y + 1, Math.max(0, (bw - 2) * ratio), bh - 2, 2);
  ctx.fill();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = small ? `700 10px ${FONT}` : `700 12px ${FONT}`;
  ctx.fillStyle = "#241d10";
  ctx.fillText(`劫主 · ${boss.def.name}`, x + 10, y + bh / 2 + 1);

  ctx.textAlign = "right";
  if (b.armored) {
    ctx.fillStyle = "#3d3524";
    ctx.fillText(small ? "骨甲" : "骨甲 · 需火破", x + bw - 10, y + bh / 2 + 1);
  } else if (b.raged) {
    ctx.fillStyle = "#6a1e18";
    ctx.fillText("狂暴", x + bw - 10, y + bh / 2 + 1);
  } else {
    ctx.fillStyle = "#3d3524";
    ctx.fillText(`${Math.floor(boss.hp)} / ${Math.round(boss.maxHp)}`, x + bw - 10, y + bh / 2 + 1);
  }

  // 最近施放的招式名：预警圈只有形状，不给名字就全靠猜
  if (b.cast) {
    const fade = Math.min(1, b.cast.t / 0.6);
    // 右对齐到血条右端：居中会跟「第 N 劫 / 20 · 境界」那一行撞在一起
    ctx.textAlign = "right";
    ctx.font = small ? `600 11px ${FONT}` : `600 13px ${FONT}`;
    ctx.fillStyle = `rgba(232,200,119,${0.9 * fade})`;
    ctx.fillText(`劫主施法 · ${b.cast.name}`, x + bw - 8, y + bh + (small ? 11 : 14));
  }
}

function drawMaterial(ctx: CanvasRenderingContext2D, w: World): void {
  const small = isCompact();
  const x = uiW - (small ? 22 : 34);
  const y = small ? 14 : 26;

  ctx.save();
  ctx.translate(x - 48, y + 10);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = "#59c2a8";
  ctx.fillRect(-6, -6, 12, 12);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-6, -6, 12, 12);
  ctx.restore();

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = small ? `700 15px ${FONT}` : `700 18px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.95)";
  ctx.fillText(String(w.material), x, y + 10);
}

/** 修为条：右上角灵石下面一条，左边写等级，袋里有剩料时再标一行 */
function drawXp(ctx: CanvasRenderingContext2D, w: World): void {
  const small = isCompact();
  const right = uiW - (small ? 22 : 34);
  const bw = small ? 84 : 112;
  const bh = small ? 4 : 5;
  const y = (small ? 14 : 26) + (small ? 27 : 33);
  const r = Math.max(0, Math.min(1, w.xp / Math.max(1, w.xpNext)));

  ctx.save();
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = small ? `700 11px ${FONT}` : `700 12px ${FONT}`;
  ctx.fillStyle = "#a8e0b0";
  ctx.fillText(`Lv.${w.level}`, right - bw - 6, y);

  ctx.fillStyle = "rgba(0,0,0,0.45)";
  roundRect(ctx, right - bw, y - bh / 2, bw, bh, bh / 2);
  ctx.fill();
  const fill = Math.max(bh, bw * r);
  ctx.fillStyle = "#8fd6a8";
  roundRect(ctx, right - bw, y - bh / 2, fill, bh, bh / 2);
  ctx.fill();

  if (w.bag.count > 0) {
    ctx.font = small ? `600 10px ${FONT}` : `600 11px ${FONT}`;
    ctx.fillStyle = "rgba(159,224,168,0.72)";
    ctx.fillText(`袋 ${w.bag.count} 份下劫落出`, right, y + (small ? 13 : 15));
  }
  ctx.restore();
}

/** 底部法宝条：品阶色方块 + 名字，合璧后的名字能直接看出来 */
function drawWeapons(ctx: CanvasRenderingContext2D, w: World): void {
  const small = isCompact();
  let x = small ? 14 : 28;
  const y = uiH - (small ? 40 : 76);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = small ? `500 11px ${FONT}` : `500 12px ${FONT}`;

  for (const inst of w.weapons) {
    const color = TIER_C[inst.tier] ?? "#cfc8b6";
    ctx.save();
    ctx.translate(x + 5, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();

    ctx.fillStyle = color;
    ctx.globalAlpha = 0.8;
    ctx.fillText(inst.def.name, x + 15, y);
    ctx.globalAlpha = 1;
    x += ctx.measureText(inst.def.name).width + (small ? 22 : 30);
  }
}

function drawDebug(ctx: CanvasRenderingContext2D, w: World): void {
  const small = isCompact();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = small ? `500 10px ${FONT}` : `500 12px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.42)";
  ctx.fillText(
    `DPS ${w.avgDps.toFixed(1)}   击杀 ${w.kills}   法宝 ${w.usedSlots}/${w.slotLimit}`,
    small ? 14 : 28,
    uiH - (small ? 12 : 26),
  );
}

function drawHint(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  if (time > 7) return;
  const a = Math.min(1, Math.max(0, (7 - time) / 2));
  ctx.globalAlpha = a * 0.75;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const small = isCompact();
  ctx.font = small ? `500 12px ${FONT}` : `500 14px ${FONT}`;
  ctx.fillStyle = "#e8e2d6";
  const tip = TOUCH_ONLY ? "拖动屏幕移动　·　法宝自动索敌" : "WASD / 方向键 移动　·　触屏拖动　·　法宝自动索敌";
  ctx.fillText(tip, uiW / 2, uiH - (small ? 58 : 58));
  ctx.globalAlpha = 1;
}

const TIER_NAME: Record<number, string> = { 1: "凡", 2: "灵", 3: "宝", 4: "仙", 5: "道" };

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const r = Math.floor(sec % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

/** 结案：本局战绩两栏 + 法宝阵容 + 悟道复盘 */
function drawOverlay(ctx: CanvasRenderingContext2D, w: World, time: number): void {
  if (w.phase !== "dead" && w.phase !== "win") return;

  const win = w.phase === "win";
  const fled = w.bossEscaped && w.wave >= LAST_WAVE;
  const small = isCompact();

  ctx.fillStyle = win ? "rgba(18,15,8,0.92)" : "rgba(38,12,9,0.92)";
  ctx.fillRect(0, 0, uiW, uiH);

  const cx = uiW / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = small ? `300 30px ${FONT}` : `300 46px ${FONT}`;
  ctx.fillStyle = win ? "#e8c877" : "#e8836f";
  ctx.fillText(
    win ? "八 劫 已 渡" : fled ? "劫 主 遁 走" : "道 体 崩 解",
    cx,
    small ? 38 : 112,
  );

  const charName = CHARACTERS.find((c) => c.id === w.characterId)?.name ?? w.characterId;
  const diff = DIFFICULTIES[w.difficulty] ?? DIFFICULTIES[0]!;
  ctx.font = small ? `500 11px ${FONT}` : `500 15px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.72)";
  ctx.fillText(
    `${charName}　·　${diff.name}　·　第 ${w.wave} 劫　·　${fmtTime(w.elapsed)}　·　种 ${getSeed().toString(36)}`,
    cx,
    small ? 64 : 158,
  );

  // 两栏面板
  const pw = Math.min(small ? 720 : 680, uiW - 32);
  const px = (uiW - pw) / 2;
  const py = small ? 82 : 206;
  const ph = small ? 150 : 232;
  ctx.strokeStyle = win ? "rgba(200,162,74,0.55)" : "rgba(232,131,111,0.45)";
  ctx.lineWidth = 1.5;
  roundRect(ctx, px, py, pw, ph, small ? 7 : 10);
  ctx.stroke();

  ctx.strokeStyle = "rgba(232,226,214,0.14)";
  ctx.beginPath();
  ctx.moveTo(cx, py + (small ? 12 : 18));
  ctx.lineTo(cx, py + ph - (small ? 12 : 18));
  ctx.stroke();

  const rowY = (i: number) => py + (small ? 38 : 52) + i * (small ? 21 : 32);
  const titleDY = small ? 18 : 24;
  const gapX = small ? 22 : 30;

  // 左栏：本局
  ctx.textAlign = "left";
  ctx.font = `600 ${small ? 10 : 13}px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText("本　局", px + gapX, py + titleDY);

  const leftRows: Array<[string, string, string]> = [
    ["击杀", `${w.kills}`, "rgba(232,226,214,0.86)"],
    ["均伤", `${w.avgDps.toFixed(1)}`, "rgba(232,226,214,0.86)"],
    ["灵石", `${w.material} · Lv.${w.level}`, "#e8c877"],
    [
      "法宝",
      small && w.heldItems.length > 0
        ? `${w.weapons.length} 件 · 道具 ${w.heldItems.length}`
        : `${w.weapons.length} 件`,
      "rgba(232,226,214,0.86)",
    ],
    [
      "业障",
      w.debts.length > 0 ? `${w.debts.length} 件` : "无",
      w.debts.length > 0 ? "#d78f6f" : "rgba(232,226,214,0.34)",
    ],
  ];
  if (!small) {
    const n = w.heldItems.length;
    leftRows.push([
      "道具",
      n > 0 ? `${n} 件` : "无",
      n > 0 ? "#9fc9e8" : "rgba(232,226,214,0.34)",
    ]);
  }
  leftRows.forEach(([k, v, color], i) => {
    ctx.font = `500 ${small ? 10 : 14}px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.42)";
    ctx.fillText(k, px + gapX, rowY(i));
    ctx.font = `500 ${small ? 12 : 16}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(v, px + gapX + (small ? 40 : 54), rowY(i));
  });

  // 右栏：四劫主斩获
  ctx.textAlign = "left";
  ctx.font = `600 ${small ? 10 : 13}px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  ctx.fillText("斩　劫", cx + gapX, py + titleDY);

  const bossWaves = WAVES.filter((v) => v.boss);
  bossWaves.forEach((v, i) => {
    const name = ENEMIES.find((e) => e.id === v.boss)?.name ?? v.boss ?? "";
    const killed = w.bossSlain.includes(name);
    const reached = v.wave <= w.wave;
    const mark = killed ? "✓ 斩" : reached ? "✗ 未斩" : "— 未至";
    const color = killed ? "#8fd28a" : reached ? "#e8836f" : "rgba(232,226,214,0.3)";
    ctx.textAlign = "left";
    ctx.font = `500 ${small ? 10 : 14}px ${FONT}`;
    ctx.fillStyle = killed ? "rgba(232,226,214,0.9)" : "rgba(232,226,214,0.45)";
    ctx.fillText(`第 ${v.wave} 劫　${name}`, cx + gapX, rowY(i));
    ctx.textAlign = "right";
    ctx.font = `500 ${small ? 10 : 14}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(mark, px + pw - gapX, rowY(i));
  });

  // 右栏收尾：总计（矮屏省略，面板里放不下）
  if (!small) {
    ctx.textAlign = "left";
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.38)";
    ctx.fillText(`共斩 ${w.bossSlain.length} 位劫主`, cx + gapX, rowY(bossWaves.length));
  }

  // 法宝阵容
  ctx.textAlign = "center";
  ctx.font = `500 ${small ? 10 : 14}px ${FONT}`;
  ctx.fillStyle = "rgba(232,226,214,0.5)";
  const loadout = w.weapons.map((it) => `${it.def.name}·${TIER_NAME[it.tier] ?? ""}`).join("　");
  ctx.fillText(loadout || "空手", cx, py + ph + (small ? 16 : 30));

  const detailY = py + ph + (small ? 32 : 56);
  // 道具清单（仅大屏；矮屏已在「法宝」行合并数量）
  if (!small && w.heldItems.length > 0) {
    const names = w.heldItems.map((h) => h.def.name).join("　");
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = "rgba(159,201,232,0.58)";
    ctx.fillText(`道具　${names}`, cx, detailY);
  }

  // 悟道复盘（一局能选四十余条，矮屏三条、宽屏八条，其余折成合计）
  if (w.insightPicks.length > 0) {
    const max = small ? 3 : 8;
    const picks = w.insightPicks.length > max
      ? `${w.insightPicks.slice(0, max).join("　/　")}　…（共 ${w.insightPicks.length} 条）`
      : w.insightPicks.join("　/　");
    ctx.font = `500 ${small ? 9 : 13}px ${FONT}`;
    ctx.fillStyle = "rgba(232,226,214,0.42)";
    const picksY = !small && w.heldItems.length > 0 ? detailY + 24 : detailY;
    ctx.fillText(`悟道　${picks}`, cx, picksY);
  }

  // 道行：本局结算给到的元进度
  ctx.textAlign = "center";
  ctx.font = `600 ${small ? 14 : 22}px ${FONT}`;
  ctx.fillStyle = "#e8c877";
  ctx.fillText(`道行 +${w.lastGain}`, cx, small ? py + ph + 54 : uiH - 112);

  // 底部提示（呼吸）
  ctx.font = `500 ${small ? 11 : 15}px ${FONT}`;
  ctx.fillStyle = `rgba(232,226,214,${0.45 + Math.sin(time * 2) * 0.12})`;
  ctx.fillText(
    win ? "按 R 再来一世" : fled ? "按 R 转世重修 · 最后一劫未斩劫主" : "按 R 转世重修",
    cx,
    uiH - (small ? 14 : 62),
  );

  ctx.globalAlpha = 1;
  void TAU;
}
