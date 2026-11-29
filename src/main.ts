import { Input } from "./core/input";
import { createLoop } from "./core/loop";
import { setSeed } from "./core/util";
import { setViewSize, VIEW_H, VIEW_W, WORLD_H, WORLD_W, World } from "./game/world";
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
/** 上一次有效的窗口尺寸：窗口被压成 0 时用它顶上，别把画布设成 0 宽高 */
let prevW = 1280;
let prevH = 720;

function resize(): void {
  dpr = Math.min(dprCap, window.devicePixelRatio || 1);
  cssW = window.innerWidth;
  cssH = window.innerHeight;
  // 窗口被压到不可见尺寸（最小化过渡、贴边分屏拽到 0）时先不动：
  // canvas.width = 0 不会报错，只是之后每一笔都静默失效，屏幕就成一块黑。
  // 保留上一次有效布局，等窗口回来自会再触发一次 resize。
  if (cssW < 8 || cssH < 8) {
    cssW = prevW;
    cssH = prevH;
  } else {
    prevW = cssW;
    prevH = cssH;
  }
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

let lastPaintAt = performance.now();
let lastErr = "";
let lastErrSite = "";

/**
 * 数值守卫：渲染层大量调用 createRadialGradient / ellipse / fillRect，
 * 传进 NaN 会直接抛 TypeError，而抛在 render 里的代价就是整条 rAF 链断掉、画面定住。
 * 与其等崩，不如在逻辑侧把坐标拽回场中央。
 */
function guardNumbers(): void {
  const p = world.player;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
    p.x = WORLD_W / 2;
    p.y = WORLD_H / 2;
    console.error("[guard] 玩家坐标非有限值，已归中复位", p.x, p.y);
  }
  for (const e of world.enemies) {
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.r)) {
      e.x = WORLD_W / 2;
      e.y = WORLD_H / 2;
      e.r = e.r > 0 && Number.isFinite(e.r) ? e.r : 18;
    }
  }
  // 相机是「黑屏」最隐蔽的一条路径：cam 一旦 NaN，fillRect / drawImage 全被浏览器忽略，
  // 世界层画不出来、又不抛错，屏幕上只剩一层底色 —— 看起来就是地图整片黑掉。
  const cam = world.cam;
  if (!Number.isFinite(cam.x) || !Number.isFinite(cam.y)) {
    cam.x = Math.max(0, Math.min(WORLD_W - VIEW_W, p.x - VIEW_W / 2));
    cam.y = Math.max(0, Math.min(WORLD_H - VIEW_H, p.y - VIEW_H / 2));
    console.error("[guard] 相机坐标非有限值，已按玩家位置重算", cam.x, cam.y);
  }
}

/** 渲染异常不静默：顶部红条把错误原文贴出来，用户截图即能报障 */
function drawErrorBar(): void {
  if (!lastErr) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const h = 30;
  ctx.fillStyle = "rgba(150,28,28,0.94)";
  ctx.fillRect(0, 0, cssW, h);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffe6dc";
  ctx.font = '600 13px ui-monospace, "Cascadia Mono", monospace';
  const room = Math.max(8, Math.floor(cssW / 7.4));
  ctx.fillText(("渲染异常，已跳过本帧：" + lastErr).slice(0, room), 12, h / 2);
  if (lastErrSite) {
    ctx.fillStyle = "rgba(255,230,220,0.55)";
    ctx.font = '11px ui-monospace, "Cascadia Mono", monospace';
    const room2 = Math.floor(cssW / 6.2) - room - 8;
    if (room2 > 40) ctx.fillText(lastErrSite.slice(0, room2), 12 + room * 7.4 + 16, h / 2);
  }
}

/**
 * 每帧把画笔状态归位。
 * Canvas 的 globalAlpha / globalCompositeOperation / filter / shadow / textAlign
 * 都是上下文级的，某个绘制分支中途 return 或抛错就会把脏值留给下一帧：
 * alpha 被留成 0 时整层画上去等于没画，屏幕上只剩底色 —— 不报错、不抛栈，就是黑屏。
 */
function resetPaintState(c: CanvasRenderingContext2D): void {
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.filter = "none";
  c.shadowBlur = 0;
  c.shadowColor = "transparent";
  c.lineWidth = 1;
  c.setLineDash([]);
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
}

/** 像素自检：世界层画完后若五处采样点全透明，说明这一帧根本没画上东西 */
function artOpaquePoints(): number {
  const w = artCanvas.width;
  const h = artCanvas.height;
  if (w < 4 || h < 4) return -1;
  const pts: Array<[number, number]> = [
    [1, 1],
    [w - 2, 1],
    [w - 2, h - 2],
    [1, h - 2],
    [Math.floor(w / 2), Math.floor(h / 2)],
  ];
  let opaque = 0;
  for (const [x, y] of pts) {
    const d = artCtx.getImageData(x, y, 1, 1).data;
    if (d[3] > 0) opaque += 1;
  }
  return opaque;
}

const stepWorld = (dt: number): void => {
  time += dt;
  // 竖屏时停摆：世界继续跑只会让玩家回来时发现自己已经死了
  if (!portrait && !codexView().open) {
    world.update(dt, input.dir());
    guardNumbers();
  }
};

const renderFrame = (): void => {
  watchFrame();
  // 画布被设成 0 宽高时所有绘制都静默失效，先把它救回来
  if (!canvas.width || !canvas.height) resize();
  resetPaintState(ctx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0f1216";
    ctx.fillRect(0, 0, cssW, cssH);

    // ---- 世界层：像素画布，1 艺术像素 = ART_PX 逻辑像素
    resetPaintState(artCtx);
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

    lastPaintAt = performance.now();
};

const loop = createLoop(
  stepWorld,
  () => {
    try {
      renderFrame();
      lastErr = "";
      lastErrSite = "";
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      const frames = err instanceof Error && err.stack ? err.stack.split("\n") : [];
      // 第一行是 "Error: msg"，第二行才是「哪个函数」，去掉前导 "at " 和 vite 的时间戳尾巴
      lastErrSite = (frames[1] || "").trim().replace(/^at\s+/, "").replace(/[?#]t=\d+/, "").slice(0, 120);
      console.error("[render]", err);
      // 留一份完整栈给排障脚本（红条只放得下消息和一行位置）
      (window as unknown as { __lastRenderErr?: unknown }).__lastRenderErr = {
        msg: lastErr,
        site: lastErrSite,
        stack: frames.join("\n").slice(0, 2000),
      };
    }
    drawErrorBar();
  },
  {
    onError: (err) => console.error("[loop]", err),
  },
);

/**
 * 看门狗：渲染停摆 1.5s 就自己重启一次。
 * 覆盖的是「rAF 链已经断了但没人知道」和「切后台回来浏览器把帧挂起」两种情况，
 * 循环还在跑时 revive() 是空操作，不会误伤慢帧。
 */
setInterval(() => {
  if (document.hidden) return;
  if (performance.now() - lastPaintAt > 1500) {
    console.warn("[watchdog] 渲染停摆 >1.5s，重排画布并重启循环");
    resize();
    loop.revive();
    lastPaintAt = performance.now();
  }
}, 1000);

/**
 * 画面自检：每 2 秒在像素层取五个点看有没有画上东西。
 * 前两层兜底（异常红条、rAF 看门狗）都要「有坏事发生」才触发；
 * 这一层看的是结果本身——画完了但一片空白，那就重建画布、重起循环。
 */
let blackStreak = 0;
setInterval(() => {
  if (document.hidden || portrait) return;
  if (world.phase !== "wave" && world.phase !== "dead" && world.phase !== "win") {
    blackStreak = 0;
    return;
  }
  const opaque = artOpaquePoints();
  if (opaque <= 0) {
    blackStreak += 1;
    if (blackStreak >= 2) {
      console.warn("[watchdog] 世界层连续 2 次空白，重建画布");
      blackStreak = 0;
      resize();
      loop.revive();
      lastPaintAt = performance.now();
    }
  } else {
    blackStreak = 0;
  }
}, 2000);

/** 手动急救：控制台敲 __nudge() 即可立刻重排画布 + 重起循环 */
(window as unknown as { __nudge?: () => void }).__nudge = () => {
  resize();
  loop.revive();
  lastPaintAt = performance.now();
  console.warn("[nudge] 已重排画布");
};

/** 一键诊断：黑屏时把它输出发我，比猜快 */
(window as unknown as { __diag?: () => unknown }).__diag = () => ({
  canvas: { w: canvas.width, h: canvas.height, cw: canvas.clientWidth, ch: canvas.clientHeight },
  css: { w: cssW, h: cssH, dpr, dprCap, innerW: window.innerWidth, innerH: window.innerHeight },
  view: { w: VIEW_W, h: VIEW_H, scale, offX, offY, portrait, hudK },
  art: {
    w: artCanvas.width,
    h: artCanvas.height,
    opaquePoints: artOpaquePoints(),
    alpha: artCtx.globalAlpha,
    composite: artCtx.globalCompositeOperation,
  },
  main: {
    alpha: ctx.globalAlpha,
    composite: ctx.globalCompositeOperation,
    smoothing: ctx.imageSmoothingEnabled,
  },
  quality: { lowQ, ema: +emaFrame.toFixed(1) },
  world: {
    phase: world.phase,
    wave: world.wave,
    enemies: world.enemies.length,
    player: world.phase ? { x: Math.round(world.player.x), y: Math.round(world.player.y) } : null,
    cam: { x: Math.round(world.cam.x), y: Math.round(world.cam.y) },
  },
  running: loop.isRunning(),
  msSincePaint: Math.round(performance.now() - lastPaintAt),
  err: lastErr || null,
});

// dev 热更新时先把旧循环停掉，免得两个 rAF 各自用自己闭包里的尺寸抢着画
const hot = (import.meta as { hot?: { dispose: (cb: () => void) => void } }).hot;
if (hot) hot.dispose(() => loop.stop());

// 从后台 / bfcache 回来时立即补一次：靠 1s 的定时器也能兜住，但白屏那一两秒很扎眼
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  resize();
  loop.revive();
  lastPaintAt = performance.now();
});
window.addEventListener("pageshow", (e) => {
  if ((e as PageTransitionEvent).persisted) {
    resize();
    loop.revive();
    lastPaintAt = performance.now();
  }
});
(window as unknown as { __loop?: unknown }).__loop = loop;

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
