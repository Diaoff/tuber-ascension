import { Input } from "./core/input";
import { createLoop } from "./core/loop";
import { setSeed } from "./core/util";
import { setViewSize, VIEW_H, VIEW_W, World } from "./game/world";
import { ART_PX, drawWorld, drawWorldText, setLowFx } from "./render/draw";
import { drawHud, setHudView } from "./render/hud";
import { drawShop, hitTest } from "./render/shop-ui";
import { drawInsight, hitInsight, hitInsightReroll } from "./render/insight-ui";
import {
  closeCodex,
  codexTurn,
  codexView,
  drawCodex,
  hitCodex,
  openCodex,
  setCodexDetail,
  setCodexMode,
  setCodexTab,
  setCodexTier,
} from "./render/codex-ui";
import { CODEX_TABS } from "./game/codex";
import {
  drawTitle,
  hitPageArrow,
  hitCodexButton,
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

/**
 * 像素层：世界先画进这块 1/ART_PX 的离屏画布（1280×720 时 640×360），
 * 再用最近邻整数放大到主画布。HUD / 坊市 / 图鉴仍画在主画布全分辨率上。
 */
const artCanvas = document.createElement("canvas");
const artCtx = artCanvas.getContext("2d")!;

const input = new Input(canvas);

// ?seed=123 → 复现同一局（种子会印在结算面板上，36 进制）；不传则每局现播
const seedParam = Number(new URLSearchParams(location.search).get("seed"));
if (Number.isFinite(seedParam) && seedParam > 0) setSeed(seedParam);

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
/** HUD 自己的缩放：世界照常缩，HUD 至少按 1:1 屏幕像素画，手机上字才读得清 */
let hudK = 1;

/** 竖屏（手机立着拿）：不重排 HUD，直接暂停并提示旋转 */
let portrait = false;

function clampView(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

/** 画布像素比上限：低画质自动降到 1，直接把填充率砍到四分之一 */
let dprCap = 2;

function resize(): void {
  dpr = Math.min(dprCap, window.devicePixelRatio || 1);
  cssW = window.innerWidth;
  cssH = window.innerHeight;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  portrait = cssH > cssW * 1.05;
  // 先按「不裁」求比例，再把这个比例下多出来的空间变成多出来的视野：
  // 16:9 屏逻辑就是 1280×720，21:9 屏横向多看两百多像素，而不是留黑边。
  scale = Math.min(cssW / 1280, cssH / 720);
  if (portrait) {
    // 竖屏时视野必须回落到 16:9，否则 VIEW_H 会超过世界高度，相机 clamp 会反向
    setViewSize(1280, 720);
  } else {
    setViewSize(clampView(cssW / scale, 1280, 1600), clampView(cssH / scale, 720, 1000));
  }
  offX = (cssW - VIEW_W * scale) / 2;
  offY = (cssH - VIEW_H * scale) / 2;

  // 像素画布按「艺术像素」定尺寸，1:1 覆盖整个逻辑视野
  artCanvas.width = Math.ceil(VIEW_W / ART_PX);
  artCanvas.height = Math.ceil(VIEW_H / ART_PX);
  artCtx.imageSmoothingEnabled = false;

  // HUD 走屏幕空间：至少 1:1 屏幕像素（手机上不再缩到 7px），大屏按高度等比放大
  hudK = portrait ? 1 : Math.max(1, cssH / 720);
  setHudView(cssW / hudK, cssH / hudK);
  document.body.classList.toggle("portrait", portrait);
}

resize();
window.addEventListener("resize", resize);

let time = 0;
let pointer: { x: number; y: number } | null = null;

/**
 * 自适应画质：手机上剑阵一次清场百来只怪时，填充率一过载就会掉帧。
 * 连续掉帧就降像素比 + 关掉辉光/渐变，缓过来两秒再升回去，避免来回抖。
 */
let lastFrameAt = 0;
let emaFrame = 16.7;
let lowQ = false;
let calmFrames = 0;
let warmFrames = 0;
let slowFrames = 0;

/** 调试/截图用：手动锁定画质档，避免自适应把截图降成低画质 */
declare global {
  interface Window {
    __setQuality?: (low: boolean) => void;
    __qualityState?: () => { lowQ: boolean; ema: number; dpr: number };
  }
}
window.__setQuality = (low: boolean) => {
  lowQ = low;
  setLowFx(low);
  dprCap = low ? 1 : 2;
  resize();
};
/** 只读探针：跑机时用来看自适应到底降没降档 */
window.__qualityState = () => ({ lowQ, ema: +emaFrame.toFixed(1), dpr });

function watchFrame(): void {
  const now = performance.now();
  if (lastFrameAt > 0) emaFrame = emaFrame * 0.85 + (now - lastFrameAt) * 0.15;
  lastFrameAt = now;
  // 加载后的前 90 帧不算数：这时候首帧编译、贴图烘焙、字体栅格化都会拖慢
  if (warmFrames < 90) {
    warmFrames += 1;
    return;
  }
  if (!lowQ) {
    // 要「连续」慢了才降：偶发一两帧尖峰不该让整局都变糊
    slowFrames = emaFrame > 26 ? slowFrames + 1 : 0;
    if (slowFrames > 45) {
      lowQ = true;
      calmFrames = 0;
      slowFrames = 0;
      setLowFx(true);
      dprCap = 1;
      resize();
    }
    return;
  }
  // 回弹门槛压得比降档低，防止降了又升、升了又降地闪。
  // 但门槛必须高于「满帧的 16.7ms」——早前写成 15，60 帧跑满时永远不满足，
  // 掉过一次档就永久留在低画质：地面砖纹被砍成黑底还回不来。
  if (emaFrame < 22) {
    calmFrames += 1;
    if (calmFrames > 120) {
      lowQ = false;
      calmFrames = 0;
      dprCap = 2;
      setLowFx(false);
      resize();
      // 刚升回来先重新热一遍：接下来 90 帧不参与降档判断，别在门槛附近来回抖
      warmFrames = 0;
    }
  } else {
    calmFrames = 0;
  }
  if (!lowQ) slowFrames = 0;
}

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
    // 竖屏时停摆：世界继续跑只会让玩家回来时发现自己已经死了
    if (!portrait && !codexView().open) world.update(dt, input.dir());
  },
  () => {
    watchFrame();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0f1216";
    ctx.fillRect(0, 0, cssW, cssH);

    // ---- 世界层：像素画布，1 艺术像素 = ART_PX 逻辑像素
    artCtx.setTransform(1, 0, 0, 1, 0, 0);
    artCtx.clearRect(0, 0, artCanvas.width, artCanvas.height);
    artCtx.setTransform(1 / ART_PX, 0, 0, 1 / ART_PX, 0, 0);
    artCtx.imageSmoothingEnabled = false;
    drawWorld(artCtx, world, time);

    // ---- 贴上主画布：最近邻整数放大，落点吸到设备像素上，像素格才不抖
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(
      artCanvas,
      0,
      0,
      artCanvas.width,
      artCanvas.height,
      Math.round(offX * dpr),
      Math.round(offY * dpr),
      Math.round(VIEW_W * scale * dpr),
      Math.round(VIEW_H * scale * dpr),
    );
    ctx.imageSmoothingEnabled = true;

    // ---- 飘字走全分辨率，压在像素层之上，数字不糊
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    drawWorldText(ctx, world);

    if (world.phase === "title") {
      drawTitle(ctx, world, time, pointer);
    } else if (world.phase === "shop") {
      drawShop(ctx, world, time, pointer);
    } else if (world.phase === "insight") {
      drawInsight(ctx, world, time, pointer);
    }

    // 战斗 HUD 单独一层：不跟世界缩放（标题 / 坊市 / 悟道暂时还在世界坐标里）
    if (world.phase === "wave" || world.phase === "dead" || world.phase === "win") {
      ctx.setTransform(dpr * hudK, 0, 0, dpr * hudK, 0, 0);
      drawHud(ctx, world, time);
    }

    if (world.phase === "wave" || world.phase === "dead" || world.phase === "win") drawStick();

    // 图鉴是模态层：盖在 HUD / 坊市 / 标题之上，打开时世界停摆
    if (codexView().open) {
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
      drawCodex(ctx, world, time, pointer);
    }
  },
);

// 调试入口：测试脚本用它核对逻辑视口
declare global {
  interface Window {
    __view: () => {
      w: number;
      h: number;
      scale: number;
      offX: number;
      offY: number;
      portrait: boolean;
      hudK: number;
    };
    __input: () => { x: number; y: number };
    __stick: () => { active: boolean; ox: number; oy: number; dx: number; dy: number };
  }
}
window.__view = () => ({ w: VIEW_W, h: VIEW_H, scale, offX, offY, portrait, hudK });
// 调试入口：触屏摇杆测试用它读归一化方向和摇杆视觉，不用猜
window.__input = () => input.dir();
window.__stick = () => ({ ...input.stickVisual });
// 图鉴：测试脚本读面板状态，也能直接开到某一册
(window as unknown as { __codex: unknown }).__codex = () => ({ ...codexView() });
(window as unknown as { __openCodex: unknown }).__openCodex = (tab?: "weapons" | "items" | "enemies" | "insights" | "chars") =>
  openCodex(tab);

function restart(): void {
  world.reset();
  pointer = null;
}

window.addEventListener("keydown", (e) => {
  // 图鉴打开时先吃掉所有键
  if (codexView().open) {
    const k = e.key.toLowerCase();
    if (k === "escape" || k === "c") {
      if (codexView().detail) setCodexDetail(null);
      else closeCodex();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      codexTurn(world.meta, e.key === "ArrowLeft" ? -1 : 1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const i = CODEX_TABS.findIndex((t) => t.kind === codexView().tab);
      const n = (i + (e.key === "ArrowUp" ? -1 : 1) + CODEX_TABS.length) % CODEX_TABS.length;
      setCodexTab(CODEX_TABS[n]!.kind);
    } else if (/^[0-5]$/.test(e.key)) {
      setCodexTier(Number(e.key));
    } else if (k === "s") {
      setCodexMode(codexView().mode === "all" ? "seen" : "all");
    }
    e.preventDefault();
    return;
  }
  // C 随时开图鉴（标题 / 坊市 / 战斗都能开，开着时世界停摆）
  if (e.key.toLowerCase() === "c") {
    openCodex();
    return;
  }
  if (e.key.toLowerCase() === "r" && (world.phase === "dead" || world.phase === "win")) {
    restart();
  }
  if (world.phase === "shop" && (e.key === "Enter" || e.key === " ")) {
    world.continueFromShop();
  }
  if (world.phase === "insight") {
    const n = Number(e.key);
    if (n >= 1 && n <= 4) world.chooseInsight(n - 1);
    if (e.key.toLowerCase() === "r") world.rerollInsights();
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
  if (codexView().open) {
    const p = toLogical(e);
    const hit = hitCodex(world.meta, p.x, p.y);
    if (!hit) return;
    if (hit.type === "tab") setCodexTab(hit.kind);
    else if (hit.type === "tier") setCodexTier(hit.tier);
    else if (hit.type === "mode") setCodexMode(hit.mode);
    else if (hit.type === "card") setCodexDetail(hit.id);
    else if (hit.type === "turn") codexTurn(world.meta, hit.delta);
    else if (hit.type === "close" || hit.type === "detailClose") {
      if (codexView().detail) setCodexDetail(null);
      else closeCodex();
    }
    return;
  }
  if (world.phase === "title") {
    const p = toLogical(e);
    if (hitCodexButton(p.x, p.y)) {
      openCodex();
      return;
    }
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
    if (hitInsightReroll(p.x, p.y)) {
      world.rerollInsights();
      return;
    }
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
    else if (hit.type === "merge") world.mergeAt(hit.index);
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
